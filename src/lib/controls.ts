// Couche de contrôles unifiée : manette (Xbox ou autre au « mapping standard »), clavier,
// joystick tactile et inclinaison du téléphone produisent tous la même chose : des Controls.
// Tout est en fonctions pures pour être testé sans navigateur.

/** Ce que le moteur de vol reçoit à chaque image. */
export interface Controls {
  /** Virage : -1 = gauche, +1 = droite. */
  turn: number;
  /** Tangage : -1 = piquer, +1 = monter. */
  climb: number;
  /** Battre des ailes (accélère et fait monter un peu). */
  flap: boolean;
}

export const NEUTRAL: Controls = Object.freeze({ turn: 0, climb: 0, flap: false });

export const STICK_DEADZONE = 0.15;
export const TILT_MAX_DEG = 30; // inclinaison donnant un virage maximal

const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

/** Zone morte par axe, puis remise à l'échelle pour garder une course complète. */
export function deadzone(v: number, dz = STICK_DEADZONE): number {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return clamp1((Math.sign(v) * (a - dz)) / (1 - dz));
}

// ---------- Manette ----------

/**
 * Boutons de la manette Xbox dans le « mapping standard » du navigateur (Chrome, Edge, Firefox).
 * https://w3c.github.io/gamepad/#remapping
 */
export const XBOX = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  VIEW: 8,
  MENU: 9,
  LS: 10,
  RS: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

/** Sous-ensemble de Gamepad utilisé (facile à simuler dans les tests). */
export interface PadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

const btn = (p: PadLike, i: number) => !!p.buttons[i]?.pressed || (p.buttons[i]?.value ?? 0) > 0.5;

/** Stick gauche pour diriger (croix directionnelle en secours), A ou gâchette droite pour battre des ailes. */
export function readGamepad(pad: PadLike | null | undefined, invertY = false): Controls {
  if (!pad) return NEUTRAL;
  let turn = deadzone(pad.axes[0] ?? 0);
  // Sur les manettes, l'axe vertical vaut -1 quand on pousse vers le haut.
  let climb = -deadzone(pad.axes[1] ?? 0);
  if (btn(pad, XBOX.LEFT)) turn = -1;
  if (btn(pad, XBOX.RIGHT)) turn = 1;
  if (btn(pad, XBOX.UP)) climb = 1;
  if (btn(pad, XBOX.DOWN)) climb = -1;
  if (invertY) climb = -climb;
  return { turn, climb, flap: btn(pad, XBOX.A) || btn(pad, XBOX.RT) };
}

/** Première manette connectée (une manette Xbox branchée en USB ou Bluetooth apparaît ici). */
export function firstPad(pads: readonly (PadLike | null)[] | null | undefined): PadLike | null {
  if (!pads) return null;
  for (const p of pads) if (p) return p;
  return null;
}

/** Boutons qui viennent d'être enfoncés entre deux lectures (pour les menus : un appui = une action). */
export function pressedEdges(prev: readonly boolean[], now: readonly boolean[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < now.length; i++) if (now[i] && !prev[i]) out.push(i);
  return out;
}

export function buttonStates(pad: PadLike | null): boolean[] {
  return pad ? pad.buttons.map((_, i) => btn(pad, i)) : [];
}

// ---------- Clavier (PC sans manette) ----------

/** Flèches ou ZQSD/WASD pour diriger, Espace pour battre des ailes. `keys` contient des KeyboardEvent.code. */
export function readKeyboard(keys: ReadonlySet<string>, invertY = false): Controls {
  const has = (...c: string[]) => c.some((k) => keys.has(k));
  const turn = (has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0);
  let climb = (has('ArrowUp', 'KeyW') ? 1 : 0) - (has('ArrowDown', 'KeyS') ? 1 : 0);
  if (invertY) climb = -climb;
  return { turn, climb, flap: has('Space') };
}

// ---------- Joystick tactile ----------

/** Position du doigt dans le joystick (en px depuis le centre) → valeurs -1..1. `y` positif = vers le bas. */
export function readStick(dx: number, dy: number, radius: number, invertY = false): Controls {
  if (radius <= 0) return NEUTRAL;
  let x = dx / radius;
  let y = dy / radius;
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  let climb = -deadzone(y, 0.1);
  if (invertY) climb = -climb;
  return { turn: deadzone(x, 0.1), climb, flap: false };
}

// ---------- Inclinaison du téléphone ----------

export interface Tilt {
  /** DeviceOrientationEvent.beta : avant/arrière, en degrés. */
  beta: number;
  /** DeviceOrientationEvent.gamma : gauche/droite, en degrés. */
  gamma: number;
}

/**
 * Ramène l'inclinaison dans le repère de l'écran, quelle que soit la rotation du téléphone
 * (screen.orientation.angle : 0, 90, 180 ou 270). Renvoie { side, fwd } en degrés :
 * side > 0 = côté droit de l'écran qui descend, fwd > 0 = haut de l'écran qui se relève (vers soi).
 */
export function screenTilt(t: Tilt, screenAngle: number): { side: number; fwd: number } {
  const a = ((Math.round(screenAngle / 90) * 90) % 360 + 360) % 360;
  switch (a) {
    case 90: // paysage, bouton/encoche à gauche
      return { side: t.beta, fwd: -t.gamma };
    case 270:
      return { side: -t.beta, fwd: t.gamma };
    case 180:
      return { side: -t.gamma, fwd: -t.beta };
    default:
      return { side: t.gamma, fwd: t.beta };
  }
}

/**
 * Inclinaison → Controls, par rapport à une position « neutre » mémorisée au calibrage
 * (la façon dont la personne tient naturellement son téléphone).
 */
export function readTilt(t: Tilt | null, neutral: Tilt | null, screenAngle: number, invertY = false): Controls {
  if (!t || !Number.isFinite(t.beta) || !Number.isFinite(t.gamma)) return NEUTRAL;
  const now = screenTilt(t, screenAngle);
  const zero = neutral ? screenTilt(neutral, screenAngle) : { side: 0, fwd: 0 };
  const turn = deadzone(clamp1((now.side - zero.side) / TILT_MAX_DEG), 0.08);
  // Relever le haut de l'écran vers soi = monter (manche tiré) ; le pencher en avant = piquer.
  let climb = deadzone(clamp1((now.fwd - zero.fwd) / TILT_MAX_DEG), 0.08);
  if (invertY) climb = -climb;
  return { turn, climb, flap: false };
}

// ---------- Fusion ----------

/** Combine toutes les sources : sur chaque axe, la plus forte gagne ; battre des ailes si l'une le demande. */
export function mergeControls(...list: Controls[]): Controls {
  let turn = 0;
  let climb = 0;
  let flap = false;
  for (const c of list) {
    if (Math.abs(c.turn) > Math.abs(turn)) turn = c.turn;
    if (Math.abs(c.climb) > Math.abs(climb)) climb = c.climb;
    flap ||= c.flap;
  }
  return { turn: clamp1(turn), climb: clamp1(climb), flap };
}
