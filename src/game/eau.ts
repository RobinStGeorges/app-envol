// Surface de l'eau en style standard, vue d'en haut : petites vagues qui scintillent, reflet du ciel en
// regardant loin (Fresnel), eau claire sur les hauts-fonds et sombre au large, écume qui bat le rivage.
// La profondeur vient d'une petite carte (256 × 256, un octet par case) calculée une fois à partir du relief.
import * as THREE from 'three';

/** Carte des profondeurs (0..`maxDepth` m) sur le carré de côté `size` centré sur l'origine. */
export function bakeDepth(heightAt: (x: number, z: number) => number, size: number, n = 256, maxDepth = 6): THREE.DataTexture {
  const data = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = -size / 2 + ((i + 0.5) / n) * size;
      const z = -size / 2 + ((j + 0.5) / n) * size;
      data[j * n + i] = Math.round(Math.min(1, Math.max(0, -heightAt(x, z) / maxDepth)) * 255);
    }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export const waterTime = { value: 0 };

export function addWaterLook<T extends THREE.Material>(mat: T, depth: THREE.Texture, size: number, sky: string, maxDepth = 6): T {
  const prev = mat.onBeforeCompile;
  mat.userData.shaderExtra = true;
  const uniforms = { uWaterDepth: { value: depth }, uWaterHalf: { value: size / 2 }, uWaterMax: { value: maxDepth }, uWaterSky: { value: new THREE.Color(sky) }, uWaterTime: waterTime };
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWWPos;\nuniform sampler2D uWaterDepth;\nuniform float uWaterHalf;\nuniform float uWaterMax;\nuniform vec3 uWaterSky;\nuniform float uWaterTime;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (gl_FrontFacing) {
  vec2 duv = (vWWPos.xz + uWaterHalf) / (2.0 * uWaterHalf);
  float depth = texture2D(uWaterDepth, duv).r * uWaterMax;
  vec2 p = vWWPos.xz;
  float t = uWaterTime;
  float w = sin(p.x * 0.35 + t * 1.1) + sin(p.y * 0.42 - t * 0.9) + 0.5 * sin((p.x + p.y) * 0.6 + t * 1.6) + 0.25 * sin((p.x - p.y) * 1.3 - t * 2.1);
  w /= 2.75;
  float dist = distance(vWWPos, cameraPosition);
  vec3 V = normalize(cameraPosition - vWWPos);
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
  float dk = smoothstep(0.0, 4.0, depth);
  vec3 base = diffuseColor.rgb;
  diffuseColor.rgb = mix(base * 1.05 + vec3(0.0, 0.12, 0.1), base * 0.78, dk);
  diffuseColor.rgb *= 1.0 + w * 0.08;
  diffuseColor.rgb = mix(diffuseColor.rgb, uWaterSky, fres * 0.32);
  // Paillettes : petits éclats vifs (motif fin, qui bouge vite), surtout de près.
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
  float g = sin(q.x * 2.7 + t * 2.3 + 2.2 * sin(q.y * 0.9 + t)) * sin(q.y * 3.1 - t * 1.9 + 2.2 * sin(q.x * 0.7 - t * 0.8));
  float sparkle = pow(max(0.0, g), 24.0) * (0.4 + 0.6 * max(0.0, w)) * (1.0 - smoothstep(12.0, 80.0, dist));
  diffuseColor.rgb += vec3(sparkle * 0.9);
  // Écume : des bandes qui montent sur la plage, et un liseré blanc au ras du sable.
  float band = 1.0 - smoothstep(0.0, 0.32, depth);
  float surf = 0.5 + 0.5 * sin(depth * 26.0 - t * 2.2 + w * 2.0);
  float foam = band * smoothstep(0.7, 0.95, surf + 0.2 * band) * 0.7;
  foam = max(foam, (1.0 - smoothstep(0.0, 0.035, depth)) * 0.75);
  foam *= 1.0 - smoothstep(60.0, 160.0, dist);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.98, 1.0), foam);
  diffuseColor.a = max(max(mix(0.55, 0.9, dk), fres * 0.95), foam);
}`,
      );
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + '|eau';
  return mat;
}
