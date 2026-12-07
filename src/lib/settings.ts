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
  /** Graphismes : auto = réalistes sur PC, standard sur téléphone. */
  graphics: Graphics;
  /** Association des touches (clavier et manette). */
  bindings: Bindings;
}

export type Graphics = 'auto' | 'standard' | 'realiste';

export const DEFAULTS: Settings = {
  bird: 'mesange',
  decor: 'jardin',
  tilt: false,
  tiltNeutral: null,
  invertY: false,
  vibrate: true,
  graphics: 'auto',
  bindings: DEFAULT_BINDINGS,
};

/** Faut-il activer les graphismes réalistes ? Jamais sur téléphone (trop lourd). */
export function useRealistic(s: Pick<Settings, 'graphics'>, isPhone: boolean): boolean {
  if (isPhone) return false;
  return s.graphics !== 'standard';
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
    graphics: o.graphics === 'standard' || o.graphics === 'realiste' ? o.graphics : 'auto',
    bindings: parseBindings(o.bindings),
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
