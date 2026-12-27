// Réglages gardés uniquement sur l'appareil (vol libre : rien à partager dans la famille).
import { BIRDS, DECORS } from './catalog';
import { DEFAULT_BINDINGS, parseBindings, type Bindings, type Tilt } from './controls';

export interface Settings {
  bird: string;
  decor: string;
  /** Utiliser l'inclinaison du téléphone (en plus du joystick tactile). */
  tilt: boolean;
  /** Position neutre mémorisée au calibrage. */
  tiltNeutral: Tilt | null;
  /** Inverser haut/bas (pousser = monter par défaut). */
  invertY: boolean;
  /** Vibrations au battement d'ailes. */
  vibrate: boolean;
  /** Qualité des graphismes : bas, normal, max (réaliste, PC seulement) ; auto = max sur PC, normal sur téléphone. */
  graphics: Graphics;
  /** Association des touches (clavier et manette). */
  bindings: Bindings;
  /** Caméra : écart au champ de vision par défaut de l'oiseau (degrés), distance (× la distance par défaut) et hauteur (angle au-dessus du dos de l'oiseau, degrés). */
  camera: CameraSettings;
  /** Volumes (0..1) : musique d'ambiance et sons de nature de chaque carte. */
  audio: AudioSettings;
  /** Vitesses de vol : croisière (× la vitesse naturelle de l'oiseau) et maximum (× la croisière). */
  speed: SpeedSettings;
  /** Monde vivant : cycle jour/nuit, météo changeante, animaux sauvages (oiseaux et autres). */
  monde: MondeSettings;
  /** Résolution de l'image : haute (écran), moyenne (75 %), basse (50 %) ; basse et moyenne limitent à 60 images/s. */
  resolution: Resolution;
}

export type Resolution = 'basse' | 'moyenne' | 'haute';
export const RESOLUTIONS: Resolution[] = ['basse', 'moyenne', 'haute'];

export interface MondeSettings {
  cycle: boolean;
  meteo: boolean;
  faune: boolean;
}

export interface SpeedSettings {
  cruise: number;
  max: number;
  /** Pilotage « airmode » : pas de looping automatique ni de remise à plat, « monter / descendre » fait tourner l'assiette. */
  airmode: boolean;
}

export const SPEED_LIMITS = { cruise: [0.3, 1.5], max: [1.1, 3] } as const;

export interface AudioSettings {
  music: number;
  nature: number;
  /** Bruitages de l'animal joué : battements d'ailes, pas. */
  effects: number;
  /** Tout couper d'un coup (les volumes sont gardés pour quand on remet le son). */
  muted: boolean;
}

export interface CameraSettings {
  fov: number;
  distance: number;
  /** Angle de la caméra au-dessus de l'axe de l'oiseau (0° = pile derrière, 60° = vue plongeante). */
  height: number;
}

export const CAMERA_LIMITS = { fov: [-25, 30], distance: [0.6, 4], height: [-10, 60] } as const;
const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

export type Quality = 'bas' | 'normal' | 'max';
export type Graphics = 'auto' | Quality;
export const QUALITIES: Quality[] = ['bas', 'normal', 'max'];

export const DEFAULTS: Settings = {
  bird: 'mesange',
  decor: 'parc',
  tilt: false,
  tiltNeutral: null,
  invertY: false,
  vibrate: true,
  graphics: 'auto',
  bindings: DEFAULT_BINDINGS,
  camera: { fov: 0, distance: 1.6, height: 12 },
  audio: { music: 0.5, nature: 0.8, effects: 0.7, muted: false },
  speed: { cruise: 1, max: 2.2, airmode: false },
  monde: { cycle: true, meteo: true, faune: true },
  resolution: 'haute',
};

/**
 * Qualité réellement utilisée : « auto » = max sur PC, normal sur téléphone ; max (graphismes réalistes,
 * ~5 Mo, carte graphique) jamais sur téléphone.
 */
export function qualityFor(s: Pick<Settings, 'graphics'>, isPhone: boolean): Quality {
  const q = s.graphics === 'auto' ? (isPhone ? 'normal' : 'max') : s.graphics;
  return isPhone && q === 'max' ? 'normal' : q;
}

/** Rendu réaliste ? Max = complet (PC) ; Normal = version allégée (téléphone compris) ; Bas = style dessiné, très léger. */
export function useRealistic(s: Pick<Settings, 'graphics'>, isPhone: boolean): boolean {
  return qualityFor(s, isPhone) !== 'bas';
}

/** Anciens réglages : « standard » → normal, « réaliste » → max. */
export function parseGraphics(v: unknown): Graphics {
  if (v === 'standard') return 'normal';
  if (v === 'realiste') return 'max';
  return v === 'bas' || v === 'normal' || v === 'max' ? v : 'auto';
}

const KEY = 'envol:settings';

/** Lecture tolérante : champs manquants ou invalides → valeur par défaut. */
export function parseSettings(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof Settings) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (DEFAULTS[k] as boolean));
  const n = o.tiltNeutral as Record<string, unknown> | null | undefined;
  const tiltNeutral =
    n && typeof n === 'object' && Number.isFinite(n.beta) && Number.isFinite(n.gamma)
      ? { beta: n.beta as number, gamma: n.gamma as number }
      : null;
  return {
    bird: BIRDS.some((b) => b.id === o.bird) ? (o.bird as string) : DEFAULTS.bird,
    decor: DECORS.some((d) => d.id === o.decor) ? (o.decor as string) : DEFAULTS.decor,
    tilt: bool('tilt'),
    tiltNeutral,
    invertY: bool('invertY'),
    vibrate: bool('vibrate'),
    graphics: parseGraphics(o.graphics),
    bindings: parseBindings(o.bindings),
    camera: parseCamera(o.camera),
    audio: parseAudio(o.audio),
    speed: parseSpeed(o.speed),
    monde: parseMonde(o.monde),
    resolution: RESOLUTIONS.includes(o.resolution as Resolution) ? (o.resolution as Resolution) : DEFAULTS.resolution,
  };
}

export function parseMonde(raw: unknown): MondeSettings {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const b = (k: keyof MondeSettings) => (typeof m[k] === 'boolean' ? (m[k] as boolean) : DEFAULTS.monde[k]);
  return { cycle: b('cycle'), meteo: b('meteo'), faune: b('faune') };
}

export function parseSpeed(raw: unknown): SpeedSettings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    cruise: clamp(v.cruise, SPEED_LIMITS.cruise, DEFAULTS.speed.cruise),
    max: clamp(v.max, SPEED_LIMITS.max, DEFAULTS.speed.max),
    airmode: typeof v.airmode === 'boolean' ? v.airmode : DEFAULTS.speed.airmode,
  };
}

export function parseAudio(raw: unknown): AudioSettings {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    music: clamp(a.music, [0, 1], DEFAULTS.audio.music),
    nature: clamp(a.nature, [0, 1], DEFAULTS.audio.nature),
    effects: clamp(a.effects, [0, 1], DEFAULTS.audio.effects),
    muted: a.muted === true,
  };
}

export function parseCamera(raw: unknown): CameraSettings {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    fov: clamp(c.fov, CAMERA_LIMITS.fov, DEFAULTS.camera.fov),
    distance: clamp(c.distance, CAMERA_LIMITS.distance, DEFAULTS.camera.distance),
    height: clamp(c.height, CAMERA_LIMITS.height, DEFAULTS.camera.height),
  };
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Settings {
  try {
    const s = storage?.getItem(KEY);
    return parseSettings(s ? JSON.parse(s) : null);
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // Navigation privée ou stockage plein : les réglages restent valables pour la session.
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
