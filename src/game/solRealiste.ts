// Sols du mode réaliste : prairie, terre, roche, éboulis, neige, sable mouillé, grès, allées. Les matières sont mélangées
// par pixel selon la pente, l'altitude et un bruit partagé (atmosphere.ts → noiseTexture), avec leurs propres reliefs.
// `HERBE_GLSL` donne la couleur de la prairie ; les brins d'herbe (herbeRealiste.ts) lisent la même, donc ils se fondent.
import * as THREE from 'three';
import { FAR_RADIUS, farHeight } from './plantation';
import { lakeEdge, onPath, PARC, pathDistance } from './parc';
import { canyonColor } from './canyon';
import type { DecorSpec } from '../lib/catalog';

export interface GroundLook {
  /** Prairie : couleur à l'ombre des brins et au soleil. */
  grass: { base: string; tip: string };
  /** Herbe sèche mêlée à la verte (0..1). */
  dry: number;
  /** Sable au-dessous de cette altitude, neige au-dessus. */
  sandBelow?: number;
  snowAbove?: number;
  /** Tapis de feuilles et d'aiguilles (sous-bois). */
  litter?: number;
  /** Roche des strates du canyon (couleur du reste prise dans les sommets). */
  desert?: boolean;
  /** Allées et berges du parc. */
  paths?: boolean;
}

export const HERBE_GLSL = `
vec3 herbeCouleur(sampler2D bruit, vec2 p, vec3 ombre, vec3 soleil, float sec) {
  vec4 a = texture2D(bruit, p / 143.0);
  vec4 b = texture2D(bruit, p.yx / 31.0);
  float m = a.r * 0.6 + b.g * 0.4;
  vec3 c = mix(ombre, soleil, 0.28 + 0.5 * m);
  float s = smoothstep(0.52, 0.85, a.g * 0.65 + b.r * 0.35 + sec * 0.35) * sec;
  c = mix(c, vec3(0.34, 0.27, 0.11) * (0.7 + 0.5 * m), s);
  return c * mix(vec3(0.9, 1.0, 0.92), vec3(1.08, 0.98, 1.0), b.r);
}`;

/** Carte des allées : R = distance à l'allée, V = distance à la rive (0..8 m), nette à toute distance. */
export function bakePaths(size: number, n = 768): THREE.DataTexture {
  const data = new Uint8Array(n * n * 4);
  let i = 0;
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const x = ((a + 0.5) / n - 0.5) * size;
      const z = ((b + 0.5) / n - 0.5) * size;
      const island = Math.hypot(x - PARC.island.x, z - PARC.island.z) < PARC.island.r + 3;
      data[i++] = Math.round(Math.min(1, pathDistance(x, z) / 8) * 255);
      data[i++] = island ? 255 : Math.round(Math.min(1, Math.max(0, (lakeEdge(x, z) + 2) / 8)) * 255);
      data[i++] = onPath(x, z) ? 255 : 0;
      data[i++] = 255;
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export interface GroundTextures {
  noise: THREE.Texture;
  slope: THREE.Texture;
  grass: THREE.Texture;
  dirt: THREE.Texture;
  paths: THREE.Texture | null;
}

/** Matériau du sol. `size` : côté de la carte (m), pour la carte des allées. */
export function groundMaterial(look: GroundLook, tex: GroundTextures, size: number, lite = false): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, vertexColors: !!look.desert });
  const base = new THREE.Color(look.grass.base);
  const tip = new THREE.Color(look.grass.tip);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tBruit: { value: tex.noise },
      tPente: { value: tex.slope },
      tHerbe: { value: tex.grass },
      tTerre: { value: tex.dirt },
      tAllees: { value: tex.paths },
      uOmbre: { value: base },
      uSoleil: { value: tip },
      uSec: { value: look.dry },
      uSable: { value: look.sandBelow ?? -1e6 },
      uNeige: { value: look.snowAbove ?? 1e6 },
      uLitiere: { value: look.litter ?? 0 },
      uCote: { value: size },
    });
    if (look.desert) sh.defines = { ...sh.defines, SOL_DESERT: '' };
    if (lite) sh.defines = { ...sh.defines, SOL_LEGER: '' };
    if (look.paths) sh.defines = { ...sh.defines, SOL_ALLEES: '' };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos; varying vec3 vWNorm;
        uniform sampler2D tBruit; uniform sampler2D tPente; uniform sampler2D tHerbe; uniform sampler2D tTerre; uniform sampler2D tAllees;
        uniform vec3 uOmbre; uniform vec3 uSoleil; uniform float uSec; uniform float uSable; uniform float uNeige; uniform float uLitiere; uniform float uCote;
        float solRugueux; vec3 solPente;
        ${HERBE_GLSL}
        #ifdef SOL_LEGER
        // Téléphone : seules les faces qui comptent sont lues. Les dérivées sont calculées une fois, hors des branches.
        vec3 solDx; vec3 solDy;
        vec4 lire(sampler2D t, vec3 p, vec3 s, vec3 w) {
          vec3 q = p * s, a = solDx * s, b = solDy * s;
          vec4 c = vec4(0.0);
          if (w.x > 0.0) c += textureGrad(t, q.zy, a.zy, b.zy) * w.x;
          if (w.y > 0.0) c += textureGrad(t, q.xz, a.xz, b.xz) * w.y;
          if (w.z > 0.0) c += textureGrad(t, q.xy, a.xy, b.xy) * w.z;
          return c;
        }
        vec3 pente1(vec3 p, vec3 s, vec3 w, float gros, float fin) {
          vec3 q = p * s, a = solDx * s, b = solDy * s, r = vec3(0.0);
          vec2 k = vec2(0.5);
          if (w.x > 0.0) { vec4 e = textureGrad(tPente, q.zy, a.zy, b.zy) - 0.5; k = e.xy * gros + e.zw * fin; r += vec3(0.0, k.y, k.x) * w.x; }
          if (w.y > 0.0) { vec4 e = textureGrad(tPente, q.xz, a.xz, b.xz) - 0.5; k = e.xy * gros + e.zw * fin; r += vec3(k.x, 0.0, k.y) * w.y; }
          if (w.z > 0.0) { vec4 e = textureGrad(tPente, q.xy, a.xy, b.xy) - 0.5; k = e.xy * gros + e.zw * fin; r += vec3(k.x, k.y, 0.0) * w.z; }
          return r;
        }
        #endif
        // Bruit projeté sur les trois faces : pas d'étirement sur les falaises.
        vec4 trois(vec3 p, vec3 w) { return texture2D(tBruit, p.zy) * w.x + texture2D(tBruit, p.xz) * w.y + texture2D(tBruit, p.xy) * w.z; }
        // Pente (repère monde) d'un relief de bruit projeté sur les trois faces : x, y de la texture = grandes formes, z, w = grain.
        vec3 penteTrois(vec3 p, vec3 w, float gros, float fin) {
          vec4 a = texture2D(tPente, p.zy) - 0.5, b = texture2D(tPente, p.xz) - 0.5, c = texture2D(tPente, p.xy) - 0.5;
          vec2 u = a.xy * gros + a.zw * fin, v = b.xy * gros + b.zw * fin, t = c.xy * gros + c.zw * fin;
          return vec3(0.0, u.y, u.x) * w.x + vec3(v.x, 0.0, v.y) * w.y + vec3(t.x, t.y, 0.0) * w.z;
        }`,
      )
      // Les couleurs des sommets (canyon) sont mélangées ici, pas multipliées ensuite.
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <map_fragment>',
        `
        vec2 wp = vWPos.xz;
        vec3 wn = normalize(vWNorm);
        float loin = distance(vWPos, cameraPosition);
        vec4 b1 = texture2D(tBruit, wp / 61.0);
        vec4 b2 = texture2D(tBruit, wp.yx / 13.0 + 0.3);
        vec4 b3 = texture2D(tBruit, wp / 2.9);
        vec3 terreT = texture2D(tTerre, wp * 0.31).rgb;
        float grain = clamp(dot(terreT, vec3(0.333)) / 0.05, 0.4, 2.0);
        float brin = clamp(dot(texture2D(tHerbe, wp * 0.43).rgb, vec3(0.333)) / 0.052, 0.4, 1.9);
        float pente = 1.0 - clamp(wn.y, 0.0, 1.0);
        float melange = b1.r * 0.5 + b2.g * 0.5 - 0.5;

        // Prairie
        vec3 col = herbeCouleur(tBruit, wp, uOmbre, uSoleil, uSec) * mix(brin, 1.0, 0.45) * (0.82 + 0.36 * b3.a);
        vec4 pS = texture2D(tPente, wp / 2.9) - 0.5;
        vec3 pSol = vec3(pS.x * 0.5 + pS.z * 0.9, 0.0, pS.y * 0.5 + pS.w * 0.9);
        #ifndef SOL_LEGER
        pS = texture2D(tPente, wp / 13.0) - 0.5;
        pSol += vec3(pS.x, 0.0, pS.y) * 0.7;
        #endif
        solPente = pSol;
        solRugueux = 0.95;
        // Terre nue par plaques, litière du sous-bois
        vec3 terre = vec3(0.16, 0.105, 0.062) * grain;
        col = mix(col, terre, smoothstep(0.7, 0.86, b2.r * 0.6 + b1.g * 0.4) * 0.6);
        if (uLitiere > 0.0) {
          vec3 feuilles = mix(vec3(0.13, 0.075, 0.035), vec3(0.23, 0.14, 0.065), b3.r) * mix(grain, 1.0, 0.4);
          col = mix(col, feuilles, uLitiere * smoothstep(0.36, 0.6, b1.r * 0.5 + b2.r * 0.35 + b3.a * 0.15));
        }

        // Roche : gros blocs, fissures sombres, lichens
        vec3 w3 = pow(abs(wn), vec3(4.0)); w3 /= w3.x + w3.y + w3.z;
        #ifdef SOL_LEGER
        solDx = dFdx(vWPos); solDy = dFdy(vWPos);
        w3 = max(w3 - 0.06, 0.0); w3 /= w3.x + w3.y + w3.z;
        // Sur le plat, la roche ne se voit pas : on ne la calcule pas (en dessous de ce seuil, son mélange vaut zéro).
        #ifdef SOL_DESERT
        bool rocheux = vWPos.y > 0.4 && pente > 0.0;
        #else
        bool rocheux = pente > 0.04;
        #endif
        vec4 r1 = vec4(0.5), r2 = vec4(0.5);
        if (rocheux) {
          r1 = lire(tBruit, vWPos, vec3(1.0, 1.6, 1.0) / 34.0, w3);
          r2 = lire(tBruit, vWPos, vec3(1.0, 1.4, 1.0) / 6.0, w3);
        }
        // Téléphone : un seul autre bruit de roche, dont chaque canal sert à une échelle.
        vec4 r3 = r2;
        #else
        vec4 r1 = trois(vWPos * vec3(1.0, 1.6, 1.0) / 34.0, w3);
        vec4 r2 = trois(vWPos * vec3(1.0, 1.4, 1.0) / 7.3, w3);
        vec4 r3 = trois(vWPos / 1.7, w3);
        #endif
        float roc = r1.r * 0.45 + r2.g * 0.35 + r3.a * 0.2;
        #ifndef SOL_DESERT
        vec3 roche = mix(vec3(0.075, 0.066, 0.056), vec3(0.36, 0.32, 0.265), smoothstep(0.2, 0.8, roc));
        roche *= (1.0 - 0.45 * smoothstep(0.6, 1.0, r1.b)) * (1.0 - 0.4 * smoothstep(0.75, 1.0, r2.b));
        roche = mix(roche, vec3(0.2, 0.21, 0.1), smoothstep(0.62, 0.8, r2.r) * 0.35);
        #ifdef SOL_LEGER
        vec3 pRoche = rocheux ? pente1(vWPos, vec3(1.0, 1.5, 1.0) / 14.0, w3, 5.0, 1.6) : vec3(0.0);
        #else
        vec3 pRoche = penteTrois(vWPos * vec3(1.0, 1.6, 1.0) / 34.0, w3, 5.5, 0.0) + penteTrois(vWPos * vec3(1.0, 1.4, 1.0) / 7.3, w3, 4.2, 0.8) + penteTrois(vWPos / 1.7, w3, 1.6, 1.0);
        #endif
        // Éboulis entre l'herbe et la paroi
        float kE = smoothstep(0.12, 0.24, pente + melange * 0.16);
        col = mix(col, mix(terre * 1.6, roche, 0.6) * (0.75 + 0.5 * r3.a), kE * 0.75);
        float kR = smoothstep(0.24, 0.36, pente + (roc - 0.5) * 0.3);
        col = mix(col, roche, kR);
        solPente = mix(solPente, pRoche, max(kR, kE * 0.45));
        #endif

        // Sable : rides, laisse de mer, sable mouillé près de l'eau
        float kS = 1.0 - smoothstep(uSable - 0.9, uSable + 0.9, vWPos.y + melange * 2.2);
        if (kS > 0.0) {
          float kRide = smoothstep(0.4, 0.65, b1.g) * (1.0 - smoothstep(10.0, 45.0, loin));
          float rides = kRide * sin(dot(wp, vec2(6.2, 2.6)) + b2.r * 11.0 + b1.r * 26.0);
          vec3 sable = mix(vec3(0.38, 0.3, 0.19), vec3(0.54, 0.445, 0.3), b1.r * 0.6 + b3.a * 0.4) * mix(grain, 1.0, 0.82) * (1.0 + rides * 0.035);
          float mouille = 1.0 - smoothstep(0.12, 0.75, vWPos.y + melange * 0.5);
          sable *= mix(vec3(1.0), vec3(0.42, 0.4, 0.38), mouille);
          sable = mix(sable, vec3(0.13, 0.1, 0.055) * grain, smoothstep(0.6, 0.85, b3.a * 0.6 + b2.g * 0.4) * (1.0 - smoothstep(0.0, 0.22, abs(vWPos.y - 0.95 + melange * 0.7))) * 0.7);
          col = mix(col, sable, kS);
          solPente = mix(solPente, pSol * 0.35 * (1.0 - mouille) + vec3(6.2, 0.0, 2.6) * 0.02 * kRide * cos(dot(wp, vec2(6.2, 2.6)) + b2.r * 11.0 + b1.r * 26.0) * (1.0 - mouille), kS);
          solRugueux = mix(solRugueux, mix(0.95, 0.32, mouille), kS);
        }

        #ifdef SOL_ALLEES
        vec2 pu = wp / uCote + 0.5;
        if (pu.x > 0.0 && pu.x < 1.0 && pu.y > 0.0 && pu.y < 1.0) {
          vec3 al = texture2D(tAllees, pu).rgb;
          float dA = al.r * 8.0 + (b3.a - 0.5) * 0.5 + (b2.r - 0.5) * 0.5;
          float dL = al.g * 8.0 - 2.0 + (b3.a - 0.5) * 0.5 + (b2.g - 0.5) * 1.2;
          // Berge : terre humide puis herbe
          float kB = 1.0 - smoothstep(0.5, 1.8, dL);
          col = mix(col, vec3(0.12, 0.09, 0.055) * grain * mix(0.7, 1.3, smoothstep(-0.5, 1.2, dL)), kB);
          solRugueux = mix(solRugueux, 0.6, kB * (1.0 - smoothstep(0.0, 0.8, dL)));
          // Allée en stabilisé : gravier fin, bords terreux
          float bord = ${PARC.pathHalf.toFixed(2)};
          float kA = 1.0 - smoothstep(bord - 0.12, bord + 0.12, dA);
          vec3 gravier = mix(vec3(0.33, 0.265, 0.175), vec3(0.47, 0.395, 0.275), b1.r * 0.5 + b2.r * 0.5) * mix(grain, 1.0, 0.72);
          gravier *= 1.0 - 0.18 * smoothstep(0.55, 0.9, b2.g);
          col = mix(col, terre * 1.5, (1.0 - smoothstep(bord, bord + 0.6, dA)) * 0.75);
          col = mix(col, gravier, kA);
          solPente = mix(solPente, pSol * 0.5, kA);
        }
        #endif

        #ifdef SOL_DESERT
        {
          // Sable et plateau : couleur des sommets, adoucie, avec le grain ; falaises : strates irrégulières.
          vec3 sol = mix(vColor.rgb, vec3(dot(vColor.rgb, vec3(0.333))) * vec3(1.12, 0.98, 0.8), 0.22) * 0.82;
          sol = mix(sol, herbeCouleur(tBruit, wp, uOmbre, uSoleil, 0.35) * mix(brin, 1.0, 0.45), smoothstep(-0.1, 0.1, (vColor.g - vColor.r) + (b3.a - 0.5) * 0.25 + (b2.r - 0.5) * 0.25));
          sol *= mix(grain, 1.0, 0.6) * (0.8 + 0.4 * b2.r);
          float yy = vWPos.y + (b1.r - 0.5) * 5.0 + (r2.r - 0.5) * 1.1;
          vec4 s1 = texture2D(tBruit, vec2(0.13, yy / 47.0));
          vec4 s2 = texture2D(tBruit, vec2(0.61, yy / 9.0));
          vec3 gres = mix(vec3(0.27, 0.085, 0.04), vec3(0.46, 0.205, 0.095), smoothstep(0.35, 0.62, s1.r));
          gres = mix(gres, vec3(0.56, 0.395, 0.235), smoothstep(0.54, 0.6, s1.g));
          gres = mix(gres, vec3(0.17, 0.07, 0.042), smoothstep(0.55, 0.7, s2.g) * 0.55);
          gres *= 0.55 + 0.9 * roc;
          // Patine sombre qui coule sur les parois, fissures
          float coule = texture2D(tBruit, vec2((wp.x + wp.y) / 19.0, vWPos.y / 160.0)).g;
          gres = mix(gres, gres * vec3(0.42, 0.38, 0.4), smoothstep(0.58, 0.85, coule) * 0.75);
          gres *= 1.0 - 0.45 * smoothstep(0.75, 1.0, r1.b);
          float paroi = smoothstep(0.1, 0.32, pente + (roc - 0.5) * 0.2) * smoothstep(0.4, 1.6, vWPos.y);
          col = mix(sol, gres, paroi);
          // Lits de roche en saillie
          float lit = texture2D(tBruit, vec2(0.61, (yy + 0.35) / 9.0)).r - texture2D(tBruit, vec2(0.61, (yy - 0.35) / 9.0)).r;
          #ifdef SOL_LEGER
          vec3 pGres = (paroi > 0.0 ? pente1(vWPos, vec3(1.0, 2.0, 1.0) / 12.0, w3, 3.2, 1.2) : vec3(0.0)) + vec3(0.0, lit * 3.2, 0.0);
          #else
          vec3 pGres = penteTrois(vWPos * vec3(1.0, 1.8, 1.0) / 34.0, w3, 3.0, 0.0) + penteTrois(vWPos * vec3(1.0, 2.2, 1.0) / 7.3, w3, 2.0, 0.6) + penteTrois(vWPos / 1.7, w3, 0.9, 0.8) + vec3(0.0, lit * 3.2, 0.0);
          #endif
          solPente = mix(pSol, pGres, paroi);
        }
        #endif

        // Neige : tient sur le plat, coule dans les couloirs, laisse la roche nue sur les parois
        float kN = smoothstep(uNeige - 7.0, uNeige + 9.0, vWPos.y + (b1.r - 0.5) * 26.0 + (b2.r - 0.5) * 8.0) * (1.0 - smoothstep(0.2, 0.34, pente + (roc - 0.5) * 0.4));
        if (kN > 0.0) {
          col = mix(col, vec3(0.62, 0.66, 0.72) * (0.93 + 0.1 * b3.a), kN);
          #ifdef SOL_LEGER
          solPente *= 1.0 - 0.8 * kN;
          #else
          solPente = mix(solPente, penteTrois(vWPos / 21.0, w3, 1.3, 0.0), kN);
          #endif
          solRugueux = mix(solRugueux, 0.62, kN);
        }
        diffuseColor.rgb *= col;
        `,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = solRugueux;')
      .replace(
        '#include <normal_fragment_maps>',
        `{
          vec3 pv = (viewMatrix * vec4(solPente, 0.0)).xyz;
          pv -= normal * dot(pv, normal);
          normal = normalize(normal - pv * (1.0 - 0.55 * smoothstep(250.0, 1500.0, loin)));
        }`,
      );
  };
  mat.customProgramCacheKey = () => `sol|${!!look.desert}|${!!look.paths}|${lite}`;
  return mat;
}

/** Relief lointain : un anneau autour de la carte, jusqu'à l'horizon (même matériau que le sol). */
export function horizonGeometry(d: DecorSpec, half: number): THREE.BufferGeometry {
  const side = 96;
  const rows = 46;
  const per = side * 4;
  const pos = new Float32Array((per + 1) * (rows + 1) * 3);
  let o = 0;
  for (let j = 0; j <= rows; j++) {
    // Les rangs s'espacent avec la distance ; le premier passe juste sous le bord de la carte.
    const r = j === 0 ? half - 3 : half * Math.pow(FAR_RADIUS / half, j / rows);
    for (let i = 0; i <= per; i++) {
      const k = i % per;
      const s = Math.floor(k / side);
      const t = ((k % side) / side) * 2 - 1;
      const [ux, uz] = s === 0 ? [t, -1] : s === 1 ? [1, t] : s === 2 ? [-t, 1] : [-1, -t];
      // Du carré (bord de la carte) vers le cercle (horizon).
      const c = Math.min(1, j / 14);
      const l = Math.hypot(ux, uz);
      const f = r * (1 - c + (c * 1.12) / l);
      const x = ux * f;
      const z = uz * f;
      pos[o++] = x;
      pos[o++] = farHeight(x, z, d, half) - (j === 0 ? 0.6 : 0);
      pos[o++] = z;
    }
  }
  const idx: number[] = [];
  const w = per + 1;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < per; i++) {
      const a = j * w + i;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // Face vers le haut quel que soit le sens de parcours.
  g.setIndex(idx);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(w * 3) < 0) {
    for (let k = 0; k < idx.length; k += 3) [idx[k], idx[k + 1]] = [idx[k + 1], idx[k]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  if (d.id === 'canyon') {
    const n = g.attributes.normal;
    const col = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const c = canyonColor(pos[i], pos[i + 1], pos[i + 2], n.getY(i / 3));
      col.set(c, i);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  return g;
}
