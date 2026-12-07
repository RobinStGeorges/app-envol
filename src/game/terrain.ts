// Relief des décors : fonctions pures (testables), utilisées à la fois pour le maillage 3D
// et pour la collision de l'oiseau avec le sol.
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
  if (z < -5.3) return 0.8;
  if (z < -3.3) return (0.8 * (-3.3 - z)) / 2;
  if (z < 2) return 0;
  if (z < 8.5) return (-2 * (z - 2)) / 6.5;
  return -2;
}

/** Hauteur du sol en (x, z). */
export function heightAt(x: number, z: number, d: Pick<DecorSpec, 'id' | 'hills'>): number {
  if (d.id === 'maison') return maisonGround(x, z);
  const h = d.hills;
  let y =
    Math.sin(x * 0.013) * Math.cos(z * 0.011) * h +
    Math.sin(x * 0.031 + 1.7) * Math.sin(z * 0.027 + 0.4) * h * 0.35 +
    Math.sin((x + z) * 0.06) * h * 0.08;
  if (d.id === 'montagne') {
    // Des sommets marqués en couronne, une vallée au centre.
    const r = Math.hypot(x, z);
    y = Math.abs(y) + Math.max(0, (r - 60) * 0.25);
  } else if (d.id === 'mer') {
    // La plage monte vers l'est (x > 0), la mer occupe l'ouest.
    y = y * 0.4 + x * 0.06 + 2;
  } else if (d.id === 'jardin') {
    // Un bassin rond un peu au nord du point de départ.
    const r = Math.hypot(x - 30, z + 70);
    if (r < 25) y -= (1 - r / 25) * 4 + 1.5;
  }
  return y;
}
