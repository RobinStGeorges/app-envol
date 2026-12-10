// Vent dans les feuillages (style standard) : le haut des arbres instanciés oscille doucement, chaque arbre
// avec sa phase (tirée de sa position). Tout se passe dans le shader : rien à recalculer côté processeur.
import * as THREE from 'three';

/** Horloge partagée par les matériaux « au vent » (à faire avancer à chaque image). */
export const windTime = { value: 0 };

/**
 * Ajoute l'oscillation au vent à un matériau d'InstancedMesh. `base` / `top` : hauteurs (repère du modèle)
 * entre lesquelles l'oscillation passe de 0 à `amp` (en unités du modèle, donc proportionnelle à la taille).
 */
export function addWind<T extends THREE.Material>(mat: T, opts: { base: number; top: number; amp: number }): T {
  const prev = mat.onBeforeCompile;
  mat.userData.shaderExtra = true;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uWindTime = windTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
{
  #ifdef USE_INSTANCING
  vec2 wp = instanceMatrix[3].xz;
  #else
  vec2 wp = vec2(0.0);
  #endif
  float ph = wp.x * 0.13 + wp.y * 0.17;
  float k = clamp((position.y - ${opts.base.toFixed(3)}) / ${(opts.top - opts.base).toFixed(3)}, 0.0, 1.0);
  k *= k;
  float gust = 0.65 + 0.35 * sin(uWindTime * 0.31 + wp.x * 0.011);
  transformed.x += sin(uWindTime * 1.3 + ph) * ${opts.amp.toFixed(3)} * k * gust;
  transformed.z += cos(uWindTime * 1.05 + ph * 1.4) * ${(opts.amp * 0.6).toFixed(3)} * k * gust;
}`,
    );
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const key = `|vent${opts.base},${opts.top},${opts.amp}`;
  mat.customProgramCacheKey = () => prevKey() + key;
  return mat;
}
