// Physique de vol « arcade », en fonctions pures (sans Three.js) pour être testée.
// Repère : y vers le haut, l'oiseau regarde vers -z quand yaw = 0 (convention Three.js).
import type { Controls } from '../lib/controls';
import type { Collision, Vec3 } from './colliders';

export interface FlightState {
  x: number;
  y: number;
  z: number;
  /** Cap (rad), 0 = vers -z, positif = vers la gauche (sens trigonométrique vu du dessus). */
  yaw: number;
  /** Assiette (rad), positif = nez vers le haut. */
  pitch: number;
  /** Roulis visuel (rad), suit le virage. */
  roll: number;
  speed: number;
  /** Phase du battement d'ailes (0..2π), pour l'animation. */
  flapPhase: number;
  /** Vrai si l'oiseau touche le sol (il glisse au ras du sol, sans danger). */
  grounded: boolean;
}

export interface FlightParams {
  cruise: number;
  agility: number;
  /** Rayon du monde : au-delà, l'oiseau est doucement ramené vers le centre. */
  worldRadius: number;
  /** Centre du monde (0, 0 par défaut). */
  centerX?: number;
  centerZ?: number;
  ceiling: number;
  /** Rayon de collision de l'oiseau (m) : garde au sol et contact avec les murs. */
  radius?: number;
  /** Collisions avec les murs, meubles, toits… (facultatif). */
  collide?: (p: Vec3, radius: number) => Collision;
}

export const MAX_PITCH = 0.9; // ~50°
const PITCH_RATE = 1.6;
const ROLL_MAX = 0.75;

export function initialState(groundY = 0): FlightState {
  return { x: 0, y: groundY + 12, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, flapPhase: 0, grounded: false };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Virage supplémentaire qui ramène l'oiseau vers le centre quand il dépasse le bord du monde. */
export function boundaryTurn(s: Pick<FlightState, 'x' | 'z' | 'yaw'>, radius: number, cx = 0, cz = 0): number {
  const dx = s.x - cx;
  const dz = s.z - cz;
  const d = Math.hypot(dx, dz);
  if (d < radius * 0.85) return 0;
  // Cap qui pointe vers le centre (même convention que yaw : direction = (-sin, -cos)).
  const home = Math.atan2(dx, dz);
  const diff = wrapAngle(home - s.yaw);
  const strength = Math.min(1, (d - radius * 0.85) / (radius * 0.15));
  return Math.sign(diff) * strength;
}

/**
 * Avance la simulation de `dt` secondes. `groundAt(x, z)` donne la hauteur du sol.
 * Ne modifie pas `s` : renvoie un nouvel état.
 */
export function step(
  s: FlightState,
  c: Controls,
  dt: number,
  p: FlightParams,
  groundAt: (x: number, z: number) => number = () => 0,
): FlightState {
  dt = Math.min(Math.max(dt, 0), 0.05); // évite les sauts si l'onglet a été mis en pause

  // Virage : manette + retour automatique vers le centre du monde.
  // boundaryTurn > 0 = le centre est à gauche (yaw doit augmenter), soit un virage négatif.
  const turnInput = Math.max(-1, Math.min(1, c.turn));
  const pull = boundaryTurn(s, p.worldRadius, p.centerX, p.centerZ);
  const effectiveTurn = Math.max(-1, Math.min(1, -pull + turnInput * (1 - Math.abs(pull))));
  // turn > 0 (droite) fait diminuer yaw (sens horaire vu du dessus).
  const yaw = wrapAngle(s.yaw - effectiveTurn * p.agility * dt);
  const roll = lerp(s.roll, -effectiveTurn * ROLL_MAX, dt * 4);

  // Tangage : on vise une assiette, avec retour doux à l'horizontale quand on lâche.
  const targetPitch = c.climb * MAX_PITCH;
  const pitch = lerp(s.pitch, targetPitch, dt * PITCH_RATE * 2);

  // Les forces suivent la vitesse de croisière : une mésange (4,5 m/s) n'accélère pas comme un gypaète.
  const k = p.cruise / 12;
  const radius = p.radius ?? 0.6;

  // Vitesse : piquer accélère, monter ralentit, battre des ailes relance vers la croisière.
  let speed = s.speed;
  speed += -Math.sin(pitch) * 9.8 * k * dt; // gravité le long de la trajectoire
  if (c.flap) speed += p.cruise * 0.9 * dt;
  speed = lerp(speed, p.cruise, dt * 0.35); // l'oiseau tend vers sa vitesse de croisière
  speed = Math.max(p.cruise * 0.35, Math.min(p.cruise * 2.2, speed));

  // Déplacement.
  const horiz = Math.cos(pitch) * speed;
  let x = s.x - Math.sin(yaw) * horiz * dt;
  let z = s.z - Math.cos(yaw) * horiz * dt;
  let y = s.y + Math.sin(pitch) * speed * dt;
  if (c.flap) y += 2.2 * k * dt; // battre des ailes fait un peu monter
  // Planer sans battre fait descendre lentement.
  if (!c.flap) y -= 0.6 * k * dt;

  // Murs, meubles, toits : l'oiseau glisse le long des obstacles.
  let grounded = false;
  if (p.collide) {
    const r = p.collide({ x, y, z }, radius);
    if (r.hit) {
      x = r.pos.x;
      y = r.pos.y;
      z = r.pos.z;
      if (r.onTop) grounded = true;
    }
  }

  // Sol et plafond.
  const g = groundAt(x, z) + radius;
  if (y <= g) {
    y = g;
    grounded = true;
  }
  if (y > p.ceiling) y = p.ceiling;
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    x = 0;
    z = 0;
  }

  const flapSpeed = c.flap ? 14 : grounded ? 0 : 2.5;
  const flapPhase = (s.flapPhase + flapSpeed * dt) % (Math.PI * 2);

  return { x, y, z, yaw, pitch, roll, speed, flapPhase, grounded };
}
