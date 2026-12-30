// Mode « Réaliste » (complet en qualité Max sur PC, allégé en Normal, téléphone compris) : assemble le ciel et la brume (atmosphere.ts), les ombres (ombres.ts), les sols et l'horizon
// (solRealiste.ts), l'eau (eauRealiste.ts), les arbres (arbresLoin.ts, plantation.ts), l'herbe (herbeRealiste.ts),
// convertit tous les matériaux en PBR, et règle le post-traitement et l'heure.
// Ce module (et ez-tree, ~4 Mo de textures d'écorce et de feuilles) n'est chargé qu'en mode réaliste.
import * as THREE from 'three';
import { addMatieres, loadMatieres, type Matiere } from './matieres';
import { aoScale, shareDepth } from './occlusion';
import { assetUrl } from '../lib/assets';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AtmospherePass, createGrade, createSky, hazeDensity, horizonColor, noiseTexture, palette, slopeTexture } from './atmosphere';
import { createSunShadows } from './ombres';
import { Tree } from '@dgreenheck/ez-tree';
import { buildTrees, type Species, type TreeSpot } from './arbresLoin';
import { fillTrees } from './plantation';
import { parcPlacements } from './parc';
import { bakePaths, groundMaterial, horizonGeometry, type GroundLook } from './solRealiste';
import { buildGrass, type GrassLook } from './herbeRealiste';
import { waterMaterial } from './eauRealiste';
import { bakeDepth } from './eau';
import type { DecorSpec } from '../lib/catalog';
import type { WorldInfo } from './world';
import { heightAt, mulberry32, seedOf } from './terrain';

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
  /** Version allégée (qualité Normale, téléphone) : même décor, sans chaîne d'images, avec moins de détails. */
  lite?: boolean;
}

export interface RealisticFx {
  update(dt: number, focus: { x: number; y: number; z: number }): void;
  /** Heure et météo (ciel.ts) : soleil, lumière, brume. */
  setSky(s: import('./ciel').SkyState): void;
  render(dt: number): void;
  /** Ajoute une passe d'image (vision nocturne…) avant le halo et la sortie ; faux s'il n'y a pas de chaîne d'images. */
  addPass(pass: import('three/examples/jsm/postprocessing/Pass.js').Pass): boolean;
  resize(w: number, h: number): void;
  /** Finesse de l'image (pixels de rendu par pixel CSS). */
  setPixelRatio(pr: number): void;
  /** Caméra sous l'eau : ciel et nuages cachés (on voit la surface d'en dessous). */
  setUnderwater(on: boolean): void;
  /** Passe en PBR ce qui a été ajouté après coup (animaux du décor, repères de mission). */
  adopt(root: THREE.Object3D): void;
  dispose(): void;
}

/** Ambiance par décor : brume, exposition, sol, herbe. */
interface Mood extends Omit<GroundLook, 'grass' | 'dry'> {
  /** Densité de la brume (1/m) par temps clair. */
  haze: number;
  exposure: number;
  grass: GrassLook;
}

const MOODS: Record<string, Mood> = {
  parc: { haze: 0.00055, exposure: 0.92, grass: { base: '#2a3c18', tip: '#6a7c3a', dry: 0.25, density: 60, height: [0.05, 0.2], flowers: 0.012 }, paths: true },
  foret: { haze: 0.0013, exposure: 1, grass: { base: '#24361a', tip: '#62753a', dry: 0.35, density: 38, height: [0.1, 0.5], flowers: 0.005 }, litter: 0.75 },
  montagne: { haze: 0.00034, exposure: 0.9, grass: { base: '#29371b', tip: '#5f6d3a', dry: 0.4, density: 42, height: [0.06, 0.3], flowers: 0.02 }, snowAbove: 62 },
  mer: { haze: 0.0005, exposure: 0.9, grass: { base: '#4a5029', tip: '#98925a', dry: 0.8, density: 22, height: [0.15, 0.75] }, sandBelow: 3.2 },
  nuit: { haze: 0.0009, exposure: 1.9, grass: { base: '#24361a', tip: '#62753a', dry: 0.3, density: 36, height: [0.1, 0.45] }, litter: 0.4 },
  maison: { haze: 0.0008, exposure: 0.9, grass: { base: '#2a3c18', tip: '#6a7c3a', dry: 0.2, density: 50, height: [0.05, 0.16] } },
  canyon: { haze: 0.00045, exposure: 0.86, grass: { base: '#2f431c', tip: '#768a42', dry: 0.35, density: 45, height: [0.08, 0.35] }, desert: true },
};

/** Espèces d'arbres (ez-tree) par décor. */
const TREES: Record<string, { conifer: Species[]; leafy: Species[]; bush?: Species[] }> = {
  parc: {
    bush: [{ preset: 'Bush 1', leaf: '#d4dcae', seed: 61 }, { preset: 'Bush 2', leaf: '#cbd8a4', seed: 62 }],
    conifer: [{ preset: 'Pine Medium', leaf: '#cfd8b8', seed: 11 }],
    leafy: [{ preset: 'Oak Medium', leaf: '#e6ecc6', seed: 21 }, { preset: 'Ash Medium', leaf: '#eef2cc', seed: 32 }, { preset: 'Oak Large', leaf: '#d8e2b4', seed: 43 }],
  },
  foret: {
    conifer: [{ preset: 'Pine Medium', leaf: '#c4d0b0', seed: 11 }, { preset: 'Pine Large', leaf: '#b8c8a8', seed: 12 }],
    leafy: [{ preset: 'Oak Medium', leaf: '#e0e8bc', seed: 21 }, { preset: 'Ash Medium', leaf: '#eef0c4', seed: 32 }],
  },
  montagne: {
    conifer: [{ preset: 'Pine Medium', leaf: '#b4c4a8', seed: 11 }, { preset: 'Pine Small', leaf: '#c0ccae', seed: 13 }],
    leafy: [{ preset: 'Aspen Medium', leaf: '#dfe08c', seed: 51 }],
  },
  mer: { conifer: [{ preset: 'Pine Small', leaf: '#c4cfa8', seed: 13 }], leafy: [{ preset: 'Bush 1', leaf: '#ccd4a4', seed: 61 }] },
  nuit: { conifer: [{ preset: 'Pine Medium', leaf: '#c4d0b0', seed: 11 }], leafy: [{ preset: 'Oak Medium', leaf: '#e0e8bc', seed: 21 }, { preset: 'Ash Medium', leaf: '#eef0c4', seed: 32 }] },
  maison: { conifer: [{ preset: 'Pine Medium', leaf: '#c4d0b0', seed: 11 }], leafy: [{ preset: 'Oak Medium', leaf: '#e0e8bc', seed: 21 }] },
  canyon: { conifer: [], leafy: [] }, // cactus et palmiers : construits par canyon.ts
};
const TREE_HEIGHT = { conifer: 13, leafy: 11, bush: 2.2 };

/** Les textures d'ez-tree se chargent en tâche de fond : il les faut pour photographier les arbres. */
async function texturesReady(): Promise<void> {
  const t0 = performance.now();
  for (const preset of ['Pine Medium', 'Oak Medium', 'Ash Medium', 'Aspen Medium']) {
    const t = new Tree();
    t.loadPreset(preset);
    for (const m of [t.branchesMesh.material, t.leavesMesh.material] as THREE.MeshPhongMaterial[])
      for (const x of [m.map, m.normalMap]) while (x && !(x.image as HTMLImageElement | null)?.width && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 30));
  }
}

const isSrgbColorTex = (t: THREE.Texture | null) => t && (t.colorSpace = THREE.SRGBColorSpace);

export async function setupRealistic(ctx: RealisticContext): Promise<RealisticFx> {
  const { renderer, scene, camera, decor: d, world } = ctx;
  const mood = MOODS[d.id] ?? MOODS.parc;
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const night = !!d.night;
  const lite = !!ctx.lite;
  const uTime = { value: 0 };

  // ---------- Rendu ----------
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = mood.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // filtrage doux par défaut depuis three r18x

  // Paysage jusqu'à l'horizon (3,6 km).
  camera.far = 9000;
  camera.updateProjectionMatrix();

  // Les lumières du mode standard sont remplacées.
  const old: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight) old.push(o);
  });
  old.forEach((o) => o.removeFromParent());

  // ---------- Soleil (ou lune) et ombres ----------
  const noise = track(noiseTexture(lite ? 256 : 512));
  const uEye = { value: new THREE.Vector3() };
  /** Direction de la lumière qui éclaire : soleil le jour, lune la nuit. */
  const lightDir = { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() };
  // Ombres très fines autour d'une mésange, plus larges autour d'un gypaète.
  const shadows = track(createSunShadows(scene, Math.min(45, 7 + ctx.wingspan * 14), lite));
  const sun = shadows.sun;
  // Lumière renvoyée par le sol et les alentours (le ciel, lui, éclaire par la carte d'environnement).
  const fill = new THREE.HemisphereLight('#ffffff', '#ffffff', 0);
  scene.add(fill);

  // ---------- Ciel, éclairage d'environnement ----------
  const pmrem = track(new THREE.PMREMGenerator(renderer));
  const sky = createSky(track, lite);
  scene.background = null;
  scene.add(sky.dome);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  const envSun = new THREE.Vector3(0, -2, 0);
  let envOvercast = -1;
  const bounce = new THREE.Color(mood.desert ? '#a8663e' : mood.sandBelow ? '#b09a70' : '#5a6a36');
  // Brume : calculée après coup (AtmospherePass) ; le brouillard de Three.js ne sert que sous l'eau (engine.ts).
  scene.fog = new THREE.FogExp2('#a9c4dc', 0);

  // ---------- Matériaux : tout en PBR ----------
  const loader = new THREE.TextureLoader();
  const tex = (name: string, srgb: boolean, repeat = true) => {
    const t = track(loader.load(`${ctx.base}textures/${name}`));
    if (srgb) isSrgbColorTex(t);
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(lite ? 4 : 16, renderer.capabilities.getMaxAnisotropy());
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
    const Mat = lm.vertexColors && !lite ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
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
    if (lm.vertexColors && !lite) {
      const ph = s as THREE.MeshPhysicalMaterial;
      ph.roughness = 0.8;
      ph.sheen = 0.06;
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
    if (!m.isMesh || m === sky.dome || world.ground.includes(m) || m === world.water) return;
    if (Array.isArray(m.material)) m.material = m.material.map((x) => toStandard(x, false));
    else m.material = toStandard(m.material, false);
    const mm = m.material as THREE.MeshPhysicalMaterial;
    // Verre « à réfraction » (globes, vitres) : rendu noir à travers le post-traitement → verre translucide simple.
    if (mm.transmission > 0) {
      mm.transmission = 0;
      mm.transparent = true;
      mm.opacity = Math.min(mm.opacity, 0.4);
    }
    // Palmiers et cactus du canyon : verts poussiéreux plutôt que vert menthe.
    if (mood.desert && (m as THREE.InstancedMesh).isInstancedMesh && mm.vertexColors) mm.color.set('#d2c6a2');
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
  const groundBox = new THREE.Box3().setFromObject(world.ground[0]);
  const mapSize = groundBox.max.x - groundBox.min.x;
  const groundLook: GroundLook = { ...mood, dry: mood.grass.dry };
  if (lite) noise.anisotropy = 2; // copié par la texture de pentes ; filtrer davantage coûte cher aux téléphones
  const groundMat = track(groundMaterial(groundLook, { noise, slope: track(slopeTexture(noise)), grass: tGrass, dirt: tDirt, paths: mood.paths ? track(bakePaths(mapSize, lite ? 512 : 768)) : null }, mapSize, lite));
  for (const m of world.ground) {
    m.material = groundMat;
    m.renderOrder = 8; // après les arbres et l'herbe : le sol qu'ils cachent n'est pas calculé
    m.receiveShadow = true;
    m.castShadow = !d.model;
    // Relief lissé (le mode standard est en facettes).
    if (!d.model) m.geometry.computeVertexNormals();
  }
  // Collines, montagnes ou mesas au-delà de la carte.
  let far: THREE.Mesh | null = null;
  if (!d.model) {
    far = new THREE.Mesh(track(horizonGeometry(d, mapSize / 2)), groundMat);
    far.receiveShadow = true;
    far.renderOrder = 9;
    far.frustumCulled = false;
    far.userData.noWeb = far.userData.pbr = true;
    far.raycast = () => {};
    scene.add(far);
  }

  // ---------- Eau ----------
  let underside: THREE.Mesh | null = null;
  if (world.water) {
    const depth = track(bakeDepth((x, z) => heightAt(x, z, d), mapSize, lite ? 256 : 512));
    const wm = track(waterMaterial({ sea: d.id === 'mer', normal: tex('eau-normale.jpg', false), noise, depth, size: mapSize, uTime }));
    world.water.material = wm;
    world.water.receiveShadow = true;
    world.water.castShadow = false;
    // La mer va jusqu'à l'horizon.
    if (d.id === 'mer') world.water.scale.set(9, 1, 9);
    world.water.renderOrder = 1;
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

  // ---------- Arbres : ceux de la carte (repères des missions), et des bois autour ----------
  const species = TREES[d.id] ?? TREES.parc;
  const groups: { species: Species; spots: TreeSpot[] }[] = [...species.conifer, ...species.leafy, ...(species.bush ?? [])].map((sp) => ({ species: sp, spots: [] }));
  const rndTree = mulberry32(seedOf(d.id) ^ 0x7ee5);
  const plant = (kind: 'conifer' | 'leafy' | 'bush', spot: TreeSpot) => {
    const list = species[kind]?.length ? species[kind]! : kind === 'bush' ? [] : species[kind === 'leafy' ? 'conifer' : 'leafy'];
    if (!list.length) return;
    const sp = list[Math.floor(rndTree() * list.length)];
    const bush = sp.preset.startsWith('Bush');
    groups.find((g) => g.species === sp)!.spots.push(bush ? { ...spot, h: Math.min(spot.h, TREE_HEIGHT.bush * (0.7 + rndTree() * 0.6)) } : spot);
  };
  for (const p of world.placements) {
    if (p.kind === 'rock') continue;
    // Pas d'arbre planté dans la neige des sommets.
    if (mood.snowAbove && p.y > mood.snowAbove - 14) continue;
    const kind = p.kind === 'conifer' ? 'conifer' : 'leafy';
    plant(kind, { x: p.x, y: p.y, z: p.z, rot: p.rot, h: p.h ?? TREE_HEIGHT[kind] * (0.75 + (p.s - 0.7) * 0.5), tint: rndTree() - 0.5 });
  }
  if (!d.model) for (const t of lite ? fillTrees(d, 430, 1000, 1.3) : fillTrees(d)) plant(t.kind, t);
  if (d.id === 'parc')
    for (const p of parcPlacements(1.4)) {
      if (p.kind === 'saule') plant('leafy', { ...p, h: 9 * p.s, tint: 0.5 });
      else if (p.kind === 'buisson') plant('bush', { ...p, h: 2 * p.s, tint: rndTree() - 0.5 });
    }
  await texturesReady();
  const trees = buildTrees({ renderer, scene, track, uTime, uEye, uSunDir: lightDir, lite }, groups);

  // Rochers : forme irrégulière, texture minérale.
  const rocks = world.placements.filter((p) => p.kind === 'rock');
  if (rocks.length) {
    const g = track(new THREE.IcosahedronGeometry(1, 5));
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    // Bloc cassé : la boule est rabotée par des plans au hasard (faces planes, arêtes vives), puis cabossée.
    const rr = mulberry32(42);
    const cuts = Array.from({ length: 13 }, () => ({ n: new THREE.Vector3(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize(), d: 0.62 + rr() * 0.25 }));
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      for (const c of cuts) {
        const over = v.dot(c.n) - c.d;
        if (over > 0) v.addScaledVector(c.n, -over * 0.92);
      }
      v.multiplyScalar(1 + Math.sin(v.x * 5 + 1) * Math.cos(v.z * 4.3) * Math.sin(v.y * 4.7) * 0.05);
      v.y *= 0.75;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const tRock = track(rockTexture());
    const rockMat = track(new THREE.MeshStandardMaterial({ normalMap: tDirtN, map: tRock, color: '#ffffff', roughness: 0.95 }));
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
  const grass = buildGrass(scene, world, { ...mood.grass, sandBelow: mood.sandBelow, snowAbove: mood.snowAbove }, { uTime, noise, track, lite });

  // ---------- Post-traitement (qualité Max ; en Normal, on dessine droit à l'écran) ----------
  const buildPost = () => {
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
    const air = new AtmospherePass(camera, () => gtao.depthTexture, sky.uniforms, size);
    composer.addPass(air);
    // Halo léger, seulement sur les zones vraiment très lumineuses (soleil, reflets).
    const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), night ? 0.3 : 0.16, 0.6, night ? 0.9 : 1.6);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    composer.addPass(createGrade());
    if (import.meta.env.DEV) (window as unknown as { __envolFx?: unknown }).__envolFx = { gtao, bloom, composer };
    // Occlusion à la taille réelle de l'image (pixels physiques), à demi-résolution sur les très grands écrans.
    const sizeAo = () => {
      const w = composer.renderTarget1.width;
      const h = composer.renderTarget1.height;
      const k = aoScale(w, h);
      gtao.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    };
    sizeAo();
    return { composer, gtao, air, bloom, rt, sizeAo };
  };
  const post = lite ? null : buildPost();

  // ---------- Boucle ----------
  let elapsed = 0;
  let tick = 0;
  const sunDir = new THREE.Vector3(0, 1, 0);
  const moonDir = new THREE.Vector3(0, 1, 0);
  const gaze = new THREE.Vector3();
  const fog = scene.fog as THREE.FogExp2;
  const setSky: RealisticFx['setSky'] = (st) => {
    const oc = st.overcast;
    if (night) sunDir.set(-0.4, -0.75, 0.5).normalize(); // carte de nuit : minuit passé
    else sunDir.set(...st.sun);
    // La lune fait face au soleil, assez haut pour éclairer.
    moonDir.set(-sunDir.x, Math.abs(sunDir.y) * 0.6 + 0.3, -sunDir.z).normalize();
    const dark = THREE.MathUtils.smoothstep(-sunDir.y, 0.02, 0.22);
    const p = palette(sunDir.y, oc);
    sky.set(p, sunDir, moonDir, oc, dark);
    // Le soleil passe le relais à la lune quand il n'éclaire presque plus (vers -0,1 : intensité quasi nulle).
    lightDir.value.copy(sunDir.y > -0.1 ? sunDir : moonDir);
    if (sunDir.y > -0.1) lightDir.value.y = Math.max(lightDir.value.y, 0.035);
    lightDir.value.normalize();
    sun.color.setRGB(...p.sun);
    sun.intensity = p.sunIntensity;
    fill.color.setRGB(...p.horizon).multiplyScalar(0.5);
    fill.groundColor.copy(bounce).multiplyScalar(Math.min(1, p.sunIntensity * Math.max(0.15, lightDir.value.y) * 0.4));
    fill.intensity = 0.55;
    // La pupille s'ouvre au crépuscule et la nuit : la scène reste jouable.
    renderer.toneMappingExposure = mood.exposure * (night ? 1 : 1 + 0.9 * dark + 0.25 * st.warmth);
    const haze = hazeDensity(mood.haze, st.fog) * (1 + 0.9 * st.warmth);
    if (post) {
      post.air.material.uniforms.uHaze.value = haze;
      post.air.material.uniforms.uShade.value = 0.5 * (1 - 0.85 * oc);
      post.bloom.strength = 0.1 + 0.06 * st.warmth;
      post.bloom.threshold = THREE.MathUtils.lerp(2.6, 0.6, dark);
      fog.density = 0;
    } else {
      // Brume simple de Three.js, de la couleur de l'horizon là où l'on regarde.
      camera.getWorldDirection(gaze);
      fog.density = haze * 1.25;
      fog.color.setRGB(...horizonColor(p, sunDir, gaze.x, gaze.z));
    }
    // Reflets et lumière du ciel : refaits quand le soleil a tourné de 3° ou que le temps a changé.
    if (!envTarget || envSun.dot(sunDir) < (lite ? 0.9945 : 0.9986) || Math.abs(envOvercast - oc) > 0.08) {
      // Premier affichage, ou heure imposée par une mission : tout le ciel d'un coup, pas bande par bande.
      if (!envTarget || envSun.dot(sunDir) < 0.98) sky.update(renderer, 0, camera.position, true);
      envSun.copy(sunDir);
      envOvercast = oc;
      const next = sky.environment(pmrem, new THREE.Color().copy(fill.groundColor).multiplyScalar(0.55));
      scene.environment = next.texture;
      scene.environmentIntensity = 1;
      envTarget?.dispose();
      envTarget = next;
    }
  };
  return {
    setSky,
    update(dt, f) {
      elapsed += dt;
      uTime.value = elapsed;
      uEye.value.copy(camera.position);
      shadows.update(f, lightDir.value);
      // Allégé : une bande de nuages une image sur deux (l'autre redessine les ombres proches).
      if (!lite || tick++ % 2 === 1) sky.update(renderer, lite ? dt * 2 : dt, camera.position);
      trees.update(camera.position);
      grass.update(camera.position);
    },
    setPixelRatio(pr) {
      post?.composer.setPixelRatio(pr);
      post?.sizeAo();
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
      sky.dome.visible = !on;
      // Sous l'eau on ne voit pas à 30 m : ni horizon, ni arbres, ni occlusion.
      if (far) far.visible = !on;
      trees.setVisible(!on);
      if (post) {
        post.gtao.enabled = !on;
        post.air.underwater = on;
      }
      if (underside) underside.visible = on;
    },
    addPass(pass) {
      post?.composer.insertPass(pass, post.composer.passes.indexOf(post.bloom));
      return !!post;
    },
    render(dt) {
      if (post) post.composer.render(dt);
      else renderer.render(scene, camera);
    },
    resize(w, h) {
      post?.composer.setSize(w, h);
      post?.sizeAo();
    },
    dispose() {
      grass.dispose();
      envTarget?.dispose();
      for (const x of post ? [post.air, post.composer, post.rt, post.gtao, post.bloom] : []) x.dispose();
      for (const x of disposables) x.dispose();
    },
  };
}

/** Texture minérale (gris chauds, veines, lichens) pour les rochers posés. */
function rockTexture(size = 256): THREE.DataTexture {
  const src = noiseTexture(size);
  const n = src.image.data as Uint8Array;
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < out.length; i += 4) {
    const v = (n[i] * 0.5 + n[i + 1] * 0.25 + n[i + 3] * 0.25) / 255;
    const crack = 1 - 0.45 * Math.max(0, n[i + 2] / 255 - 0.7) * 3.3;
    const lichen = Math.max(0, n[i + 1] / 255 - 0.62) * 1.6;
    out[i] = Math.min(255, (105 + v * 95) * crack * (1 - lichen * 0.25));
    out[i + 1] = Math.min(255, (101 + v * 92) * crack);
    out[i + 2] = Math.min(255, (95 + v * 86) * crack * (1 - lichen * 0.6));
    out[i + 3] = 255;
  }
  src.dispose();
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
