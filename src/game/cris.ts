// Cri de chaque animal (touche « Crier ») : une petite partition, jouée par ambiance.ts (synthèse Web Audio).
// Pur : durées et hauteurs approchées des vrais chants (kHz pour les petits oiseaux, graves pour la chouette).

export interface Note {
  /** Hauteur au début et à la fin (Hz), durée et silence qui suit (s). */
  f0: number;
  f1: number;
  dur: number;
  gap: number;
  /** Vibrato : profondeur (Hz) et vitesse (Hz). */
  vib?: [number, number];
}
export interface Cri {
  wave: OscillatorType;
  notes: Note[];
  gain: number;
  /** Part de bruit (voix rauque : pie, gypaète). */
  rough?: number;
  /** Filtre qui s'ouvre puis se ferme (miaulement). */
  mouth?: boolean;
  /** Portée (m) : les animaux farouches plus près que ça s'enfuient. */
  range: number;
  label: string;
}

const n = (f0: number, f1: number, dur: number, gap = 0.04, vib?: [number, number]): Note => ({ f0, f1, dur, gap, vib });
const rep = (k: number, ...x: Note[]): Note[] => Array.from({ length: k }, () => x).flat();

const CRIS: Record<string, Cri> = {
  mesange: { wave: 'sine', gain: 0.2, range: 10, label: 'Chanter', notes: [n(7200, 6900, 0.11), n(6700, 6500, 0.11), ...rep(6, n(5200, 4700, 0.035, 0.025))] },
  rougegorge: { wave: 'sine', gain: 0.18, range: 10, label: 'Chanter', notes: [n(4200, 5200, 0.16), n(6200, 5600, 0.08), n(3600, 3300, 0.2, 0.03, [180, 28]), n(5400, 6400, 0.1), n(4300, 2900, 0.24)] },
  hirondelle: { wave: 'sine', gain: 0.17, range: 10, label: 'Gazouiller', notes: [...rep(4, n(4200, 5600, 0.05, 0.03), n(3700, 3000, 0.05, 0.03)), n(3400, 3000, 0.3, 0, [350, 34])] },
  colibri: { wave: 'sine', gain: 0.13, range: 6, label: 'Pépier', notes: rep(6, n(8800, 7300, 0.03, 0.045)) },
  cincle: { wave: 'sine', gain: 0.2, range: 10, label: 'Crier', notes: rep(3, n(5600, 5200, 0.07, 0.06)) },
  pie: { wave: 'sawtooth', gain: 0.13, rough: 0.6, range: 22, label: 'Jacasser', notes: rep(8, n(1900, 1500, 0.055, 0.035)) },
  hulotte: { wave: 'sine', gain: 0.32, range: 25, label: 'Hululer', notes: [n(760, 820, 0.45, 0.55), n(740, 740, 0.1, 0.12), n(820, 700, 1.1, 0, [28, 13])] },
  buse: { wave: 'triangle', gain: 0.2, range: 35, label: 'Crier', notes: [n(2500, 2900, 0.1, 0), n(2900, 1700, 0.75, 0)] },
  gypaete: { wave: 'triangle', gain: 0.17, rough: 0.2, range: 40, label: 'Siffler', notes: [n(2700, 3300, 0.25, 0.05, [90, 18]), n(3200, 2400, 0.6, 0)] },
  chat: { wave: 'sawtooth', gain: 0.14, mouth: true, range: 9, label: 'Miauler', notes: [n(520, 760, 0.2, 0), n(760, 480, 0.42, 0)] },
  robin: { wave: 'sine', gain: 0.2, range: 30, label: 'Siffler', notes: [n(1500, 2500, 0.22, 0.07), n(1700, 1500, 0.12, 0), n(1500, 2700, 0.3, 0)] },
  justine: { wave: 'sine', gain: 0.2, range: 30, label: 'Siffler', notes: [n(1700, 2800, 0.22, 0.07), n(1900, 1700, 0.12, 0), n(1700, 3000, 0.3, 0)] },
};

/** Le cri d'un animal, ou null (l'araignée et le poisson sont muets). */
export const criOf = (birdId: string): Cri | null => CRIS[birdId] ?? null;

export const criLength = (c: Cri) => c.notes.reduce((s, x) => s + x.dur + x.gap, 0);
