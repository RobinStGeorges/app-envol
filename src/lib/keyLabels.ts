// Noms lisibles des touches et des boutons de manette, en français.
import { XBOX } from './controls';

const PAD_NAMES: Record<number, string> = {
  [XBOX.A]: 'A',
  [XBOX.B]: 'B',
  [XBOX.X]: 'X',
  [XBOX.Y]: 'Y',
  [XBOX.LB]: 'LB',
  [XBOX.RB]: 'RB',
  [XBOX.LT]: 'LT',
  [XBOX.RT]: 'RT',
  [XBOX.VIEW]: 'Affichage',
  [XBOX.MENU]: 'Menu',
  [XBOX.LS]: 'Stick G (clic)',
  [XBOX.RS]: 'Stick D (clic)',
  [XBOX.UP]: 'Croix ↑',
  [XBOX.DOWN]: 'Croix ↓',
  [XBOX.LEFT]: 'Croix ←',
  [XBOX.RIGHT]: 'Croix →',
};
export const padLabel = (i: number) => PAD_NAMES[i] ?? `Bouton ${i}`;

const KEY_NAMES: Record<string, string> = {
  Space: 'Espace',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Échap',
  Enter: 'Entrée',
  NumpadEnter: 'Entrée (pavé)',
  Backspace: 'Retour arrière',
  Tab: 'Tab',
  ShiftLeft: 'Maj gauche',
  ShiftRight: 'Maj droite',
  ControlLeft: 'Ctrl gauche',
  ControlRight: 'Ctrl droite',
  AltLeft: 'Alt',
  AltRight: 'Alt Gr',
  CapsLock: 'Verr. Maj',
};

/** Correspondance code physique → caractère réel (AZERTY…), fournie par Chrome/Edge. */
let layout: Map<string, string> | null = null;
export async function loadKeyboardLayout(): Promise<void> {
  try {
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    if (kb?.getLayoutMap) layout = new Map(await kb.getLayoutMap());
  } catch {
    // Pas disponible (Firefox, Safari) : on affiche les noms d'après le code.
  }
}

/** `fallbackKey` : KeyboardEvent.key vu au moment de l'association (meilleur nom si pas de carte). */
export function keyLabel(code: string, fallbackKey?: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  const fromLayout = layout?.get(code);
  if (fromLayout) return fromLayout.toUpperCase();
  if (fallbackKey && fallbackKey.length === 1) return fallbackKey.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Pavé ${code.slice(6)}`;
  return code;
}
