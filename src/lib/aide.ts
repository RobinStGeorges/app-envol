// Aide des commandes, adaptée à l'animal joué et à ce qu'on tient en main (écran tactile, clavier, manette).
// Pure (testée) : le menu pause l'affiche sous forme de tableau « action → comment ».
import type { Action } from './controls';

export type InputKind = 'tactile' | 'clavier' | 'manette';
export interface HelpRow {
  action: string;
  how: string;
}

interface AnimalKind {
  /** Nom du cri (« Miauler »), absent pour un animal muet. */
  cry?: string;
  /** Vol en famille possible : la touche du cri sert à parler quand quelqu'un est là. */
  famille?: boolean;
  /** Peut saisir et porter des objets. */
  carries?: boolean;
  walker?: boolean;
  climber?: boolean;
  swimmer?: 'poisson' | 'plongeur';
  canHover?: boolean;
}

function baseHelp(b: AnimalKind, input: InputKind, key: (a: Action) => string, stick: 'left' | 'right' = 'left'): HelpRow[] {
  const touch = input === 'tactile';
  const pad = input === 'manette';
  const both = (a: Action, c: Action) => `${key(a)} / ${key(c)}`;
  const steer = touch ? 'Glisser le doigt sur la gauche de l’écran' : pad ? `Stick ${stick === 'left' ? 'gauche' : 'droit'}` : both('left', 'right');
  const upDown = touch ? 'Glisser vers le haut / le bas' : pad ? `Stick ${stick === 'left' ? 'gauche' : 'droit'} haut / bas` : both('up', 'down');
  const pause = touch ? 'Bouton ⏸ en haut à gauche' : pad ? `${key('pause')} ou Menu` : `${key('pause')} ou Échap`;
  const btn = (icon: string, a: Action) => (touch ? `Bouton ${icon}` : key(a));

  if (b.swimmer === 'poisson')
    return [
      { action: 'Tourner', how: steer },
      { action: 'Monter / descendre', how: upDown },
      { action: 'Coups de queue (sprint)', how: btn('🪽', 'flap') },
      { action: 'Rester sur place', how: btn('⏸️', 'hover') },
      { action: 'Attention', how: 'Les crabes pincent : retour à l’entrée du récif' },
      { action: 'Pause', how: pause },
    ];
  if (b.climber)
    return [
      { action: 'Marcher (sol, murs, plafond)', how: touch ? 'Glisser le doigt sur la gauche de l’écran' : pad ? `Stick ${stick === 'left' ? 'gauche' : 'droit'}` : `${key('up')} et ${both('left', 'right')}` },
      { action: 'Courir', how: btn('🏃', 'hover') },
      { action: 'Sauter / remonter le fil (maintenir)', how: btn('🐾', 'flap') },
      { action: 'Tirer / lâcher le fil', how: touch ? 'Bouton 🕸️' : pad ? key('land') : `Clic droit ou ${key('land')}` },
      { action: 'Au bout du fil', how: touch ? 'Bas : descendre · gauche / droite : élan' : `${key('down')} descendre · ${both('left', 'right')} élan` },
      { action: 'Pause', how: pause },
    ];
  if (b.walker)
    return [
      { action: 'Marcher, tourner', how: touch ? 'Glisser le doigt sur la gauche de l’écran' : pad ? `Stick ${stick === 'left' ? 'gauche' : 'droit'}` : `${key('up')} et ${both('left', 'right')}` },
      { action: 'Reculer', how: touch ? 'Glisser vers le bas' : key('down') },
      { action: touch ? 'Marche / course (bascule)' : 'Courir (maintenir)', how: btn('🏃', 'hover') },
      { action: 'Sauter', how: btn('🐾', 'flap') },
      { action: 'Pause', how: pause },
    ];
  const rows: HelpRow[] = [
    { action: 'Virer', how: steer },
    { action: 'Monter / piquer', how: upDown },
    { action: 'Looping', how: touch ? 'Garder le doigt vers le haut' : `Garder ${pad ? 'le stick vers le haut' : key('up')} enfoncé` },
    { action: 'Battre des ailes (accélérer)', how: btn('🪽', 'flap') },
    { action: b.canHover ? 'Vol sur place' : 'Freiner', how: btn('⏸️', 'hover') },
    { action: 'Se poser / repartir', how: touch ? 'Bouton ⬇️ / ⬆️' : key('land') },
  ];
  if (b.swimmer === 'plongeur') rows.push({ action: 'Plonger', how: 'Piquer au ras de l’eau ; sous l’eau, battre des ailes pour nager, cabrer pour ressortir' });
  rows.push({ action: 'Pause', how: pause });
  return rows;
}

/**
 * `key(action)` : nom de la touche (clavier) ou du bouton (manette) associé ; `stick` : stick qui dirige.
 */
export function controlsHelp(b: AnimalKind, input: InputKind, key: (a: Action) => string, stick: 'left' | 'right' = 'left'): HelpRow[] {
  const rows = baseHelp(b, input, key, stick);
  const extra: HelpRow[] = [];
  const touch = input === 'tactile';
  if (b.carries) extra.push({ action: 'Saisir / lâcher', how: touch ? 'Bouton orange, près d’un objet' : `${key('act')}, près d’un objet` });
  if (b.cry) extra.push({ action: b.cry, how: touch ? 'Bouton des ondes sonores' : key('call') });
  if (b.famille) extra.push({ action: 'Parler (si quelqu’un est sur la carte)', how: `${touch ? 'Bouton micro' : key('call')} : appui bref pour ouvrir ou fermer, ou maintenir` });
  // Avant la dernière ligne (« Pause »).
  return [...rows.slice(0, -1), ...extra, rows[rows.length - 1]];
}
