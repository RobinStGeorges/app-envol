// Charte graphique d'Envol : palette de 15 couleurs et ambiances des quatre heures.
// Source unique : matières, brumes, lumières et interface de la scène test y puisent toutes.
import * as THREE from 'three';

export const PALETTE = {
  herbeSoleil: '#A8C66C',
  feuillage: '#5E9A5B',
  feuillageProfond: '#2F6B55',
  terre: '#C9A47C',
  ecorce: '#7B5B4A',
  roche: '#B8B2C6',
  eauClaire: '#7FD1C7',
  eauProfonde: '#2E6F93',
  ciel: '#6FA9E0',
  horizon: '#DDEBF2',
  soleil: '#FFE2B0',
  ombre: '#4A4E86',
  accent: '#FFB648',
  creme: '#FFF7EA',
  encre: '#2C3150',
} as const;

export type Heure = 'aube' | 'jour' | 'couchant' | 'nuit';
export const HEURES: Heure[] = ['aube', 'jour', 'couchant', 'nuit'];
export const NOM_HEURE: Record<Heure, string> = { aube: 'Aube', jour: 'Jour', couchant: 'Couchant', nuit: 'Nuit' };

/** Ambiance d'une heure : couleurs (sRGB), lumière, brume, étalonnage de l'image. */
export interface Ambiance {
  hautCiel: string;
  horizon: string;
  soleil: string;
  brume: string;
  ombre: string;
  /** Direction d'où vient la lumière (soleil ou lune), repère du monde. */
  dir: [number, number, number];
  /** Intensités : lumière directe, lumière du ciel. */
  forceSoleil: number;
  forceCiel: number;
  brumeDebut: number;
  brumeFin: number;
  /** Brume au ras du sol : quantité (0..1). */
  brumeSol: number;
  /** Étalonnage (couleurs d'écran) : relevé des ombres, gain des lumières, saturation, contraste. */
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contraste: number;
  /** 0 de jour, 1 la nuit (étoiles, aurore, lucioles, fenêtres allumées). */
  nuit: number;
}

export const AMBIANCES: Record<Heure, Ambiance> = {
  aube: {
    hautCiel: '#8FA7D6', horizon: '#F6C7B6', soleil: '#FFD3B0', brume: '#E9C9D0', ombre: '#6A6AA8',
    dir: [0.82, 0.2, -0.54], forceSoleil: 2.1, forceCiel: 1.75, brumeDebut: 28, brumeFin: 150, brumeSol: 0.45,
    lift: [0.05, 0.03, 0.08], gain: [1.03, 0.99, 0.98], saturation: 1.04, contraste: 1.02, nuit: 0,
  },
  jour: {
    hautCiel: '#6FA9E0', horizon: '#DDEBF2', soleil: '#FFF1D6', brume: '#CFE3EE', ombre: '#4A5A96',
    dir: [0.34, 0.8, 0.5], forceSoleil: 2.4, forceCiel: 1.65, brumeDebut: 30, brumeFin: 180, brumeSol: 0.16,
    lift: [0.012, 0.02, 0.04], gain: [1.0, 1.0, 0.985], saturation: 1.08, contraste: 1.04, nuit: 0,
  },
  couchant: {
    hautCiel: '#5B5FA8', horizon: '#FF9E6B', soleil: '#FFC08E', brume: '#E8A58F', ombre: '#5A4A8A',
    dir: [-0.86, 0.15, -0.48], forceSoleil: 2.2, forceCiel: 1.75, brumeDebut: 34, brumeFin: 175, brumeSol: 0.25,
    lift: [0.05, 0.02, 0.08], gain: [1.03, 0.98, 0.95], saturation: 1.06, contraste: 1.04, nuit: 0,
  },
  nuit: {
    hautCiel: '#0F1838', horizon: '#24376B', soleil: '#BFD4FF', brume: '#1E2D5A', ombre: '#0B1230',
    dir: [-0.42, 0.62, 0.66], forceSoleil: 1.0, forceCiel: 1.05, brumeDebut: 16, brumeFin: 120, brumeSol: 0.34,
    lift: [0.015, 0.035, 0.1], gain: [0.86, 0.94, 1.08], saturation: 0.9, contraste: 1.0, nuit: 1,
  },
};

/** Ambiance en cours, interpolée entre deux heures (fondu de 1,5 s). */
export interface AmbianceVive {
  hautCiel: THREE.Color;
  horizon: THREE.Color;
  soleil: THREE.Color;
  brume: THREE.Color;
  ombre: THREE.Color;
  dir: THREE.Vector3;
  forceSoleil: number;
  forceCiel: number;
  brumeDebut: number;
  brumeFin: number;
  brumeSol: number;
  lift: THREE.Vector3;
  gain: THREE.Vector3;
  saturation: number;
  contraste: number;
  nuit: number;
}

const col = (h: string) => new THREE.Color(h);

export function vive(a: Ambiance): AmbianceVive {
  return {
    hautCiel: col(a.hautCiel),
    horizon: col(a.horizon),
    soleil: col(a.soleil),
    brume: col(a.brume),
    ombre: col(a.ombre),
    dir: new THREE.Vector3(...a.dir).normalize(),
    forceSoleil: a.forceSoleil,
    forceCiel: a.forceCiel,
    brumeDebut: a.brumeDebut,
    brumeFin: a.brumeFin,
    brumeSol: a.brumeSol,
    lift: new THREE.Vector3(...a.lift),
    gain: new THREE.Vector3(...a.gain),
    saturation: a.saturation,
    contraste: a.contraste,
    nuit: a.nuit,
  };
}

/** Mélange de deux ambiances (t = 0 : a, t = 1 : b), écrit dans `out`. Pur. */
export function melange(a: AmbianceVive, b: AmbianceVive, t: number, out: AmbianceVive): AmbianceVive {
  const k = Math.min(1, Math.max(0, t));
  for (const key of ['hautCiel', 'horizon', 'soleil', 'brume', 'ombre'] as const) out[key].copy(a[key]).lerp(b[key], k);
  out.dir.copy(a.dir).lerp(b.dir, k).normalize();
  for (const key of ['forceSoleil', 'forceCiel', 'brumeDebut', 'brumeFin', 'brumeSol', 'saturation', 'contraste', 'nuit'] as const)
    out[key] = a[key] + (b[key] - a[key]) * k;
  out.lift.copy(a.lift).lerp(b.lift, k);
  out.gain.copy(a.gain).lerp(b.gain, k);
  return out;
}

/** Couleur d'écran (sRGB 0..1) d'une couleur three.js. */
export function ecran(c: THREE.Color, out = new THREE.Vector3()): THREE.Vector3 {
  const t = { r: 0, g: 0, b: 0 };
  c.getRGB(t, THREE.SRGBColorSpace);
  return out.set(t.r, t.g, t.b);
}

// ---------------------------------------------------------------------------------------------
// Harmonisation des couleurs de la maquette (sRGB 0..255) vers la charte. Pur, testé.

/** Teinte (degrés), saturation et valeur (0..1). */
export function hsv(r: number, g: number, b: number): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === R) h = ((G - B) / d) % 6;
    else if (mx === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}

function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mixRgb = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/**
 * Rapproche une couleur de la maquette de la charte : verts vers les verts de la palette, gris vers la roche
 * lavande, blancs vers la crème, noirs vers l'encre (jamais de noir pur), saturation plafonnée.
 */
export function harmonise(r: number, g: number, b: number): [number, number, number] {
  const [h, s, v] = hsv(r, g, b);
  const src: [number, number, number] = [r, g, b];
  // Verts (pelouses, feuillages) : herbe au soleil pour les clairs, feuillage pour les moyens.
  if (h >= 55 && h <= 165 && s > 0.12) {
    const cible = v > 0.62 ? hex(PALETTE.herbeSoleil) : v > 0.4 ? hex(PALETTE.feuillage) : hex(PALETTE.feuillageProfond);
    return mixRgb(src, cible, 0.75);
  }
  // Blancs et très clairs peu saturés : crème chaude.
  if (v > 0.86 && s < 0.14) return mixRgb(src, hex(PALETTE.creme), 0.7);
  // Noirs et très sombres : ardoise douce (jamais de noir pur).
  if (v < 0.2) return mixRgb(src, [78, 82, 99], 0.45);
  // Gris : clairs vers la crème (murs), moyens vers la roche lavande, sombres vers l'ardoise.
  if (s < 0.12) return v > 0.62 ? mixRgb(src, hex(PALETTE.creme), 0.38) : v > 0.36 ? mixRgb(src, hex(PALETTE.roche), 0.3) : mixRgb(src, [78, 82, 99], 0.35);
  // Bleus (eau, piscine, volets peints) : vers l'eau claire ou profonde.
  if (h >= 175 && h <= 250) return mixRgb(src, v > 0.55 ? hex(PALETTE.eauClaire) : hex(PALETTE.eauProfonde), 0.45);
  // Bruns et beiges : vers la terre ou l'écorce, en gardant leur teinte.
  if (h >= 15 && h < 55) return mixRgb(src, v > 0.55 ? hex(PALETTE.terre) : hex(PALETTE.ecorce), 0.3);
  // Rouges et orangés (tuiles, store) : saturation plafonnée, un peu plus chauds.
  const cap = Math.min(1, 0.58 / Math.max(s, 1e-3));
  if (s > 0.58) {
    const l = v * 255;
    return mixRgb(src, [l, l * 0.82, l * 0.72], 1 - cap);
  }
  return src;
}

// ---------------------------------------------------------------------------------------------
// Ambiance du jeu : l'heure qui passe (20 min par jour) et la météo (ciel.ts) donnent l'ambiance, en
// mélangeant les quatre heures de la charte. Pur, testé.

/** Ce que l'ambiance lit de l'état du ciel (SkyState de ciel.ts). */
export interface CielLu {
  time: number;
  sun: [number, number, number];
  daylight: number;
  warmth: number;
  overcast: number;
  fog: number;
  rain: number;
}

const BASES = { aube: vive(AMBIANCES.aube), jour: vive(AMBIANCES.jour), couchant: vive(AMBIANCES.couchant), nuit: vive(AMBIANCES.nuit) };
/** Couleurs d'un ciel couvert (le jour). */
const GRIS = { hautCiel: col('#9DA8B8'), horizon: col('#CDD2D9'), brume: col('#C4CAD2'), soleil: col('#E9E7E2'), ombre: col('#58607E') };
const tmpA = vive(AMBIANCES.jour);
const tmpC = new THREE.Color();
const lune = new THREE.Vector3(), soleilV = new THREE.Vector3();
const qArc = new THREE.Quaternion(), qK = new THREE.Quaternion();

/** Une ambiance vide, à remplir par `ambianceDuCiel`. */
export const nouvelleAmbiance = (): AmbianceVive => vive(AMBIANCES.jour);

const lisse = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Ambiance pour un état du ciel : jour → aube ou couchant quand le soleil est bas (selon le matin ou le soir)
 * → nuit ; lumière venant du soleil (jamais rasante au point de noircir le sol) ou de la lune ; temps couvert,
 * brume et pluie ternissent les couleurs, la lumière directe et rapprochent la brume.
 */
export function ambianceDuCiel(s: CielLu, out: AmbianceVive): AmbianceVive {
  const chaud = s.time < 0.5 ? BASES.aube : BASES.couchant;
  melange(BASES.jour, chaud, lisse(0, 0.8, s.warmth), tmpA);
  melange(tmpA, BASES.nuit, Math.pow(1 - s.daylight, 1.15), out);
  // Direction : le soleil le jour, la lune (en face) la nuit, en fondu autour de l'horizon.
  soleilV.set(s.sun[0], Math.max(s.sun[1], 0.14), s.sun[2]).normalize();
  lune.set(-s.sun[0], Math.abs(s.sun[1]) * 0.6 + 0.3, -s.sun[2]).normalize();
  const k = lisse(-0.2, 0.1, s.sun[1]);
  // Arc régulier de la lune au soleil (par le haut du ciel) : la lumière tourne à vitesse constante.
  qArc.setFromUnitVectors(lune, soleilV);
  qK.identity().slerp(qArc, k);
  out.dir.copy(lune).applyQuaternion(qK).normalize();
  // Au passage de l'horizon, la lumière directe faiblit (pas d'ombres qui pivotent en pleine force).
  out.forceSoleil *= 0.35 + 0.65 * Math.abs(2 * k - 1);
  // Temps couvert : couleurs vers le gris (assombri la nuit), lumière directe plus faible, ciel un peu plus fort.
  const oc = Math.min(1, Math.max(0, s.overcast));
  if (oc > 0) {
    const jourK = 0.2 + 0.8 * s.daylight;
    for (const key of ['hautCiel', 'horizon', 'brume', 'soleil', 'ombre'] as const) {
      tmpC.copy(GRIS[key]).multiplyScalar(jourK);
      out[key].lerp(tmpC, oc * (key === 'soleil' ? 0.8 : 0.7));
    }
    out.forceSoleil *= 1 - 0.65 * oc;
    out.forceCiel *= 1 + 0.12 * oc;
    out.saturation *= 1 - 0.22 * oc;
    out.contraste *= 1 - 0.05 * oc;
  }
  // Brume (météo) : plus proche et plus épaisse au sol.
  const f = Math.min(1, Math.max(0.2, s.fog));
  out.brumeDebut *= f;
  out.brumeFin *= 0.35 + 0.65 * f;
  out.brumeSol = Math.min(0.9, out.brumeSol + (1 - f) * 0.35);
  // Pluie : image un peu plus sombre et moins saturée.
  if (s.rain > 0) {
    out.gain.multiplyScalar(1 - 0.06 * s.rain);
    out.saturation *= 1 - 0.1 * s.rain;
  }
  return out;
}
