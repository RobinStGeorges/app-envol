import type * as THREE from 'three';
import type { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';

/**
 * Échelle de l'occlusion ambiante (GTAO) selon la taille de l'image en pixels physiques :
 * pleine résolution jusqu'à environ un écran 1080p agrandi, moitié au-delà (1440p, 4K),
 * où le coût par pixel devient lourd et où la différence ne se voit presque plus.
 */
export function aoScale(width: number, height: number): number {
  return width * height > 2.6e6 ? 0.5 : 1;
}

type DepthUniforms = { uniforms: { tDepth: { value: unknown } } };

/**
 * L'occlusion lit la profondeur du rendu principal au lieu de redessiner toute la scène
 * avec un matériau de normales (≈ 3 ms de processeur gagnées par image, et les feuilles
 * découpées et l'herbe qui ondule donnent leur vraie ombre, pas celle de leurs cartes).
 * L'EffectComposer alterne ses deux tampons d'une image à l'autre : on suit celui qui est lu.
 */
export function shareDepth(gtao: GTAOPass): void {
  const render = gtao.render.bind(gtao);
  const mats = [gtao.gtaoMaterial, gtao.pdMaterial, gtao.depthRenderMaterial] as unknown as DepthUniforms[];
  gtao.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
    const depth = (readBuffer as THREE.WebGLRenderTarget).depthTexture;
    if (depth && gtao.depthTexture !== depth) {
      gtao.depthTexture = depth;
      for (const m of mats) m.uniforms.tDepth.value = depth;
    }
    render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  };
}
