// Oiseaux et décors sélectionnables. Pour l'instant les modèles 3D sont construits en code
// (formes simples low-poly) à partir de ces couleurs ; on pourra les remplacer par des fichiers .glb.

export interface BirdSpec {
  id: string;
  name: string;
  /** Couleurs : dos, ventre, ailes, bec, et tête si différente du dos. */
  colors: {
    back: string;
    belly: string;
    wings: string;
    beak: string;
    head?: string;
    throat?: string;
    /** Calotte (dessus de la tête). */
    cap?: string;
    /** Joues / face. */
    face?: string;
    /** Bandeau sur l'œil (ou « barbe » du gypaète). */
    mask?: string;
    /** Poitrine. */
    chest?: string;
    /** Rémiges primaires (bout des ailes). */
    primaries?: string;
    /** Barre alaire claire. */
    wingBar?: string;
    /** Queue, si différente des ailes. */
    tail?: string;
    /** Pattes (sinon couleur du bec). */
    legs?: string;
  };
  /** Envergure réelle en mètres : fixe la taille de l'oiseau dans le monde, la caméra et le champ de vision. */
  wingspan: number;
  /** Longueur réelle du bec au bout de la queue (m), pour les oiseaux dessinés sans modèle Blender. */
  length?: number;
  /** Vitesse de croisière (m/s) et agilité (vitesse de virage, rad/s). */
  speed: number;
  agility: number;
  /** Silhouette : longueur relative des ailes, de la queue et du bec (1 = passereau). */
  shape?: {
    wing?: number;
    tail?: number;
    beak?: number;
    /** Queue fourchue (hirondelle) : profondeur de la fourche, 0 à 1. */
    fork?: number;
    /** Bouts d'ailes « digités » des grands planeurs (buse, gypaète). */
    fingers?: boolean;
    /** Bec crochu (rapaces). */
    hooked?: boolean;
    /** Taille relative de la tête (chouette : grosse tête ronde). */
    head?: number;
    /** Disque facial (chouette). */
    disc?: boolean;
  };
  /** Sait faire du sur place (touche Maj). */
  canHover?: boolean;
  /** Vitesse de battement relative (1 = passereau). */
  flapRate?: number;
  /** Modèle détaillé réalisé dans Blender (public/oiseaux/<nom>-pc.glb et <nom>-mobile.glb). */
  model?: string;
  /** Animal terrestre (chat) : marche, court, saute ; `wingspan` est alors sa taille (longueur du corps, m). */
  walker?: boolean;
  /** Araignée : grimpe aux murs et au plafond, tire des fils de soie pour se balancer (`wingspan` = envergure des pattes). */
  climber?: boolean;
  /** Voit dans le noir (chouette) : cône de vision comme une lampe torche la nuit (visionNocturne.ts). */
  nightVision?: boolean;
  /** Nage (nage.ts) : « poisson » ne vit que sous l'eau (cartes avec de l'eau) ; « plongeur » vole et plonge. */
  swimmer?: 'poisson' | 'plongeur';
  /** Personnage humain (humain.ts) : marche sur deux jambes ; `height` = taille réelle (m). */
  human?: 'robin' | 'justine';
  height?: number;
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
  /** Carte dessinée dans le style de la charte graphique (maisonCharte.ts) : toutes qualités, jamais « réaliste ». */
  charte?: boolean;
  /** Une ligne de description (écran de choix de la carte). */
  desc?: string;
}

export const BIRDS: readonly BirdSpec[] = [
  {
    id: 'colibri',
    model: 'colibri',
    name: 'Colibri',
    colors: { back: '#2f9a5e', belly: '#e9e6dc', wings: '#3b4440', beak: '#1b1b1b', head: '#2f9a5e', throat: '#c8102e', chest: '#f2efe6', primaries: '#2c302e', tail: '#2a5e45', legs: '#2a2a2a' },
    wingspan: 0.11,
    length: 0.085,
    speed: 7,
    agility: 3.6,
    shape: { wing: 1.1, tail: 0.75, beak: 3.2, head: 1.05 },
    canHover: true,
    flapRate: 4,
  },
  { id: 'mesange', model: 'mesange', name: 'Mésange bleue', colors: { back: '#7d9b4a', belly: '#f1d23a', wings: '#3f78c9', beak: '#2b2b2b', head: '#3f78c9', cap: '#2f6fd0', face: '#f6f6f2', mask: '#1d2340', throat: '#1d2340', primaries: '#2b4f8a', wingBar: '#f2f2ee', tail: '#3a6cb8', legs: '#5d6c80' }, wingspan: 0.19, length: 0.115, speed: 4.5, agility: 2.9 },
  { id: 'rougegorge', name: 'Rouge-gorge', colors: { back: '#86704f', belly: '#ece6da', wings: '#7a6243', beak: '#2b2b2b', head: '#86704f', face: '#e0662f', throat: '#e0662f', chest: '#e0662f', primaries: '#5e4a33', legs: '#7a5a44' }, wingspan: 0.21, length: 0.14, speed: 4.5, agility: 2.8 },
  { id: 'hirondelle', name: 'Hirondelle', colors: { back: '#1c2b5c', belly: '#f3ece0', wings: '#18213f', beak: '#1a1a1a', head: '#1c2b5c', face: '#1c2b5c', throat: '#a8322a', primaries: '#11172b', tail: '#141d3b', legs: '#2a2a2a' }, wingspan: 0.3, length: 0.19, speed: 9, agility: 3, shape: { wing: 1.15, tail: 1.6, fork: 0.8 } },
  { id: 'pie', name: 'Pie bavarde', colors: { back: '#15171c', belly: '#f6f6f6', wings: '#1f3f6e', beak: '#111111', head: '#15171c', throat: '#15171c', chest: '#15171c', primaries: '#f2f2f2', wingBar: '#f6f6f6', tail: '#1d4a4a', legs: '#151515' }, wingspan: 0.55, length: 0.45, speed: 7, agility: 2.3, shape: { tail: 2.1 } },
  { id: 'hulotte', model: 'hulotte', name: 'Chouette hulotte', colors: { back: '#7f5f45', belly: '#cfb08c', wings: '#6e5139', beak: '#d8c79a', head: '#7f5f45', face: '#c9ab88', primaries: '#5a4230', wingBar: '#b89a78', legs: '#c9b79a' }, wingspan: 0.95, length: 0.38, speed: 6, agility: 1.9, nightVision: true, shape: { head: 1.5, disc: true, hooked: true, tail: 0.8 } },
  { id: 'buse', name: 'Buse variable', colors: { back: '#5f4128', belly: '#eadfca', wings: '#5a3d25', beak: '#3a3a3a', head: '#6b4a2e', chest: '#7a5636', primaries: '#2e2219', tail: '#8a6a4a', legs: '#e3b938' }, wingspan: 1.2, length: 0.54, speed: 10, agility: 1.5, shape: { wing: 1.15, fingers: true, hooked: true } },
  { id: 'gypaete', model: 'gypaete', name: 'Gypaète barbu', colors: { back: '#3a3d42', belly: '#d98a4a', wings: '#2c2f34', beak: '#8f8a80', head: '#ead9b8', face: '#ead9b8', mask: '#111111', chest: '#d98a4a', primaries: '#1e2024', tail: '#2c2f34', legs: '#8a8a88' }, wingspan: 2.7, length: 1.1, speed: 13, agility: 1.1, shape: { wing: 1.35, tail: 1.7, fingers: true, hooked: true } },
  {
    id: 'chat',
    model: 'chat',
    name: 'Chat tigré',
    colors: { back: '#7f7c77', belly: '#d0cabe', wings: '#34312e', beak: '#a8716f', legs: '#a8a49c' },
    wingspan: 0.5,
    speed: 0.9, // marche ; course ×4,2
    agility: 2.8,
    walker: true,
  },
  { id: 'cincle', name: 'Cincle plongeur', swimmer: 'plongeur', colors: { back: '#3b3431', belly: '#5a3524', wings: '#2f2a28', beak: '#1a1a1a', head: '#5a4234', throat: '#f4f1ea', chest: '#f4f1ea', primaries: '#262220', tail: '#2c2725', legs: '#a08870' }, wingspan: 0.28, length: 0.18, speed: 6.5, agility: 2.6, shape: { tail: 0.55, wing: 0.9 } },
  {
    id: 'shubunkin',
    name: 'Poisson rouge shubunkin',
    swimmer: 'poisson',
    colors: { back: '#e0442a', belly: '#f4f1ea', wings: '#d8dfe8', beak: '#e0442a', tail: '#e0442a' },
    wingspan: 0.08, // largeur avec les nageoires ; longueur 16 cm avec la queue
    length: 0.16,
    speed: 1.2, // nage tranquille ; coups de queue jusqu'à ×2,5
    agility: 3,
  },
  {
    id: 'araignee',
    name: 'Araignée',
    colors: { back: '#5e4430', belly: '#3b2a1e', wings: '#9c7c58', beak: '#2e2117', legs: '#5a412d' },
    wingspan: 0.07, // tégénaire : 7 cm de pattes, corps de 1,5 cm
    speed: 0.3, // marche ; course ×3
    agility: 3.2,
    walker: true,
    climber: true,
  },
  {
    id: 'robin',
    name: 'Robin',
    human: 'robin',
    model: 'robin',
    colors: { back: '#22407e', belly: '#a9c8ee', wings: '#22407e', beak: '#8a5634', legs: '#a06a42' },
    height: 1.85,
    wingspan: 0.5, // largeur d'épaules
    speed: 1.4, // marche ; course ×3,2
    agility: 2.4,
    walker: true,
  },
  {
    id: 'justine',
    name: 'Justine',
    human: 'justine',
    model: 'justine',
    colors: { back: '#e79aa9', belly: '#f4f2ee', wings: '#f4f2ee', beak: '#4a2f22', legs: '#16161a' },
    height: 1.65,
    wingspan: 0.42,
    speed: 1.35,
    agility: 2.5,
    walker: true,
  },
];

export const DECORS: readonly DecorSpec[] = [
  { id: 'maison', name: 'La maison', emoji: '🏠', sky: '#a9d6f2', fog: '#d6eaf5', ground: '#6f9150', props: ['#3f7d32', '#5b9b3c', '#4c8a3a'], density: 70, hills: 0, model: 'maison', charte: true, desc: 'Le jardin, la maison et tout le quartier' },
  { id: 'parc', name: 'Le parc', emoji: '🌳', sky: '#9fd3f5', fog: '#d4eaf5', ground: '#7dbb4f', props: ['#3f7d32', '#5b9b3c', '#4f8f3a'], density: 0, hills: 2, water: '#4f9ab8', desc: 'Pelouses, lac et grands arbres' },
  { id: 'foret', name: 'La forêt', emoji: '🌲', sky: '#b5d8e8', fog: '#c7dccf', ground: '#4c7a3a', props: ['#244d2a', '#2f6334', '#3b7a3e'], density: 260, hills: 10, desc: 'Sous-bois, clairières et sangliers' },
  { id: 'montagne', name: 'La montagne', emoji: '⛰️', sky: '#8ec5f0', fog: '#dbe9f4', ground: '#8a9a6a', props: ['#8f8f8f', '#a7a7a0', '#2f5d34'], density: 120, hills: 60, desc: 'Sommets, bouquetins et thermiques' },
  { id: 'mer', name: 'Le bord de mer', emoji: '🌊', sky: '#a6dcf7', fog: '#e3f3fb', ground: '#e8d39a', props: ['#c9b27a', '#7aa860', '#b0aaa0'], density: 50, hills: 6, water: '#3b8fc4', desc: 'Plage, récifs et crabes à éviter' },
  { id: 'canyon', name: 'Le grand canyon', emoji: '🏜️', sky: '#8fc3ec', fog: '#f0d7b0', ground: '#c47a46', props: ['#4d7a3a', '#9a4a2c'], density: 0, hills: 0, water: '#3f9aa8', desc: 'Un labyrinthe de roche et son oasis' },
  { id: 'nuit', name: 'La nuit étoilée', emoji: '🌙', sky: '#121a3a', fog: '#1b2550', ground: '#1f3a2a', props: ['#16301f', '#22402a', '#3a3a52'], density: 150, hills: 8, night: true, desc: 'Les étoiles, les lucioles et la chouette' },
];

export const birdById = (id: string): BirdSpec => BIRDS.find((b) => b.id === id) ?? BIRDS[0];
export const decorById = (id: string): DecorSpec => DECORS.find((d) => d.id === id) ?? DECORS[0];

/** Élément suivant / précédent dans une liste, en boucle (pour la croix de la manette). */
export function cycle<T extends { id: string }>(list: readonly T[], id: string, step: number): string {
  const i = Math.max(0, list.findIndex((x) => x.id === id));
  return list[(((i + step) % list.length) + list.length) % list.length].id;
}
