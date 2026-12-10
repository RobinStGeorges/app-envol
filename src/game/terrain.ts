// Relief des décors : fonctions pures (testables), utilisées à la fois pour le maillage 3D
// et pour la collision de l'oiseau avec le sol.
import { canyonHeight } from './canyon';
import type { DecorSpec } from '../lib/catalog';

export const WORLD_RADIUS = 320;
export const CEILING = 140;

/** Générateur pseudo-aléatoire reproductible (le même décor à chaque partie). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Sol de la carte « maison », repris de la maquette (mètres, X vers l'est, Z vers le sud,
 * origine au coin nord-ouest du séjour) : jardin du fond surélevé de 0,8 m, terrasse au niveau du RDC,
 * jardin de devant et rue 2 m plus bas. Sous la maison : le sol du sous-sol (-2,2 m) ; les planchers
 * des étages sont des boîtes de collision.
 */
export function maisonGround(x: number, z: number): number {
  if (x > -0.3 && x < 7.5 && z > -0.3 && z < 9.7) return -2.2;
  // Jardin du fond 80 cm sous la terrasse (mur de soutènement, escalier de 6 marches face à la baie du séjour).
  if (z < -3.15) return -0.8;
  // Terrasse au niveau du RDC, seulement devant la façade nord ; à côté, le sol reste au niveau du jardin.
  if (z < -0.22) return x > -1 && x < 7.42 ? 0 : -0.8;
  // Côtés de la maison : pente régulière du niveau du jardin (-0,8) à celui de la rue (-2).
  if (z < 8.5) return -0.8 + (-1.2 * (z + 0.22)) / 8.72;
  return -2;
}

/**
 * Sol du quartier autour du terrain, recopié de la maquette (groupe VOISINS) :
 * côté rue (z > 14,2) au niveau de la rue (-2) ; jardins voisins au niveau de leur RDC (0) à l'avant,
 * au niveau des jardins du fond (-0,8) à l'arrière ; champ autour à -2,1.
 */
export function quartierGround(x: number, z: number): number {
  if (x > -2 && x < 12.1 && z > -29.55 && z < 14.2) return maisonGround(x, z);
  if (x < -60 || x > 60 || z < -62 || z > 66) return -2.1;
  if (z >= 14.2) return -2;
  const voisin = x > -16 && x < 24; // lots juste à côté : marche au même endroit que chez Robin
  if (z >= (voisin ? -3.15 : -9.5)) return voisin ? 0 : -0.03;
  return -0.8;
}

/** Bruit de valeur 2D (0..1), lisse et reproductible. */
export function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const h = (a: number, b: number) => {
    let n = Math.imul(a, 374761393) + Math.imul(b, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const a = h(ix, iz);
  const b = h(ix + 1, iz);
  const c = h(ix, iz + 1);
  const d = h(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Plus haut sommet de la montagne (sous le plafond de vol). */
export const MONTAGNE_MAX = CEILING - 14;

/**
 * Montagne : une vallée en prairie ondulée au centre (départ), entourée d'une couronne de crêtes
 * (bruit « en arêtes » : sommets pointus, cols, combes), de plus en plus hautes vers le bord du monde.
 */
export function montagneHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  let y = (valueNoise(x * 0.02 + 3, z * 0.02 - 7) - 0.5) * 7 + (valueNoise(x * 0.07, z * 0.07 + 2) - 0.5) * 1.6;
  const t = Math.min(1, Math.max(0, (r - 42) / 120));
  const m = t * t * (3 - 2 * t);
  if (m > 0) {
    let ridge = 0;
    let amp = 1;
    let f = 0.0085;
    let norm = 0;
    for (let o = 0; o < 4; o++) {
      const n = valueNoise(x * f + 11 * o + 0.5, z * f - 5 * o + 0.5);
      ridge += (1 - Math.abs(n * 2 - 1)) ** 2 * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.1;
    }
    y += m * ((ridge / norm) * 92 + 10) + Math.max(0, r - 250) * 0.18;
  }
  // Au-delà du plafond, les sommets s'arrondissent au lieu d'être coupés net.
  if (y > MONTAGNE_MAX - 20) y = MONTAGNE_MAX - 20 + 20 * Math.tanh((y - (MONTAGNE_MAX - 20)) / 20);
  return y;
}

/** Hauteur du sol en (x, z). */
export function heightAt(x: number, z: number, d: Pick<DecorSpec, 'id' | 'hills'>): number {
  if (d.id === 'maison') return quartierGround(x, z);
  if (d.id === 'montagne') return montagneHeight(x, z);
  if (d.id === 'canyon') return canyonHeight(x, z);
  const h = d.hills;
  let y =
    Math.sin(x * 0.013) * Math.cos(z * 0.011) * h +
    Math.sin(x * 0.031 + 1.7) * Math.sin(z * 0.027 + 0.4) * h * 0.35 +
    Math.sin((x + z) * 0.06) * h * 0.08;
  if (d.id === 'mer') {
    // La plage monte vers l'est (x > 0), la mer occupe l'ouest.
    y = y * 0.4 + x * 0.06 + 2;
  } else if (d.id === 'jardin') {
    // Un bassin rond un peu au nord du point de départ.
    const r = Math.hypot(x - 30, z + 70);
    if (r < 25) y -= (1 - r / 25) * 4 + 1.5;
  }
  return y;
}
