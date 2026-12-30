// État d'un animal envoyé aux autres joueurs (~15 fois par seconde) et mouvement fluide à l'arrivée. Pur, testé.
import type { FlightMode, FlightState } from '../game/flight';

const MODES: FlightMode[] = ['fly', 'hover', 'landing', 'perched', 'walk', 'swim'];
const SAUTS = [undefined, 'simple', 'double', 'super'] as const;
const TAU = Math.PI * 2;

/** Heure et météo de la carte : tout le monde suit le joueur arrivé le premier. */
export interface CielPartage {
  time: number;
  from: string;
  to: string;
  k: number;
}

export interface EtatRecu {
  /** Horloge de l'expéditeur (ms). */
  t: number;
  /** `flapPhase` y est déroulée (elle ne revient pas à zéro) : on peut l'interpoler même pour un colibri. */
  s: FlightState;
  flapping: boolean;
  pause: boolean;
  parle: boolean;
  ciel: CielPartage | null;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function encoder(e: EtatRecu): string {
  const s = e.s;
  const flags = +e.flapping | (+e.pause << 1) | (+e.parle << 2) | (+s.grounded << 3);
  const n = [e.t, s.x, s.y, s.z, s.yaw, s.pitch, s.roll, s.speed, s.flapPhase, MODES.indexOf(s.mode), flags, s.vy, s.charge ?? 0, SAUTS.indexOf(s.jumpKind), s.jumpT ?? 0].map(r3);
  const v = (a?: readonly number[] | null) => (a ? a.map(r3) : 0);
  const c = e.ciel;
  return JSON.stringify([n, v(s.sn), v(s.sf), v(s.anchor), c ? [Math.round(c.time * 1e5) / 1e5, c.from, c.to, r3(c.k)] : 0]);
}

const vec = (a: unknown): [number, number, number] | undefined =>
  Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? (a as [number, number, number]) : undefined;

/** Lecture tolérante : un message abîmé (ou d'une autre version du jeu) est ignoré. */
export function decoder(raw: unknown): EtatRecu | null {
  try {
    const m = JSON.parse(String(raw));
    const n = m[0] as number[];
    if (!Array.isArray(n) || n.length < 15 || !n.every(Number.isFinite) || !MODES[n[9]]) return null;
    const [t, x, y, z, yaw, pitch, roll, speed, flapPhase, mode, flags, vy, charge, saut, jumpT] = n;
    const c = m[4];
    return {
      t,
      s: {
        x, y, z, yaw, pitch, roll, speed, flapPhase, vy, charge, jumpT,
        mode: MODES[mode],
        grounded: !!(flags & 8),
        landHeld: false,
        jumpKind: SAUTS[saut],
        sn: vec(m[1]),
        sf: vec(m[2]),
        anchor: vec(m[3]) ?? null,
      },
      flapping: !!(flags & 1),
      pause: !!(flags & 2),
      parle: !!(flags & 4),
      ciel: Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[3]) ? { time: c[0], from: String(c[1]), to: String(c[2]), k: c[3] } : null,
    };
  } catch {
    return null;
  }
}

/** Déroule la phase d'animation : elle avance toujours en vol, dans les deux sens au sol (marche arrière). */
export class Phase {
  total = 0;
  private last: number | null = null;
  suivre(phase: number, deuxSens: boolean): number {
    if (this.last !== null) {
      let d = (((phase - this.last) % TAU) + TAU) % TAU;
      if (deuxSens && d > Math.PI) d -= TAU;
      this.total += d;
    }
    this.last = phase;
    return this.total;
  }
}

/** Retard d'affichage (ms) : le temps de recevoir l'état suivant, pour glisser de l'un à l'autre sans à-coups. */
export const RETARD = 150;
const PROLONGE = 250;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const angle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * Math.min(1, k);

/** File des derniers états reçus d'un joueur ; `lire` donne l'état à dessiner maintenant. */
export class Tampon {
  private q: EtatRecu[] = [];
  /** Écart entre notre horloge et la sienne, au plus court trajet observé. */
  private ecart = Infinity;
  dernier: EtatRecu | null = null;
  recuA = -Infinity;

  recevoir(e: EtatRecu, now: number): void {
    const ec = now - e.t;
    // On garde le trajet le plus rapide ; il remonte doucement si le réseau devient plus lent.
    this.ecart = ec < this.ecart ? ec : Math.min(ec, this.ecart + 0.5);
    this.recuA = now;
    if (this.dernier && e.t <= this.dernier.t) return; // arrivé dans le désordre
    this.dernier = e;
    this.q.push(e);
    if (this.q.length > 30) this.q.shift();
  }

  lire(now: number): EtatRecu | null {
    const q = this.q;
    if (!q.length) return null;
    const t = now - this.ecart - RETARD;
    while (q.length > 2 && q[1].t <= t) q.shift();
    const a = q[0];
    const b = q[1];
    if (!b || t <= a.t) return a;
    // Téléportation (retour au départ, mission) : on ne traverse pas la carte en glissant.
    const dist = Math.hypot(b.s.x - a.s.x, b.s.y - a.s.y, b.s.z - a.s.z);
    if (dist > 4 + ((b.t - a.t) / 1000) * 90) return t < b.t ? a : b;
    const k = Math.min(t - a.t, b.t - a.t + (b.pause ? 0 : PROLONGE)) / (b.t - a.t);
    const n = k < 0.5 ? a.s : b.s;
    const s: FlightState = { ...n };
    for (const c of ['x', 'y', 'z', 'speed', 'flapPhase', 'vy'] as const) s[c] = mix(a.s[c], b.s[c], k);
    s.yaw = angle(a.s.yaw, b.s.yaw, k);
    s.pitch = angle(a.s.pitch, b.s.pitch, k);
    s.roll = angle(a.s.roll, b.s.roll, k);
    if (a.s.jumpKind === b.s.jumpKind) s.jumpT = mix(a.s.jumpT ?? 0, b.s.jumpT ?? 0, k);
    s.flapPhase = ((s.flapPhase % TAU) + TAU) % TAU;
    return { ...b, s, flapping: k < 0.5 ? a.flapping : b.flapping };
  }
}
