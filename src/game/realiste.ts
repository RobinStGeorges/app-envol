// Mode « Réaliste » (PC) : ciel physique, soleil et ombres, matériaux PBR, eau réfléchissante,
// vrais arbres (ez-tree), herbe animée, nuages, occlusion ambiante et post-traitement.
// Ce module (et ez-tree, ~4 Mo de textures d'écorce et de feuilles) n'est chargé qu'en mode réaliste.
import { addStrata } from './canyon';
import * as THREE from 'three';
import { addMatieres, loadMatieres, type Matiere } from './matieres';
import { aoScale, shareDepth } from './occlusion';
import { assetUrl } from '../lib/assets';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Tree } from '@dgreenheck/ez-tree';
import type { DecorSpec } from '../lib/catalog';
import type { Placement, WorldInfo } from './world';
import { mulberry32, seedOf } from './terrain';

export interface RealisticContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  decor: DecorSpec;
  world: WorldInfo;
  /** Oiseau (pour les ombres et les matériaux). */
  bird: THREE.Object3D;
  wingspan: number;
  base: string;
}

export interface RealisticFx {
  update(dt: number, focus: { x: number; y: number; z: number }): void;
  /** Heure et météo (ciel.ts) : soleil, lumière, brume. */
  setSky(s: import('./ciel').SkyState): void;
  render(dt: number): void;
  /** Ajoute une passe d'image (vision nocturne…) avant le halo et la sortie. */
  addPass(pass: import('three/examples/jsm/postprocessing/Pass.js').Pass): void;
  resize(w: number, h: number): void;
  /** Finesse de l'image (pixels de rendu par pixel CSS). */
  setPixelRatio(pr: number): void;
  /** Caméra sous l'eau : ciel et nuages cachés (on voit la surface d'en dessous). */
  setUnderwater(on: boolean): void;
  /** Passe en PBR ce qui a été ajouté après coup (animaux du décor, repères de mission). */
  adopt(root: THREE.Object3D): void;
  dispose(): void;
}

/** Ambiance par décor : hauteur du soleil, brume, herbe. */
interface Mood {
  elevation: number; // degrés
  azimuth: number; // degrés
  turbidity: number;
  fog: number; // densité FogExp2
  exposure: number;
  grass: { base: string; tip: string; density: number };
  sandBelow?: number;
  snowAbove?: number;
  /** Désert (canyon) : couleurs du relief prises dans ses sommets (strates), la texture n'apporte que le grain. */
  desert?: boolean;
  /** Allées (parc) : attribut `pathMask` des sommets (1 = sable, entre les deux = berge), texture de terre. */
  paths?: boolean;
}

const MOODS: Record<string, Mood> = {
  parc: { elevation: 38, azimuth: 160, turbidity: 2.5, fog: 0.0026, exposure: 0.85, grass: { base: '#2f5a1c', tip: '#8fbf4a', density: 1 }, paths: true },
  foret: { elevation: 24, azimuth: 120, turbidity: 4, fog: 0.0045, exposure: 0.8, grass: { base: '#243f17', tip: '#6f9a3a', density: 0.8 } },
  montagne: { elevation: 42, azimuth: 200, turbidity: 3, fog: 0.0016, exposure: 0.85, grass: { base: '#3b5a22', tip: '#a3b866', density: 0.6 }, snowAbove: 48 },
  mer: { elevation: 16, azimuth: 250, turbidity: 4, fog: 0.0022, exposure: 0.8, grass: { base: '#5c6a2c', tip: '#c9c07a', density: 0.45 }, sandBelow: 3.2 },
  nuit: { elevation: 35, azimuth: 140, turbidity: 2, fog: 0.0035, exposure: 1.4, grass: { base: '#0f1f12', tip: '#2f4a2c', density: 0.8 } },
  maison: { elevation: 40, azimuth: 165, turbidity: 2.5, fog: 0.004, exposure: 0.47, grass: { base: '#2f5a1c', tip: '#8fbf4a', density: 1 } },
  canyon: { elevation: 48, azimuth: 215, turbidity: 3.5, fog: 0.0019, exposure: 0.8, grass: { base: '#3e6a22', tip: '#9fc05a', density: 0.6 }, desert: true },
};

/** Variantes d'arbres ez-tree par décor, et hauteur réelle visée (m). */
const TREES: Record<string, { conifer: string[]; leafy: string[] }> = {
  parc: { conifer: ['Pine Medium'], leafy: ['Oak Medium', 'Ash Medium', 'Aspen Medium'] },
  foret: { conifer: ['Pine Medium', 'Pine Large'], leafy: ['Oak Medium', 'Ash Medium'] },
  montagne: { conifer: ['Pine Medium', 'Pine Small'], leafy: ['Aspen Small'] },
  mer: { conifer: ['Pine Small'], leafy: ['Bush 1', 'Bush 2'] },
  nuit: { conifer: ['Pine Medium'], leafy: ['Oak Medium', 'Ash Medium'] },
  maison: { conifer: ['Pine Medium'], leafy: ['Oak Medium', 'Ash Medium'] }, // trembles dorés : pas dans un jardin en été
  canyon: { conifer: [], leafy: [] }, // cactus et palmiers : construits par canyon.ts
};
const TREE_HEIGHT = { conifer: 11, leafy: 9 };

const isSrgbColorTex = (t: THREE.Texture | null) => t && (t.colorSpace = THREE.SRGBColorSpace);

export async function setupRealistic(ctx: RealisticContext): Promise<RealisticFx> {
  const { renderer, scene, camera, decor: d, world } = ctx;
  const mood = MOODS[d.id] ?? MOODS.parc;
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const night = !!d.night;
  const uTime = { value: 0 };

  // ---------- Rendu ----------
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = mood.exposure * (night ? 1 : 0.55); // le ciel physique est très lumineux (HDR)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // filtrage doux par défaut depuis three r18x

  // Les lumières du mode standard sont remplacées.
  const old: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight) old.push(o);
  });
  old.forEach((o) => o.removeFromParent());

  // ---------- Soleil (ou lune) ----------
  const sunDir = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(90 - mood.elevation),
    THREE.MathUtils.degToRad(mood.azimuth),
  );
  const sun = new THREE.DirectionalLight(night ? '#b7c6ff' : '#fff1dc', night ? 1.4 : 3.2); // la nuit : clair de lune
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const shadowSize = Math.min(90, 14 + ctx.wingspan * 28); // ombres nettes autour d'une mésange, larges autour d'un gypaète
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -shadowSize / 2;
  sc.right = sc.top = shadowSize / 2;
  sc.near = 1;
  sc.far = 600;
  scene.add(sun, sun.target);
  const fill = new THREE.HemisphereLight(night ? '#4a5aa8' : '#cfe3ff', night ? '#101a14' : '#4a5a32', night ? 0.7 : 0.5);
  scene.add(fill);

  // ---------- Ciel et éclairage d'environnement ----------
  const pmrem = track(new THREE.PMREMGenerator(renderer));
  let sky: Sky | null = null;
  if (!night) {
    sky = new Sky();
    sky.scale.setScalar(1800);
    const u = sky.material.uniforms;
    u.turbidity.value = mood.turbidity;
    u.rayleigh.value = 1.1; // ciel bleu franc
    u.mieCoefficient.value = 0.0018; // peu de voile laiteux autour du soleil
    u.mieDirectionalG.value = 0.76;
    u.sunPosition.value.copy(sunDir);
    track(sky.geometry);
    track(sky.material);
    // Carte d'environnement (reflets, lumière ambiante des matériaux PBR) calculée depuis le ciel.
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(100);
    envSky.material.uniforms.sunPosition.value.copy(sunDir);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'] as const)
      envSky.material.uniforms[k].value = u[k].value;
    envScene.add(envSky);
    const rt = track(pmrem.fromScene(envScene, 0.04));
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.45;
    envSky.geometry.dispose();
    envSky.material.dispose();
    scene.background = null;
    scene.add(sky);
  } else {
    scene.background = new THREE.Color('#0a1130');
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#2a3670');
    const rt = track(pmrem.fromScene(envScene, 0.04));
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.5;
  }
  // Brume bleutée assortie à l'horizon du ciel.
  const fogColor = new THREE.Color(night ? '#141c40' : '#a9c4dc');
  scene.fog = new THREE.FogExp2(fogColor, mood.fog);

  // ---------- Matériaux : tout en PBR ----------
  const loader = new THREE.TextureLoader();
  const tex = (name: string, srgb: boolean, repeat = true) => {
    const t = track(loader.load(`${ctx.base}textures/${name}`));
    if (srgb) isSrgbColorTex(t);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const tGrass = tex('herbe.jpg', true);
  const tDirt = tex('terre.jpg', true);
  const tDirtN = tex('terre-normale.jpg', false);

  const converted = new Map<THREE.Material, THREE.Material>();
  const toStandard = (m: THREE.Material, smooth: boolean): THREE.Material => {
    const lm = m as THREE.MeshLambertMaterial;
    if (!(lm as unknown as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial) return m;
    const done = converted.get(m);
    if (done) return done;
    // Couleurs de sommets (animaux, personnages, feuillage) : léger reflet de velours (tissu, pelage, feuilles).
    const Mat = lm.vertexColors ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const s = track(
      new Mat({
        color: lm.color,
        map: lm.map,
        roughness: 0.85,
        metalness: 0,
        flatShading: smooth ? false : lm.flatShading,
        transparent: lm.transparent,
        opacity: lm.opacity,
        side: lm.side,
        vertexColors: lm.vertexColors,
        alphaTest: lm.alphaTest,
      }),
    );
    // Shaders ajoutés (vent du feuillage, grain de détail) : gardés (mêmes points d'insertion en PBR).
    if (lm.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) {
      s.onBeforeCompile = lm.onBeforeCompile;
      s.customProgramCacheKey = () => `pbr|${lm.customProgramCacheKey()}`;
    }
    // Couleurs de sommets (animaux, personnages, feuillage) : un peu moins mat que le reste.
    if (lm.vertexColors) {
      const ph = s as THREE.MeshPhysicalMaterial;
      ph.roughness = 0.8;
      ph.sheen = 0.25;
      ph.sheenRoughness = 0.8;
      ph.sheenColor.set('#ffffff');
    }
    converted.set(m, s);
    return s;
  };
  // Oiseau : lisse, ombre portée.
  ctx.bird.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = toStandard(m.material as THREE.Material, true);
    (m.material as THREE.MeshStandardMaterial).roughness = 0.7;
    m.castShadow = true;
  });
  // Maison et reste de la scène : ombres portées et reçues.
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || world.ground.includes(m) || m === world.water) return;
    if (Array.isArray(m.material)) m.material = m.material.map((x) => toStandard(x, false));
    else m.material = toStandard(m.material, false);
    const mm = m.material as THREE.MeshPhysicalMaterial;
    // Verre « à réfraction » (globes, vitres) : rendu noir à travers le post-traitement → verre translucide simple.
    if (mm.transmission > 0) {
      mm.transmission = 0;
      mm.transparent = true;
      mm.opacity = Math.min(mm.opacity, 0.4);
    }
    m.castShadow = !mm.transparent;
    m.receiveShadow = true;
  });

  // ---------- Maison : vraies matières (crépi, tuiles, bois, dalles, enrobé, gazon) ----------
  if (d.model === 'maison') {
    const textures = loadMatieres(import.meta.env.BASE_URL, renderer, track, (p) => assetUrl(p.replace(import.meta.env.BASE_URL, '')));
    const byName: Record<string, Matiere | null> = { Tuiles: 'tuiles', Crepi_facade: 'crepi', Soubassement: 'crepi', Volets_persiennes: 'bois', Store_zebre: null };
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.userData.maquette) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const sm = mat as THREE.MeshStandardMaterial;
        if (!sm.isMeshStandardMaterial || sm.transparent || sm.userData.matieres) continue;
        const name = sm.name in byName ? sm.name : '';
        if (name && byName[name] === null) continue;
        addMatieres(sm, { textures, force: name ? byName[name] : null, house: [-0.3, -0.3, 7.5, 9.7] });
      }
    });
  }

  // ---------- Sol : herbe, terre, roche, sable, neige selon la pente et l'altitude ----------
  const groundMat = track(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0, vertexColors: !!mood.desert }),
  );
  // La texture d'herbe est sombre et olive (moyenne sRGB 67, 71, 44) : on la recalibre vers la couleur du décor.
  const texAvg = new THREE.Color('#43472c');
  const want = new THREE.Color(d.ground).multiplyScalar(0.5);
  const tint = new THREE.Color(
    Math.min(3.2, want.r / texAvg.r),
    Math.min(3.2, want.g / texAvg.g),
    Math.min(3.2, want.b / texAvg.b),
  );
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.tGrass = { value: tGrass };
    sh.uniforms.tDirt = { value: tDirt };
    sh.uniforms.uTint = { value: tint };
    sh.uniforms.uSand = { value: mood.sandBelow ?? -1e9 };
    sh.uniforms.uSnow = { value: mood.snowAbove ?? 1e9 };
    sh.uniforms.uDesert = { value: mood.desert ? 1 : 0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\nvarying float vPath;${mood.paths ? '\nattribute float pathMask;' : ''}`)
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * objectNormal);\nvPath = ${mood.paths ? 'pathMask' : '0.0'};`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos; varying vec3 vWNorm; varying float vPath;
        uniform sampler2D tGrass; uniform sampler2D tDirt; uniform vec3 uTint; uniform float uSand; uniform float uSnow; uniform float uDesert;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`,
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wp = vWPos.xz;
        // Deux échelles mélangées pour casser la répétition des textures.
        vec3 grass = mix(texture2D(tGrass, wp * 0.22).rgb, texture2D(tGrass, wp * 0.041).rgb, 0.45);
        vec3 dirt = mix(texture2D(tDirt, wp * 0.18).rgb, texture2D(tDirt, wp * 0.033).rgb, 0.4);
        float n = vnoise(wp * 0.05) * 0.6 + vnoise(wp * 0.21) * 0.4;
        grass *= mix(0.78, 1.12, n) * uTint;
        float slope = 1.0 - clamp(vWNorm.y, 0.0, 1.0);
        vec3 rock = mix(vec3(dot(dirt, vec3(0.33))), dirt, 0.25) * vec3(0.95, 0.93, 0.9) * 3.0;
        vec3 sand = vec3(0.6, 0.48, 0.3) * (dot(dirt, vec3(0.333)) / 0.046) * 0.75; // grain de la terre, couleur sable
        vec3 col = mix(grass, dirt * 0.9, smoothstep(0.62, 0.8, n) * 0.35);
        col = mix(col, rock, smoothstep(0.28, 0.48, slope));
        col = mix(col, sand, 1.0 - smoothstep(uSand - 0.8, uSand + 0.8, vWPos.y));
        float snow = smoothstep(uSnow - 6.0, uSnow + 4.0, vWPos.y + n * 8.0) * (1.0 - smoothstep(0.45, 0.65, slope));
        col = mix(col, vec3(0.93, 0.95, 0.98), snow);
        // Désert : la couleur vient des sommets (vColor, appliquée ensuite) ; ici seulement le grain de la roche.
        // Allées de sable du parc (et berges du lac, plus sombres).
        if (vPath > 0.01) col = mix(col, vec3(clamp(dot(dirt, vec3(0.333)) / 0.046, 0.7, 1.3)) * (vPath > 0.9 ? vec3(0.85, 0.74, 0.55) : vec3(0.42, 0.36, 0.26)), smoothstep(0.0, 0.6, vPath));
        if (uDesert > 0.5) col = vec3(clamp(dot(dirt, vec3(0.333)) / 0.046, 0.6, 1.35)) * mix(0.88, 1.1, n);
        diffuseColor.rgb *= col;
        `,
      );
  };
  if (mood.desert) addStrata(groundMat, { normal: 'varying' }); // strates de grès sur les falaises du canyon
  for (const m of world.ground) {
    m.material = groundMat;
    m.receiveShadow = true;
    // Relief lissé (le mode standard est en facettes).
    if (!d.model) m.geometry.computeVertexNormals();
  }

  // ---------- Eau ----------
  let underside: THREE.Mesh | null = null;
  // Surface PBR : reflet du ciel selon l'angle (Fresnel), vaguelettes animées par carte de normales.
  // Plus sobre et moins coûteux qu'un miroir temps réel, et cohérent avec l'étalonnage.
  let waterNormal: THREE.Texture | null = null;
  if (world.water) {
    waterNormal = tex('eau-normale.jpg', false);
    waterNormal.repeat.set(140, 140);
    const wm = track(
      new THREE.MeshPhysicalMaterial({
        color: d.id === 'mer' ? '#0d3d4c' : '#16372e',
        roughness: 0.06,
        metalness: 0,
        ior: 1.33,
        normalMap: waterNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        transparent: true,
        opacity: 0.92,
        envMapIntensity: 1.6,
      }),
    );
    world.water.material = wm;
    world.water.receiveShadow = true;
    world.water.castShadow = false;
    // Vue d'en dessous (nage) : surface mate et claire, sans les reflets du ciel.
    const under = new THREE.Mesh(
      world.water.geometry,
      track(new THREE.MeshBasicMaterial({ color: d.id === 'mer' ? '#7fd0dc' : '#6fb59a', side: THREE.BackSide, transparent: true, opacity: 0.75, depthWrite: false })),
    );
    under.position.copy(world.water.position);
    under.rotation.copy(world.water.rotation);
    under.scale.copy(world.water.scale);
    under.renderOrder = -1;
    under.visible = false;
    world.water.parent?.add(under);
    underside = under;
  }

  // ---------- Vrais arbres (ez-tree), en instances ----------
  const treeWind: THREE.Material[] = [];
  const placeTrees = (list: Placement[]) => {
    const kinds = TREES[d.id] ?? TREES.parc;
    const groups = new Map<string, Placement[]>();
    const rnd = mulberry32(seedOf(d.id) ^ 0x7ee5);
    for (const p of list) {
      if (p.kind === 'rock') continue;
      // Arbustes (maison) : buissons d'ez-tree.
      const names = p.kind === 'bush' ? ['Bush 1', 'Bush 2', 'Bush 3'] : kinds[p.kind];
      const name = names[Math.floor(rnd() * names.length)];
      (groups.get(name) ?? groups.set(name, []).get(name)!).push(p);
    }
    for (const [name, ps] of groups) {
      const tree = new Tree();
      tree.loadPreset(name);
      tree.options.seed = seedOf(name);
      tree.generate();
      tree.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(tree);
      const h = Math.max(0.1, box.max.y - box.min.y);
      const kind = ps[0].kind as 'conifer' | 'leafy';
      const bushy = name.startsWith('Bush');
      const target = bushy ? 2.2 : TREE_HEIGHT[kind];
      const parts: [THREE.Mesh, boolean][] = [
        [tree.branchesMesh, false],
        [tree.leavesMesh, true],
      ];
      for (const [src, leaves] of parts) {
        // ez-tree crée des matériaux Phong auxquels il ajoute une carte de rugosité.
        const sm = src.material as THREE.MeshPhongMaterial & { roughnessMap?: THREE.Texture | null };
        const mat = track(
          new THREE.MeshStandardMaterial({
            map: sm.map,
            normalMap: sm.normalMap,
            roughnessMap: sm.roughnessMap ?? null,
            aoMap: sm.aoMap,
            color: sm.color,
            roughness: leaves ? 0.75 : 1,
            metalness: 0,
            side: leaves ? THREE.DoubleSide : THREE.FrontSide,
            // Seuil bas + alpha-to-coverage (avec l'antialiasing) : les feuilles ne disparaissent plus au loin.
            alphaTest: leaves ? 0.2 : 0,
            alphaToCoverage: leaves,
          }),
        );
        if (leaves) {
          // Vent dans les feuilles, compatible avec les instances (déplacement en repère local).
          mat.onBeforeCompile = (sh) => {
            sh.uniforms.uTime = uTime;
            sh.vertexShader = sh.vertexShader
              .replace('#include <common>', '#include <common>\nuniform float uTime;')
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                #ifdef USE_INSTANCING
                  float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
                #else
                  float ph = 0.0;
                #endif
                float w = sin(uTime * 1.7 + ph + position.y * 0.35) * 0.6 + sin(uTime * 3.1 + ph * 1.7 + position.x) * 0.25;
                transformed.x += w * 0.08 * uv.y * (0.3 + position.y * 0.04);
                transformed.z += w * 0.06 * uv.y * (0.3 + position.y * 0.04);`,
              );
          };
          treeWind.push(mat);
        }
        const inst = new THREE.InstancedMesh(src.geometry, mat, ps.length);
        track(src.geometry);
        const m4 = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const up = new THREE.Vector3(0, 1, 0);
        ps.forEach((p, i) => {
          const k = (p.h ?? target * (0.75 + (p.s - 0.7) * 0.4)) / h;
          q.setFromAxisAngle(up, p.rot);
          m4.compose(new THREE.Vector3(p.x, p.y - box.min.y * k - 0.05, p.z), q, new THREE.Vector3(k, k, k));
          inst.setMatrixAt(i, m4);
        });
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        scene.add(inst);
      }
      sm_dispose(tree);
    }
  };
  // Les matériaux Phong d'origine ne servent plus ; leurs textures sont réutilisées.
  const sm_dispose = (tree: Tree) => {
    for (const m of [tree.branchesMesh.material, tree.leavesMesh.material]) (m as THREE.Material).dispose();
  };
  placeTrees(world.placements);

  // Rochers : forme irrégulière, texture minérale.
  const rocks = world.placements.filter((p) => p.kind === 'rock');
  if (rocks.length) {
    const g = track(new THREE.IcosahedronGeometry(1, 2));
    const pos = g.attributes.position;
    const rr = mulberry32(42);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = 1 + (Math.sin(v.x * 3.1 + 1) * Math.cos(v.z * 2.7) * 0.18 + (rr() - 0.5) * 0.06);
      v.multiplyScalar(n);
      v.y *= 0.7;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const rockMat = track(
      new THREE.MeshStandardMaterial({ normalMap: tDirtN, color: '#8d8a84', roughness: 0.95, flatShading: true }),
    );
    const inst = new THREE.InstancedMesh(g, rockMat, rocks.length);
    const m4 = new THREE.Matrix4();
    rocks.forEach((p, i) => {
      const s = p.s * 2.2;
      m4.compose(
        new THREE.Vector3(p.x, p.y + s * 0.35, p.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rot * 0.2, p.rot, 0)),
        new THREE.Vector3(s, s, s),
      );
      inst.setMatrixAt(i, m4);
    });
    inst.castShadow = inst.receiveShadow = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  }

  // ---------- Herbe animée autour de la caméra ----------
  const grass = buildGrass(scene, world, mood, uTime, track);

  // ---------- Nuages ----------
  let clouds: THREE.Mesh | null = null;
  if (!night) {
    const cg = track(new THREE.PlaneGeometry(4000, 4000));
    cg.rotateX(-Math.PI / 2);
    const cm = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms: { uTime, uSun: { value: sunDir }, uCol: { value: new THREE.Color('#ffffff') } },
        vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `
          varying vec3 vP; uniform float uTime; uniform vec3 uCol;
          float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
            return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
          float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
          void main(){
            vec2 p = vP.xz * 0.0028 + vec2(uTime * 0.004, uTime * 0.0015);
            float c = smoothstep(0.52, 0.78, fbm(p));
            float edge = 1.0 - smoothstep(900.0, 1900.0, length(vP.xz - cameraPosition.xz));
            gl_FragColor = vec4(uCol * mix(0.82, 1.0, fbm(p * 2.0)), c * 0.85 * edge);
          }`,
      }),
    );
    clouds = new THREE.Mesh(cg, cm);
    clouds.position.y = 260;
    clouds.frustumCulled = false;
    clouds.renderOrder = -1;
    scene.add(clouds);
  }

  // ---------- Post-traitement ----------
  const size = renderer.getSize(new THREE.Vector2());
  // Le tampon principal garde sa profondeur : l'occlusion la relit au lieu de redessiner toute la scène.
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(size.x, size.y),
  });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, size.x, size.y, { depthTexture: rt.depthTexture! });
  shareDepth(gtao);
  gtao.updateGtaoMaterial({ radius: Math.min(2, Math.max(0.12, ctx.wingspan * 1.2)), distanceExponent: 1, thickness: 1, scale: 1 });
  gtao.blendIntensity = 0.9;
  // Dans la maison, l'occlusion noircit les petits objets (ampoules) et bruite les arêtes : désactivée.
  // Dans la maison : rayon court (pieds des murs, dessous des arbres) ; sans quoi les petits objets noircissent.
  if (d.model) {
    gtao.updateGtaoMaterial({ radius: Math.min(0.6, Math.max(0.12, ctx.wingspan * 1.2)), distanceExponent: 1.5, thickness: 0.6, scale: 1 });
    gtao.blendIntensity = 0.65;
  }
  composer.addPass(gtao);
  // Halo léger, seulement sur les zones vraiment très lumineuses (soleil, reflets).
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), night ? 0.3 : 0.12, 0.4, night ? 0.9 : 6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  if (import.meta.env.DEV) (window as unknown as { __envolFx?: unknown }).__envolFx = { gtao, bloom, composer };
  // Occlusion à la taille réelle de l'image (pixels physiques), à demi-résolution sur les très grands écrans.
  const sizeAo = () => {
    const w = composer.renderTarget1.width;
    const h = composer.renderTarget1.height;
    const k = aoScale(w, h);
    gtao.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  };
  sizeAo();

  // ---------- Boucle ----------
  const snap = shadowSize / 2048;
  let elapsed = 0;
  // Valeurs « plein jour, beau temps » de cette carte, que l'heure et la météo font varier.
  const base0 = {
    sun: sun.intensity,
    sunColor: sun.color.clone(),
    fill: fill.intensity,
    env: scene.environmentIntensity,
    exposure: renderer.toneMappingExposure,
    fogColor: (scene.fog as THREE.FogExp2).color.clone(),
    fogDensity: (scene.fog as THREE.FogExp2).density,
  };
  const warmSun = new THREE.Color('#ffb070');
  const moon = new THREE.Color('#9fb3ff');
  const grey = new THREE.Color('#9aa4ae');
  const dusk = new THREE.Color('#e9a070');
  const nightFog = new THREE.Color('#141c3a');
  return {
    setSky(st) {
      const oc = st.overcast;
      const fog = scene.fog as THREE.FogExp2;
      if (night) {
        // Carte de nuit : seule la météo change (brume, nuages).
        fog.density = base0.fogDensity / Math.max(0.3, st.fog);
        sun.intensity = base0.sun * (1 - 0.6 * oc);
        return;
      }
      const day = st.daylight;
      const up = st.sun[1] > -0.02;
      if (st.fixedSun) {
        // Heure figée : soleil de la carte, seule la météo joue.
        sun.intensity = base0.sun * (1 - 0.75 * oc);
        fill.intensity = base0.fill * (1 + 0.6 * oc);
        scene.environmentIntensity = base0.env * (1 - 0.35 * oc);
        if (sky) sky.material.uniforms.turbidity.value = mood.turbidity + oc * 9;
        fog.color.copy(base0.fogColor).lerp(grey, oc * 0.7);
        fog.density = base0.fogDensity / Math.max(0.3, st.fog);
        return;
      }
      if (up) sunDir.set(st.sun[0], st.sun[1], st.sun[2]);
      else sunDir.set(-st.sun[0], Math.abs(st.sun[1]) * 0.6 + 0.3, -st.sun[2]).normalize(); // clair de lune
      if (sky) {
        const u = sky.material.uniforms;
        u.sunPosition.value.set(st.sun[0], st.sun[1], st.sun[2]);
        u.turbidity.value = mood.turbidity + oc * 9;
        u.rayleigh.value = 1.1 + oc * 1.6 + st.warmth * 0.8;
      }
      sun.intensity = up ? base0.sun * Math.max(0.12, day) * (1 - 0.75 * oc) : base0.sun * 0.12;
      sun.color.copy(base0.sunColor).lerp(warmSun, st.warmth * 0.7).lerp(moon, up ? 0 : 1);
      fill.intensity = base0.fill * (0.25 + 0.75 * day) * (1 + 0.6 * oc);
      fill.color.set(day > 0.5 ? '#cfe3ff' : '#7f8fd0');
      scene.environmentIntensity = base0.env * (0.08 + 0.92 * day) * (1 - 0.35 * oc);
      // La nuit, le ciel physique devient noir : on ouvre l'exposition pour garder une scène lisible.
      renderer.toneMappingExposure = base0.exposure * (1 + (1 - day) * 0.7);
      fog.color.copy(base0.fogColor).lerp(grey, oc * 0.7).lerp(dusk, st.warmth * 0.4).lerp(nightFog, 1 - day);
      fog.density = base0.fogDensity / Math.max(0.3, st.fog);
    },
    update(dt, f) {
      elapsed += dt;
      uTime.value = elapsed;
      if (waterNormal) waterNormal.offset.set(elapsed * 0.004, elapsed * 0.0025);
      // Le soleil suit l'oiseau (ombres nettes là où l'on regarde), recalé sur la grille des texels.
      const fx = Math.round(f.x / snap) * snap;
      const fz = Math.round(f.z / snap) * snap;
      const fy = Math.round(f.y / snap) * snap;
      sun.target.position.set(fx, fy, fz);
      sun.position.set(fx + sunDir.x * 250, fy + sunDir.y * 250, fz + sunDir.z * 250);
      if (sky) sky.position.copy(camera.position);
      grass.update(camera.position);
    },
    setPixelRatio(pr) {
      composer.setPixelRatio(pr);
      sizeAo();
    },
    adopt(root) {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.pbr) return;
        m.userData.pbr = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        if (!mats.some((x) => (x as THREE.MeshLambertMaterial).isMeshLambertMaterial)) return;
        m.material = Array.isArray(m.material) ? m.material.map((x) => toStandard(x, true)) : toStandard(m.material, true);
        const mm = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        m.castShadow = !mm.transparent;
        m.receiveShadow = true;
      });
    },
    setUnderwater(on) {
      if (sky) sky.visible = !on;
      if (clouds) clouds.visible = !on;
      if (underside) underside.visible = on;
    },
    addPass(pass) {
      composer.insertPass(pass, composer.passes.indexOf(bloom));
    },
    render(dt) {
      composer.render(dt);
    },
    resize(w, h) {
      composer.setSize(w, h);
      sizeAo();
    },
    dispose() {
      grass.dispose();
      composer.dispose();
      rt.dispose();
      gtao.dispose();
      bloom.dispose();
      for (const x of disposables) x.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Herbe : brins en instances, répartis en tuiles autour de la caméra et recyclés quand elle avance.

const TILE = 6;
const TILES = 8; // 8 × 8 tuiles = 48 m de côté
const BLADES = 1400; // par tuile

function buildGrass(
  scene: THREE.Scene,
  world: WorldInfo,
  mood: Mood,
  uTime: { value: number },
  track: <T extends { dispose(): void }>(x: T) => T,
) {
  // Un brin : 4 segments, plus fin en haut. Normales vers le ciel pour un éclairage doux, comme le sol.
  const seg = 4;
  const verts: number[] = [];
  const uvs: number[] = [];
  const norms: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const w = 0.022 * (1 - t * 0.92);
    verts.push(-w, t, 0, w, t, 0);
    uvs.push(0, t, 1, t);
    norms.push(0, 1, 0, 0, 1, 0);
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = track(new THREE.BufferGeometry());
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  g.setIndex(idx);

  const base = new THREE.Color(mood.grass.base);
  const tip = new THREE.Color(mood.grass.tip);
  const mat = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide }));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uBase = { value: base };
    sh.uniforms.uTip = { value: tip };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vH;\nvarying float vVar;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = ip.x * 0.31 + ip.z * 0.27;
        float bend = (sin(uTime * 1.6 + ph) * 0.5 + sin(uTime * 2.7 + ph * 1.9) * 0.25 + 0.35) * uv.y * uv.y;
        transformed.x += bend * 0.35;
        transformed.z += bend * 0.18;
        // Les brins rapetissent vers le bord de la zone d'herbe : pas de limite visible.
        float dist = length(ip.xz - cameraPosition.xz);
        transformed *= vec3(1.0, smoothstep(${(TILE*TILES/2).toFixed(1)}, ${(TILE*TILES*0.28).toFixed(1)}, dist), 1.0);
        vH = uv.y;
        vVar = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBase;\nuniform vec3 uTip;\nvarying float vH;\nvarying float vVar;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= mix(uBase, uTip, vH) * mix(0.8, 1.15, vVar);');
  };

  const density = Math.round(BLADES * mood.grass.density);
  const tiles: { mesh: THREE.InstancedMesh; ti: number; tj: number }[] = [];
  for (let i = 0; i < TILES * TILES; i++) {
    const mesh = new THREE.InstancedMesh(g, mat, density);
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    mesh.count = 0;
    scene.add(mesh);
    tiles.push({ mesh, ti: 1e9, tj: 1e9 });
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  const fill = (t: (typeof tiles)[number], ti: number, tj: number) => {
    t.ti = ti;
    t.tj = tj;
    const rnd = mulberry32(((ti * 73856093) ^ (tj * 19349663)) >>> 0);
    let n = 0;
    for (let k = 0; k < density; k++) {
      const x = (ti + rnd()) * TILE;
      const z = (tj + rnd()) * TILE;
      const h = 0.18 + rnd() * rnd() * 0.42;
      const rot = rnd() * Math.PI;
      const lean = rnd();
      let y: number;
      if (world.grassAt) {
        // Carte maison : seulement sur les pelouses de la maquette, à leur hauteur.
        const gy = world.grassAt(x, z);
        if (gy === null) continue;
        y = gy;
      } else {
        if (world.noGrass?.(x, z)) continue;
        y = world.groundAt(x, z);
        // Pas d'herbe sur les pentes raides (roche) ni sous la neige.
        if (Math.abs(world.groundAt(x + 0.6, z) - y) > 0.45 || Math.abs(world.groundAt(x, z + 0.6) - y) > 0.45) continue;
      }
      if (mood.snowAbove && y > mood.snowAbove - 6) continue;
      if (mood.sandBelow && y < mood.sandBelow) continue;
      q.setFromAxisAngle(up, rot);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (lean - 0.5) * 0.4));
      m4.compose(p.set(x, y - 0.02, z), q, sc.set(1, h, 1));
      t.mesh.setMatrixAt(n++, m4);
    }
    t.mesh.count = n;
    t.mesh.instanceMatrix.needsUpdate = true;
    t.mesh.computeBoundingSphere();
  };

  let lastI = 1e9;
  let lastJ = 1e9;
  return {
    update(cam: THREE.Vector3) {
      const ci = Math.floor(cam.x / TILE);
      const cj = Math.floor(cam.z / TILE);
      if (ci === lastI && cj === lastJ) return;
      lastI = ci;
      lastJ = cj;
      const half = TILES / 2;
      const wanted = new Set<string>();
      for (let a = -half; a < half; a++) for (let b = -half; b < half; b++) wanted.add(`${ci + a},${cj + b}`);
      const free = tiles.filter((t) => !wanted.has(`${t.ti},${t.tj}`));
      for (const t of tiles) wanted.delete(`${t.ti},${t.tj}`);
      let f = 0;
      for (const key of wanted) {
        const [ti, tj] = key.split(',').map(Number);
        const t = free[f++];
        if (t) fill(t, ti, tj);
      }
    },
    dispose() {
      for (const t of tiles) t.mesh.dispose();
    },
  };
}
