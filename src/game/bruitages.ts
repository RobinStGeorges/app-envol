// Bruitages de l'animal joué, décidés image par image (fonction pure, testée) :
//   - oiseau qui bat des ailes (accélère, freine, décolle, se pose) : un « whoosh » à chaque abaissée ;
//   - colibri : ses ailes battent trop vite pour des coups séparés, c'est un bourdonnement continu ;
//   - animal terrestre (chat) : un pas à chaque appui de patte, une réception après un saut.
// Les sons eux-mêmes sont synthétisés dans ambiance.ts (`sfx`, `setHum`).
import type { FlightState } from './flight';
import type { Sfx } from './ambiance';

const TAU = Math.PI * 2;

/** Écart de phase signé, ramené dans ]-π, π]. */
const delta = (a: number, b: number) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
};

/** La phase est-elle passée par `t` entre `a` et `b` (dans un sens ou dans l'autre) ? */
export function crossed(a: number, b: number, t: number): boolean {
  const d = delta(a, b);
  if (d === 0) return false;
  const x = delta(a, t);
  return d > 0 ? x > 0 && x <= d : x < 0 && x >= d;
}

export interface SfxContext {
  walker: boolean;
  /** Appuis par cycle de foulée : 4 (chat), 2 (humain). */
  feet?: 2 | 4;
  /** Envergure (oiseau) ou longueur du corps (animal), en mètres. */
  size: number;
  /** L'oiseau bat des ailes en ce moment (touche ailes, freinage). */
  flapping: boolean;
  /** Battements trop rapides pour être distingués (colibri). */
  hum: boolean;
  /** Sol dur sous l'animal (parquet, table, carrelage) plutôt que de l'herbe. */
  hard: boolean;
  /** Vitesse de course de l'animal (m/s), pour doser le bruit des pas. */
  runSpeed: number;
}

/** Bruitages entre deux images. Renvoie le niveau du bourdonnement (colibri) et les sons ponctuels. */
export function sfxStep(prev: FlightState, next: FlightState, c: SfxContext): { hum: number; events: Sfx[] } {
  const events: Sfx[] = [];
  if (c.walker) {
    if (!prev.grounded && next.grounded && prev.vy < -1.2) {
      events.push({ kind: 'reception', size: c.size, strength: Math.min(1, -prev.vy / 5), hard: c.hard });
    } else if (next.grounded && prev.grounded && Math.abs(next.speed) > 0.12) {
      // Quatre appuis par cycle de foulée (deux pour un humain : pied gauche, pied droit).
      for (const q of c.feet === 2 ? [0.25, 0.75] : [0, 0.25, 0.5, 0.75]) {
        if (crossed(prev.flapPhase, next.flapPhase, q * TAU)) {
          events.push({ kind: 'patte', size: c.size, strength: Math.min(1, 0.25 + (Math.abs(next.speed) / c.runSpeed) * 0.75), hard: c.hard });
          break;
        }
      }
    }
    return { hum: 0, events };
  }
  const airborne = !next.grounded && next.mode !== 'perched';
  if (c.hum) {
    // Colibri : bourdonnement plein en battant ou en vol stationnaire, léger en plané.
    const beating = c.flapping || next.mode === 'hover' || next.mode === 'landing';
    return { hum: airborne ? (beating ? 1 : 0.25) : 0, events };
  }
  const beating = (c.flapping && next.mode === 'fly') || next.mode === 'landing' || (prev.mode === 'perched' && next.mode !== 'perched');
  // Abaissée de l'aile : la phase passe par π/2 (aile en haut).
  if (beating && crossed(prev.flapPhase, next.flapPhase, Math.PI / 2)) {
    events.push({ kind: 'aile', size: c.size, strength: next.mode === 'landing' ? 0.5 : c.flapping ? 0.9 : 0.6 });
  }
  return { hum: 0, events };
}
