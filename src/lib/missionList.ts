// Liste des missions (sans Three.js) : titres, objectifs, animal requis, et l'animal que chaque mission
// débloque. Le menu d'accueil et le choix de l'animal n'ont besoin que de ça ; le code des missions
// (repères dans la scène, suivi) est dans game/missions.ts, chargé avec le jeu.
//
// Progression : on commence avec la mésange, le chat, Robin et Justine ; chaque animal se débloque en réussissant une
// mission (par exemple, le chat qui va du jardin au grenier débloque l'araignée).
import type { MissionRecord } from './missions';

export type MissionNeed = 'tous' | 'oiseau' | 'chat' | 'chouette' | 'nageur' | 'nicheur' | 'colibri' | 'hirondelle' | 'pie' | 'gypaete' | 'humain';

export interface MissionInfo {
  id: string;
  decor: string;
  title: string;
  /** Ce qu'il faut faire, en une ou deux phrases. */
  goal: string;
  need: MissionNeed;
  /** Chronométrée : le meilleur temps est gardé. */
  timed?: boolean;
  /** Animal débloqué quand la mission est réussie. */
  unlocks?: string;
}

export const MISSION_INFO: MissionInfo[] = [
  { id: 'maison-nids', decor: 'maison', title: 'Les 5 nids cachés', goal: 'Cinq nids sont cachés autour de la maison et chez les voisins (cheminées, avant-toit, grenier, fond du jardin). Approche-toi de chacun.', need: 'oiseau', unlocks: 'rougegorge' },
  { id: 'maison-grenier', decor: 'maison', title: 'Du jardin au grenier', goal: 'Le chat part du jardin : entre dans la maison par le rez-de-chaussée, puis monte jusqu’au grenier en passant par l’intérieur.', need: 'chat', unlocks: 'araignee' },
  { id: 'maison-nid', decor: 'maison', title: 'Bâtir le nid', goal: 'C’est le printemps : ramasse des brindilles sur la pelouse (« Saisir ») et apporte-les une par une sous l’avant-toit, côté jardin. Il en faut 5.', need: 'nicheur', timed: true },
  { id: 'maison-souris', decor: 'maison', title: 'À pas de velours', goal: 'Trois souris trottinent dans le jardin. Approche en marchant : si tu cours, elles t’entendent. Puis « Saisir » d’un coup de patte.', need: 'chat' },
  { id: 'parc-cerf', decor: 'parc', title: 'Le cerf caché', goal: 'Un cerf se cache quelque part dans le parc. Trouve-le (approche-toi à moins de 10 m). Il s’enfuit si tu arrives trop vite…', need: 'tous', unlocks: 'pie' },
  { id: 'parc-lac', decor: 'parc', title: 'Le tour du lac en rase-mottes', goal: 'Fais un tour complet du lac en restant à moins de 3 m du sol ou de l’eau, sans toucher l’eau.', need: 'oiseau', timed: true, unlocks: 'hirondelle' },
  { id: 'parc-chien', decor: 'parc', title: 'Suivre un chien', goal: 'Suis un des chiens qui jouent sur les pelouses pendant 15 secondes, à moins de 12 m.', need: 'tous' },
  { id: 'parc-moucherons', decor: 'parc', title: 'La chasse aux moucherons', goal: 'L’hirondelle mange en volant : traverse les 12 nuages de moucherons au-dessus du lac, le plus vite possible.', need: 'hirondelle', timed: true },
  { id: 'parc-provisions', decor: 'parc', title: 'Les provisions de l’hiver', goal: 'La pie fait des réserves : ramasse 4 noix sur les pelouses et cache-les une par une au pied de l’arbre marqué.', need: 'pie', timed: true },
  { id: 'parc-dechets', decor: 'parc', title: 'Un parc tout propre', goal: 'Ramasse les 6 canettes oubliées sur l’herbe, puis va les jeter dans la corbeille près du kiosque.', need: 'humain', timed: true },
  { id: 'foret-slalom', decor: 'foret', title: 'Slalom entre les arbres', goal: 'Passe dans les 10 anneaux, dans l’ordre (le suivant est doré), le plus vite possible.', need: 'oiseau', timed: true, unlocks: 'colibri' },
  { id: 'foret-pic', decor: 'foret', title: 'Où est le pic ?', goal: 'Un pic tambourine sur un tronc quelque part. Guide-toi au son (à gauche, à droite, plus fort quand tu t’approches) et pose-toi près de lui.', need: 'tous', unlocks: 'hulotte' },
  { id: 'foret-traversee', decor: 'foret', title: 'Sous les branches', goal: 'De la lisière jusqu’au cœur de la forêt (la colonne de lumière), sans jamais monter au-dessus des arbres (6 m).', need: 'oiseau', timed: true },
  { id: 'foret-sangliers', decor: 'foret', title: 'Les sangliers de la nuit', goal: 'Il fait nuit : grâce à sa vision nocturne, la chouette doit repérer 3 sangliers (à moins de 15 m).', need: 'chouette' },
  { id: 'montagne-thermiques', decor: 'montagne', title: 'Le sommet sans un battement', goal: 'Monte jusqu’au plus haut sommet sans battre des ailes : seulement en planant et dans les courants d’air chaud.', need: 'oiseau', timed: true, unlocks: 'buse' },
  { id: 'montagne-bouquetins', decor: 'montagne', title: 'Les trois hardes', goal: 'Survole les trois hardes de bouquetins, à moins de 30 m au-dessus d’elles.', need: 'oiseau', unlocks: 'gypaete' },
  { id: 'montagne-plongeon', decor: 'montagne', title: 'Le grand plongeon', goal: 'Du plus haut sommet jusqu’au fond de la vallée (moins de 8 m du sol), en moins de 20 secondes.', need: 'oiseau', timed: true },
  { id: 'montagne-os', decor: 'montagne', title: 'Le casseur d’os', goal: 'Le gypaète se nourrit de moelle : saisis un os, monte à plus de 30 m, puis lâche-le pour qu’il se brise au sol. Casse 3 os.', need: 'gypaete' },
  { id: 'mer-peche', decor: 'mer', title: 'La pêche', goal: 'Une ombre sombre sous l’eau annonce un gros poisson : 5 s plus tard, il fait 3 sauts lents, tout droit dans la même direction. Place-toi sur sa route et attrape-le pendant un saut.', need: 'oiseau', unlocks: 'cincle' },
  { id: 'mer-perles', decor: 'mer', title: 'Les perles des crabes', goal: 'Au fond des récifs, des huîtres perlières sont gardées par des crabes. Récolte 3 perles : approche quand l’huître est ouverte… sans te faire pincer !', need: 'nageur', timed: true, unlocks: 'shubunkin' },
  { id: 'canyon-sortie', decor: 'canyon', title: 'La sortie du labyrinthe', goal: 'Une arche cachée au bord du canyon marque la sortie. Trouve-la par les gorges, sans survoler les murs.', need: 'tous', timed: true },
  { id: 'canyon-lezards', decor: 'canyon', title: 'Les lézards au soleil', goal: 'Trouve 3 lézards qui se chauffent au soleil (approche-toi à moins de 4 m).', need: 'tous' },
  { id: 'canyon-course', decor: 'canyon', title: 'Le tour de l’oasis', goal: 'Course : passe par les 4 portes au nord, à l’est, au sud et à l’ouest de l’oasis, par les gorges, puis reviens à l’oasis.', need: 'tous', timed: true },
  { id: 'canyon-nectar', decor: 'canyon', title: 'Le nectar de l’oasis', goal: 'Butine 6 fleurs autour de la mare : reste en vol sur place devant chacune, le temps de boire.', need: 'colibri', timed: true },
  { id: 'nuit-campagnols', decor: 'nuit', title: 'La chasse silencieuse', goal: 'La chouette attrape 3 campagnols. Son vol plané ne fait aucun bruit : finis ton approche sans battre des ailes, puis « Saisir ».', need: 'chouette' },
  { id: 'nuit-herissons', decor: 'nuit', title: 'Les hérissons', goal: 'Avec sa vision nocturne, la chouette doit retrouver 5 hérissons (à moins de 6 m).', need: 'chouette' },
  { id: 'nuit-chauvesouris', decor: 'nuit', title: 'Suivre une chauve-souris', goal: 'Suis une chauve-souris pendant 15 secondes, à moins de 10 m. Elles volent en zigzag…', need: 'oiseau' },
];

export const missionsFor = (decor: string) => MISSION_INFO.filter((m) => m.decor === decor);
export const missionInfo = (id: string) => MISSION_INFO.find((m) => m.id === id);

/** Animaux disponibles dès le début. */
export const STARTERS = ['mesange', 'chat', 'robin', 'justine'];

/** La mission qui débloque cet animal (aucune pour les animaux de départ). */
export const unlockMission = (birdId: string) => MISSION_INFO.find((m) => m.unlocks === birdId);

/** Animaux débloqués d'après les missions réussies. Pur. */
export function unlockedBirds(records: Record<string, MissionRecord>): Set<string> {
  const out = new Set(STARTERS);
  for (const m of MISSION_INFO) if (m.unlocks && records[m.id]?.done) out.add(m.unlocks);
  return out;
}

/** La mission est-elle jouable avec cet animal ? (pure) */
export function canPlay(def: Pick<MissionInfo, 'need'>, bird: { id: string; walker?: boolean; swimmer?: string; human?: string; wingspan?: number }): boolean {
  switch (def.need) {
    case 'tous':
      // Le poisson ne sort pas de l'eau : seulement les missions où il peut aller.
      return bird.swimmer !== 'poisson';
    case 'oiseau':
      return !bird.walker && bird.swimmer !== 'poisson';
    case 'chat':
      return bird.id === 'chat';
    case 'chouette':
      return bird.id === 'hulotte';
    case 'nageur':
      return !!bird.swimmer;
    case 'nicheur':
      // Petits oiseaux capables de porter une brindille (le colibri est trop léger).
      return !bird.walker && bird.swimmer !== 'poisson' && (bird.wingspan ?? 0) >= 0.15 && (bird.wingspan ?? 0) <= 0.6;
    case 'colibri':
    case 'hirondelle':
    case 'pie':
    case 'gypaete':
      return bird.id === def.need;
    case 'humain':
      return !!bird.human;
  }
}

export const NEED_LABEL: Record<MissionNeed, string> = {
  tous: 'tous les animaux',
  oiseau: 'un oiseau',
  chat: 'le chat',
  chouette: 'la chouette',
  nageur: 'un animal qui nage (poisson rouge, cincle)',
  nicheur: 'un petit oiseau (mésange, rouge-gorge, hirondelle, cincle, pie)',
  colibri: 'le colibri',
  hirondelle: 'l’hirondelle',
  pie: 'la pie',
  gypaete: 'le gypaète',
  humain: 'Robin ou Justine',
};
