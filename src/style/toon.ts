// Ombrage de la charte : tons doux ou nets, ombres teintées (jamais noires), liseré de lumière,
// brume colorée au ras du sol et étalonnage de l'image, ajoutés au matériau Lambert de three.js.
// Les uniformes sont partagés : changer d'heure ou d'ombrage met à jour toutes les matières d'un coup.
import * as THREE from 'three';

export const U = {
  uTime: { value: 0 },
  /** 0 = ombrage doux (Alba, Firewatch), 1 = ombrage net (Genshin). */
  uCel: { value: 0 },
  uRimColor: { value: new THREE.Color('#FFF1D6') },
  uLift: { value: new THREE.Vector3() },
  uGain: { value: new THREE.Vector3(1, 1, 1) },
  uSat: { value: 1 },
  uContrast: { value: 1 },
  uFogH0: { value: -1.2 },
  uFogH1: { value: 3.5 },
  uFogHAmt: { value: 0.2 },
  /** Part des touffes de feuillage dessinées (téléphone : moins). */
  uDensity: { value: 1 },
  uNight: { value: 0 },
  /** Ciel reflété par les vitres (couleurs linéaires). */
  uSkyTop: { value: new THREE.Color('#6FA9E0') },
  uSkyHor: { value: new THREE.Color('#DDEBF2') },
  /** Herbe autour de la caméra (herbe.ts) : centre et rayon au-delà duquel les touffes ont disparu. */
  uFadeC: { value: new THREE.Vector3() },
  uFadeR: { value: 1e6 },
};

/** Étalonnage en couleurs d'écran, partagé avec le ciel. */
export const GRADE_GLSL = /* glsl */ `
uniform vec3 uLift; uniform vec3 uGain; uniform float uSat; uniform float uContrast;
vec3 envolGrade(vec3 c) {
  c = c * uGain + uLift * (1.0 - c);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSat);
  c = (c - 0.5) * uContrast + 0.5;
  return clamp(c, 0.0, 1.0);
}
`;

const LIGHTS_TOON = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
float envolBand(float d) {
  float doux = smoothstep(-0.18, 0.62, d);
  float net = smoothstep(0.0, 0.02, d) * 0.55 + smoothstep(0.38, 0.41, d) * 0.45;
  return mix(doux, net, uCel);
}
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  float d = dot(geometryNormal, directLight.direction);
  vec3 irradiance = envolBand(d) * directLight.color;
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
  // Liseré : bord de la silhouette, plus fort à contre-jour.
  float fres = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
  float contre = 0.35 + 0.65 * saturate(dot(-geometryViewDir, directLight.direction));
  float r = fres * contre * uRim;
  r = mix(r, step(0.45, r) * uRim * 0.8, uCel);
  reflectedLight.directDiffuse += r * uRimColor * (0.35 + material.diffuseColor) * length(directLight.color) * 0.25;
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

/** Matières peintes de la maison (tuiles, crépi, bois, volets, dalles, pierres, pelouse) et vitres. */
const MATIERES_GLSL = /* glsl */ `
float eh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float en(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(eh(i), eh(i + vec2(1.0, 0.0)), f.x), mix(eh(i + vec2(0.0, 1.0)), eh(i + vec2(1.0, 1.0)), f.x), f.y);
}
float efbm(vec2 p) { return en(p) * 0.6 + en(p * 2.03 + 7.1) * 0.3 + en(p * 4.1 + 3.3) * 0.1; }
// Tuiles : rangs décalés, tuile bombée, son bord bas posé sur le rang du dessous (q.y monte vers le faîtage).
float hTuile(vec2 q) {
  float row = floor(q.y);
  float u = q.x + mod(row, 2.0) * 0.5;
  vec2 f = vec2(fract(u), fract(q.y));
  return pow(max(sin(f.x * 3.14159), 0.0), 0.5) * 0.45 + (1.0 - f.y) * 0.55;
}
float hPlanche(float q) { float f = fract(q); return smoothstep(0.0, 0.1, f) * smoothstep(1.0, 0.9, f); }
float hJoint(vec2 q, float w) {
  vec2 f = fract(q);
  return smoothstep(0.0, w, f.x) * smoothstep(1.0, 1.0 - w, f.x) * smoothstep(0.0, w, f.y) * smoothstep(1.0, 1.0 - w, f.y);
}
vec3 envolMatiere(vec3 base, out vec3 nW, out float relief) {
  vec3 p = vMWPos;
  vec3 n = normalize(vMWNor);
  nW = n;
  relief = 0.0;
  float m = floor(vMat + 0.5);
  vec3 c = base;
  // Variations peintes à grande échelle, partout.
  c *= 0.93 + 0.14 * efbm(p.xz * 0.35 + p.y * 0.21);
  vec3 t = cross(vec3(0.0, 1.0, 0.0), n);
  t = dot(t, t) < 1e-3 ? vec3(1.0, 0.0, 0.0) : normalize(t);
  vec3 b = normalize(cross(n, t));
  float su = dot(p, t), sv = dot(p, b);
  if (m == 1.0) {
    vec2 q = vec2(su / 0.27, sv / 0.2);
    float aa = clamp(1.6 - max(fwidth(q.x), fwidth(q.y)) * 2.2, 0.0, 1.0);
    float row = floor(q.y);
    float u = q.x + mod(row, 2.0) * 0.5;
    vec2 f = vec2(fract(u), fract(q.y));
    float tint = eh(vec2(floor(u), row));
    float shade = mix(0.62, 1.0, smoothstep(1.0, 0.78, f.y)) * mix(0.86, 1.0, pow(max(sin(f.x * 3.14159), 0.0), 0.5));
    c *= mix(1.0, (0.84 + 0.26 * tint) * shade, aa);
    float e = 0.03;
    float gu = (hTuile(q + vec2(e, 0.0)) - hTuile(q - vec2(e, 0.0))) / (2.0 * e);
    float gv = (hTuile(q + vec2(0.0, e)) - hTuile(q - vec2(0.0, e))) / (2.0 * e);
    nW = normalize(n - aa * 0.35 * (gu * t + gv * b));
    relief = aa;
  } else if (m == 3.0 || m == 6.0) {
    bool horiz = abs(n.y) > 0.7;
    float w = m == 6.0 ? 0.05 : 0.13;
    float across = horiz ? p.z : (m == 6.0 ? p.y : su);
    float along = horiz ? p.x : (m == 6.0 ? su : p.y);
    float q = across / w;
    float aa = clamp(1.6 - fwidth(q) * 2.2, 0.0, 1.0);
    float g = hPlanche(q);
    float grain = en(vec2(along * 1.4, floor(q) * 3.7 + fract(q) * 2.0));
    c *= mix(1.0, (0.86 + 0.2 * eh(vec2(floor(q), 3.0))) * mix(0.66, 1.0, g) * (0.93 + 0.12 * grain), aa);
    float e = 0.03;
    float gq = (hPlanche(q + e) - hPlanche(q - e)) / (2.0 * e);
    vec3 dirAcross = horiz ? vec3(0.0, 0.0, 1.0) : (m == 6.0 ? b : t);
    nW = normalize(n - aa * 0.18 * gq * dirAcross);
    relief = aa;
  } else if (m == 4.0 || m == 7.0) {
    vec2 q = m == 4.0 ? (abs(n.y) > 0.7 ? p.xz / 0.45 : vec2(su, p.y) / 0.45) : vec2(su / 0.46 + mod(floor(p.y / 0.23), 2.0) * 0.5, p.y / 0.23);
    float aa = clamp(1.6 - max(fwidth(q.x), fwidth(q.y)) * 2.2, 0.0, 1.0);
    float j = hJoint(q, m == 4.0 ? 0.05 : 0.08);
    c *= mix(1.0, (0.88 + 0.2 * eh(floor(q))) * mix(0.72, 1.0, j), aa);
  } else if (m == 2.0) {
    float g = en(vec2(su, p.y) * 7.0);
    float aa = clamp(1.6 - fwidth(su * 7.0) * 2.2, 0.0, 1.0);
    c *= mix(1.0, 0.95 + 0.09 * g, aa);
  } else if (m == 5.0) {
    c *= 0.86 + 0.24 * efbm(p.xz * 0.16);
    c *= 0.975 + 0.05 * sin(p.x * 2.4);
  } else if (m == 8.0) {
    // Feuillage peint (haie ou massif modelé en bloc) : touffes claires, creux sombres, dessus plus chaud.
    vec2 q = abs(n.y) > 0.7 ? p.xz * 3.1 : vec2(su, p.y) * 3.1;
    float aa = clamp(1.6 - max(fwidth(q.x), fwidth(q.y)) * 0.9, 0.0, 1.0);
    float cl = efbm(q);
    float bump = en(q * 2.6 + 3.7);
    c *= mix(1.0, mix(0.7, 1.12, smoothstep(0.28, 0.72, cl)) * (0.92 + 0.16 * bump), aa);
    c *= mix(vec3(1.0), vec3(1.07, 1.1, 0.9), smoothstep(0.2, 1.0, n.y) * 0.6);
    float e = 0.06;
    float gx = efbm(q + vec2(e, 0.0)) - efbm(q - vec2(e, 0.0));
    float gy = efbm(q + vec2(0.0, e)) - efbm(q - vec2(0.0, e));
    nW = normalize(n - aa * 1.6 * (gx * t + gy * b));
    relief = aa;
  }
  // Pied des murs plus sombre : occlusion au contact du sol.
  if (abs(n.y) < 0.5) c *= mix(0.74, 1.0, smoothstep(0.0, 0.85, p.y - vGround));
  return c;
}
`;

export interface ToonOptions {
  /** Force du liseré (0 = aucun). */
  rim?: number;
  /** Balancement au vent (m) : feuillages, herbe. */
  wind?: number;
  /** Herbe : le balancement croît avec l'attribut aBend (0 au pied, 1 à la pointe). */
  grass?: boolean;
  /** Touffes de feuillage face à la caméra (attributs aCorner, aSize, aLevel). */
  billboard?: boolean;
  /** Fenêtres : s'allument la nuit (couleur d'accent). */
  nightGlow?: THREE.Color;
  /** Matières peintes de la maison (attributs aMat, aGround). */
  matieres?: boolean;
  /** Vitres : reflet du ciel et filet de lumière. */
  glass?: boolean;
  /** Instances qui rapetissent jusqu'à disparaître au bord du rayon `U.uFadeR` autour de `U.uFadeC`. */
  fade?: boolean;
}

/** Ajoute l'ombrage de la charte à un matériau Lambert (le rend et le retourne). */
export function toon<T extends THREE.MeshLambertMaterial>(mat: T, o: ToonOptions = {}): T {
  const rim = { value: o.rim ?? 0.5 };
  const glow = { value: o.nightGlow ?? new THREE.Color(0, 0, 0) };
  const defs: string[] = [];
  if (o.wind) defs.push(`#define ENVOL_WIND ${o.wind.toFixed(3)}`);
  if (o.grass) defs.push('#define ENVOL_GRASS');
  if (o.billboard) defs.push('#define ENVOL_BILL');
  if (o.matieres) defs.push('#define ENVOL_MAT', '#define ENVOL_WVAR');
  if (o.glass) defs.push('#define ENVOL_GLASS', '#define ENVOL_WVAR');
  if (o.fade) defs.push('#define ENVOL_FADE');
  const key = `envol-toon|${defs.join('|')}`;
  // Les ajouts déjà posés sur le matériau (vent, grain de surface du jeu) sont gardés : on passe après eux.
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    Object.assign(shader.uniforms, U, { uRim: rim, uGlow: glow });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${defs.join('\n')}
uniform float uTime; uniform float uDensity;
uniform vec3 uFadeC; uniform float uFadeR;
varying float vEnvolWY;
#ifdef ENVOL_BILL
attribute vec2 aCorner; attribute float aSize; attribute float aLevel;
#endif
#ifdef ENVOL_GRASS
attribute float aBend;
#endif
#ifdef ENVOL_WVAR
varying vec3 vMWPos; varying vec3 vMWNor;
#endif
#ifdef ENVOL_MAT
attribute float aMat; attribute float aGround;
varying float vMat; varying float vGround;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef ENVOL_WIND
{
  vec4 w0 = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  w0 = instanceMatrix * w0;
  #endif
  w0 = modelMatrix * w0;
  float sw = sin(uTime * 1.6 + w0.x * 0.35 + w0.z * 0.27) + 0.45 * sin(uTime * 2.7 + w0.x * 0.9 - w0.z * 0.4);
  #ifdef ENVOL_GRASS
  float k = aBend * aBend;
  #else
  float k = 1.0;
  #endif
  transformed.x += sw * k * ENVOL_WIND;
  transformed.z += sw * 0.6 * k * ENVOL_WIND;
}
#endif
#if defined(ENVOL_FADE) && defined(USE_INSTANCING)
{
  vec4 o = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float d = distance(o.xz, uFadeC.xz);
  transformed *= 1.0 - smoothstep(uFadeR * 0.7, uFadeR, d);
  // Tout contre la caméra (oiseau posé dans l'herbe) : les brins s'écartent, la vue reste dégagée.
  transformed *= smoothstep(0.1, 0.5, distance(o.xyz, cameraPosition));
}
#endif`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#ifdef ENVOL_BILL
  // Tout près de la caméra (l'oiseau traverse un arbre), les touffes rapetissent : pas de grands aplats à l'écran.
  float envolNear = smoothstep(0.3, 1.6, -mvPosition.z);
  mvPosition.xy += aCorner * aSize * step(aLevel, uDensity) * envolNear;
  gl_Position = projectionMatrix * mvPosition;
#endif
{
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  #endif
  vEnvolWY = (modelMatrix * wp).y;
}
#ifdef ENVOL_WVAR
{
  vec4 wq = vec4(transformed, 1.0);
  vec3 on = objectNormal;
  #ifdef USE_INSTANCING
  wq = instanceMatrix * wq;
  on = mat3(instanceMatrix) * on;
  #endif
  vMWPos = (modelMatrix * wq).xyz;
  vMWNor = normalize(mat3(modelMatrix) * on);
}
#endif
#ifdef ENVOL_MAT
vMat = aMat;
vGround = aGround;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uCel; uniform float uRim; uniform vec3 uRimColor;
uniform float uFogH0; uniform float uFogH1; uniform float uFogHAmt; uniform float uNight; uniform vec3 uGlow;
varying float vEnvolWY;
${defs.join('\n')}
#ifdef ENVOL_WVAR
varying vec3 vMWPos; varying vec3 vMWNor;
#endif
#ifdef ENVOL_MAT
varying float vMat; varying float vGround;
${MATIERES_GLSL}
#endif
#ifdef ENVOL_GLASS
uniform vec3 uSkyTop; uniform vec3 uSkyHor;
#endif
${GRADE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
#ifdef ENVOL_MAT
vec3 envolN; float envolRelief;
diffuseColor.rgb = envolMatiere(diffuseColor.rgb, envolN, envolRelief);
#endif
#ifdef ENVOL_GLASS
{
  vec3 wN = normalize(vMWNor) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = normalize(vMWPos - cameraPosition);
  vec3 R = reflect(V, wN);
  float k = clamp(R.y * 1.3 + 0.2, 0.0, 1.0);
  vec3 refl = mix(uSkyHor, uSkyTop, k);
  float st = fract((vMWPos.x + vMWPos.z) * 0.8 + vMWPos.y * 0.55);
  float streak = smoothstep(0.1, 0.0, abs(st - 0.5) - 0.3) * 0.5;
  totalEmissiveRadiance += (refl * 0.5 + streak * uSkyHor * 0.45) * (1.0 - uNight * 0.85);
  diffuseColor.rgb *= 0.28;
}
#endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
#ifdef ENVOL_MAT
if (envolRelief > 0.0) normal = normalize(mat3(viewMatrix) * envolN) * faceDirection;
#endif`,
      )
      .replace('#include <lights_lambert_pars_fragment>', LIGHTS_TOON)
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance + uGlow * uNight;',
      )
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  float envolHF = (1.0 - smoothstep(uFogH0, uFogH1, vEnvolWY)) * uFogHAmt * smoothstep(3.0, 38.0, vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, max(fogFactor, envolHF));
#endif`,
      )
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb = envolGrade(gl_FragColor.rgb);');
  };
  mat.customProgramCacheKey = () => `${prevKey()}|${key}`;
  mat.userData.toon = { rim, glow };
  return mat;
}

/** Matériau de la charte, couleurs de sommets ou couleur unie. */
export function toonMat(p: THREE.MeshLambertMaterialParameters, o?: ToonOptions): THREE.MeshLambertMaterial {
  return toon(new THREE.MeshLambertMaterial(p), o);
}
