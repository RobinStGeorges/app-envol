// Nage et plongée (fonctions pures, testées). Surface de l'eau à y = 0 (`SwimWorld.level`).
//   - poisson (shubunkin) : ne vit que sous l'eau. Cap et assiette comme en vol, mais sans gravité : il flotte,
//     nage doucement tout seul, accélère par coups de queue (touche ailes), freine et fait du sur place
//     (touche freiner). Il ne sort pas de l'eau (petit bond à la surface au plus) et ne s'échoue pas.
//   - plongeur (cincle) : vole comme un oiseau ; en touchant l'eau nez vers le bas, il plonge (mode « swim »).
//     Sous l'eau il « vole » avec ses ailes, mais il flotte : sans battre des ailes, il remonte. En crevant
//     la surface en montée, il reprend son vol.
import type { Controls } from '../lib/controls';
import type { FlightParams, FlightState } from './flight';

export interface SwimWorld {
  /** Hauteur de la surface. */
  level: number;
  /** Y a-t-il de l'eau ici ? */
  wet: (x: number, z: number) => boolean;
  /** Fond (relief brut, sous l'eau). */
  seabed: (x: number, z: number) => number;
  /** Obstacles sous l'eau (blocs des récifs) : position corrigée, ou null si rien ne touche. */
  push?: (x: number, y: number, z: number, r: number) => [number, number, number] | null;
}

export const SWIM = {
  /** Vitesse max en coups de queue / battements (× croisière). */
  sprint: 2.5,
  /** Freinage, accélération (1/s). */
  brake: 3,
  accel: 2.2,
  /** Assiette max (rad) et vitesse de rotation de l'assiette. */
  maxPitch: 1.35,
  pitchRate: 2.4,
  /** Poussée vers le haut du plongeur qui ne bat pas des ailes (m/s²). */
  buoyancy: 1.6,
  /** Le plongeur plonge s'il touche l'eau le nez à au moins … rad vers le bas. */
  diveAngle: -0.12,
  /** Bond du poisson : vitesse verticale minimale à la surface (m/s), et coup de rein en sortant (×). */
  leapMin: 0.55,
  leapBoost: 1.3,
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Est-on sous l'eau à cette position ? (pure) */
export const underwater = (w: SwimWorld, x: number, y: number, z: number) => y < w.level && w.wet(x, z);

/** Le plongeur doit-il passer sous l'eau ? (en vol, au contact de la surface, nez vers le bas) */
export function shouldDive(s: FlightState, w: SwimWorld, radius: number): boolean {
  return s.mode === 'fly' && w.wet(s.x, s.z) && s.y - radius <= w.level + 0.05 && s.pitch < SWIM.diveAngle;
}

/** Un pas de nage. `kind` : poisson ou plongeur. */
export function stepSwim(s: FlightState, c: Controls, dt: number, p: FlightParams, w: SwimWorld, kind: 'poisson' | 'plongeur'): FlightState {
  const R = p.radius ?? 0.05;
  const cruise = p.cruise;
  const max = cruise * SWIM.sprint * ((p.maxFactor ?? 2.2) / 2.2);
  // Airmode (poisson) : comme les oiseaux, l'assiette tourne tant qu'on appuie et reste où on la laisse,
  // jusqu'au tour complet ; sur le dos, le virage est inversé pour que « droite » reste la droite de l'écran.
  const air = kind === 'poisson' && !!p.airmode;
  const inverted = air && Math.cos(s.pitch) < 0;
  // Cap et assiette : le stick fait tourner et monter / descendre (vitesse d'assiette proportionnelle).
  let yaw = s.yaw - (c.turn || 0) * (inverted ? -1 : 1) * p.agility * dt;
  let pitch: number;
  if (air) {
    pitch = s.pitch + (c.climb || 0) * SWIM.pitchRate * 1.2 * dt;
    if (pitch > Math.PI) pitch -= Math.PI * 2;
    if (pitch < -Math.PI) pitch += Math.PI * 2;
  } else {
    const wantPitch = (c.climb || 0) * SWIM.maxPitch;
    pitch = clamp(s.pitch > Math.PI ? s.pitch - Math.PI * 2 : s.pitch, -SWIM.maxPitch, SWIM.maxPitch);
    pitch += clamp(wantPitch - pitch, -SWIM.pitchRate * dt, SWIM.pitchRate * dt);
  }
  // Vitesse : coups de queue / battements → sprint ; freiner → arrêt (sur place) ; sinon nage tranquille.
  let speed = s.speed;
  const target = c.flap ? max : c.hover ? 0 : kind === 'poisson' ? cruise : cruise * 0.6;
  const rate = c.flap ? SWIM.accel : c.hover ? SWIM.brake : 1;
  speed += (target - speed) * Math.min(1, rate * dt);
  const cp = Math.cos(pitch);
  let x = s.x - Math.sin(yaw) * cp * speed * dt;
  let z = s.z - Math.cos(yaw) * cp * speed * dt;
  let y = s.y + Math.sin(pitch) * speed * dt;
  let vy = 0;
  // Le plongeur flotte : sans battre des ailes, il remonte doucement.
  if (kind === 'plongeur' && !c.flap) {
    vy = Math.min((s.vy ?? 0) + SWIM.buoyancy * dt, 1.4);
    y += vy * dt;
  }
  // Pas d'échouage : on ne rentre pas dans un endroit sans eau (le poisson longe la plage).
  if (!w.wet(x, z)) {
    x = s.x;
    z = s.z;
    if (kind === 'poisson') yaw += Math.PI * 0.9 * dt; // il se détourne
  }
  // Blocs des récifs : on glisse le long (et on ne traverse pas les murs des crevasses).
  const pushed = w.push?.(x, y, z, R);
  if (pushed && w.wet(pushed[0], pushed[2])) [x, y, z] = pushed;
  // Fond : on reste au-dessus.
  const bed = w.seabed(x, z) + R;
  if (y < bed) {
    y = bed;
    if (pitch < 0 && !air) pitch *= 0.8;
  }
  let mode: FlightState['mode'] = 'swim';
  let outSpeed = speed;
  let outVy = vy;
  const top = w.level - R * 0.6;
  if (y > top) {
    if (kind === 'plongeur' && (pitch > 0.15 || vy > 0.6)) {
      // Il crève la surface et reprend son vol.
      mode = 'fly';
      y = w.level + R * 1.2;
      outSpeed = Math.max(speed, cruise * 0.8);
      pitch = Math.max(pitch, 0.3);
      outVy = 0;
    } else {
      // Le poisson qui fonce vers la surface fait un petit bond, d'autant plus haut qu'il va vite vers le haut.
      const up = Math.sin(pitch) * speed;
      if (kind === 'poisson' && up > SWIM.leapMin) {
        const hs = Math.cos(pitch) * speed;
        const vUp = up * SWIM.leapBoost;
        return {
          ...s,
          x,
          y: w.level + 0.01,
          z,
          yaw,
          pitch: Math.atan2(vUp, hs),
          roll: 0,
          speed: hs, // en l'air : vitesse horizontale (gardée jusqu'au retour dans l'eau)
          vy: vUp,
          mode: 'swim',
          grounded: false,
          flapPhase: s.flapPhase,
          landHeld: !!c.land,
        };
      }
      // Sinon, il reste juste sous la surface (il la frôle, le dos à l'air).
      y = top;
      if (pitch > 0 && !air) pitch *= 0.85;
    }
  }
  // Ondulation : fréquence liée à la vitesse (relative à la taille).
  const len = Math.max(0.05, (p.radius ?? 0.05) * 3);
  const beat = (kind === 'poisson' ? 4 : 9) + (speed / len) * (kind === 'poisson' ? 0.9 : 0.4) + (c.flap ? 6 : 0);
  return {
    ...s,
    x,
    y,
    z,
    yaw,
    pitch,
    roll: -(c.turn || 0) * 0.35,
    speed: outSpeed,
    vy: outVy,
    mode,
    grounded: false,
    flapPhase: (s.flapPhase + beat * dt) % (Math.PI * 2),
    landHeld: !!c.land,
  };
}

/**
 * Le poisson hors de l'eau (départ, bond) : parabole, le nez suit la trajectoire ; il replonge nez en bas
 * avec sa vitesse. Pendant le bond, `speed` est la vitesse horizontale.
 */
export function stepFishAir(s: FlightState, dt: number, w: SwimWorld): FlightState {
  const hs = s.speed;
  const vy = (s.vy ?? 0) - 9.81 * dt;
  let x = s.x - Math.sin(s.yaw) * hs * dt;
  let z = s.z - Math.cos(s.yaw) * hs * dt;
  if (!w.wet(x, z)) {
    x = s.x; // pas de bond sur la plage
    z = s.z;
  }
  const y = s.y + vy * dt;
  if (y < w.level) {
    // Retour dans l'eau : il garde son élan, nez vers le bas.
    return { ...s, x, z, y: w.level - 0.05, vy: 0, speed: Math.hypot(hs, vy), pitch: Math.atan2(vy, hs), mode: 'swim' };
  }
  return { ...s, x, z, y, vy, pitch: Math.atan2(vy, hs), mode: 'swim' };
}
