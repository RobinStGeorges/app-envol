// Atmosphère du mode réaliste : un seul ciel pour tout. La même fonction (GLSL `cielBase`) donne la couleur du dôme,
// celle de la brume au loin et la lumière ambiante : le paysage se fond dans l'horizon, à toute heure.
//   - `palette` (pure, testée) : couleurs du ciel et du soleil selon sa hauteur et la couverture nuageuse ;
//   - `createSky` : dôme (dégradé, halo, soleil, lune, Voie lactée) et nuages en volume, calculés dans une image du
//     ciel rafraîchie par bandes (coût réparti sur plusieurs images) ;
//   - `AtmospherePass` : brume selon la distance et l'altitude, ombres des nuages sur le relief ;
//   - `createGrade` : étalonnage final (contraste, couleurs, léger vignettage, tramage contre les bandes).
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mulberry32 } from './terrain';

export type RGB = [number, number, number];

export interface SkyPalette {
  zenith: RGB;
  horizon: RGB;
  /** Halo autour du soleil. */
  glow: RGB;
  /** Lumière directe (couleur × intensité séparée). */
  sun: RGB;
  sunIntensity: number;
}

/** Couleurs (linéaires) selon le sinus de la hauteur du soleil. */
const KEYS: { y: number; p: SkyPalette }[] = [
  { y: -0.3, p: { zenith: [0.006, 0.011, 0.028], horizon: [0.02, 0.032, 0.062], glow: [0, 0, 0], sun: [0.62, 0.74, 1], sunIntensity: 0.75 } },
  { y: -0.1, p: { zenith: [0.022, 0.036, 0.095], horizon: [0.2, 0.13, 0.14], glow: [0.35, 0.13, 0.05], sun: [1, 0.45, 0.2], sunIntensity: 0.06 } },
  { y: 0.03, p: { zenith: [0.06, 0.11, 0.24], horizon: [0.62, 0.36, 0.22], glow: [1, 0.4, 0.12], sun: [1, 0.5, 0.22], sunIntensity: 1.7 } },
  { y: 0.2, p: { zenith: [0.075, 0.18, 0.4], horizon: [0.56, 0.58, 0.6], glow: [0.75, 0.5, 0.26], sun: [1, 0.8, 0.56], sunIntensity: 3.4 } },
  { y: 0.5, p: { zenith: [0.07, 0.19, 0.44], horizon: [0.44, 0.57, 0.7], glow: [0.42, 0.38, 0.3], sun: [1, 0.93, 0.82], sunIntensity: 4 } },
];

const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lum = (c: RGB) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

/** Ciel pour une hauteur de soleil (sinus) et une couverture nuageuse (0..1). Pure. */
export function palette(sunY: number, overcast = 0): SkyPalette {
  const y = Math.min(KEYS[KEYS.length - 1].y, Math.max(KEYS[0].y, sunY));
  let i = 0;
  while (i < KEYS.length - 2 && y > KEYS[i + 1].y) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = (y - a.y) / (b.y - a.y);
  const oc = Math.min(1, Math.max(0, overcast));
  // Ciel couvert : gris lumineux, presque uniforme, sans halo ; le soleil perce à peine.
  const grey = (c: RGB, k: number): RGB => {
    const l = lum(c) * k;
    return lerp3(c, [l * 0.94, l, l * 1.08], oc * 0.85);
  };
  const z = lerp3(a.p.zenith, b.p.zenith, t);
  return {
    zenith: grey(z, 1.7),
    horizon: grey(lerp3(a.p.horizon, b.p.horizon, t), 0.85),
    glow: lerp3(a.p.glow, b.p.glow, t).map((v) => v * (1 - 0.85 * oc)) as RGB,
    sun: lerp3(a.p.sun, b.p.sun, t),
    sunIntensity: (a.p.sunIntensity + (b.p.sunIntensity - a.p.sunIntensity) * t) * (1 - 0.8 * oc),
  };
}

/** Densité de la brume (1/m) : la météo la multiplie (fog = 1 par temps clair, ~0,4 dans la brume). Pure. */
export const hazeDensity = (base: number, fog: number) => base / Math.max(0.3, fog) ** 2.6;

// ---------------------------------------------------------------------------------------------
// Bruits partagés (calculés une fois)

/** Bruit de valeur périodique (0..1) sur `n` cases, en 2D ou 3D. */
function periodic(n: number, seed: number) {
  const r = mulberry32(seed);
  const v = new Float32Array(n * n * n);
  for (let i = 0; i < v.length; i++) v[i] = r();
  const s = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number, z: number) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const u = s(x - X), w = s(y - Y), q = s(z - Z);
    const x0 = X % n, x1 = (X + 1) % n, y0 = (Y % n) * n, y1 = ((Y + 1) % n) * n, z0 = (Z % n) * n * n, z1 = ((Z + 1) % n) * n * n;
    const a = v[x0 + y0 + z0] * (1 - u) + v[x1 + y0 + z0] * u;
    const b = v[x0 + y1 + z0] * (1 - u) + v[x1 + y1 + z0] * u;
    const c = v[x0 + y0 + z1] * (1 - u) + v[x1 + y0 + z1] * u;
    const d = v[x0 + y1 + z1] * (1 - u) + v[x1 + y1 + z1] * u;
    return (a * (1 - w) + b * w) * (1 - q) + (c * (1 - w) + d * w) * q;
  };
}

/** Volume de bruit (32³, répétable) pour les nuages. */
export function noiseVolume(size = 32): THREE.Data3DTexture {
  const n1 = periodic(4, 11), n2 = periodic(8, 12), n3 = periodic(16, 13);
  const data = new Uint8Array(size ** 3);
  let i = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const f = 1 / size;
        const v = n1(x * f * 4, y * f * 4, z * f * 4) * 0.55 + n2(x * f * 8, y * f * 8, z * f * 8) * 0.3 + n3(x * f * 16, y * f * 16, z * f * 16) * 0.15;
        data[i++] = Math.round(v * 255);
      }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Image de bruit répétable : R, G = nuages de bruit indépendants, B = crêtes (fissures), A = grain fin. */
export function noiseTexture(size = 512): THREE.DataTexture {
  const oct = (base: number, seed: number, n: number) => {
    const f = Array.from({ length: n }, (_, k) => periodic(Math.min(64, base << k), seed + k));
    return (u: number, v: number) => {
      let a = 0.5, s = 0, t = 0;
      for (let k = 0; k < n; k++) {
        const c = Math.min(64, base << k);
        s += a * f[k](u * c, v * c, 0.5);
        t += a;
        a *= 0.55;
      }
      return s / t;
    };
  };
  const r = oct(4, 101, 5), g = oct(5, 202, 4), b = oct(6, 303, 4), a = oct(32, 404, 2);
  const data = new Uint8Array(size * size * 4);
  const st = (x: number) => Math.min(255, Math.max(0, Math.round(((x - 0.5) * 1.7 + 0.5) * 255)));
  let i = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      data[i++] = st(r(u, v));
      data[i++] = st(g(u, v));
      data[i++] = Math.round((1 - Math.min(1, Math.abs(b(u, v) * 2 - 1) * 2.2)) * 255);
      data[i++] = st(a(u, v));
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * Pentes d'un bruit de `noiseTexture`, pour donner du relief sans dérivées d'écran (qui font des carrés de pixels) :
 * R, V = pente (u, v) des grandes formes et des fissures ; B, A = pente du grain. Valeur 0,5 = plat.
 */
export function slopeTexture(noise: THREE.DataTexture): THREE.DataTexture {
  const n = noise.image.width;
  const src = noise.image.data as Uint8Array;
  const out = new Uint8Array(n * n * 4);
  const big = (x: number, y: number) => {
    const i = (((y + n) % n) * n + ((x + n) % n)) * 4;
    return (src[i] * 0.7 + src[i + 1] * 0.3 - src[i + 2] * 0.28) / 255;
  };
  const fine = (x: number, y: number) => src[(((y + n) % n) * n + ((x + n) % n)) * 4 + 3] / 255;
  const enc = (d: number) => Math.min(255, Math.max(0, Math.round((d * SLOPE_SCALE + 0.5) * 255)));
  let o = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      out[o++] = enc((big(x + 1, y) - big(x - 1, y)) / 2);
      out[o++] = enc((big(x, y + 1) - big(x, y - 1)) / 2);
      out[o++] = enc((fine(x + 1, y) - fine(x - 1, y)) / 2);
      out[o++] = enc((fine(x, y + 1) - fine(x, y - 1)) / 2);
    }
  const t = noise.clone();
  t.image = { data: out, width: n, height: n };
  t.source = new THREE.TextureSource(t.image);
  t.needsUpdate = true;
  return t;
}
/** Pente par texel → octet. */
const SLOPE_SCALE = 5;

// ---------------------------------------------------------------------------------------------
// GLSL partagé

const CIEL_GLSL = `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uSunDir;
vec3 cielBase(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uZenith, uHorizon, pow(1.0 - h, 3.2));
  float mu = max(dot(d, uSunDir), 0.0);
  c += uGlow * (0.32 * pow(mu, 5.0) * pow(1.0 - h, 2.0) + 0.35 * pow(mu, 40.0));
  return c;
}`;

/** Épaisseur de nuage au point `p` (m) ; base à 900 m, sommets vers 1 700 m. */
const NUAGES_GLSL = `
precision highp sampler3D;
uniform sampler3D uVol; uniform float uCover; uniform float uCloudTime;
const float C0 = 900.0; const float C1 = 1700.0;
float nuage(vec3 p, bool fin) {
  float h = clamp((p.y - C0) / (C1 - C0), 0.0, 1.0);
  vec3 q = p + vec3(uCloudTime * 7.0, 0.0, uCloudTime * 3.0);
  float base = texture(uVol, q * vec3(0.000105, 0.00012, 0.000105)).r * 0.62 + texture(uVol, q * 0.00041 + 0.37).r * 0.38;
  // Base plate, sommet qui bourgeonne puis s'effiloche.
  float d = base - (1.0 - uCover) - h * h * 0.16;
  d *= smoothstep(0.0, 0.07, h) * smoothstep(1.0, 0.75, h);
  if (fin && d > 0.0) d -= (1.0 - texture(uVol, q * 0.0019).r) * 0.075 + texture(uVol, q * 0.0061).r * 0.035 - 0.03;
  return clamp(d * 7.0, 0.0, 1.0);
}`;

export interface SkyUniforms {
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uGlow: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uNight: { value: number };
  uMoonDir: { value: THREE.Vector3 };
  uCover: { value: number };
  uCloudTime: { value: number };
  uVol: { value: THREE.Data3DTexture };
  [k: string]: { value: unknown };
}

const QUAD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Largeur × hauteur de l'image du ciel, nombre de bandes rafraîchies tour à tour (une par image), pas dans les nuages. */
const FULL = { map: [2048, 640], strips: 24, steps: 36 };
const LITE = { map: [1536, 480], strips: 48, steps: 20 };

export interface RealSky {
  uniforms: SkyUniforms;
  dome: THREE.Mesh;
  /** Applique une palette (couleurs, direction du soleil, couverture, nuit 0..1). */
  set(p: SkyPalette, sunDir: THREE.Vector3, moonDir: THREE.Vector3, overcast: number, night: number): void;
  /** Avance les nuages et rafraîchit une bande du ciel (toutes si `all`). */
  update(renderer: THREE.WebGLRenderer, dt: number, eye: THREE.Vector3, all?: boolean): void;
  /** Carte d'environnement (reflets et lumière ambiante) pour le ciel du moment ; `ground` = couleur renvoyée par le sol. */
  environment(pmrem: THREE.PMREMGenerator, ground: THREE.Color): THREE.WebGLRenderTarget;
}

export function createSky(track: <T extends { dispose(): void }>(x: T) => T, lite = false): RealSky {
  const { map: MAP, strips: STRIPS, steps: STEPS } = lite ? LITE : FULL;
  const uniforms: SkyUniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color() },
    uNight: { value: 0 },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uCover: { value: 0.45 },
    uCloudTime: { value: 0 },
    uVol: { value: track(noiseVolume()) },
  };
  // Image du ciel : R = lumière du soleil diffusée, G = lumière ambiante, A = opacité.
  const map = track(new THREE.WebGLRenderTarget(MAP[0], MAP[1], { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping }));
  const cloudMat = track(
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { ...uniforms, uEye: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector3(0, 1, 0) } },
      vertexShader: QUAD_VERT,
      fragmentShader: `varying vec2 vUv; uniform vec3 uEye; uniform vec3 uLight;${NUAGES_GLSL}
      void main() {
        float az = vUv.x * 6.2831853;
        float y = sin(pow(vUv.y, 1.5) * 1.5707963); // plus fin vers l'horizon
        float r = sqrt(max(0.0, 1.0 - y * y));
        vec3 d = vec3(cos(az) * r, y + 0.035, sin(az) * r); // la Terre est ronde : les nuages descendent à l'horizon
        float t0 = (C0 - uEye.y) / d.y, t1 = (C1 - uEye.y) / d.y;
        const int N = ${STEPS};
        float dt = min((t1 - t0) / float(N), ${(6840 / STEPS).toFixed(1)});
        float t = t0 + dt * 0.5;
        float T = 1.0, L = 0.0, A = 0.0;
        for (int i = 0; i < N; i++) {
          vec3 p = uEye + d * t;
          float n = nuage(p, true);
          if (n > 0.01) {
            float s = 0.0;
            s += nuage(p + uLight * 60.0, false) * 60.0;
            s += nuage(p + uLight * 170.0, false) * 130.0;
            s += nuage(p + uLight * 380.0, false) * 240.0;
            float beer = exp(-s * 0.0085) * 0.75 + exp(-s * 0.0018) * 0.25;
            float a = 1.0 - exp(-n * dt * 0.016);
            float h = clamp((p.y - C0) / (C1 - C0), 0.0, 1.0);
            L += T * a * beer;
            A += T * a * (0.45 + 0.55 * h);
            T *= 1.0 - a;
            if (T < 0.02) break;
          }
          t += dt;
        }
        // Au ras de l'horizon, les nuages se perdent dans la brume.
        float k = smoothstep(0.0, 0.09, y);
        gl_FragColor = vec4(L, A, 0.0, (1.0 - T)) * k;
      }`,
    }),
  );
  const quad = track(new FullScreenQuad(cloudMat));

  const domeMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { ...uniforms, tCiel: { value: map.texture }, uEnv: { value: 0 }, uGround: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; }',
      fragmentShader: `varying vec3 vDir; ${CIEL_GLSL}
      uniform sampler2D tCiel; uniform vec3 uSunCol; uniform vec3 uMoonDir; uniform float uNight; uniform float uCloudTime; uniform float uEnv; uniform vec3 uGround;
      uniform highp sampler3D uVol;
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = cielBase(d);
        float mu = dot(d, uSunDir);
        if (uNight > 0.01) {
          // Voie lactée : une bande de lumière poussiéreuse.
          vec3 ax = normalize(vec3(0.45, 0.5, -0.74));
          float b = exp(-pow(dot(d, ax) * 4.2, 2.0));
          float v = texture(uVol, d * 0.9).r * texture(uVol, d * 2.7 + 0.3).r * 2.6;
          float dust = smoothstep(0.35, 0.7, texture(uVol, d * 1.6 + 0.7).r + (1.0 - b) * 0.2);
          c += uNight * b * v * (1.0 - 0.75 * dust) * vec3(0.045, 0.05, 0.075) * smoothstep(0.0, 0.25, d.y);
          // Étoiles : une par case du ciel, plus ou moins brillante, qui scintille.
          vec3 g = d * 150.0;
          vec3 cell = floor(g);
          vec3 hs = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
          if (hs.x > 0.965 - b * 0.02) {
            float e = length(g - cell - 0.3 - 0.4 * hs.yzx);
            float mag = pow(fract(hs.x * 91.7), 6.0) * 2.4 + 0.16;
            c += uNight * smoothstep(0.32, 0.0, e) * mag * (0.8 + 0.2 * sin(uCloudTime * 5.0 + hs.y * 40.0)) * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.7), hs.z) * smoothstep(0.0, 0.2, d.y);
          }
          // Lune : disque avec ses mers, et un halo.
          float m = dot(d, uMoonDir);
          float disc = smoothstep(0.99988, 0.99992, m);
          c = mix(c, vec3(1.5, 1.45, 1.3) * (0.55 + 0.6 * texture(uVol, d * 9.0).r), disc * uNight * (1.0 - uEnv));
          c += uNight * vec3(0.12, 0.15, 0.23) * (pow(max(m, 0.0), 900.0) * 0.8 + pow(max(m, 0.0), 40.0) * 0.12);
        }
        if (uEnv < 0.5) c += uSunCol * smoothstep(0.99992, 0.99997, mu) * 22.0;
        if (d.y > 0.0) {
          vec4 k = texture2D(tCiel, vec2(fract(atan(d.z, d.x) / 6.2831853 + 1.0), pow(asin(min(d.y, 1.0)) / 1.5707963, 0.6666667)));
          // Diffusion vers l'avant : liseré lumineux des nuages devant le soleil (ou la lune).
          float pm = max(mu, 0.0);
          vec3 lit = uSunCol * (0.2 + 0.18 * pow(pm, 3.0) + 0.5 * pow(pm, 24.0));
          vec3 amb = mix(uHorizon, uZenith, 0.35) * 0.95 + 0.0;
          c = c * (1.0 - k.a) + k.r * lit + k.g * amb;
        }
        if (uEnv > 0.5) c = mix(c, uGround, smoothstep(0.02, -0.06, d.y));
        gl_FragColor = vec4(c, 1.0);
        // Sans effet dans la chaîne d'images (qualité Max) ; utile quand on dessine droit à l'écran (Normal).
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
  );
  const geo = track(new THREE.IcosahedronGeometry(10, 5));
  const dome = new THREE.Mesh(geo, domeMat);
  dome.frustumCulled = false;
  dome.renderOrder = 10; // en dernier des objets opaques : seul le ciel visible est calculé
  dome.userData.noWeb = dome.userData.pbr = true;
  dome.raycast = () => {};

  const envDome = new THREE.Mesh(
    geo,
    track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { ...uniforms, tCiel: { value: map.texture }, uEnv: { value: 1 }, uGround: { value: new THREE.Color() } },
        vertexShader: domeMat.vertexShader,
        fragmentShader: domeMat.fragmentShader,
      }),
    ),
  );
  envDome.frustumCulled = false;
  const envScene = new THREE.Scene();
  envScene.add(envDome);

  let strip = 0;
  return {
    uniforms,
    dome,
    set(p, sunDir, moonDir, overcast, night) {
      uniforms.uZenith.value.setRGB(...p.zenith);
      uniforms.uHorizon.value.setRGB(...p.horizon);
      uniforms.uGlow.value.setRGB(...p.glow);
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uMoonDir.value.copy(moonDir);
      uniforms.uSunCol.value.setRGB(...p.sun).multiplyScalar(p.sunIntensity);
      uniforms.uNight.value = night * (1 - overcast);
      uniforms.uCover.value = 0.47 + 0.32 * overcast;
      (cloudMat.uniforms.uLight.value as THREE.Vector3).copy(night > 0.5 ? moonDir : sunDir);
      // Soleil couchant : la lumière rasante éclaire quand même le dessous des nuages.
      const l = cloudMat.uniforms.uLight.value as THREE.Vector3;
      l.y = Math.max(l.y, 0.12);
      l.normalize();
    },
    update(renderer, dt, eye, all = false) {
      uniforms.uCloudTime.value += dt;
      (cloudMat.uniforms.uEye.value as THREE.Vector3).copy(eye);
      const prev = renderer.getRenderTarget();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      const w = MAP[0] / STRIPS;
      map.scissorTest = !all;
      if (!all) {
        map.scissor.set(Math.floor(strip * w), 0, Math.ceil(w) + 1, MAP[1]);
        strip = (strip + 1) % STRIPS;
      }
      renderer.setRenderTarget(map);
      quad.render(renderer);
      renderer.setRenderTarget(prev);
      renderer.autoClear = auto;
    },
    environment(pmrem, ground) {
      (envDome.material.uniforms.uGround.value as THREE.Color).copy(ground);
      return pmrem.fromScene(envScene, 0.02, 0.1, 100, { size: lite ? 128 : 256 });
    },
  };
}

/** Couleur de l'horizon dans une direction (même calcul que `cielBase`), pour la brume simple de la qualité Normale. Pure. */
export function horizonColor(p: SkyPalette, sun: { x: number; y: number; z: number }, dx: number, dz: number): RGB {
  const l = Math.hypot(dx, dz) || 1;
  const h = 0.035;
  const mu = Math.max(0, ((dx / l) * sun.x + (dz / l) * sun.z) * Math.sqrt(1 - h * h) + h * sun.y);
  const k = (1 - h) ** 3.2;
  const g = 0.32 * mu ** 5 * (1 - h) ** 2 + 0.35 * mu ** 40;
  return [0, 1, 2].map((i) => p.zenith[i] + (p.horizon[i] - p.zenith[i]) * k + p.glow[i] * g) as RGB;
}

// ---------------------------------------------------------------------------------------------
// Brume et ombres des nuages

/**
 * Perspective aérienne : la couleur du ciel gagne sur les objets avec la distance (le bleu d'abord), moins en
 * altitude. S'applique après l'occlusion ; lit la profondeur du rendu principal (`depth()`, voir occlusion.ts).
 */
export class AtmospherePass extends Pass {
  readonly material: THREE.ShaderMaterial;
  private copy: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private target: THREE.WebGLRenderTarget;
  /** Sous l'eau, la brume de l'eau (scene.fog) suffit. */
  underwater = false;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private depth: () => THREE.Texture | null,
    sky: SkyUniforms,
    size: { x: number; y: number },
  ) {
    super();
    this.target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...sky,
        tDiffuse: { value: null },
        tDepth: { value: null },
        uInvP: { value: new THREE.Matrix4() },
        uInvV: { value: new THREE.Matrix4() },
        uEye: { value: new THREE.Vector3() },
        uHaze: { value: 0.0006 },
        uFall: { value: 0.006 },
        uShade: { value: 0.5 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform highp sampler2D tDepth;
      uniform mat4 uInvP; uniform mat4 uInvV; uniform vec3 uEye; uniform float uHaze; uniform float uFall; uniform float uShade;
      ${CIEL_GLSL}${NUAGES_GLSL}
      void main() {
        vec4 src = texture2D(tDiffuse, vUv);
        float z = texture2D(tDepth, vUv).r;
        if (z >= 1.0) { gl_FragColor = src; return; }
        vec4 v = uInvP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        vec3 w = (uInvV * vec4(v.xyz / v.w, 1.0)).xyz;
        vec3 r = w - uEye;
        float dist = length(r);
        vec3 d = r / max(dist, 1e-4);
        vec3 c = src.rgb;
        // Ombre des nuages : on remonte vers le soleil jusqu'à la couche de nuages.
        if (uShade > 0.01 && uSunDir.y > 0.08) {
          vec3 q = w + uSunDir * ((C0 + 230.0 - w.y) / uSunDir.y);
          float s = nuage(vec3(q.x, C0 + 230.0, q.z), false);
          c *= 1.0 - uShade * smoothstep(0.05, 0.75, s) * smoothstep(0.08, 0.25, uSunDir.y);
        }
        // Épaisseur de brume traversée (exponentielle avec l'altitude).
        float k = d.y * uFall;
        float od = uHaze * exp(-max(uEye.y, 0.0) * uFall) * (abs(k * dist) < 1e-3 ? dist : (1.0 - exp(-k * dist)) / k);
        vec3 f = 1.0 - exp(-od * vec3(0.72, 1.0, 1.45));
        vec3 air = cielBase(normalize(vec3(d.x, max(d.y, 0.0) * 0.5 + 0.035, d.z)));
        gl_FragColor = vec4(mix(c, air, f), src.a);
      }`,
    });
    this.copy = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { t: { value: null } },
      vertexShader: QUAD_VERT,
      fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, vUv); }',
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(w: number, h: number) {
    this.target.setSize(w, h);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const depth = this.underwater ? null : this.depth();
    let src = readBuffer.texture;
    if (depth) {
      const u = this.material.uniforms;
      u.tDiffuse.value = readBuffer.texture;
      u.tDepth.value = depth;
      u.uInvP.value.copy(this.camera.projectionMatrixInverse);
      u.uInvV.value.copy(this.camera.matrixWorld);
      u.uEye.value.setFromMatrixPosition(this.camera.matrixWorld);
      this.quad.material = this.material;
      // Image intermédiaire : la profondeur lue appartient au tampon où il faut écrire ensuite.
      renderer.setRenderTarget(this.target);
      this.quad.render(renderer);
      src = this.target.texture;
    }
    this.copy.uniforms.t.value = src;
    this.quad.material = this.copy;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose() {
    this.target.dispose();
    this.material.dispose();
    this.copy.dispose();
    this.quad.dispose();
  }
}

/** Étalonnage de l'image finale (après la conversion en couleurs d'écran). */
export function createGrade(): ShaderPass {
  return new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uSat: { value: 1.04 }, uContrast: { value: 0.2 }, uVignette: { value: 0.16 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uSat; uniform float uContrast; uniform float uVignette;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, uSat);
      c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
      vec2 p = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.18, 0.62, dot(p, p) * 1.5);
      c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      gl_FragColor = vec4(c, 1.0);
    }`,
  });
}
