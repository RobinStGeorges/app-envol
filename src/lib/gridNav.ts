// Déplacement d'un curseur dans une grille de cartes à la croix de la manette (ou aux flèches).
import { assetUrl } from './assets';
import { XBOX } from './controls';

/** Nouvel indice après un appui (croix) dans une grille de `cols` colonnes ; inchangé si le bouton n'est pas une direction. */
export function gridMove(index: number, button: number, count: number, cols = 2): number {
  if (count <= 0) return 0;
  let i = index;
  if (button === XBOX.LEFT) i -= 1;
  else if (button === XBOX.RIGHT) i += 1;
  else if (button === XBOX.UP) i -= cols;
  else if (button === XBOX.DOWN) i += cols;
  else return index;
  return Math.min(count - 1, Math.max(0, i));
}

/** Même chose pour les flèches du clavier (KeyboardEvent.code). */
export function gridMoveKey(index: number, code: string, count: number, cols = 2): number {
  const map: Record<string, number> = { ArrowLeft: XBOX.LEFT, ArrowRight: XBOX.RIGHT, ArrowUp: XBOX.UP, ArrowDown: XBOX.DOWN };
  return map[code] === undefined ? index : gridMove(index, map[code], count, cols);
}

/** Image d'aperçu d'une carte ou d'un oiseau (générées par scripts/apercus.py). */
export const apercu = (kind: 'decor' | 'oiseau', id: string) => assetUrl(`apercus/${kind}-${id}.webp`);
