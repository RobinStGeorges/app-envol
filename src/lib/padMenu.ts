// Navigation des menus à la manette : appelle `onPress(bouton)` une fois par appui
// (croix, A, B, Menu…). Renvoie une fonction d'arrêt.
import { buttonStates, firstPad, pressedEdges } from './controls';
import { getPads } from './inputHub';

export function watchPadButtons(onPress: (button: number) => void, onConnected?: (connected: boolean) => void): () => void {
  let prev: boolean[] = [];
  let wasConnected: boolean | null = null;
  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const pad = firstPad(getPads());
    const connected = !!pad;
    if (connected !== wasConnected) {
      wasConnected = connected;
      onConnected?.(connected);
      // À la connexion, on ignore les boutons déjà enfoncés.
      prev = buttonStates(pad);
      return;
    }
    const now = buttonStates(pad);
    for (const b of pressedEdges(prev, now)) onPress(b);
    prev = now;
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}
