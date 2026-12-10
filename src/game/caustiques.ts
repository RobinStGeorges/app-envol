// Caustiques : sous la surface, la lumière du soleil, concentrée par les vagues, dessine sur le fond un
// réseau de lignes claires qui ondule. Ajouté par shader aux matériaux du fond (sable, rochers, coraux) :
// seulement sous le niveau de l'eau, plus fort sur les faces tournées vers le haut, estompé avec la
// profondeur et au loin (pas de scintillement). Une cellule de Voronoï animée (9 lectures de hachage) par
// pixel immergé : léger, et rien du tout au-dessus de l'eau.
import * as THREE from 'three';

/** Réglages partagés par tous les matériaux à caustiques (le moteur les fait vivre à chaque image). */
export const caustics = {
  uCausticTime: { value: 0 },
  /** Niveau de l'eau (m). */
  uCausticLevel: { value: 0 },
  /** Intensité (0 la nuit, ~0,55 en plein jour). */
  uCausticStrength: { value: 0.55 },
};

const GLSL = /* glsl */ `
uniform float uCausticTime;
uniform float uCausticLevel;
uniform float uCausticStrength;
varying vec3 vCWPos;
varying vec3 vCWNormal;
vec2 cHash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
// Écart entre les deux cellules les plus proches : petit sur les bords → lignes claires.
float cEdge(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = 0.5 + 0.45 * sin(t + 6.2831 * cHash(i + g));
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  return f2 - f1;
}
float causticAt(vec3 wp, vec3 n) {
  float depth = uCausticLevel - wp.y;
  if (depth <= 0.0 || uCausticStrength <= 0.0) return 0.0;
  float dist = distance(wp, cameraPosition);
  float fade = smoothstep(0.0, 0.5, depth) * (1.0 - smoothstep(9.0, 24.0, depth)) * (1.0 - smoothstep(22.0, 55.0, dist));
  float up = clamp(n.y * 0.8 + 0.3, 0.0, 1.0);
  if (fade * up <= 0.001) return 0.0;
  vec2 p = wp.xz * 0.5;
  // Les lignes se tordent comme sous des vagues (deux ondulations croisées), et brillent par plaques.
  p += 0.42 * sin(p.yx * 1.7 + uCausticTime * 0.7) + 0.2 * sin(p.yx * 3.1 - uCausticTime * 1.1);
  float e = cEdge(p, uCausticTime * 0.8);
  float c = pow(1.0 - smoothstep(0.0, 0.13, e), 2.0);
  float patches = 0.55 + 0.45 * sin(wp.x * 0.13 + uCausticTime * 0.25) * sin(wp.z * 0.11 - uCausticTime * 0.2);
  return c * patches * fade * up * uCausticStrength;
}
`;

/** Ajoute les caustiques à un matériau Lambert / Standard (instances comprises). */
export function addCaustics<T extends THREE.Material>(mat: T): T {
  const prev = mat.onBeforeCompile;
  mat.userData.shaderExtra = true;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, caustics);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCWPos;\nvarying vec3 vCWNormal;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
{
  vec4 cwp = vec4(transformed, 1.0);
  vec3 cwn = objectNormal;
  #ifdef USE_INSTANCING
  cwp = instanceMatrix * cwp;
  cwn = mat3(instanceMatrix) * cwn;
  #endif
  vCWPos = (modelMatrix * cwp).xyz;
  vCWNormal = normalize(mat3(modelMatrix) * cwn);
}`,
    );
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL).replace(
      '#include <opaque_fragment>',
      `outgoingLight += diffuseColor.rgb * vec3(0.85, 1.0, 1.0) * causticAt(vCWPos, normalize(vCWNormal));
#include <opaque_fragment>`,
    );
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + '|caustiques';
  return mat;
}
