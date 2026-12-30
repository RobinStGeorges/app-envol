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
  /** Sur place (maintenu) : seuls les oiseaux qui savent le faire (colibri). */
  hover?: boolean;
  /** Se poser / repartir (l'appui bascule). Araignée : tirer / lâcher le fil. */
  land?: boolean;
  /** Saisir / lâcher un objet (à l'appui). */
  act?: boolean;
  /** Crier, chanter, siffler (à l'appui). */
  call?: boolean;
  /** Araignée : direction visée par le fil (remplie par le moteur d'après la caméra). */
  aim?: [number, number, number];
  /** Vue libre, vitesse de rotation -1..1 : [droite, haut] (joystick de droite, stick droit de la manette). */
  look?: [number, number];
  /** Vue libre, déplacement direct en radians : [droite, haut] (souris). */
  lookDelta?: [number, number];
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

// ---------- Association des touches ----------

export type Action = 'left' | 'right' | 'up' | 'down' | 'flap' | 'hover' | 'land' | 'act' | 'call' | 'pause';
export const ACTIONS: readonly Action[] = ['left', 'right', 'up', 'down', 'flap', 'hover', 'land', 'act', 'call', 'pause'];
export const ACTION_LABELS: Record<Action, string> = {
  left: 'Virer à gauche',
  right: 'Virer à droite',
  up: 'Monter',
  down: 'Piquer',
  flap: 'Battre des ailes',
  hover: 'Sur place (colibri) / freiner',
  land: 'Se poser / repartir (araignée : tirer / lâcher le fil, aussi au clic droit)',
  act: 'Saisir / lâcher',
  call: 'Crier (chanter, miauler, siffler…), ou parler en famille',
  pause: 'Pause',
};
/** Nombre d'emplacements par action (touche principale + secondaire). */
export const SLOTS = 2;

export interface Bindings {
  /** Touches du clavier (KeyboardEvent.code, donc indépendantes de la disposition AZERTY/QWERTY). */
  keys: Record<Action, string[]>;
  /** Boutons de la manette (indices du mapping standard, voir XBOX). */
  pad: Record<Action, number[]>;
  /** Stick qui dirige l'oiseau. */
  stick: 'left' | 'right';
}

export const DEFAULT_BINDINGS: Bindings = {
  keys: {
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    up: ['ArrowUp', 'KeyW'],
    down: ['ArrowDown', 'KeyS'],
    flap: ['Space'],
    hover: ['ShiftLeft', 'ShiftRight'],
    land: ['ControlLeft', 'ControlRight'],
    act: ['KeyE'],
    call: ['KeyF'],
    pause: ['KeyP'],
  },
  pad: {
    left: [XBOX.LEFT],
    right: [XBOX.RIGHT],
    up: [XBOX.UP],
    down: [XBOX.DOWN],
    flap: [XBOX.A, XBOX.RT],
    hover: [XBOX.LB],
    land: [XBOX.B],
    act: [XBOX.X],
    call: [XBOX.Y],
    pause: [XBOX.MENU],
  },
  stick: 'left',
};

/**
 * Associe une touche (ou un bouton) à une action, dans un emplacement donné.
 * La touche est retirée des autres actions (pas de doublon). `null` efface l'emplacement.
 * Fonction pure : renvoie de nouvelles associations.
 */
export function assign<K extends 'keys' | 'pad'>(
  b: Bindings,
  kind: K,
  action: Action,
  slot: number,
  value: Bindings[K][Action][number] | null,
): Bindings {
  const table = { ...b[kind] } as Record<Action, (string | number)[]>;
  for (const a of ACTIONS) table[a] = table[a].filter((v) => v !== value);
  const list = [...table[action]];
  if (value === null) list.splice(slot, 1);
  else if (slot < list.length) list[slot] = value;
  else list.push(value);
  table[action] = list.slice(0, SLOTS);
  return { ...b, [kind]: table };
}

/** Lecture tolérante d'associations enregistrées : tout ce qui manque reprend la valeur par défaut. */
export function parseBindings(raw: unknown): Bindings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const read = <T>(src: unknown, ok: (v: unknown) => v is T, def: Record<Action, T[]>): Record<Action, T[]> => {
    const t = (src && typeof src === 'object' ? src : {}) as Record<string, unknown>;
    const out = {} as Record<Action, T[]>;
    for (const a of ACTIONS) {
      const v = t[a];
      if (Array.isArray(v)) out[a] = v.filter(ok).slice(0, SLOTS);
    }
    // Action absente (réglages enregistrés avant son ajout) : touche par défaut, sauf si elle sert déjà ailleurs.
    const used = new Set(Object.values(out).flat());
    for (const a of ACTIONS) out[a] ??= def[a].filter((v) => !used.has(v));
    return out;
  };
  return {
    keys: read(o.keys, (v): v is string => typeof v === 'string' && v.length > 0 && v.length < 40, DEFAULT_BINDINGS.keys),
    pad: read(o.pad, (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 32, DEFAULT_BINDINGS.pad),
    stick: o.stick === 'right' ? 'right' : 'left',
  };
}

/** Le bouton (ou la touche) déclenche-t-il cette action ? */
export const padHas = (b: Bindings, action: Action, button: number) => b.pad[action].includes(button);
export const keyHas = (b: Bindings, action: Action, code: string) => b.keys[action].includes(code);

/** Stick choisi pour diriger, boutons associés en secours ou en plus. */
export function readGamepad(pad: PadLike | null | undefined, invertY = false, b: Bindings = DEFAULT_BINDINGS): Controls {
  if (!pad) return NEUTRAL;
  const ax = b.stick === 'right' ? 2 : 0;
  let turn = deadzone(pad.axes[ax] ?? 0);
  // Sur les manettes, l'axe vertical vaut -1 quand on pousse vers le haut.
  let climb = -deadzone(pad.axes[ax + 1] ?? 0);
  const any = (a: Action) => b.pad[a].some((i) => btn(pad, i));
  if (any('left')) turn = -1;
  if (any('right')) turn = 1;
  if (any('up')) climb = 1;
  if (any('down')) climb = -1;
  if (invertY) climb = -climb;
  const out: Controls = { turn, climb, flap: any('flap'), hover: any('hover'), land: any('land'), act: any('act'), call: any('call') };
  // L'autre stick tourne la vue.
  const lx = deadzone(pad.axes[2 - ax] ?? 0);
  const ly = -deadzone(pad.axes[3 - ax] ?? 0);
  if (lx || ly) out.look = [lx, ly];
  return out;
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

/** Clavier selon les associations (par défaut : flèches ou ZQSD, Espace). `keys` contient des KeyboardEvent.code. */
export function readKeyboard(keys: ReadonlySet<string>, invertY = false, b: Bindings = DEFAULT_BINDINGS): Controls {
  const has = (a: Action) => b.keys[a].some((k) => keys.has(k));
  const turn = (has('right') ? 1 : 0) - (has('left') ? 1 : 0);
  let climb = (has('up') ? 1 : 0) - (has('down') ? 1 : 0);
  if (invertY) climb = -climb;
  return { turn, climb, flap: has('flap'), hover: has('hover'), land: has('land'), act: has('act'), call: has('call') };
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

/**
 * Combine toutes les sources : sur chaque axe, la plus forte gagne ; battre des ailes si l'une le demande.
 * Vue libre : la vitesse la plus forte par axe, les déplacements de souris s'additionnent.
 */
export function mergeControls(...list: Controls[]): Controls {
  let turn = 0;
  let climb = 0;
  let flap = false;
  let hover = false;
  let land = false;
  let act = false;
  let call = false;
  let lx = 0, ly = 0, dx = 0, dy = 0;
  for (const c of list) {
    if (Math.abs(c.turn) > Math.abs(turn)) turn = c.turn;
    if (Math.abs(c.climb) > Math.abs(climb)) climb = c.climb;
    flap ||= c.flap;
    hover ||= !!c.hover;
    land ||= !!c.land;
    act ||= !!c.act;
    call ||= !!c.call;
    if (c.look) {
      if (Math.abs(c.look[0]) > Math.abs(lx)) lx = c.look[0];
      if (Math.abs(c.look[1]) > Math.abs(ly)) ly = c.look[1];
    }
    if (c.lookDelta) {
      dx += c.lookDelta[0];
      dy += c.lookDelta[1];
    }
  }
  const out: Controls = { turn: clamp1(turn), climb: clamp1(climb), flap, hover, land, act, call };
  if (lx || ly) out.look = [clamp1(lx), clamp1(ly)];
  if (dx || dy) out.lookDelta = [dx, dy];
  return out;
}

/** Joystick de vue (moitié droite de l'écran tactile) : décalage du doigt → vitesse de rotation [droite, haut]. */
export function readLookStick(dx: number, dy: number, radius: number): [number, number] {
  const c = readStick(dx, dy, radius);
  return [c.turn || 0, c.climb || 0]; // pas de -0
}

/** Souris : déplacement en pixels → rotation de la vue en radians [droite, haut]. */
export function mouseLook(movementX: number, movementY: number, sensitivity: number): [number, number] {
  if (!Number.isFinite(movementX) || !Number.isFinite(movementY)) return [0, 0];
  // Grands sauts (pointeur capturé à l'instant) ignorés.
  const mx = Math.max(-200, Math.min(200, movementX));
  const my = Math.max(-200, Math.min(200, movementY));
  return [mx * sensitivity, -my * sensitivity];
}
