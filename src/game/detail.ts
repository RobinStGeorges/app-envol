// Détail de surface pour le style standard (téléphone) : une petite texture de bruit générée (256 px,
// répétable) qui module la couleur des facettes. Le sol prend un grain d'herbe fin et de grandes taches
// douces ; les pentes raides et les rochers des strates et des fissures ; les arbres un grain d'aiguilles.
// Coordonnées monde (pas besoin d'UV), estompé au loin pour éviter le scintillement. Une texture,
// deux ou trois lectures par pixel : léger pour un téléphone.
import * as THREE from 'three';
import { mulberry32 } from './terrain';

let shared: THREE.DataTexture | null = null;
let users = 0;

/** Bruit de valeur périodique (répétable sans couture) sur une grille `cells` × `cells`. */
function periodicNoise(size: number, cells: number, seed: number): Float32Array {
  const rnd = mulberry32(seed);
  const grid = Array.from({ length: cells * cells }, () => rnd());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const u = tx * tx * (3 - 2 * tx);
      const v = ty * ty * (3 - 2 * ty);
      const g = (a: number, b: number) => grid[((b + cells) % cells) * cells + ((a + cells) % cells)];
      const a = g(ix, iy);
      const b = g(ix + 1, iy);
      const c = g(ix, iy + 1);
      const d = g(ix + 1, iy + 1);
      out[y * size + x] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
  }
  return out;
}

/**
 * Texture de détail : R = grain fin (herbe, aiguilles), G = taches moyennes, B = strates et fissures de roche.
 * Partagée entre tous les matériaux ; libérée quand le dernier matériau qui l'utilise est détruit.
 */
function detailTexture(): THREE.DataTexture {
  if (shared) return shared;
  const S = 256;
  const f1 = periodicNoise(S, 64, 11);
  const f2 = periodicNoise(S, 128, 12);
  const m1 = periodicNoise(S, 8, 13);
  const m2 = periodicNoise(S, 16, 14);
  const r1 = periodicNoise(S, 32, 15);
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const grain = f1[i] * 0.55 + f2[i] * 0.45;
      const blotch = m1[i] * 0.65 + m2[i] * 0.35;
      // Strates : bandes horizontales ondulées (le v de la texture suit la hauteur), cassées par des fissures.
      const band = 0.5 + 0.5 * Math.sin((y / S) * Math.PI * 2 * 9 + r1[i] * 5);
      const crack = Math.abs(r1[i] - 0.5) < 0.03 ? 0.15 : 1;
      data[i * 4] = Math.round(grain * 255);
      data[i * 4 + 1] = Math.round(blotch * 255);
      data[i * 4 + 2] = Math.round(Math.min(1, (band * 0.55 + f1[i] * 0.45) * crack) * 255);
      data[i * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  shared = t;
  return t;
}

export interface DetailOptions {
  /** 'sol' : grain + taches, strates sur les pentes ; 'roche' : strates partout ; 'feuillage' : grain d'aiguilles. */
  kind: 'sol' | 'roche' | 'feuillage';
  /** Force de l'effet (1 = par défaut). */
  strength?: number;
}

/** Ajoute le détail de surface à un matériau Lambert/Standard (instances comprises). */
export function addDetail<T extends THREE.Material>(mat: T, opts: DetailOptions): T {
  const tex = detailTexture();
  users++;
  const kind = { sol: 0, roche: 1, feuillage: 2 }[opts.kind];
  const strength = opts.strength ?? 1;
  const prev = mat.onBeforeCompile;
  // Repère pour la fusion des animaux (fusion.ts) : matériau « détail seul », reproductible à l'identique.
  if (prev === THREE.Material.prototype.onBeforeCompile) mat.userData.detail = { ...opts };
  else mat.userData.shaderExtra = true;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uDetail = { value: tex };
    sh.uniforms.uDetailKind = { value: kind };
    sh.uniforms.uDetailStrength = { value: strength };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDWPos;\nvarying vec3 vDWNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 dwp = vec4(transformed, 1.0);
vec3 dwn = objectNormal;
#ifdef USE_INSTANCING
dwp = instanceMatrix * dwp;
dwn = mat3(instanceMatrix) * dwn;
#endif
vDWPos = (modelMatrix * dwp).xyz;
vDWNormal = normalize(mat3(modelMatrix) * dwn);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uDetail;\nuniform int uDetailKind;\nuniform float uDetailStrength;\nvarying vec3 vDWPos;\nvarying vec3 vDWNormal;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 dn = abs(normalize(vDWNormal));
  float dist = distance(vDWPos, cameraPosition);
  float nearK = 1.0 - smoothstep(30.0, 160.0, dist);   // le grain fin s'efface au loin
  float farK = 1.0 - smoothstep(350.0, 700.0, dist);
  // Projection sur trois plans (pas de UV) : le dessus (xz) et les deux faces verticales.
  float wx = dn.x / (dn.x + dn.z + 1e-4);
  float d = 0.0;
  if (uDetailKind == 2) {
    float g = texture2D(uDetail, vDWPos.xz * 0.9 + vDWPos.y * 0.31).r;
    d = (g - 0.5) * 0.35 * nearK + (texture2D(uDetail, vDWPos.xz * 0.05).g - 0.5) * 0.12;
  } else {
    float steep = uDetailKind == 1 ? 1.0 : 1.0 - smoothstep(0.6, 0.82, dn.y);
    float fine = texture2D(uDetail, vDWPos.xz * 0.45).r;
    float fine2 = texture2D(uDetail, vDWPos.xz * 0.11 + 0.37).r;
    float mid = texture2D(uDetail, vDWPos.xz * 0.018).g;
    float flatD = ((fine - 0.5) * 0.34 + (fine2 - 0.5) * 0.2) * nearK + (mid - 0.5) * 0.32 * farK;
    vec2 sv = vec2(0.0, vDWPos.y * 0.12);
    float sx = texture2D(uDetail, vec2(vDWPos.z * 0.05, 0.0) + sv).b;
    float sz = texture2D(uDetail, vec2(vDWPos.x * 0.05, 0.0) + sv).b;
    float sy = texture2D(uDetail, vDWPos.xz * 0.08).b;
    float strata = mix(mix(sz, sx, wx), sy, smoothstep(0.75, 0.95, dn.y));
    float rockD = (strata - 0.55) * 0.45 * farK + (fine - 0.5) * 0.12 * nearK;
    d = mix(flatD, rockD, steep);
  }
  diffuseColor.rgb *= 1.0 + d * uDetailStrength;
  if (uDetailKind == 0) {
    // Herbe : nuances plus jaunes ou plus bleutées par grandes taches (pas sur la roche ni la neige).
    float hue = (texture2D(uDetail, vDWPos.xz * 0.007 + 0.5).g - 0.5);
    float green = smoothstep(0.02, 0.12, diffuseColor.g - diffuseColor.b);
    diffuseColor.rgb *= 1.0 + vec3(0.22, 0.06, -0.2) * hue * green * uDetailStrength;
  }
}`,
      );
  };
  // Même programme pour tous les matériaux de même type et même option.
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|detail`;
  const prevDispose = mat.dispose.bind(mat);
  mat.dispose = () => {
    prevDispose();
    users--;
    if (users <= 0 && shared) {
      shared.dispose();
      shared = null;
      users = 0;
    }
  };
  return mat;
}
