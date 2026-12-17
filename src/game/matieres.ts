// Matières réalistes de la maison et du quartier (qualité Max). La maquette n'a que des couleurs unies :
// ici chaque surface reçoit, selon sa couleur et son orientation, le relief, le grain et la rugosité d'une
// vraie matière : crépi sur les murs clairs, tuiles sur les pans de toit, bois sur les surfaces brunes
// verticales (clôtures, volets), dalles sur les sols clairs, enrobé sur les sols gris foncé, gazon sur les
// pelouses. La couleur reste celle de la maquette. Textures procédurales (scripts/matieres.py), projetées
// dans le plan de chaque face (pas besoin de coordonnées de texture).
import * as THREE from 'three';

export const MATIERES = ['crepi', 'tuiles', 'bois', 'dalles', 'bitume', 'herbe'] as const;
export type Matiere = (typeof MATIERES)[number];

/** Taille réelle (m) couverte par une répétition de chaque texture. */
const SCALE: Record<Matiere, number> = { crepi: 1.2, tuiles: 1.0, bois: 1.0, dalles: 1.0, bitume: 2.5, herbe: 1.6 };

export interface MatiereOptions {
  textures: Record<Matiere, THREE.Texture>;
  /** Matière imposée (matériaux nommés de la maquette : Tuiles, Crepi_facade…), sinon choix par la couleur. */
  force?: Matiere | null;
  /** Emprise de la maison (x0, z0, x1, z1) : à l'intérieur, effet discret (meubles, livres). */
  house?: [number, number, number, number];
  /** Force de l'effet (1 par défaut). */
  strength?: number;
}

/**
 * Choix de la matière d'après la couleur (sRGB 0..1) et la normale (pur, testé ; même règle que le shader).
 * Rend la matière dominante.
 */
export function classify(c: [number, number, number], ny: number): Matiere {
  const w = weights(c, ny);
  let best: Matiere = 'crepi';
  let bw = -1;
  for (const k of MATIERES) if (w[k] > bw) (bw = w[k]), (best = k);
  return best;
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function weights([r, g, b]: [number, number, number], ny: number): Record<Matiere, number> {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const s = mx > 0 ? d / mx : 0, v = mx;
  let h = 0;
  if (d > 1e-5) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const green = ss(55, 70, h) * (1 - ss(150, 165, h)) * ss(0.06, 0.12, s);
  const herbe = ss(0.6, 0.8, ny) * green;
  const flat = ss(0.82, 0.92, ny);
  const bitume = flat * (1 - herbe) * (1 - ss(0.4, 0.48, v)) * (1 - ss(0.14, 0.22, s));
  const dalles = flat * (1 - herbe) * (1 - bitume);
  const sloped = ss(0.2, 0.35, ny) * (1 - ss(0.9, 0.96, ny));
  const tuiles = sloped * (1 - green);
  const vertical = 1 - ss(0.25, 0.4, Math.abs(ny));
  const brown = ss(8, 15, h) * (1 - ss(45, 55, h)) * ss(0.25, 0.35, s) * (1 - ss(0.62, 0.72, v));
  const bois = vertical * brown;
  const crepi = Math.max(0, 1 - herbe - bitume - dalles - tuiles - bois);
  // Normalisés, comme dans le shader (les zones de passage se recouvrent : mélange).
  const sum = Math.max(1e-3, crepi + tuiles + bois + dalles + bitume + herbe);
  return { crepi: crepi / sum, tuiles: tuiles / sum, bois: bois / sum, dalles: dalles / sum, bitume: bitume / sum, herbe: herbe / sum };
}

/** Charge les 6 textures de matières (données, pas des couleurs). */
export function loadMatieres(base: string, renderer: THREE.WebGLRenderer, track: <T extends { dispose(): void }>(x: T) => T, url: (p: string) => string) {
  const loader = new THREE.TextureLoader();
  const out = {} as Record<Matiere, THREE.Texture>;
  for (const k of MATIERES) {
    const t = track(loader.load(url(`${base}textures/matiere-${k}.webp`)));
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    out[k] = t;
  }
  return out;
}

/** Ajoute les matières à un matériau PBR de la maquette (MeshStandardMaterial). */
export function addMatieres(mat: THREE.MeshStandardMaterial, o: MatiereOptions) {
  const prev = mat.onBeforeCompile;
  const force = o.force ? MATIERES.indexOf(o.force) : -1;
  const house = new THREE.Vector4(...(o.house ?? [1e9, 1e9, -1e9, -1e9]));
  mat.userData.matieres = true;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    for (const k of MATIERES) sh.uniforms[`tM_${k}`] = { value: o.textures[k] };
    sh.uniforms.uMForce = { value: force };
    sh.uniforms.uMHouse = { value: house };
    sh.uniforms.uMStrength = { value: o.strength ?? 1 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMWPos;\nvarying vec3 vMWNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
{
  vec4 mp = vec4(transformed, 1.0);
  vec3 mn = objectNormal;
  #ifdef USE_INSTANCING
  mp = instanceMatrix * mp;
  mn = mat3(instanceMatrix) * mn;
  #endif
  vMWPos = (modelMatrix * mp).xyz;
  vMWNorm = normalize(mat3(modelMatrix) * mn);
}`,
      );
    const samplers = MATIERES.map((k) => `uniform sampler2D tM_${k};`).join('\n');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vMWPos;
varying vec3 vMWNorm;
${samplers}
uniform int uMForce;
uniform vec4 uMHouse;
uniform float uMStrength;
vec4 mMat;
float mK;
vec3 mT;
vec3 mB;
float mss(float a, float b, float x) { return smoothstep(a, b, x); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  // Normale de la face (dérivées écran) : juste même sur les maillages sans normales de la maquette.
  vec3 N = normalize(cross(dFdx(vMWPos), dFdy(vMWPos)));
  if (dot(N, cameraPosition - vMWPos) < 0.0) N = -N;
  vec3 c = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b), d = mx - mn;
  float s = mx > 0.0 ? d / mx : 0.0, v = mx, h = 0.0;
  if (d > 1e-5) {
    if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h *= 60.0;
    if (h < 0.0) h += 360.0;
  }
  float ny = N.y;
  float green = mss(55.0, 70.0, h) * (1.0 - mss(150.0, 165.0, h)) * mss(0.06, 0.12, s);
  float wH = mss(0.6, 0.8, ny) * green;
  float flatK = mss(0.82, 0.92, ny);
  float wA = flatK * (1.0 - wH) * (1.0 - mss(0.4, 0.48, v)) * (1.0 - mss(0.14, 0.22, s));
  float wD = flatK * (1.0 - wH) * (1.0 - wA);
  float wT = mss(0.2, 0.35, ny) * (1.0 - mss(0.9, 0.96, ny)) * (1.0 - green);
  float brown = mss(8.0, 15.0, h) * (1.0 - mss(45.0, 55.0, h)) * mss(0.25, 0.35, s) * (1.0 - mss(0.62, 0.72, v));
  float wB = (1.0 - mss(0.25, 0.4, abs(ny))) * brown;
  float wC = max(0.0, 1.0 - wH - wA - wD - wT - wB);
  if (uMForce >= 0) { wC = float(uMForce == 0); wT = float(uMForce == 1); wB = float(uMForce == 2); wD = float(uMForce == 3); wA = float(uMForce == 4); wH = float(uMForce == 5); }
  // Projection dans le plan de la face : u le long de l'horizontale de la face, v dans sa pente.
  mT = abs(N.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
  mB = cross(N, mT);
  vec2 p = vec2(dot(vMWPos, mT), dot(vMWPos, mB));
  mMat = vec4(0.0);
  if (wC > 0.001) mMat += wC * texture2D(tM_crepi, p / ${SCALE.crepi.toFixed(2)});
  if (wT > 0.001) mMat += wT * texture2D(tM_tuiles, p / ${SCALE.tuiles.toFixed(2)});
  if (wB > 0.001) mMat += wB * texture2D(tM_bois, p / ${SCALE.bois.toFixed(2)});
  if (wD > 0.001) mMat += wD * texture2D(tM_dalles, p / ${SCALE.dalles.toFixed(2)});
  if (wA > 0.001) mMat += wA * texture2D(tM_bitume, p / ${SCALE.bitume.toFixed(2)});
  if (wH > 0.001) mMat += wH * texture2D(tM_herbe, p / ${SCALE.herbe.toFixed(2)});
  mMat /= max(1e-3, wC + wT + wB + wD + wA + wH);
  bool inside = vMWPos.x > uMHouse.x && vMWPos.z > uMHouse.y && vMWPos.x < uMHouse.z && vMWPos.z < uMHouse.w && vMWPos.y < 9.5;
  float dist = distance(vMWPos, cameraPosition);
  mK = uMStrength * (inside ? 0.35 : 1.0) * (1.0 - mss(60.0, 160.0, dist));
  diffuseColor.rgb *= mix(1.0, 0.55 + mMat.r * 0.9, mK);
  // Toits des voisins : la maquette les peint en gris très clair ; de vraies tuiles sont plus sombres.
  if (uMForce < 0) diffuseColor.rgb *= 1.0 - 0.3 * wT * mK / max(1e-3, wC + wT + wB + wD + wA + wH);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mMat.g, mK);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec2 nt = (mMat.ba * 2.0 - 1.0) * mK;
  normal = normalize(normal + (viewMatrix * vec4(mT * nt.x + mB * nt.y, 0.0)).xyz);
}`,
      );
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|matieres${force}`;
  mat.needsUpdate = true;
}
