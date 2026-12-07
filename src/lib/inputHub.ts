// Branche les vrais périphériques (clavier, manette, inclinaison, joystick tactile)
// sur les fonctions pures de controls.ts. Une instance par écran de vol.
import {
  firstPad,
  mergeControls,
  NEUTRAL,
  readGamepad,
  readKeyboard,
  readTilt,
  type Controls,
  type PadLike,
  type Tilt,
} from './controls';

export interface InputHubOptions {
  invertY: boolean;
  tilt: boolean;
  tiltNeutral: Tilt | null;
}

export interface InputHub {
  /** À appeler à chaque image. */
  read(): Controls;
  /** Le joystick tactile écrit ici. */
  setTouch(c: Controls): void;
  setTouchFlap(on: boolean): void;
  /** Dernière inclinaison lue (pour le calibrage). */
  lastTilt(): Tilt | null;
  setOptions(o: Partial<InputHubOptions>): void;
  pad(): PadLike | null;
  dispose(): void;
}

export function getPads(): readonly (PadLike | null)[] {
  try {
    return typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  } catch {
    return []; // certains navigateurs refusent l'accès hors HTTPS
  }
}

/**
 * iPhone/iPad : l'inclinaison exige une autorisation demandée depuis un geste (appui sur un bouton).
 * Android/Chrome : rien à demander. Renvoie false si refusé ou indisponible.
 */
export async function requestTiltPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return false;
  const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
  if (typeof DOE.requestPermission === 'function') {
    try {
      return (await DOE.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

export const screenAngle = (): number =>
  (typeof screen !== 'undefined' && screen.orientation?.angle) ||
  (typeof window !== 'undefined' ? Number((window as unknown as { orientation?: number }).orientation) || 0 : 0);

export function createInputHub(opts: InputHubOptions): InputHub {
  let o = { ...opts };
  const keys = new Set<string>();
  let touch: Controls = NEUTRAL;
  let touchFlap = false;
  let tilt: Tilt | null = null;

  const onKeyDown = (e: KeyboardEvent) => {
    keys.add(e.code);
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const onBlur = () => keys.clear();
  const onOrient = (e: DeviceOrientationEvent) => {
    if (e.beta != null && e.gamma != null) tilt = { beta: e.beta, gamma: e.gamma };
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('deviceorientation', onOrient);

  return {
    read() {
      const pad = firstPad(getPads());
      return mergeControls(
        readGamepad(pad, o.invertY),
        readKeyboard(keys, o.invertY),
        touch,
        { turn: 0, climb: 0, flap: touchFlap },
        o.tilt ? readTilt(tilt, o.tiltNeutral, screenAngle(), o.invertY) : NEUTRAL,
      );
    },
    setTouch: (c) => (touch = c),
    setTouchFlap: (on) => (touchFlap = on),
    lastTilt: () => tilt,
    setOptions: (p) => (o = { ...o, ...p }),
    pad: () => firstPad(getPads()),
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('deviceorientation', onOrient);
    },
  };
}
