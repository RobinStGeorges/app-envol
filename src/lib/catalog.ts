// Oiseaux et décors sélectionnables. Pour l'instant les modèles 3D sont construits en code
// (formes simples low-poly) à partir de ces couleurs ; on pourra les remplacer par des fichiers .glb.

export interface BirdSpec {
  id: string;
  name: string;
  /** Couleurs : dos, ventre, ailes, bec, et tête si différente du dos. */
  colors: { back: string; belly: string; wings: string; beak: string; head?: string; throat?: string };
  /** Envergure réelle en mètres : fixe la taille de l'oiseau dans le monde, la caméra et le champ de vision. */
  wingspan: number;
  /** Vitesse de croisière (m/s) et agilité (vitesse de virage, rad/s). */
  speed: number;
  agility: number;
  /** Silhouette : longueur relative des ailes, de la queue et du bec (1 = passereau). */
  shape?: { wing?: number; tail?: number; beak?: number };
  /** Sait faire du sur place (touche Maj). */
  canHover?: boolean;
  /** Vitesse de battement relative (1 = passereau). */
  flapRate?: number;
}

export interface DecorSpec {
  id: string;
  name: string;
  emoji: string;
  sky: string;
  fog: string;
  ground: string;
  /** Couleurs des éléments posés au sol (arbres, rochers…). */
  props: string[];
  /** Nombre d'éléments et hauteur du relief. */
  density: number;
  hills: number;
  /** Couleur de l'eau (plan d'eau au niveau 0), si le décor en a. */
  water?: string;
  /** Décor de nuit : lumière tamisée et étoiles. */
  night?: boolean;
  /** Carte construite à partir d'un modèle 3D (au lieu d'un décor généré). */
  model?: 'maison';
}

export const BIRDS: readonly BirdSpec[] = [
  {
    id: 'colibri',
    name: 'Colibri',
    colors: { back: '#2f9a5e', belly: '#e9e6dc', wings: '#3b4440', beak: '#1b1b1b', head: '#2f9a5e', throat: '#c8102e' },
    wingspan: 0.11,
    speed: 7,
    agility: 3.6,
    shape: { wing: 1.1, tail: 0.75, beak: 3.2 },
    canHover: true,
    flapRate: 4,
  },
  { id: 'mesange', name: 'Mésange bleue', colors: { back: '#6f9a3a', belly: '#f2d13c', wings: '#3f78c9', beak: '#2b2b2b', head: '#3f78c9' }, wingspan: 0.19, speed: 4.5, agility: 2.9 },
  { id: 'rougegorge', name: 'Rouge-gorge', colors: { back: '#8a6a45', belly: '#e0662f', wings: '#76583a', beak: '#2b2b2b' }, wingspan: 0.21, speed: 4.5, agility: 2.8 },
  { id: 'hirondelle', name: 'Hirondelle', colors: { back: '#1d2a55', belly: '#f3ece0', wings: '#18213f', beak: '#1a1a1a' }, wingspan: 0.3, speed: 9, agility: 3, shape: { wing: 1.15, tail: 1.5 } },
  { id: 'pie', name: 'Pie bavarde', colors: { back: '#16181d', belly: '#f4f4f4', wings: '#1f3d6b', beak: '#111111' }, wingspan: 0.55, speed: 7, agility: 2.3, shape: { tail: 1.9 } },
  { id: 'hulotte', name: 'Chouette hulotte', colors: { back: '#8b6b4f', belly: '#c9ab88', wings: '#6e5139', beak: '#d8c79a' }, wingspan: 0.95, speed: 6, agility: 1.9 },
  { id: 'buse', name: 'Buse variable', colors: { back: '#6b4a2e', belly: '#e8dcc6', wings: '#5a3d25', beak: '#d9b23a' }, wingspan: 1.2, speed: 10, agility: 1.5, shape: { wing: 1.15 } },
  { id: 'gypaete', name: 'Gypaète barbu', colors: { back: '#3a3d42', belly: '#d9894a', wings: '#2c2f34', beak: '#8f8a80', head: '#ead9b8' }, wingspan: 2.7, speed: 13, agility: 1.1, shape: { wing: 1.35, tail: 1.7 } },
];

export const DECORS: readonly DecorSpec[] = [
  { id: 'maison', name: 'La maison', emoji: '🏠', sky: '#a9d6f2', fog: '#d6eaf5', ground: '#6f9150', props: ['#3f7d32', '#5b9b3c', '#4c8a3a'], density: 70, hills: 0, model: 'maison' },
  { id: 'jardin', name: 'Le jardin', emoji: '🏡', sky: '#9fd3f5', fog: '#cfe8f7', ground: '#6fae4b', props: ['#3f7d32', '#5b9b3c', '#d98ab0'], density: 90, hills: 4, water: '#4a9bc0' },
  { id: 'foret', name: 'La forêt', emoji: '🌲', sky: '#b5d8e8', fog: '#c7dccf', ground: '#4c7a3a', props: ['#244d2a', '#2f6334', '#3b7a3e'], density: 260, hills: 10 },
  { id: 'montagne', name: 'La montagne', emoji: '⛰️', sky: '#8ec5f0', fog: '#dbe9f4', ground: '#8a9a6a', props: ['#8f8f8f', '#a7a7a0', '#2f5d34'], density: 120, hills: 60 },
  { id: 'mer', name: 'Le bord de mer', emoji: '🌊', sky: '#a6dcf7', fog: '#e3f3fb', ground: '#e8d39a', props: ['#c9b27a', '#7aa860', '#b0aaa0'], density: 50, hills: 6, water: '#3b8fc4' },
  { id: 'nuit', name: 'La nuit étoilée', emoji: '🌙', sky: '#121a3a', fog: '#1b2550', ground: '#1f3a2a', props: ['#16301f', '#22402a', '#3a3a52'], density: 150, hills: 8, night: true },
];

export const birdById = (id: string): BirdSpec => BIRDS.find((b) => b.id === id) ?? BIRDS[0];
export const decorById = (id: string): DecorSpec => DECORS.find((d) => d.id === id) ?? DECORS[0];

/** Élément suivant / précédent dans une liste, en boucle (pour la croix de la manette). */
export function cycle<T extends { id: string }>(list: readonly T[], id: string, step: number): string {
  const i = Math.max(0, list.findIndex((x) => x.id === id));
  return list[(((i + step) % list.length) + list.length) % list.length].id;
}
