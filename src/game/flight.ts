// Physique de vol « arcade », en fonctions pures (sans Three.js) pour être testée.
// Repère : y vers le haut, l'oiseau regarde vers -z quand yaw = 0 (convention Three.js).
//
// Quatre modes :
//   fly      vol normal
//   hover    sur place (colibri, touche Maj maintenue) : on tourne sur soi, on monte ou descend à la verticale
//   landing  « se poser » (touche Ctrl) : l'oiseau ralentit et descend jusqu'à la surface en dessous
//   perched  posé : il avance (ou recule) en sautillant, tourne sur place ; battre des ailes ou Ctrl = s'envoler
//   walk     animal terrestre (chat) : marche, court (Maj), saute (Espace), monte les marches basses
import { stepSpider } from './araignee';
import { shouldDive, stepFishAir, stepSwim, type SwimWorld } from './nage';
import type { Controls } from '../lib/controls';
import type { Collision, Vec3 } from './colliders';

export type FlightMode = 'fly' | 'hover' | 'landing' | 'perched' | 'walk' | 'swim';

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
  /** Vitesse le long du cap (m/s) ; négative en sautillant à reculons. */
  speed: number;
  /** Phase du battement d'ailes (0..2π), pour l'animation. */
  flapPhase: number;
  /** Vrai si l'oiseau touche une surface (sol, table, toit…). */
  grounded: boolean;
  mode: FlightMode;
  /** Vitesse verticale (m/s), utilisée posé (sauts, chutes). */
  vy: number;
  /** État de la touche « se poser » à l'image précédente (pour ne réagir qu'à l'appui). */
  landHeld: boolean;
  /** Animal terrestre : touche « sauter » tenue à l'image précédente. */
  jumpHeld?: boolean;
  /** Animal terrestre : temps écoulé depuis le dernier contact avec le sol (s). */
  airTime?: number;
  /** Animal terrestre : appui sur « sauter » mémorisé un court instant (s restantes). */
  jumpBuffer?: number;
  /** Marcheur : sauts faits depuis le dernier contact avec le sol (2 = le double saut est utilisé). */
  jumps?: number;
  /** Marcheur : durée d'appui sur « sauter » (s), pour le saut chargé ; -1 = saut chargé parti, relâcher d'abord. */
  charge?: number;
  /** Marcheur : dernier saut (animation, traînée) et temps écoulé depuis (s) ; effacé à l'atterrissage. */
  jumpKind?: 'simple' | 'double' | 'super';
  jumpT?: number;
  /** Araignée : normale de la surface (son « haut »), avant tangent, vitesse en l'air, fil (point d'accroche, longueur). */
  sn?: [number, number, number];
  sf?: [number, number, number];
  sv?: [number, number, number];
  anchor?: [number, number, number] | null;
  rope?: number;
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
  /** L'oiseau sait-il faire du sur place ? (colibri) */
  canHover?: boolean;
  /** Envergure (m) : règle la taille des sauts une fois posé. */
  wingspan?: number;
  /** Vitesse de battement relative (colibri : très rapide). */
  flapRate?: number;
  /** Courants ascendants : vitesse verticale de l'air (m/s) au point donné (thermiques). */
  lift?: (x: number, y: number, z: number) => number;
  /** Pilotage « airmode » : l'assiette tourne tant qu'on appuie, sans looping automatique ni retour à plat. */
  airmode?: boolean;
  /** Vitesse maximale (en plongée, en battant des ailes) en multiple de la croisière (2,2 par défaut). */
  maxFactor?: number;
  /** Animal terrestre (chat) : marche au sol ; `cruise` = vitesse de marche. */
  walker?: boolean;
  /** Nage (nage.ts) : poisson (toujours sous l'eau) ou plongeur (vole et plonge). */
  swim?: { kind: 'poisson' | 'plongeur'; world: SwimWorld };
  /** Araignée : grimpe partout et tire des fils (araignee.ts). */
  spider?: import('./araignee').SpiderParams;
  /** Allure propre à l'animal qui marche (humains : saut plus bas, foulée plus longue) ; sinon celle du chat. */
  walkTune?: Partial<typeof WALK>;
  /** Zones interdites au marcheur (eau). */
  wet?: (x: number, z: number) => boolean;
}

/**
 * Chat : vitesse de course (× la marche), hauteur de saut (m), hauteur de marche franchie sans sauter (m).
 * Humains (walkTune) : `doubleJump` = hauteur du second saut en l'air (m), `superJump` = hauteur du saut chargé (m),
 * `charge` = durée d'appui pour le charger (s). 0 = pas de double saut ni de saut chargé (le chat).
 */
export const WALK = { run: 4.2, back: 0.45, jump: 1.0, runJump: 1.2, stepUp: 0.22, strideWalk: 0.34, strideRun: 0.8, doubleJump: 0, superJump: 0, charge: 3 };

/** Saut chargé : au-delà de cette durée d'appui, le personnage s'accroupit et ne marche plus (il vise). */
export const CHARGE_PLANT = 0.4;

/** Progression du saut chargé (0..1) pour la jauge et l'animation ; 0 si l'animal n'en a pas. */
export function chargeLevel(s: Pick<FlightState, 'charge'>, p: Pick<FlightParams, 'walkTune'>): number {
  const W = p.walkTune ? { ...WALK, ...p.walkTune } : WALK;
  if (!W.superJump || !s.charge || s.charge <= 0) return 0;
  return Math.min(1, s.charge / W.charge);
}

export const MAX_PITCH = 0.9; // ~50°
const PITCH_RATE = 1.6;
const ROLL_MAX = 0.75;
const G = 9.8;
/** Assiette du corps en vol sur place (le colibri se tient presque droit). */
export const HOVER_PITCH = 0.55;

export function initialState(groundY = 0): FlightState {
  return {
    x: 0,
    y: groundY + 12,
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    speed: 0,
    flapPhase: 0,
    grounded: false,
    mode: 'fly',
    vy: 0,
    landHeld: false,
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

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

/** Taille des sauts une fois posé, selon l'envergure (pure, testée). */
export function hopFor(wingspan: number) {
  const height = Math.max(0.025, wingspan * 0.22);
  const distance = Math.max(0.05, wingspan * 0.6);
  const duration = 2 * Math.sqrt((2 * height) / G);
  return { height, distance, duration, vy: Math.sqrt(2 * G * height), speed: distance / duration };
}

/** Collisions, sol et plafond : renvoie la position corrigée et si l'oiseau repose sur quelque chose. */
function settle(x: number, y: number, z: number, p: FlightParams, groundAt: (x: number, z: number) => number) {
  const radius = p.radius ?? 0.6;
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
  const g = groundAt(x, z) + radius;
  if (y <= g) {
    y = g;
    grounded = true;
  }
  if (y > p.ceiling) y = p.ceiling;
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y)) {
    x = 0;
    z = 0;
    y = groundAt(0, 0) + 5;
  }
  return { x, y, z, grounded };
}

/** Changements de mode déclenchés par les commandes. */
function nextMode(s: FlightState, c: Controls, p: FlightParams): { mode: FlightMode; takeoff: boolean } {
  const landPressed = !!c.land && !s.landHeld;
  if (landPressed) {
    if (s.mode === 'fly' || s.mode === 'hover') return { mode: 'landing', takeoff: false };
    return { mode: 'fly', takeoff: true }; // posé ou en train de se poser : on repart
  }
  if (s.mode === 'perched' && c.flap) return { mode: 'fly', takeoff: true };
  if (s.mode === 'landing' && c.flap) return { mode: 'fly', takeoff: false }; // on annule l'atterrissage
  if (s.mode === 'fly' && c.hover && p.canHover) return { mode: 'hover', takeoff: false };
  if (s.mode === 'hover' && !c.hover) return { mode: 'fly', takeoff: false };
  return { mode: s.mode, takeoff: false };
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
  if (p.spider) return stepSpider(s, c, dt, p, p.spider);
  if (p.swim) {
    const w = p.swim.world;
    const R = p.radius ?? 0.05;
    if (p.swim.kind === 'poisson') return s.y > w.level ? stepFishAir(s, dt, w) : stepSwim(s, c, dt, p, w, 'poisson');
    if (s.mode === 'swim') return stepSwim(s, c, dt, p, w, 'plongeur');
    if (shouldDive(s, w, R)) return stepSwim({ ...s, mode: 'swim', y: w.level - R, vy: 0 }, c, dt, p, w, 'plongeur');
  }
  if (p.walker) {
    // Chute ou saut très rapides (saut chargé : ~24 m/s) : pas plus de la moitié du rayon par pas de calcul,
    // sinon on traverserait un toit ou une table.
    const R = p.radius ?? 0.6;
    const n = Math.min(8, Math.ceil((Math.abs(s.vy ?? 0) * dt) / (R * 0.5)));
    if (n <= 1) return stepWalk(s, c, dt, p, groundAt);
    let st = s;
    for (let i = 0; i < n; i++) st = stepWalk(st, c, dt / n, p, groundAt);
    return st;
  }
  const { mode, takeoff } = nextMode(s, c, p);
  let st: FlightState = { ...s, mode, landHeld: !!c.land };
  // Sortie de vol en plein looping (se poser, sur place) : assiette ramenée entre -π et π.
  if (mode !== 'fly' && Math.abs(st.pitch) > Math.PI) st.pitch = wrapAngle(st.pitch);
  if (takeoff) {
    // Envol : petit bond vers le haut, nez levé, vitesse reprise progressivement.
    st = { ...st, speed: p.cruise * 0.7, pitch: 0.35, y: st.y + (p.radius ?? 0.6) * 0.6, vy: 0, grounded: false };
  }
  if (mode === 'fly' && s.mode === 'hover') st.speed = Math.max(st.speed, p.cruise * 0.35);
  switch (mode) {
    case 'hover':
      return stepHover(st, c, dt, p, groundAt);
    case 'landing':
      return stepLanding(st, c, dt, p, groundAt);
    case 'perched':
      return stepPerched(st, c, dt, p, groundAt);
    default:
      return stepFly(st, c, dt, p, groundAt);
  }
}

function stepFly(s: FlightState, c: Controls, dt: number, p: FlightParams, groundAt: (x: number, z: number) => number): FlightState {
  // Virage : manette + retour automatique vers le centre du monde.
  // boundaryTurn > 0 = le centre est à gauche (yaw doit augmenter), soit un virage négatif.
  const turnInput = clamp1(c.turn);
  const pull = boundaryTurn(s, p.worldRadius, p.centerX, p.centerZ);
  // Airmode, oiseau sur le dos (nez au-delà de la verticale) : il avance à l'envers de son cap, on inverse donc
  // le virage pour que « droite » reste la droite de l'écran (et que le retour vers le centre marche encore).
  const inverted = !!p.airmode && Math.cos(s.pitch) < 0;
  const effectiveTurn = clamp1(-pull + turnInput * (1 - Math.abs(pull))) * (inverted ? -1 : 1);
  // Plus l'oiseau est lent, plus il vire serré (jusqu'à ×2,6) : indispensable pour passer une porte depuis un couloir.
  const slow = Math.min(1, Math.max(0, (p.cruise - s.speed) / (p.cruise * 0.65)));
  const turnRate = p.agility * (1 + 1.6 * slow);
  // turn > 0 (droite) fait diminuer yaw (sens horaire vu du dessus).
  const yaw = wrapAngle(s.yaw - effectiveTurn * turnRate * dt);
  const roll = lerp(s.roll, -effectiveTurn * ROLL_MAX, dt * 4);

  // Tangage : on vise une assiette, avec retour doux à l'horizontale quand on lâche.
  // Looping : en gardant « monter » enfoncé, le nez continue de tourner au-delà de la verticale,
  // l'oiseau passe sur le dos puis redescend. Lâché après la verticale, il finit le looping (jamais à l'envers).
  const looping = s.pitch > MAX_PITCH + 0.02;
  const loopRate = 1.4 + 0.35 * p.agility; // rad/s : ~2,6 s le tour pour une mésange
  let pitch: number;
  if (p.airmode) {
    // Airmode : l'assiette tourne à vitesse proportionnelle à l'appui, dans les deux sens, et reste où on la laisse.
    pitch = wrapAngle((s.pitch > Math.PI ? s.pitch - Math.PI * 2 : s.pitch) + clamp1(c.climb) * loopRate * 1.15 * dt);
  } else {
    if ((c.climb > 0.9 && (looping || s.pitch >= MAX_PITCH * 0.93)) || (looping && s.pitch >= Math.PI / 2)) pitch = s.pitch + loopRate * dt;
    else {
      // Sortie de l'airmode en position quelconque : on revient vers [-π, π] avant le retour doux à plat.
      const from = s.pitch > Math.PI ? s.pitch - Math.PI * 2 : s.pitch;
      pitch = Math.abs(from) > Math.PI / 2 ? from + (Math.sign(from) * loopRate) * dt : lerp(from, c.climb * MAX_PITCH, dt * PITCH_RATE * 2);
    }
    if (pitch >= Math.PI * 2) pitch -= Math.PI * 2; // tour complet : de nouveau à l'horizontale
    if (pitch <= -Math.PI * 2) pitch += Math.PI * 2; // idem, tour complet par l'avant (sortie d'airmode)
  }

  // Les forces suivent la vitesse de croisière : une mésange (4,5 m/s) n'accélère pas comme un gypaète.
  const k = p.cruise / 12;

  // Vitesse : piquer accélère, monter ralentit, battre des ailes relance vers la croisière.
  // Freiner (touche Maj pour les oiseaux qui ne font pas de sur place) : l'oiseau ralentit fortement.
  const braking = !!c.hover && !p.canHover;
  let speed = s.speed;
  speed += -Math.sin(pitch) * G * k * dt; // gravité le long de la trajectoire
  if (c.flap) speed += p.cruise * 0.9 * dt;
  speed = braking ? lerp(speed, p.cruise * 0.2, dt * 3) : lerp(speed, p.cruise, dt * 0.35); // tend vers la croisière
  speed = Math.max(p.cruise * (braking ? 0.2 : 0.35), Math.min(p.cruise * (p.maxFactor ?? 2.2), speed));

  const horiz = Math.cos(pitch) * speed;
  let y = s.y + Math.sin(pitch) * speed * dt;
  if (c.flap) y += 2.2 * k * dt; // battre des ailes fait un peu monter
  else if (!braking) y -= 0.6 * k * dt; // planer sans battre fait descendre lentement (en freinant, l'oiseau bat des ailes pour se maintenir)
  if (p.lift) y += p.lift(s.x, s.y, s.z) * dt; // thermique : l'air monte et emporte l'oiseau
  const r = settle(s.x - Math.sin(yaw) * horiz * dt, y, s.z - Math.cos(yaw) * horiz * dt, p, groundAt);

  const flapSpeed = (c.flap || braking ? 14 : r.grounded ? 0 : 2.5) * (p.flapRate ?? 1);
  const flapPhase = (s.flapPhase + flapSpeed * dt) % (Math.PI * 2);
  return { ...s, ...r, yaw, pitch, roll, speed, flapPhase, vy: 0 };
}

function stepHover(s: FlightState, c: Controls, dt: number, p: FlightParams, groundAt: (x: number, z: number) => number): FlightState {
  // Sur place : l'élan se perd en une fraction de seconde, on pivote sur soi, on monte ou descend à la verticale.
  const speed = lerp(s.speed, 0, dt * 4);
  const yaw = wrapAngle(s.yaw - clamp1(c.turn) * p.agility * 0.9 * dt);
  const roll = lerp(s.roll, 0, dt * 6);
  const pitch = lerp(s.pitch, HOVER_PITCH, dt * 5);
  const vertical = clamp1(c.climb) * Math.max(0.6, p.cruise * 0.3);
  const r = settle(s.x - Math.sin(yaw) * speed * dt, s.y + vertical * dt, s.z - Math.cos(yaw) * speed * dt, p, groundAt);
  const flapPhase = (s.flapPhase + 22 * (p.flapRate ?? 1) * dt) % (Math.PI * 2);
  return { ...s, ...r, yaw, pitch, roll, speed, flapPhase, vy: 0 };
}

function stepLanding(s: FlightState, c: Controls, dt: number, p: FlightParams, groundAt: (x: number, z: number) => number): FlightState {
  // Se poser : on freine, on se redresse un peu (arrondi) et on descend jusqu'à toucher une surface.
  const speed = lerp(s.speed, 0, dt * 1.8);
  const yaw = wrapAngle(s.yaw - clamp1(c.turn) * p.agility * 0.6 * dt);
  const roll = lerp(s.roll, 0, dt * 5);
  const pitch = lerp(s.pitch, 0.18, dt * 4);
  const descent = Math.max(1, p.cruise * 0.35);
  const r = settle(s.x - Math.sin(yaw) * speed * dt, s.y - descent * dt, s.z - Math.cos(yaw) * speed * dt, p, groundAt);
  const flapPhase = (s.flapPhase + 8 * (p.flapRate ?? 1) * dt) % (Math.PI * 2);
  if (r.grounded) return { ...s, ...r, yaw, roll: 0, pitch: 0, speed: 0, vy: 0, flapPhase: 0, mode: 'perched' };
  return { ...s, ...r, yaw, pitch, roll, speed, flapPhase, vy: -descent };
}

function stepPerched(s: FlightState, c: Controls, dt: number, p: FlightParams, groundAt: (x: number, z: number) => number): FlightState {
  const hop = hopFor(p.wingspan ?? 0.3);
  const yaw = wrapAngle(s.yaw - clamp1(c.turn) * p.agility * 0.7 * dt);
  let { speed, vy } = s;
  // Un nouveau saut seulement quand on touche le sol : avancer (haut) ou reculer (bas, plus court).
  if (s.grounded && vy <= 0 && Math.abs(c.climb) > 0.3) {
    vy = hop.vy;
    speed = c.climb > 0 ? hop.speed : -hop.speed * 0.6;
  }
  // La gravité s'applique toujours : elle garde l'oiseau au contact (et le fait tomber d'une table).
  vy -= G * dt;
  const dx = -Math.sin(yaw) * speed * dt;
  const dz = -Math.cos(yaw) * speed * dt;
  let r = settle(s.x + dx, s.y + vy * dt, s.z + dz, p, groundAt);
  // Marche d'escalier : un petit saut bloqué par la contremarche monte quand même sur la marche.
  const wanted = Math.hypot(dx, dz);
  if (wanted > 1e-5 && Math.hypot(r.x - s.x, r.z - s.z) < wanted * 0.5 && vy > -2) {
    const up = settle(s.x + dx, s.y + WALK.stepUp, s.z + dz, p, groundAt);
    if (Math.hypot(up.x - s.x, up.z - s.z) > wanted * 0.8 && up.y <= s.y + WALK.stepUp + 1e-6) r = up;
  }
  if (r.grounded && vy <= 0) {
    vy = 0;
    speed = 0;
  }
  // Chute longue (bord d'une table, d'un toit) : l'oiseau ouvre les ailes et repart en vol.
  if (vy < -Math.max(3, hop.vy * 2.5)) {
    return { ...s, ...r, yaw, speed: p.cruise * 0.5, vy: 0, pitch: -0.2, mode: 'fly' };
  }
  // Petite bascule du corps pendant le saut.
  const pitch = r.grounded ? 0 : Math.max(-0.25, Math.min(0.25, vy * 0.08));
  return { ...s, ...r, yaw, pitch, roll: 0, speed, vy, flapPhase: 0 };
}

const TAU = Math.PI * 2;

/**
 * Animal terrestre : avancer (haut) à la vitesse de marche, Maj = courir, bas = reculer lentement,
 * gauche/droite = tourner, sauter (bouton « battre des ailes ») uniquement depuis le sol.
 * Monte tout seul les marches basses (escaliers) ; pour une table ou un meuble, il faut sauter.
 */
function stepWalk(s: FlightState, c: Controls, dt: number, p: FlightParams, groundAt: (x: number, z: number) => number): FlightState {
  const W = p.walkTune ? { ...WALK, ...p.walkTune } : WALK;
  const runSpeed = p.cruise * W.run * ((p.maxFactor ?? 2.2) / 2.2);
  const fwd = clamp1(c.climb);
  const running = !!c.hover && fwd > 0.1;
  // Saut chargé : la durée d'appui compte depuis l'appui ; une fois le saut parti (-1), il faut relâcher.
  const held = !!c.flap;
  const prevCharge = s.charge ?? 0;
  let charge = !held || !W.superJump ? 0 : prevCharge < 0 ? prevCharge : prevCharge + dt;
  // En chargeant au sol, on s'accroupit sur place (on peut encore tourner pour viser).
  const planted = charge > CHARGE_PLANT && s.grounded;
  const target = planted ? 0 : fwd > 0 ? fwd * (running ? runSpeed : p.cruise) : fwd * p.cruise * W.back;
  let jumpKind = s.jumpKind;
  // Au sol l'allure change vite ; en l'air on garde l'élan du saut (on dirige mieux pendant le grand saut chargé).
  let speed = lerp(s.speed, target, dt * (s.grounded ? (planted ? 8 : 5) : jumpKind === 'super' ? 1.2 : 0.4));
  // Virage : serré au pas, plus large au galop ; retour doux vers le centre du monde.
  const pull = boundaryTurn(s, p.worldRadius, p.centerX, p.centerZ);
  const turn = clamp1(-pull + clamp1(c.turn) * (1 - Math.abs(pull)));
  const fast = Math.min(1, Math.abs(speed) / runSpeed);
  const yaw = wrapAngle(s.yaw - turn * p.agility * (1 - 0.5 * fast) * dt);
  // Saut : à l'appui, seulement si les pattes touchent une surface.
  // Tolérances : on peut encore sauter un court instant après avoir quitté le sol (au galop, sur une bosse ou
  // en descente, les pattes décollent sans cesse), et un appui juste avant l'atterrissage est gardé en mémoire.
  let vy = s.vy;
  const jumpPressed = held && !s.jumpHeld;
  let buffer = jumpPressed ? 0.15 : Math.max(0, (s.jumpBuffer ?? 0) - dt);
  const canJump = (s.grounded || (s.airTime ?? 0) < 0.15) && vy <= 0.5;
  let jumped = false;
  let jumps = s.jumps ?? 0;
  let jumpT = (s.jumpT ?? 0) + dt;
  if (W.superJump && charge >= W.charge && s.grounded && vy <= 0.5) {
    // Saut chargé (3 s d'appui) : on part très haut ; il faudra relâcher la touche avant d'en recharger un.
    vy = Math.sqrt(2 * G * W.superJump);
    charge = -1;
    buffer = 0;
    jumped = true;
    jumps = 2;
    jumpKind = 'super';
    jumpT = 0;
  } else if (buffer > 0 && canJump) {
    vy = Math.sqrt(2 * G * (running ? W.runJump : W.jump));
    buffer = 0;
    jumped = true;
    jumps = 1;
    jumpKind = 'simple';
    jumpT = 0;
  } else if (jumpPressed && W.doubleJump && !s.grounded && jumps < 2 && jumpKind !== 'super') {
    // Double saut : un second appui en l'air relance vers le haut (aussi après être tombé d'un rebord).
    vy = Math.max(vy, Math.sqrt(2 * G * W.doubleJump));
    buffer = 0;
    jumped = true;
    jumps = 2;
    jumpKind = 'double';
    jumpT = 0;
  }
  vy -= G * dt;
  const dx = -Math.sin(yaw) * speed * dt;
  const dz = -Math.cos(yaw) * speed * dt;
  // L'eau : le chat s'arrête au bord.
  const blocked = !!p.wet && p.wet(s.x + dx, s.z + dz) && !p.wet(s.x, s.z);
  let r = blocked ? settle(s.x, s.y + vy * dt, s.z, p, groundAt) : settle(s.x + dx, s.y + vy * dt, s.z + dz, p, groundAt);
  if (blocked) speed *= 0.5;
  // Marche d'escalier : bloqué au sol par un obstacle bas → on essaie un peu plus haut.
  const moved = Math.hypot(r.x - s.x, r.z - s.z);
  const wanted = Math.hypot(dx, dz);
  if (!blocked && s.grounded && wanted > 1e-4 && moved < wanted * 0.5) {
    const up = settle(s.x + dx, s.y + W.stepUp, s.z + dz, p, groundAt);
    if (Math.hypot(up.x - s.x, up.z - s.z) > wanted * 0.8 && up.y <= s.y + W.stepUp + 1e-6) r = { ...up, grounded: true };
  }
  // En descente au galop, le chat colle à la pente au lieu de « décoller » à chaque foulée.
  if (!r.grounded && !jumped && s.grounded && vy <= 0) {
    const g = groundAt(r.x, r.z) + (p.radius ?? 0.6);
    if (r.y - g < Math.max(0.08, Math.abs(speed) * dt * 1.2)) {
      const snap = settle(r.x, g, r.z, p, groundAt);
      if (snap.grounded) r = snap;
    }
  }
  // Tête contre un plafond, une branche, un toit : on ne monte plus.
  if (vy > 0 && !jumped && r.y < s.y + vy * dt - 0.002) vy = 0;
  if (r.grounded && vy <= 0) {
    vy = 0;
    jumps = 0;
    jumpKind = undefined;
  }
  if (r.y >= p.ceiling - 1e-6 && vy > 0) vy = 0;
  const airTime = r.grounded ? 0 : (s.airTime ?? 0) + dt;
  // Allure : la phase des pattes avance avec la distance parcourue (foulée plus longue au galop).
  // Humains : la foulée s'allonge progressivement avec la vitesse ; chat : deux allures (pas, galop).
  const stride = p.walkTune
    ? lerp(W.strideWalk, W.strideRun, Math.min(1, Math.max(0, (Math.abs(speed) - p.cruise) / Math.max(0.01, runSpeed - p.cruise))))
    : Math.abs(speed) > p.cruise * 1.5 ? W.strideRun : W.strideWalk;
  const flapPhase = (((s.flapPhase + (speed / stride) * TAU * dt) % TAU) + TAU) % TAU;
  // Le chat bascule avec le saut ; les humains restent droits (leur animation fait les poses).
  const pitch = r.grounded || p.walkTune ? lerp(s.pitch, 0, dt * 10) : Math.max(-0.35, Math.min(0.35, vy * 0.07));
  const roll = lerp(s.roll, -turn * 0.12 * fast, dt * 6);
  const extra = W.doubleJump || W.superJump ? { jumps, charge, jumpKind, jumpT } : {};
  return { ...s, ...r, yaw, pitch, roll, speed, vy, flapPhase, mode: 'walk', jumpHeld: held, landHeld: !!c.land, airTime: jumped ? 1 : airTime, jumpBuffer: buffer, ...extra };
}
