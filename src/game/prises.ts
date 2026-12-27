// Objets qu'un animal peut saisir, porter et lâcher (touche « Saisir / lâcher ») : brindilles, noix, os,
// déchets, petites proies. Un objet lâché garde l'élan de l'animal, tombe, et peut se casser (les os du gypaète).
//   - `canCarry`, `reachOf`, `fallStep`, `carryOffset` : fonctions pures (testées) ;
//   - `Prises` : les objets de la partie (posés, portés, en chute) ;
//   - `makeItem` : modèles ; `scatter` : tirage d'emplacements libres.
import * as THREE from 'three';
import type { FlightState } from './flight';

export type ItemKind = 'brindille' | 'noix' | 'os' | 'dechet' | 'proie';

/** Nom avec article (« Saisir la brindille ») et masse (kg) : un animal ne porte que ce que sa taille permet. */
export const ITEMS: Record<ItemKind, { name: string; mass: number }> = {
  brindille: { name: 'la brindille', mass: 0.002 },
  noix: { name: 'la noix', mass: 0.012 },
  dechet: { name: 'le déchet', mass: 0.03 },
  os: { name: 'l’os', mass: 1.2 },
  proie: { name: 'la proie', mass: 0.025 },
};

export interface Carrier {
  id: string;
  wingspan: number;
  walker?: boolean;
  climber?: boolean;
  swimmer?: 'poisson' | 'plongeur';
  human?: unknown;
  height?: number;
}

/** Masse maximale portée (kg). Oiseaux : elle grandit avec le cube de l'envergure. Pur. */
export function maxLoad(b: Carrier): number {
  if (b.climber || b.swimmer === 'poisson') return 0;
  if (b.human) return 10;
  if (b.walker) return 0.5;
  return 0.35 * b.wingspan ** 3;
}

export const canCarry = (b: Carrier, kind: ItemKind) => ITEMS[kind].mass <= maxLoad(b);

/** Nombre d'objets portés à la fois : un seul dans un bec, des serres ou une gueule ; six dans un sac. */
export const capacityOf = (b: Carrier) => (b.human ? 6 : 1);

/** Distance de saisie (m) depuis le centre de l'animal. Large pour un oiseau : il passe vite. Pur. */
export function reachOf(b: Carrier): number {
  if (b.human) return 1.4;
  if (b.walker) return 0.9;
  return Math.max(1.2, b.wingspan * 1.2);
}

/** Un os lancé d'au moins ~25 m se casse en touchant le sol (m/s). */
export const BREAK_SPEED = 21;

export interface Falling {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Chute d'un objet (pesanteur, un peu de frottement de l'air). `impact` : vitesse au contact du sol. Pur. */
export function fallStep(p: Falling, dt: number, groundY: number): { p: Falling; impact: number | null } {
  const k = Math.exp(-0.12 * dt);
  const vy = (p.vy - 9.81 * dt) * Math.exp(-0.02 * dt);
  const n = { x: p.x + p.vx * dt, y: p.y + vy * dt, z: p.z + p.vz * dt, vx: p.vx * k, vy, vz: p.vz * k };
  if (n.y > groundY) return { p: n, impact: null };
  return { p: { ...n, y: groundY, vx: 0, vy: 0, vz: 0 }, impact: Math.abs(vy) };
}

/** Où l'objet porté se place par rapport à l'animal : [vers l'avant, vers le haut]. Pur. */
export function carryOffset(b: Carrier): [number, number] {
  if (b.human) return [0.32, (b.height ?? 1.8) * 0.45];
  if (b.walker) return [b.wingspan * 0.55, 0.06];
  return [b.wingspan * 0.08, -Math.max(0.03, b.wingspan * 0.11)];
}

/** `n` points libres entre `r0` et `r1` m d'un centre, écartés d'au moins `gap` m. Pur (à `rnd` donné). */
export function scatter(
  n: number,
  c: { x: number; z: number },
  r0: number,
  r1: number,
  gap: number,
  ok: (x: number, z: number) => boolean,
  rnd: () => number,
): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < 400 && out.length < n; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(r0 * r0 + rnd() * (r1 * r1 - r0 * r0));
    const x = c.x + Math.cos(a) * r;
    const z = c.z + Math.sin(a) * r;
    // Terrain serré : on finit par accepter des points plus proches les uns des autres.
    const g = i < 250 ? gap : gap * 0.4;
    if (ok(x, z) && out.every((q) => Math.hypot(q.x - x, q.z - z) >= g)) out.push({ x, z });
  }
  return out;
}

export interface Item {
  kind: ItemKind;
  x: number;
  y: number;
  z: number;
  state: 'pose' | 'porte' | 'chute';
  v: { vx: number; vy: number; vz: number };
  mesh: THREE.Object3D;
  /** Nom affiché, s'il est plus précis que celui de l'espèce d'objet (« la souris »). */
  name?: string;
  /** Vitesse verticale du dernier choc au sol (m/s). */
  impact?: number;
  /** Os cassé en tombant d'assez haut : on ne peut plus le saisir. */
  broken?: boolean;
}

/** Ce que l'écran affiche : objet à portée, objets portés. */
export interface PriseHint {
  near: string | null;
  held: string | null;
  count: number;
  capacity: number;
}

/** Tolérance (s) : appuyer un peu avant d'être à portée marche quand même. */
const BUFFER = 0.35;

export class Prises {
  readonly items: Item[] = [];
  readonly held: Item[] = [];
  private want = 0;
  private readonly reach: number;
  readonly capacity: number;

  constructor(
    private scene: THREE.Object3D,
    private bird: Carrier,
    private groundAt: (x: number, z: number) => number,
    /** Murs, toits, meubles : un objet lâché dessus s'y arrête (facultatif). */
    private blocked?: (x: number, y: number, z: number) => boolean,
  ) {
    this.reach = reachOf(bird);
    this.capacity = capacityOf(bird);
  }

  add(kind: ItemKind, x: number, z: number, mesh: THREE.Object3D, y = this.groundAt(x, z)): Item {
    const it: Item = { kind, x, y, z, state: 'pose', v: { vx: 0, vy: 0, vz: 0 }, mesh };
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.items.push(it);
    return it;
  }

  get full() {
    return this.held.length >= this.capacity;
  }

  /** Hauteur du sol où se posent les objets. */
  floor(x: number, z: number) {
    return this.groundAt(x, z);
  }

  remove(it: Item) {
    this.scene.remove(it.mesh);
    for (const list of [this.items, this.held]) {
      const i = list.indexOf(it);
      if (i >= 0) list.splice(i, 1);
    }
  }

  /** Objet saisissable le plus proche, ou null. */
  nearest(s: Pick<FlightState, 'x' | 'y' | 'z'>): Item | null {
    if (this.full) return null;
    let best: Item | null = null;
    let bd = this.reach;
    for (const it of this.items) {
      if (it.state !== 'pose' || it.broken || !canCarry(this.bird, it.kind)) continue;
      const d = Math.hypot(it.x - s.x, it.y - s.y, it.z - s.z);
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    return best;
  }

  /** Un pas de jeu. `press` : la touche vient d'être enfoncée. Renvoie ce qui vient de se passer. */
  update(dt: number, s: FlightState, press: boolean): { grabbed: Item | null; dropped: Item | null; landed: Item[] } {
    let grabbed: Item | null = null;
    let dropped: Item | null = null;
    const landed: Item[] = [];
    this.want = press ? BUFFER : Math.max(0, this.want - dt);
    if (this.want > 0) {
      const it = this.nearest(s);
      if (it) {
        it.state = 'porte';
        this.held.push(it);
        grabbed = it;
        this.want = 0;
      } else if (press && this.held.length) {
        const h = this.held.pop()!;
        const f = Math.cos(s.pitch) * s.speed;
        h.state = 'chute';
        h.v = { vx: -Math.sin(s.yaw) * f, vy: s.mode === 'fly' ? Math.sin(s.pitch) * s.speed : 0, vz: -Math.cos(s.yaw) * f };
        dropped = h;
        this.want = 0;
      }
    }
    const [fwd, up] = carryOffset(this.bird);
    this.held.forEach((h, i) => {
      h.x = s.x - Math.sin(s.yaw) * fwd;
      h.y = s.y + up + i * 0.05;
      h.z = s.z - Math.cos(s.yaw) * fwd;
      h.mesh.rotation.y = s.yaw;
    });
    for (const it of this.items) {
      if (it.state === 'chute') {
        const r = fallStep({ x: it.x, y: it.y, z: it.z, ...it.v }, dt, this.groundAt(it.x, it.z));
        if (this.blocked?.(r.p.x, r.p.y, r.p.z)) {
          if (this.blocked(it.x, r.p.y, it.z)) r.impact ??= Math.abs(it.v.vy); // posé sur le toit, la table…
          r.p = { ...r.p, x: it.x, z: it.z, vx: 0, vz: 0, ...(r.impact !== null ? { y: it.y, vy: 0 } : {}) };
        }
        ({ x: it.x, y: it.y, z: it.z } = r.p);
        it.v = { vx: r.p.vx, vy: r.p.vy, vz: r.p.vz };
        it.mesh.rotation.x += dt * 5;
        if (r.impact !== null) {
          it.state = 'pose';
          it.impact = r.impact;
          it.mesh.rotation.x = 0;
          if (it.kind === 'os' && r.impact >= BREAK_SPEED) {
            it.broken = true;
            const fut = it.mesh.getObjectByName('fut');
            if (fut) fut.visible = false;
          }
          landed.push(it);
        }
      }
      it.mesh.position.set(it.x, it.y, it.z);
      // L'anneau ne signale que ce qu'on peut encore saisir.
      const halo = it.mesh.getObjectByName('halo');
      if (halo) halo.visible = it.state === 'pose' && !it.broken;
    }
    return { grabbed, dropped, landed };
  }

  hint(s: FlightState): PriseHint {
    const n = this.nearest(s);
    const h = this.held[this.held.length - 1];
    return { near: n ? (n.name ?? ITEMS[n.kind].name) : null, held: h ? (h.name ?? ITEMS[h.kind].name) : null, count: this.held.length, capacity: this.capacity };
  }
}

// ---------------------------------------------------------------------------------------------
// Modèles (origine au sol, taille réelle)

type Track = <T extends { dispose(): void }>(x: T) => T;

export function makeItem(kind: ItemKind, track: Track): THREE.Object3D {
  const g = new THREE.Group();
  const mat = (color: string) => track(new THREE.MeshLambertMaterial({ color, flatShading: true }));
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rz = 0, ry = 0) => {
    const o = new THREE.Mesh(track(geo), m);
    o.position.set(x, y, z);
    o.rotation.set(0, ry, rz);
    g.add(o);
    return o;
  };
  if (kind === 'brindille') {
    const bois = mat('#7a5a36');
    put(new THREE.CylinderGeometry(0.004, 0.006, 0.16, 5), bois, 0, 0.008, 0, Math.PI / 2);
    put(new THREE.CylinderGeometry(0.002, 0.004, 0.06, 4), bois, 0.03, 0.02, 0.012, 0.9, 0.5);
    put(new THREE.SphereGeometry(0.012, 5, 4), mat('#7fae4a'), 0.055, 0.04, 0.02).scale.set(1.4, 0.35, 0.8);
  } else if (kind === 'noix') {
    const coque = put(new THREE.SphereGeometry(0.02, 8, 6), mat('#a8763e'), 0, 0.02, 0);
    coque.scale.set(1, 0.9, 1.15);
    put(new THREE.TorusGeometry(0.02, 0.002, 4, 14), mat('#7c5228'), 0, 0.02, 0);
  } else if (kind === 'os') {
    const os = mat('#ece3cf');
    put(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 7), os, 0, 0.035, 0, Math.PI / 2).name = 'fut';
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(new THREE.SphereGeometry(0.03, 7, 5), os, sx * 0.165, 0.035, sz * 0.02);
  } else if (kind === 'dechet') {
    put(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 12), mat('#d2453a'), 0, 0.034, 0, Math.PI / 2);
    for (const sx of [-1, 1]) put(new THREE.CylinderGeometry(0.029, 0.031, 0.006, 12), mat('#c9ced3'), sx * 0.062, 0.034, 0, Math.PI / 2);
  }
  // Repère doux au sol, pour voir l'objet en volant : anneau clair, sans ombre ni accroche pour l'araignée.
  const halo = new THREE.Mesh(
    track(new THREE.RingGeometry(0.16, 0.2, 28).rotateX(-Math.PI / 2)),
    track(new THREE.MeshBasicMaterial({ color: '#ffd98a', transparent: true, opacity: 0.6, depthWrite: false, fog: false })),
  );
  halo.position.y = 0.03;
  halo.name = 'halo';
  halo.userData.noWeb = true;
  g.add(halo);
  g.userData.noWeb = true;
  return g;
}

/** Objets à ramasser hors mission, selon la carte. Pur. */
export function freeItems(decorId: string): { kind: ItemKind; n: number }[] {
  switch (decorId) {
    case 'montagne':
      return [{ kind: 'os', n: 3 }, { kind: 'brindille', n: 3 }];
    case 'mer':
    case 'canyon':
      return [{ kind: 'brindille', n: 4 }];
    default:
      return [{ kind: 'brindille', n: 4 }, { kind: 'noix', n: 4 }];
  }
}
