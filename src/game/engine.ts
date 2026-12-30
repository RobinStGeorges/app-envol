// Boucle de jeu : rendu Three.js + simulation de vol + caméra qui suit l'oiseau.
// Tout est à l'échelle réelle (mètres) : une mésange de 19 cm d'envergure voit le monde « en grand ».
import { createFinesse } from './finesse';
import { assetUrl } from '../lib/assets';
import * as THREE from 'three';
import { windTime } from './vent';
import { waterTime } from './eau';
import { addCaustics, caustics } from './caustiques';
import { buildRays } from './rayons';
import type { BirdSpec, DecorSpec } from '../lib/catalog';
import type { Controls } from '../lib/controls';
import { buildBird } from './bird';
import { chargeLevel, CHARGE_PLANT, initialState, step, WALK, type FlightState } from './flight';
import { createJumpFx, type JumpFx } from './sautFx';
import { buildWorld, type WorldInfo } from './world';
import { buildThermalVisuals, liftAt, thermalsFor } from './thermiques';
import { buildSky, SkyClock, WEATHER, type SkyState, type Weather } from './ciel';
import { buildWildBirds } from './oiseauxSauvages';
import { buildFauna } from './faune';
import { sfxStep } from './bruitages';
import { MISSIONS, type MissionStatus, type MissionTracker } from './missions';
import { buildSpider, type V3 } from './araignee';
import { buildFish } from './poisson';
import { buildSeabed, reefEntrance } from './fondsMarins';
import { buildVisionLights, createVisionPass, nightVisionLevel } from './visionNocturne';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Sfx } from './ambiance';
import { BREAK_SPEED, canCarry, freeItems, makeItem, Prises, scatter, type PriseHint } from './prises';
import { criLength, criOf } from './cris';
import { mulberry32 } from './terrain';
import { Compagnons, type PlayerModel } from './compagnons';
import { Phase, type CielPartage, type EtatRecu } from '../famille/etat';
import type { Voisin } from '../famille/salon';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  bird: BirdSpec;
  decor: DecorSpec;
  /** Appelée à chaque image pour lire les contrôles (manette, tactile, clavier, inclinaison). */
  readControls: () => Controls;
  /** Graphismes réalistes (PC) : ciel, ombres, PBR, vrais arbres, herbe, post-traitement. */
  realistic?: boolean;
  /** Qualité des graphismes : bas (léger, sans ombres), normal (ombres du soleil, décor détaillé), max (= réaliste). */
  quality?: 'bas' | 'normal' | 'max';
  /** Niveau de détail des oiseaux modélisés : 'pc' (~57 000 triangles) ou 'mobile' (~17 000). */
  detail?: 'pc' | 'mobile';
  /** Images par seconde mesurées (toutes les 2 s environ). */
  onFps?: (fps: number) => void;
  /** Réglages de caméra du joueur (champ de vision en plus/moins, distance multipliée). */
  camera?: { fov: number; distance: number; height?: number };
  /** Vitesses du joueur : croisière (× la vitesse naturelle de l'oiseau) et maximum (× la croisière). */
  speed?: { cruise: number; max: number; airmode?: boolean };
  /** Monde vivant : heure qui passe, météo, animaux sauvages. */
  monde?: { cycle: boolean; meteo: boolean; faune: boolean };
  /** Résolution de l'image (et limite à 60 images/s en basse et moyenne). */
  resolution?: Resolution;
  /** Bruitages de l'animal joué (battements d'ailes, pas) et bourdonnement du colibri (0..1, chaque image). */
  onSfx?: (e: Sfx) => void;
  onHum?: (level: number) => void;
  /** Humains : saut chargé en cours (0 = rien, 1 = prêt), pour la jauge et le grondement. */
  onCharge?: (level: number) => void;
  /** Message bref pour l'écran (« Pincé par un crabe ! »…). */
  onNotice?: (text: string) => void;
  /** La caméra passe sous l'eau ou en ressort. */
  onUnderwater?: (on: boolean) => void;
  /** Avancement de la mission en cours (null quand elle est arrêtée). */
  onMission?: (s: MissionStatus | null) => void;
  /** Objet à portée ou porté (indication et bouton « Saisir / lâcher »), quand ça change. */
  onPrise?: (h: PriseHint) => void;
  /** Reçoit l'heure et la météo environ une fois par seconde (sons). */
  onSky?: (s: SkyState) => void;
  /** Araignée : point visé par le fil, en fraction de l'écran (0..1 depuis le haut à gauche), null s'il n'y a rien à viser. */
  onAim?: (p: { x: number; y: number } | null) => void;
  /** Vol en famille : les autres joueurs de la carte (salon.ts) et ce qu'on leur envoie. */
  famille?: {
    /** Joueurs déjà sur la carte à notre arrivée : on part un peu à côté d'eux. */
    dejaLa(): number;
    /** Calque HTML des étiquettes (prénom, distance). */
    labels: HTMLElement;
    autres(): { v: Voisin; e: EtatRecu | null }[];
    /** Heure et météo du joueur arrivé le premier, à suivre (null : c'est nous, ou personne). */
    ciel(): CielPartage | null;
    /** Notre animal, à chaque image (phase d'animation déroulée). */
    moi(s: FlightState, flapping: boolean, ciel: CielPartage): void;
    onDistance(id: string, d: number): void;
  };
  /** Facultatif : reçoit l'état à chaque image (HUD, sons, vibrations…). */
  onFrame?: (s: FlightState, aboveGround: number) => void;
}

export interface Engine {
  pause(): void;
  resume(): void;
  readonly paused: boolean;
  /** Change le champ de vision et la distance de la caméra (effet immédiat, même en pause). */
  setCamera(c: { fov: number; distance: number; height?: number }): void;
  /** Change la vitesse de croisière et la vitesse maximale (effet immédiat). */
  setSpeed(v: { cruise: number; max: number; airmode?: boolean }): void;
  /** Active ou coupe l'heure qui passe et la météo (effet immédiat ; les animaux, à la partie suivante). */
  setMonde(m: { cycle: boolean; meteo: boolean; faune: boolean }): void;
  /** Résolution de l'image : effet immédiat. */
  setResolution(r: Resolution): void;
  /** Revient au point de départ de la carte (coincé, perdu…). */
  respawn(): void;
  /** Décale l'image de `px` pixels vers la droite (menu pause ouvert à gauche : l'animal reste visible). */
  setViewShift(px: number): void;
  /** Lance une mission (missions.ts) ; son avancement arrive par `onMission`. */
  startMission(id: string): void;
  stopMission(): void;
  dispose(): void;
}

export type Resolution = 'basse' | 'moyenne' | 'haute';

/**
 * Finesse de l'image (pixels de rendu par pixel CSS) : haute = l'écran (plafonné à 2), moyenne = 75 %,
 * basse = 50 % (jamais sous 0,5). Pure, testée.
 */
export function pixelRatioFor(r: Resolution, devicePixelRatio: number): number {
  const full = Math.min(Math.max(devicePixelRatio || 1, 1), 2);
  return Math.max(0.5, full * (r === 'haute' ? 1 : r === 'moyenne' ? 0.75 : 0.5));
}

/** Humains : hauteur du double saut (m), du saut chargé (m) et durée d'appui pour le charger (s). */
export const HUMAN_JUMP = { double: 0.9, super: 30, charge: 3 };

/** Vue libre : vitesse de rotation maximale (rad/s, joystick et stick) et limites de hauteur (rad). */
export const LOOK = { rateYaw: 2.6, ratePitch: 1.8, minPitch: -1.1, maxPitch: 1.2, mouse: 0.0028 };

/**
 * Vitesse de retour de la caméra derrière l'animal (1/s, 0 = elle reste où on l'a mise). Pure, testée.
 * Araignée : jamais (on vise avec la vue). En vol ou à la nage : retour après 1,5 s sans toucher à la vue.
 * Au sol (chat, humains, oiseau posé) : la vue reste à l'arrêt, revient doucement quand on avance.
 */
export function orbitReturn(idle: number, mode: string, speed: number, a: { climber?: boolean; walker?: boolean }): number {
  if (a.climber || idle < 1.5) return 0;
  if (mode === 'fly' || mode === 'swim' || mode === 'landing' || (mode === 'hover' && !a.walker)) return 2.5;
  return speed > 0.3 ? 1.2 : 0;
}

/** Réglages de caméra et de collision qui dépendent de la taille de l'oiseau (fonction pure, testée). */
export function cameraFor(wingspan: number) {
  const w = Math.max(0.05, wingspan);
  // Petit oiseau : caméra tout près et grand angle (sensation de vitesse, monde immense).
  // Grand planeur : caméra plus loin et angle plus serré (vue ample, majestueuse).
  const t = Math.min(1, Math.max(0, (Math.log(w) - Math.log(0.2)) / (Math.log(2.7) - Math.log(0.2))));
  return {
    back: 0.12 + w * 2.3,
    up: 0.04 + w * 0.6,
    fov: 80 - t * 22, // 80° pour une mésange → 58° pour un gypaète
    near: Math.min(0.1, Math.max(0.02, w * 0.1)), // pas trop petit : précision de profondeur (ombres, occlusion)
    radius: Math.max(0.04, w * 0.22),
    spawnAbove: 2.5 + w * 5,
  };
}

/**
 * Ombres du soleil en qualité normale : une carte d'ombre qui suit le joueur (carré de 70 m sur PC, 46 m sur
 * téléphone), recalée sur la grille de ses pixels pour que les ombres ne scintillent pas en se déplaçant.
 * `flag` marque ce qui porte et reçoit les ombres (à rappeler quand des animaux ou des repères apparaissent).
 */
export function setupShadows(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  o: { mobile: boolean; ground: THREE.Mesh[]; water: THREE.Mesh | null },
) {
  let sun: THREE.DirectionalLight | null = null;
  scene.traverse((x) => {
    const l = x as THREE.DirectionalLight;
    if (!sun && l.isDirectionalLight) sun = l;
  });
  const light = sun as THREE.DirectionalLight | null;
  if (!light) return null;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const size = o.mobile ? 1024 : 2048;
  const half = o.mobile ? 23 : 35;
  light.castShadow = true;
  light.shadow.mapSize.set(size, size);
  const sc = light.shadow.camera;
  sc.left = -half;
  sc.right = half;
  sc.top = half;
  sc.bottom = -half;
  sc.near = 1;
  sc.far = 500;
  sc.updateProjectionMatrix();
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.03;
  light.shadow.radius = 2;
  scene.add(light.target);
  const ground = new Set<THREE.Object3D>(o.ground);
  if (o.water) ground.add(o.water);
  const dir = new THREE.Vector3();
  const lx = new THREE.Vector3();
  const ly = new THREE.Vector3();
  const c = new THREE.Vector3();
  const texel = (2 * half) / size;
  const placed = new THREE.Vector3(1e9, 0, 0);
  return {
    flag(root: THREE.Object3D) {
      root.traverse((x) => {
        const m = x as THREE.Mesh;
        if (!m.isMesh || m.userData.shadowDone) return;
        m.userData.shadowDone = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const see = mats.every((q) => q && !q.transparent && (q as THREE.MeshBasicMaterial).type !== 'MeshBasicMaterial' && q.type !== 'ShaderMaterial');
        if (!see) return;
        m.receiveShadow = true;
        if (ground.has(m)) return;
        if (m.userData.keepShadow !== undefined) {
          // L'animal joué : toujours son ombre, même minuscule (pas les coques de fourrure).
          m.castShadow = !!m.userData.keepShadow;
          return;
        }
        const inst = (m as THREE.InstancedMesh).isInstancedMesh;
        if (inst) {
          // Petits objets répétés de la maquette (meubles, pots, piquets…) : pas d'ombre sur téléphone.
          m.castShadow = !o.mobile && !m.userData.noShadow;
          return;
        }
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        const r = (m.geometry.boundingSphere?.radius ?? 0) * Math.max(m.scale.x, m.scale.y, m.scale.z);
        // Ciel, horizon, très grands plans : ni ombre portée, ni coût ; menus objets : pas sur téléphone.
        if (r < 400 && r > (o.mobile ? 0.25 : 0.05)) m.castShadow = !m.userData.noShadow;
        else if (r <= (o.mobile ? 0.25 : 0.05) && m.castShadow) m.castShadow = false;
      });
    },
    /** Recentre la carte d'ombre sur le joueur (le ciel vient de placer le soleil, centré sur l'origine). */
    follow(x: number, y: number, z: number) {
      // Le ciel replace le soleil autour de l'origine quand l'heure tourne ; sinon il est resté où on l'a mis.
      if (light.position.distanceToSquared(placed) > 1e-8) dir.copy(light.position).normalize();
      // Repère de la lumière : on arrondit le centre à la taille d'un pixel d'ombre, dans le plan de la carte.
      lx.set(-dir.z, 0, dir.x).normalize();
      if (lx.lengthSq() < 1e-6) lx.set(1, 0, 0);
      ly.crossVectors(dir, lx).normalize();
      c.set(x, y, z);
      const a = Math.round(c.dot(lx) / texel) * texel - c.dot(lx);
      const b = Math.round(c.dot(ly) / texel) * texel - c.dot(ly);
      c.addScaledVector(lx, a).addScaledVector(ly, b);
      light.target.position.copy(c);
      light.position.copy(c).addScaledVector(dir, 200);
      placed.copy(light.position);
      light.target.updateMatrixWorld();
    },
  };
}

/** Rayon de collision (m) : fixe la hauteur du modèle au-dessus de ses pieds. */
export function bodyRadius(b: BirdSpec): number {
  return b.human ? 0.15 * (b.height ?? 1.8) : b.climber ? 0.009 : cameraFor(b.wingspan).radius;
}

/** Modèle d'un animal joué (le nôtre ou celui d'un membre de la famille) : fichier Blender, sinon version en code. */
export async function loadPlayerModel(spec: BirdSpec, detail: 'pc' | 'mobile'): Promise<PlayerModel> {
  const radius = bodyRadius(spec);
  const url = assetUrl(`oiseaux/${spec.model}-${detail}.glb`);
  if (spec.human) {
    // Modèle Blender (texture peinte, squelette) ; à défaut (hors ligne, fichier absent), la version construite en code.
    try {
      if (!spec.model) throw new Error('pas de modèle');
      const { loadGltfHuman } = await import('./gltfHumain');
      return { bird: await loadGltfHuman(spec, url, { radius }), spider: null };
    } catch {
      const { buildHuman } = await import('./humain');
      return { bird: buildHuman(spec, radius), spider: null };
    }
  }
  if (spec.climber) {
    const sm = buildSpider(spec.wingspan);
    return { bird: { root: sm.root, animate: () => {}, dispose: () => sm.dispose() }, spider: sm };
  }
  if (spec.walker) {
    // Animal terrestre (chat) : modèle Blender + fourrure en coques, pas d'oiseau de secours.
    const { loadGltfChat } = await import('./gltfChat');
    return { bird: await loadGltfChat(spec, url, { radius, detail }), spider: null };
  }
  if (spec.model) {
    try {
      const { loadGltfBird } = await import('./gltfBird');
      return { bird: await loadGltfBird(spec, url), spider: null };
    } catch (e) {
      console.warn('Modèle détaillé indisponible, oiseau simplifié utilisé', e);
    }
  }
  return { bird: spec.swimmer === 'poisson' ? buildFish(spec.length ?? 0.16) : buildBird(spec), spider: null };
}

export async function startEngine(o: EngineOptions): Promise<Engine> {
  const scene = new THREE.Scene();
  // Carte au style de la charte (tranche verticale : la maison) : jamais le mode réaliste, ses trois qualités à elle.
  const charte = !!o.decor.charte;
  // Mode réaliste : module chargé à la demande (il embarque ez-tree et ses textures, ~4 Mo). Hors ligne sans
  // l'avoir déjà téléchargé, on joue avec le style dessiné.
  const realisteModule =
    o.realistic && !charte
      ? await import('./realiste').catch((e) => (console.warn('Graphismes réalistes indisponibles, style dessiné utilisé', e), null))
      : null;
  const realistic = !!realisteModule;
  const quality = o.quality ?? (realistic ? 'max' : 'normal');
  const props = { props: !realistic, mobile: o.detail === 'mobile', quality };
  let world: WorldInfo;
  if (charte) {
    const { buildMaisonCharte } = await import('./maisonCharte');
    world = await buildMaisonCharte(scene, o.decor, props);
  } else if (o.decor.model === 'maison') {
    // Chargé à la demande : le modèle de la maison (~700 Ko) n'est téléchargé que pour cette carte.
    const { buildMaison } = await import('./maison');
    world = await buildMaison(scene, o.decor, import.meta.env.BASE_URL, props);
  } else {
    world = buildWorld(scene, o.decor, props);
  }

  const renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: 'high-performance' });
  if (world.toneMapping !== undefined) renderer.toneMapping = world.toneMapping;
  let resolution: Resolution = o.resolution ?? 'haute';
  // La carte peut plafonner la finesse de l'image selon la qualité (charte : téléphone fluide).
  // Téléphone en réaliste : finesse ajustée toute seule selon les images par seconde.
  const finesse = realistic && o.detail === 'mobile' ? createFinesse() : null;
  const ratioFor = (r: Resolution) => Math.max(0.5, Math.min(pixelRatioFor(r, window.devicePixelRatio), world.maxPixelRatio ?? Infinity) * (finesse?.factor ?? 1));
  renderer.setPixelRatio(ratioFor(resolution));

  // Chat : caméra cadrée sur un animal bas et compact (comme un oiseau de ~20 cm), collisions à sa vraie taille.
  const climber = !!o.bird.climber;
  const human = !!o.bird.human;
  const humanH = o.bird.height ?? 1.8;
  const base: { back: number; up: number; fov: number; near: number; radius: number; spawnAbove: number; pivot?: number } = human
    ? // Humain : caméra derrière l'épaule, visée à hauteur de poitrine ; collisions : pied de 28 cm (+ tronc, voir plus bas).
      { back: humanH * 1.35, up: 0.4, fov: 62, near: 0.05, radius: 0.15 * humanH, spawnAbove: 0, pivot: humanH * 0.74 - 0.15 * humanH }
    : climber
    ? // Araignée : caméra tout près (le monde est immense), corps à 9 mm de la surface.
      { back: 0.12, up: 0.04, fov: 74, near: 0.006, radius: 0.009, spawnAbove: 0 }
    : o.bird.walker
      ? { ...cameraFor(o.bird.wingspan * 0.4), radius: cameraFor(o.bird.wingspan).radius, up: 0.2 }
      : o.bird.swimmer === 'poisson'
        ? // Poisson : cadré sur sa longueur (ses nageoires sont minuscules), vu un peu de haut pour voir ses couleurs.
          { ...cameraFor((o.bird.length ?? 0.16) * 0.75), radius: cameraFor(o.bird.wingspan).radius }
        : cameraFor(o.bird.wingspan);
  // Le poisson est regardé de plus haut (sinon on ne voit que sa queue).
  const extraHeight = o.bird.swimmer === 'poisson' ? 14 : 0;
  const cam = { ...base };
  const applyCamera = (c: { fov: number; distance: number; height?: number } = { fov: 0, distance: 1 }) => {
    // Distance le long du dos de l'oiseau, hauteur réglée par un angle (degrés) au-dessus de son dos.
    const d = base.back * c.distance;
    const a = (((c.height ?? 12) + extraHeight) * Math.PI) / 180;
    cam.back = d * Math.cos(a);
    cam.up = d * Math.sin(a) + base.up * 0.25; // un peu au-dessus de l'axe même à 0°, pour voir par-dessus l'oiseau
    cam.fov = Math.min(110, Math.max(30, base.fov + c.fov));
  };
  applyCamera(o.camera);
  const camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, 2000);
  // Oiseau : modèle détaillé (Blender) s'il existe, sinon oiseau construit en code.
  const own = await loadPlayerModel(o.bird, o.detail ?? 'pc');
  const bird = own.bird;
  const spider = own.spider;
  if (spider) scene.add(spider.web);
  bird.root.rotation.order = 'YXZ';
  // Charte : l'animal joué prend l'ombrage de la carte, avec un liseré bien visible à contre-jour.
  world.adopt?.(bird.root, { rim: 1 });
  // L'animal joué porte toujours son ombre (sauf les coques de fourrure du chat, une seule suffit).
  bird.root.traverse((x) => (x.userData.keepShadow = !x.name.includes('coque')));
  scene.add(bird.root);

  let fx: import('./realiste').RealisticFx | null = null;
  if (realisteModule) {
    fx = await realisteModule.setupRealistic({
      renderer,
      scene,
      camera,
      decor: o.decor,
      world,
      bird: bird.root,
      wingspan: o.bird.wingspan,
      base: import.meta.env.BASE_URL,
      lite: quality !== 'max',
    });
  }

  // Caustiques sur le fond des cartes avec de l'eau (sable du lac, de la mer, de la mare de l'oasis).
  if (world.wet) for (const g of world.ground) for (const m of Array.isArray(g.material) ? g.material : [g.material]) addCaustics(m);

  const groundAt = world.groundAt;
  const colliders = world.colliders;

  // ---------- Monde vivant : thermiques, heure et météo, animaux ----------
  const living: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (living.push(x), x);
  const mobile = o.detail === 'mobile';
  const monde = { cycle: true, meteo: true, faune: true, ...o.monde };
  const night = !!o.decor.night;
  const thermals = thermalsFor(o.decor.id, groundAt, world.ceiling);
  const thermalViz = buildThermalVisuals(scene, thermals, groundAt, track, mobile);
  let thermalScale = 1;
  const clock = new SkyClock(monde.cycle, monde.meteo, night);
  const skyFx = world.sky ?? buildSky(scene, track, { mobile, lights: !realistic });
  let sky: SkyState = clock.update(0);
  const makeWild = () =>
    buildWildBirds(scene, o.decor.id, groundAt, thermals, track, {
        mobile,
        center: { x: world.centerX, z: world.centerZ },
        radius: world.radius,
        ceiling: world.ceiling,
      });
  const makeFauna = () =>
    buildFauna(
        scene,
        o.decor.id,
        {
          groundAt,
          wet: world.wet,
          blocked: colliders ? (x, y, z, r) => colliders.blocked({ x, y, z }, r) : undefined,
          centerX: world.centerX,
          centerZ: world.centerZ,
          radius: world.radius,
        },
        track,
        { mobile },
      );
  // Animaux : selon le réglage « Animaux sauvages » ; une mission qui en a besoin les fait venir.
  let wild = monde.faune ? makeWild() : null;
  let fauna = monde.faune ? makeFauna() : null;

  // ---------- Ombres du soleil (qualité normale ; le mode réaliste a les siennes) ----------
  const wantShadows = world.shadows ?? (!realistic && quality !== 'bas');
  const shadows = wantShadows ? setupShadows(renderer, scene, { mobile, ground: world.ground, water: world.water }) : null;
  // Humains : traînée lumineuse, cercle de charge, ondes de choc des sauts (sautFx.ts).
  const jumpFx: JumpFx | null = human ? createJumpFx(scene, { mobile }) : null;
  const jumpFeet = new THREE.Vector3();
  const jumpChest = new THREE.Vector3();
  let lastCharge = -1;
  let shake = 0;
  // ---------- Objets à saisir (prises.ts) et cri de l'animal (cris.ts) ----------
  const floorAt = (x: number, z: number) => world.grassAt?.(x, z) ?? groundAt(x, z);
  /** Sol libre : hors de l'eau et des murs (jardin : sur la pelouse seulement). */
  const clearAt = (x: number, z: number) =>
    Math.hypot(x - world.centerX, z - world.centerZ) < world.radius * 0.9 &&
    !(world.wet?.(x, z) ?? false) &&
    !(world.grassAt && world.grassAt(x, z) === null) &&
    !(colliders?.blocked({ x, y: floorAt(x, z) + 0.3, z }, 0.25) ?? false);
  const prises = new Prises(scene, o.bird, floorAt, colliders ? (x, y, z) => colliders.blocked({ x, y, z }, 0.02) : undefined);
  {
    const rnd = mulberry32(0x5a1e);
    for (const { kind, n } of freeItems(o.decor.id)) {
      if (!canCarry(o.bird, kind)) continue;
      for (const p of scatter(n, world.spawn, 4, 35, 4, clearAt, rnd)) prises.add(kind, p.x, p.z, makeItem(kind, track));
    }
  }
  const cri = criOf(o.bird.id);
  let criWait = 0;
  let actHeld = false;
  let callHeld = false;
  let priseKey = '';
  shadows?.flag(scene);
  fx?.adopt(scene);
  world.adopt?.(scene);
  let skyTick = 0;
  // Bord de mer : fonds marins (algues, coraux, bancs de poissons, crabes).
  const sea =
    o.decor.id === 'mer' && world.wet && world.seabed
      ? buildSeabed(scene, { level: 0, seabed: world.seabed, wet: world.wet, radius: world.radius, spawn: world.spawn }, track, { mobile })
      : null;
  // Sous l'eau : rayons de lumière depuis la surface (cartes avec de l'eau).
  const rays = world.wet ? track(buildRays(scene, 0, mobile ? 7 : 11)) : null;
  let underwaterCam = false;
  let checkpoint: FlightState | null = null;
  let checkpointReef: { x: number; z: number } | null = null;
  let reefTick = 0;
  const UW = { color: new THREE.Color('#1d6f84'), deep: new THREE.Color('#0a2c42'), tmp: new THREE.Color() };
  let savedBackground: THREE.Scene['background'] = null;
  let mission: MissionTracker | null = null;
  let missionDone = false;
  let missionKey = '';
  let missionStep = -1;
  const arrowV = new THREE.Vector3();
  // Chouette : vision nocturne (passe d'image centrée sur le regard). En mode réaliste elle s'ajoute à la
  // chaîne existante ; en style standard, petite chaîne dédiée, utilisée seulement quand il fait nuit.
  const vision = o.bird.nightVision ? createVisionPass() : null;
  let visionChain: EffectComposer | null = null;
  // (La version allégée du mode réaliste n'a pas de chaîne : `addPass` répond non.)
  if (vision && !fx?.addPass(vision)) {
    // En réaliste, les feuilles comptent sur le lissage (MSAA) pour leurs bords.
    visionChain = new EffectComposer(renderer, realistic ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }) : undefined);
    visionChain.addPass(new RenderPass(scene, camera));
    visionChain.addPass(vision);
    visionChain.addPass(new OutputPass());
  }
  let visionLevel = 0;
  const visionLights = vision ? buildVisionLights(scene, { realistic }) : null;
  // ---------- Araignée : surfaces où s'accrocher et fil de soie ----------
  const aimV = new THREE.Vector3();
  const basisX = new THREE.Vector3();
  const basisY = new THREE.Vector3();
  const basisZ = new THREE.Vector3();
  const basisM = new THREE.Matrix4();
  const basisQ = new THREE.Quaternion();
  /** Surface la plus proche : boîtes de collision (murs, meubles, plafonds) ou relief (normale par différences). */
  const spiderSurface = (q: V3, maxDist: number) => {
    let best: { point: V3; normal: V3; dist: number } | null = null;
    const hit = colliders?.nearest({ x: q[0], y: q[1], z: q[2] }, maxDist);
    if (hit) best = { point: [hit.point.x, hit.point.y, hit.point.z], normal: [hit.normal.x, hit.normal.y, hit.normal.z], dist: hit.dist };
    const e = 0.03;
    const g = groundAt(q[0], q[2]);
    let nx = -(groundAt(q[0] + e, q[2]) - groundAt(q[0] - e, q[2])) / (2 * e);
    let nz = -(groundAt(q[0], q[2] + e) - groundAt(q[0], q[2] - e)) / (2 * e);
    let ny = 1;
    const l = Math.hypot(nx, ny, nz);
    nx /= l;
    ny /= l;
    nz /= l;
    const d = (q[1] - g) * ny; // distance au plan tangent du relief
    if (d <= maxDist && (!best || d < best.dist)) best = { point: [q[0] - nx * d, q[1] - ny * d, q[2] - nz * d], normal: [nx, ny, nz], dist: d };
    return best;
  };
  const ray = new THREE.Raycaster();
  const rayFrom = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  /** Le fil s'accroche à ce qui est visible (maison, meubles, arbres, relief), pas au ciel ni aux nuages. */
  const webcast = (from: V3, dir: V3, maxDist: number): V3 | null => {
    rayFrom.set(...from);
    rayDir.set(...dir);
    ray.set(rayFrom, rayDir);
    ray.far = maxDist;
    ray.near = 0.005;
    for (const h of ray.intersectObjects(scene.children, true)) {
      const ob = h.object as THREE.Mesh;
      if (!(ob as THREE.Mesh).isMesh || !ob.visible) continue;
      let skip = false;
      for (let a: THREE.Object3D | null = ob; a; a = a.parent) if (a.userData.noWeb || a === bird.root) skip = true;
      if (skip) continue;
      const mat = ob.material as THREE.Material;
      if (mat && !Array.isArray(mat) && mat.transparent && mat.opacity < 0.95) continue; // nuages, eau, vitres
      if (ob.geometry?.boundingSphere && ob.geometry.boundingSphere.radius * ob.scale.x > 400) continue; // ciel, crêtes lointaines
      return [h.point.x, h.point.y, h.point.z];
    }
    // Rien de visible : on tente le relief (sol en pente, colline).
    for (let t = 0.05; t <= maxDist; t += 0.05) {
      const x = from[0] + dir[0] * t, y = from[1] + dir[1] * t, z = from[2] + dir[2] * t;
      if (y <= groundAt(x, z) || colliders?.blocked({ x, y, z }, 0.003)) return [x, y, z];
    }
    return null;
  };

  // Humain : en plus de la sphère des pieds, deux sphères le long du tronc (hanches, épaules). Elles ne font que
  // repousser sur les côtés (on ne passe plus à travers une table ou sous un plan de travail) ou vers le bas
  // (tête contre un plafond bas) : ce sont les pieds qui portent le personnage.
  const humanCollide =
    human && colliders
      ? (q: { x: number; y: number; z: number }, r: number) => {
          const feet = colliders.resolve(q, r);
          const pos = { ...feet.pos };
          let hit = feet.hit;
          for (const h of [0.33, 0.62]) {
            const above = h * humanH;
            const top = colliders.resolve({ x: pos.x, y: pos.y + above, z: pos.z }, r * 0.95);
            if (!top.hit) continue;
            const dx = top.pos.x - pos.x, dz = top.pos.z - pos.z, dy = top.pos.y - (pos.y + above);
            if (dy < 0 && -dy > Math.hypot(dx, dz)) pos.y += dy;
            else {
              pos.x = top.pos.x;
              pos.z = top.pos.z;
            }
            hit = true;
          }
          return { pos, hit, onTop: feet.onTop };
        }
      : undefined;
  const params = {
    cruise: o.bird.speed * (o.speed?.cruise ?? 1),
    maxFactor: o.speed?.max ?? 2.2,
    airmode: !!o.speed?.airmode,
    agility: o.bird.agility,
    worldRadius: world.radius,
    centerX: world.centerX,
    centerZ: world.centerZ,
    // Le saut chargé des humains monte à 30 m : plafond relevé pour eux (la maison plafonne à 30 m pour les oiseaux).
    ceiling: human ? Math.max(world.ceiling, HUMAN_JUMP.super + 20) : world.ceiling,
    radius: cam.radius,
    collide: humanCollide ?? (colliders ? colliders.resolve : undefined),
    walkTune: human
      ? { run: 3.2, back: 0.5, jump: 0.45, runJump: 0.55, stepUp: 0.24, strideWalk: humanH * 0.8, strideRun: humanH * 1.6, doubleJump: HUMAN_JUMP.double, superJump: HUMAN_JUMP.super, charge: HUMAN_JUMP.charge }
      : undefined,
    canHover: !!o.bird.canHover,
    wingspan: o.bird.wingspan,
    flapRate: o.bird.flapRate ?? 1,
    walker: !!o.bird.walker,
    wet: world.wet,
    swim:
      o.bird.swimmer && world.wet && world.seabed
        ? { kind: o.bird.swimmer, world: { level: 0, wet: world.wet, seabed: world.seabed, push: sea ? (x: number, y: number, z: number, r: number) => sea.field.push(x, y, z, r) : undefined } }
        : undefined,
    spider: climber
      ? {
          surface: (q: V3, maxDist: number) => spiderSurface(q, maxDist),
          webcast: (from: V3, dir: V3, maxDist: number) => webcast(from, dir, maxDist),
        }
      : undefined,
    lift: thermals.length ? (x: number, y: number, z: number) => liftAt(thermals, x, y, z, thermalScale) : undefined,
  };
  {
    const col = o.bird.colors as Record<string, string | undefined>;
    const plumage = ['back', 'belly', 'wings', 'head', 'chest', 'tail', 'wingBar', 'face'].map((k) => col[k]).filter((c): c is string => !!c);
    world.setPlayer?.({ wingspan: o.bird.wingspan, cruise: params.cruise, colors: plumage });
  }
  // À plusieurs : côte à côte au départ, pas l'un dans l'autre.
  const sp = { ...world.spawn };
  for (let k = 1, left = o.famille?.dejaLa() ?? 0; left > 0 && k <= 12; k++) {
    const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (1 + o.bird.wingspan);
    const x = world.spawn.x + Math.cos(sp.yaw) * side;
    const z = world.spawn.z - Math.sin(sp.yaw) * side;
    const y = groundAt(x, z);
    if (world.wet?.(x, z) !== world.wet?.(world.spawn.x, world.spawn.z) || Math.abs(y - groundAt(world.spawn.x, world.spawn.z)) > 1) continue;
    if (colliders?.blocked({ x, y: y + (o.bird.walker ? 0.9 : world.spawn.above || cam.spawnAbove), z }, 0.4)) continue;
    sp.x = x;
    sp.z = z;
    left--;
  }
  let state: FlightState = {
    ...initialState(0),
    x: sp.x,
    z: sp.z,
    yaw: sp.yaw,
    y: groundAt(sp.x, sp.z) + (sp.above || cam.spawnAbove),
    speed: params.cruise,
  };
  // Poisson : départ sous l'eau, dans l'eau la plus proche du point de départ (≥ 2,5 m de fond).
  const fishStart = () => {
    const seabed = world.seabed!;
    for (let r = 0; r < 400; r += 4)
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const x = sp.x + Math.cos(a) * r;
        const z = sp.z + Math.sin(a) * r;
        if (world.wet?.(x, z) && seabed(x, z) < -2.5) return { x, z, y: Math.max(seabed(x, z) + 1, -1.4), yaw: Math.atan2(sp.x - x, sp.z - z) + Math.PI };
      }
    return { x: sp.x, z: sp.z, y: -1, yaw: sp.yaw };
  };
  if (o.bird.swimmer === 'poisson' && world.wet && world.seabed) {
    const f = fishStart();
    state = { ...state, ...f, speed: params.cruise, mode: 'swim', pitch: 0, grounded: false };
  }
  if (climber) {
    state = {
      ...state,
      y: groundAt(sp.x, sp.z) + cam.radius,
      speed: 0,
      mode: 'walk',
      grounded: true,
      sn: [0, 1, 0],
      sf: [-Math.sin(sp.yaw), 0, -Math.cos(sp.yaw)],
      anchor: null,
      rope: 0,
    };
  } else if (o.bird.walker) {
    // Le chat part au sol, à l'arrêt (il tombe d'abord doucement si le point de départ est en hauteur).
    state = { ...state, y: groundAt(sp.x, sp.z) + cam.radius + 0.05, speed: 0, mode: 'walk', grounded: false };
  }

  // Caméra : derrière et un peu au-dessus, avec un léger retard pour la sensation de vitesse.
  const camPos = new THREE.Vector3(); // décalage caméra par rapport à l'oiseau
  const camLook = new THREE.Vector3(); // décalage du point visé
  const birdPos = new THREE.Vector3();
  const target = new THREE.Vector3();
  const look = new THREE.Vector3();
  const probe = { x: 0, y: 0, z: 0 };
  const camUp = new THREE.Vector3(0, 1, 0);
  const upTarget = new THREE.Vector3();
  // Vue libre (souris, moitié droite de l'écran tactile, stick droit) : rotation de la caméra autour de l'animal.
  const orbit = { yaw: 0, pitch: 0, idle: 99 };
  const ovF = new THREE.Vector3();
  const ovU = new THREE.Vector3();
  const ovR = new THREE.Vector3();
  const aimProj = new THREE.Vector3();
  let aimKey = '';
  let superCam = 0;
  let firstPerson = false;
  const placeCamera = (dt: number, snap = false) => {
    // Caméra derrière l'oiseau, dans son repère : en vol elle suit l'assiette (looping compris, la tête en bas avec lui).
    const p = state.mode === 'fly' || state.mode === 'swim' ? state.pitch : 0;
    const cp = Math.cos(p), sp = Math.sin(p), sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
    let fx = -sy * cp, fy = sp, fz = -cy * cp; // avant de l'oiseau
    let ux = sy * sp, uy = cp, uz = cy * sp; // dos de l'oiseau
    if (climber && state.sn && state.sf) {
      // Araignée : la caméra suit la surface (sur un mur, le « haut » de l'image est la normale du mur).
      [fx, fy, fz] = state.sf;
      [ux, uy, uz] = state.sn;
    }
    if (orbit.yaw || orbit.pitch) {
      ovU.set(ux, uy, uz);
      ovF.set(fx, fy, fz).applyAxisAngle(ovU, orbit.yaw);
      ovR.crossVectors(ovF, ovU).normalize();
      ovF.applyAxisAngle(ovR, orbit.pitch);
      fx = ovF.x;
      fy = ovF.y;
      fz = ovF.z;
    }
    // Point suivi : le centre de l'animal, ou la poitrine d'un humain (plus haut que la sphère des pieds).
    const ox = state.x, oy = state.y + (base.pivot ?? 0), oz = state.z;
    // Saut chargé : la caméra recule et monte un peu pour qu'on voie le monde d'en haut.
    const high = human && state.jumpKind === 'super' ? Math.min(1, Math.max(0, (state.y - groundAt(state.x, state.z) - 1.5) / 10)) : 0;
    superCam += (high - superCam) * Math.min(1, dt * 2.5);
    const back = cam.back * (1 + 0.9 * superCam), up = cam.up + humanH * 0.7 * superCam;
    target.set(ox - fx * back + ux * up, oy - fy * back + uy * up, oz - fz * back + uz * up);
    // Araignée : si un mur est derrière elle (elle vient de passer une arête), la caméra passe au-dessus d'elle,
    // le long de sa normale, plutôt que de se coller contre elle.
    if (climber && colliders && colliders.blocked(target, cam.near * 1.1)) {
      const d = Math.hypot(cam.back, cam.up);
      target.set(ox - fx * d * 0.35 + ux * d * 0.95, oy - fy * d * 0.35 + uy * d * 0.95, oz - fz * d * 0.35 + uz * d * 0.95);
    }
    // Pas de caméra à travers les murs : on la rapproche de l'oiseau jusqu'au premier obstacle.
    const camBlocked = (q: { x: number; y: number; z: number }, r: number) => !!colliders?.blocked(q, r) || (state.mode === 'swim' && !!sea?.field.hit(q.x, q.y, q.z, r));
    if (colliders || (sea && state.mode === 'swim')) {
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        probe.x = ox + (target.x - ox) * k;
        probe.y = oy + (target.y - oy) * k;
        probe.z = oz + (target.z - oz) * k;
        if (camBlocked(probe, climber ? cam.near * 1.1 : cam.near * 2 + 0.01)) {
          const kk = Math.max(0, (i - 1) / steps);
          target.set(ox + (target.x - ox) * kk, oy + (target.y - oy) * kk, oz + (target.z - oz) * kk);
          snap = true;
          break;
        }
      }
    }
    if (human && colliders) {
      // Jamais dans le corps : un mur juste derrière rapprocherait la caméra jusque dans la poitrine (on ne
      // verrait plus le buste). Trop près : au-dessus de la tête ; bouché aussi (plafond bas) : vue à hauteur
      // des yeux, personnage caché.
      const d = Math.hypot(target.x - ox, target.y - oy, target.z - oz);
      const minD = humanH * (firstPerson ? 0.5 : 0.36);
      if (d < minD) {
        probe.x = ox - fx * humanH * 0.18;
        probe.y = oy + humanH * 0.4;
        probe.z = oz - fz * humanH * 0.18;
        let free = !colliders.blocked(probe, cam.near * 2 + 0.01);
        for (let i = 1; free && i < 4; i++) {
          const k = i / 4;
          free = !colliders.blocked({ x: ox + (probe.x - ox) * k, y: oy + (probe.y - oy) * k, z: oz + (probe.z - oz) * k }, cam.near * 2 + 0.01);
        }
        if (free) {
          target.set(probe.x, probe.y, probe.z);
          firstPerson = false;
        } else {
          target.set(ox + fx * 0.1, state.y - params.radius + humanH * 0.93, oz + fz * 0.1);
          firstPerson = true;
        }
        snap = true;
      } else firstPerson = false;
      bird.root.visible = !firstPerson;
    }
    // Sous l'eau, la caméra peut descendre jusqu'au fond.
    const minY = (state.mode === 'swim' && world.seabed ? world.seabed(target.x, target.z) : groundAt(target.x, target.z)) + cam.near * 3;
    if (target.y < minY) target.y = minY;
    look.set(ox + fx * base.back + ux * cam.up * 0.4, oy + fy * base.back + uy * cam.up * 0.4, oz + fz * base.back + uz * cam.up * 0.4);
    upTarget.set(ux, uy, uz);
    // On lisse le décalage caméra → oiseau (pas la position absolue) : sinon le retard grandit avec la vitesse,
    // invisible pour un gypaète mais énorme pour une mésange de 19 cm.
    const t = snap ? 1 : 1 - Math.exp(-dt * 6);
    camPos.lerp(target.sub(birdPos.set(ox, oy, oz)), t);
    camLook.lerp(look.sub(birdPos), t);
    camUp.lerp(upTarget, t).normalize();
    camera.up.copy(camUp);
    camera.position.copy(birdPos).add(camPos);
    camera.lookAt(birdPos.add(camLook));
    camera.fov = cam.fov + (climber ? Math.min(12, Math.max(0, (state.speed - 1.5) * 3)) : Math.min(14, Math.max(0, ((state.speed - params.cruise) / params.cruise) * 12)));
    camera.updateProjectionMatrix();
  };
  // Point de départ (pour revenir après un pincement de crabe).
  const startState: FlightState = { ...state };
  placeCamera(0, true);

  let viewShift = 0;
  const resize = () => {
    const w = o.canvas.clientWidth || window.innerWidth;
    const h = o.canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    if (viewShift) camera.setViewOffset(w, h, -viewShift, 0, w, h);
    else camera.clearViewOffset();
    fx?.resize(w, h);
    visionChain?.setSize(w, h);
    if (vision) vision.uniforms.uAspect.value = w / Math.max(1, h);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  };
  const applyRatio = () => {
    const pr = ratioFor(resolution);
    renderer.setPixelRatio(pr);
    fx?.setPixelRatio(pr);
    visionChain?.setPixelRatio(pr);
    resize();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(o.canvas);
  resize();

  const phase = new Phase();
  const compagnons = o.famille
    ? new Compagnons({
        scene,
        labels: o.famille.labels,
        load: (spec) => loadPlayerModel(spec, o.detail ?? 'pc'),
        prepare: (root) => {
          world.adopt?.(root, { rim: 1 });
          shadows?.flag(root);
          fx?.adopt(root);
          // Programmes graphiques préparés à l'avance : pas de saccade quand quelqu'un arrive.
          return renderer.compileAsync(root, camera, scene);
        },
        onDistance: o.famille.onDistance,
      })
    : null;

  let paused = false;
  let raf = 0;
  let last = performance.now();
  let fpsN = 0;
  let fpsT = 0;
  let warm = 3;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // Écran à 120 Hz ou plus : une image sur deux (basse, moyenne, et téléphone) — moitié moins de calcul, vol régulier.
    if ((resolution !== 'haute' || o.detail === 'mobile') && now - last < 10) return;
    const real = (now - last) / 1000;
    const dt = Math.min(0.05, real);
    last = now;
    // Mesure sur une seconde de vol ; un arrêt (pause, onglet caché) ou les premières secondes ne comptent pas.
    if (finesse) {
      if (paused || real > 0.5) (fpsN = fpsT = 0), (warm = 3);
      else if (warm > 0) warm -= real;
      else {
        fpsN++;
        fpsT += real;
        if (fpsT >= 1) {
          // Avant le rendu de cette image : changer la taille vide l'écran.
          if (finesse.measure(fpsN / fpsT) !== null) applyRatio();
          fpsN = fpsT = 0;
        }
      }
    }
    if (!paused) {
      const c = o.readControls();
      // Vue libre : vitesse de rotation (joystick, stick) et déplacement direct (souris).
      const lr = c.look ?? [0, 0];
      const ld = c.lookDelta ?? [0, 0];
      const looking = lr[0] !== 0 || lr[1] !== 0 || ld[0] !== 0 || ld[1] !== 0;
      orbit.idle = looking ? 0 : orbit.idle + dt;
      orbit.yaw -= lr[0] * LOOK.rateYaw * dt + ld[0];
      orbit.pitch += lr[1] * LOOK.ratePitch * dt + ld[1];
      orbit.yaw = Math.atan2(Math.sin(orbit.yaw), Math.cos(orbit.yaw));
      orbit.pitch = Math.max(LOOK.minPitch, Math.min(LOOK.maxPitch, orbit.pitch));
      const back = orbitReturn(orbit.idle, state.mode, Math.abs(state.speed), { climber, walker: !!o.bird.walker });
      if (back > 0) {
        const k = 1 - Math.exp(-dt * back);
        orbit.yaw -= orbit.yaw * k;
        orbit.pitch -= orbit.pitch * k;
      }
      if (climber) {
        // Le fil part vers l'endroit que regarde la caméra, un peu au-dessus (on vise devant et en haut) :
        // tourner la vue, c'est viser.
        camera.getWorldDirection(aimV).addScaledVector(camera.up, 0.45).normalize();
        c.aim = [aimV.x, aimV.y, aimV.z];
        if (o.onAim) {
          aimProj.set(state.x + aimV.x * 0.6, state.y + aimV.y * 0.6, state.z + aimV.z * 0.6).project(camera);
          const show = !state.anchor && aimProj.z < 1;
          const ax = (aimProj.x + 1) / 2, ay = (1 - aimProj.y) / 2;
          const key = show ? `${Math.round(ax * 200)}|${Math.round(ay * 200)}` : '';
          if (key !== aimKey) {
            aimKey = key;
            o.onAim(show ? { x: ax, y: ay } : null);
          }
        }
      }
      const hadWeb = !!state.anchor;
      const prev = state;
      state = step(state, c, dt, params, groundAt);
      if ((o.onSfx || o.onHum) && !climber) {
        const sfx = sfxStep(prev, state, {
          walker: !!o.bird.walker,
          feet: human ? 2 : 4,
          size: o.bird.wingspan,
          flapping: c.flap || (!!c.hover && !o.bird.canHover),
          hum: (o.bird.flapRate ?? 1) >= 3,
          // Posé plus haut que le terrain : sur un meuble, un plancher, une marche (sol dur).
          hard: state.y - params.radius - groundAt(state.x, state.z) > 0.03,
          runSpeed: params.cruise * (params.walkTune?.run ?? WALK.run) * ((params.maxFactor ?? 2.2) / 2.2),
        });
        for (const e of sfx.events) o.onSfx?.(e);
        o.onHum?.(sfx.hum);
      }
      bird.root.position.set(state.x, state.y, state.z);
      if (spider && state.sn && state.sf) {
        // Orientation de l'araignée : son haut = normale de la surface, son avant = sf (modèle : avant vers -Z).
        const n = basisY.set(...state.sn);
        const zb = basisZ.set(-state.sf[0], -state.sf[1], -state.sf[2]);
        basisX.crossVectors(n, zb).normalize();
        zb.crossVectors(basisX, n).normalize();
        basisM.makeBasis(basisX, n, zb);
        basisQ.setFromRotationMatrix(basisM);
        bird.root.quaternion.slerp(basisQ, Math.min(1, dt * 14));
        spider.animate(state, dt);
        if (!hadWeb && state.anchor) o.onSfx?.({ kind: 'fil', size: o.bird.wingspan, strength: 1 });
      } else {
        bird.root.rotation.set(state.pitch, state.yaw, state.roll);
        bird.animate(state, c.flap || (!!c.hover && !o.bird.canHover)); // en freinant, l'oiseau bat des ailes
      }
      if (jumpFx) {
        // Sauts des humains : départs, réception du grand saut, traînée, cercle de charge, sons.
        const feetY = state.y - params.radius;
        jumpFeet.set(state.x, feetY, state.z);
        const lvl = state.grounded && (state.charge ?? 0) > CHARGE_PLANT * 0.5 ? chargeLevel(state, params) : 0;
        jumpFx.charge(lvl, jumpFeet, feetY);
        const r = Math.round(lvl * 50) / 50;
        if (r !== lastCharge) {
          lastCharge = r;
          o.onCharge?.(r);
        }
        if (state.jumpKind === 'super' && prev.jumpKind !== 'super') {
          jumpFx.launch('super', jumpFeet, prev.y - params.radius);
          o.onSfx?.({ kind: 'saut', size: humanH, strength: 1, super: true });
        } else if (state.jumpKind === 'double' && prev.jumpKind !== 'double') {
          jumpFx.launch('double', jumpFeet, feetY);
          o.onSfx?.({ kind: 'saut', size: humanH, strength: 0.7 });
        }
        if (prev.jumpKind === 'super' && !state.jumpKind && state.grounded) {
          const k = Math.min(1, Math.abs(prev.vy) / 22);
          jumpFx.land(jumpFeet, feetY, k);
          o.onSfx?.({ kind: 'impact', size: humanH, strength: 0.5 + 0.5 * k });
          shake = Math.max(shake, 0.12 * k);
        }
        // Traînée : au niveau du ventre (le salto tourne autour du bassin).
        jumpChest.set(state.x, feetY + humanH * 0.56, state.z);
        const trailKind = state.jumpKind === 'super' ? 'super' : state.jumpKind === 'double' && (state.jumpT ?? 9) < 0.75 ? 'double' : false;
        jumpFx.trail(jumpChest, trailKind);
      }
      // Saisir / lâcher, à l'appui.
      const got = prises.update(dt, state, !!c.act && !actHeld);
      actHeld = !!c.act;
      if (got.grabbed) o.onSfx?.({ kind: 'prise', size: o.bird.wingspan, strength: 0.7 });
      for (const it of got.landed) {
        // Un os qui se brise s'entend de loin ; le reste tombe presque sans bruit.
        const d = Math.hypot(it.x - state.x, it.y - state.y, it.z - state.z);
        o.onSfx?.({ kind: 'prise', size: o.bird.wingspan, strength: Math.min(1, ((it.impact ?? 0) / BREAK_SPEED) * (30 / Math.max(30, d))), casse: it.broken });
      }
      if (o.onPrise) {
        const h = prises.hint(state);
        const key = `${h.near}|${h.held}|${h.count}`;
        if (key !== priseKey) {
          priseKey = key;
          o.onPrise(h);
        }
      }
      // Crier : les animaux farouches s'enfuient, les chiens accourent au sifflet.
      criWait -= dt;
      if (c.call && !callHeld && cri && criWait <= 0 && !(state.mode === 'swim')) {
        criWait = criLength(cri) + 0.15;
        o.onSfx?.({ kind: 'cri', size: o.bird.wingspan, strength: 1, cri });
        fauna?.call(state, cri.range, human);
      }
      callHeld = !!c.call;
      placeCamera(dt);
      if (shake > 0) {
        // Tremblement de la caméra à la réception du grand saut.
        shake = Math.max(0, shake - dt * 0.35);
        camera.position.x += (Math.random() - 0.5) * shake;
        camera.position.y += (Math.random() - 0.5) * shake;
      }
      jumpFx?.update(dt, camera);
      world.update?.(dt, camera, state);
      // Heure et météo : la carte de nuit garde ses lumières (seule la météo y joue).
      windTime.value += dt;
      waterTime.value += dt;
      const partage = o.famille?.ciel();
      if (partage && !night && clock.force === null) {
        // Même heure et même temps pour toute la famille.
        if (clock.cycle) clock.time = partage.time;
        if (clock.weather && partage.from in WEATHER && partage.to in WEATHER) {
          clock.from = partage.from as Weather;
          clock.to = partage.to as Weather;
          clock.k = partage.k;
        }
      }
      sky = clock.update(partage ? 0 : dt);
      caustics.uCausticTime.value += dt;
      caustics.uCausticStrength.value = (night ? 0.1 : 0.45 * Math.max(0, sky.daylight)) * (1 - 0.6 * sky.overcast);
      const shown: SkyState = night ? { ...sky, daylight: 1, warmth: 0, fixedSun: true } : { ...sky, fixedSun: !clock.cycle };
      skyFx.update(shown, camera, dt);
      shadows?.follow(state.x, state.y, state.z);
      fx?.setSky(night ? sky : shown);
      // Les thermiques naissent du soleil : faibles à l'aube, nuls la nuit, cassés par la pluie.
      thermalScale = night ? 0 : Math.max(0, (sky.daylight - 0.2) / 0.8) * (1 - 0.8 * sky.rain) * (1 - 0.4 * sky.overcast);
      thermalViz.update(dt, thermalScale);
      if (vision) {
        visionLevel = nightVisionLevel(sky.daylight);
        vision.uniforms.uLevel.value = visionLevel;
        vision.enabled = visionLevel > 0.01;
        visionLights?.update(camera, visionLevel);
      }
      wild?.update(dt, camera, sky);
      fauna?.update(dt, camera, sky, state);
      // Plongeon / sortie de l'eau : « plouf ».
      if ((prev.mode === 'swim') !== (state.mode === 'swim') && o.bird.swimmer === 'plongeur') o.onSfx?.({ kind: 'plouf', size: o.bird.wingspan, strength: Math.min(1, 0.4 + state.speed / 8) });
      // Bond du poisson : « plouf » en sortant et en retombant.
      if (o.bird.swimmer === 'poisson' && (prev.y < 0) !== (state.y < 0)) o.onSfx?.({ kind: 'plouf', size: 0.12, strength: Math.min(1, 0.3 + Math.abs(state.vy ?? 0) / 4) });
      // Crabes : un pincement renvoie à l'entrée du dernier récif visité (ou au départ si on n'en a visité aucun).
      if (sea) {
        reefTick -= dt;
        if (reefTick <= 0 && state.mode === 'swim') {
          reefTick = 0.5;
          const r = sea.reefs.find((q) => Math.hypot(q.x - state.x, q.z - state.z) < 24);
          if (r && r !== checkpointReef) {
            const e = reefEntrance({ level: 0, seabed: world.seabed!, wet: world.wet!, radius: world.radius }, r, startState, sea.field);
            if (e) {
              checkpointReef = r;
              checkpoint = { ...startState, ...e, pitch: 0, roll: 0, speed: params.cruise * 0.3, vy: 0, mode: 'swim', grounded: false };
            }
          }
        }
        const { pinched } = sea.update(dt, state, underwaterCam);
        if (pinched) {
          state = { ...(checkpoint ?? startState) };
          placeCamera(0, true);
          o.onNotice?.(checkpoint ? '🦀 Pincé par un crabe ! Retour à l’entrée du récif.' : '🦀 Pincé par un crabe ! Retour au point de départ.');
        }
      }
      // Sous l'eau : brouillard bleu-vert qui s'assombrit avec la profondeur, ciel caché, son étouffé.
      const under = camera.position.y < 0 && !!world.wet?.(camera.position.x, camera.position.z);
      if (under !== underwaterCam) {
        underwaterCam = under;
        o.onUnderwater?.(under);
        fx?.setUnderwater(under);
        if (under) savedBackground = scene.background;
        else scene.background = savedBackground;
      }
      if (under) {
        const depth = Math.min(1, -camera.position.y / 18);
        const col = UW.tmp.copy(UW.color).lerp(UW.deep, depth).multiplyScalar(0.35 + 0.65 * Math.max(0.15, sky.daylight));
        if (scene.fog instanceof THREE.Fog) {
          scene.fog.color.copy(col);
          scene.fog.near = 0.3;
          scene.fog.far = 14 + 16 * (1 - depth);
        } else if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.copy(col);
          scene.fog.density = 0.07 + depth * 0.05;
        }
        scene.background = col;
      }
      rays?.update(dt, camera, under, night ? 0.15 : Math.max(0, sky.daylight) * (1 - 0.5 * sky.overcast));
      if (mission && !missionDone) {
        const st = mission.update({ state, prev, dt, flapping: c.flap || (!!c.hover && !o.bird.canHover), camera });
        if (st.phase === 'reussie') {
          missionDone = true;
          world.fx?.('reussite', state);
        } else {
          // Une étape de plus (« Nids : 3/5 ») : petites étincelles (pas pour les compteurs de secondes).
          const m = /(\d+)\s*\/\s*\d+(?!\s*s\b)/.exec(st.progress);
          const n = m ? +m[1] : -1;
          if (n > missionStep && missionStep >= 0) world.fx?.('etape', state);
          missionStep = n;
        }
        // Indice : direction de la cible par rapport à la caméra (flèche à l'écran).
        if (st.target) {
          camera.getWorldDirection(arrowV);
          const fl = Math.hypot(arrowV.x, arrowV.z) || 1;
          const dx = st.target[0] - camera.position.x;
          const dz = st.target[2] - camera.position.z;
          const dl = Math.hypot(dx, dz) || 1;
          const fx = arrowV.x / fl, fz = arrowV.z / fl;
          st.arrow = { angle: Math.atan2(fx * (dz / dl) - fz * (dx / dl), fx * (dx / dl) + fz * (dz / dl)), dist: Math.hypot(st.target[0] - state.x, st.target[1] - state.y, st.target[2] - state.z) };
        }
        // On ne prévient l'écran que si quelque chose de visible a changé (texte, message, dixième de seconde).
        const key = `${st.progress}|${st.message ?? ''}|${st.phase}|${Math.floor(st.time * 10)}|${st.arrow ? Math.round(st.arrow.angle * 16) + ':' + Math.round(st.arrow.dist) : ''}`;
        if (key !== missionKey) {
          missionKey = key;
          o.onMission?.(st);
        }
      }
      skyTick -= dt;
      if (skyTick <= 0) {
        skyTick = 1;
        o.onSky?.(sky);
      }
      fx?.update(dt, state);
      // Sous l'eau, l'écran affiche la profondeur (négative) plutôt que la hauteur au-dessus du fond.
      if (o.famille)
        o.famille.moi({ ...state, flapPhase: phase.suivre(state.flapPhase, state.mode === 'walk') }, c.flap || (!!c.hover && !o.bird.canHover), { time: clock.time, from: clock.from, to: clock.to, k: clock.k });
      o.onFrame?.(state, state.mode === 'swim' ? state.y : state.y - groundAt(state.x, state.z));
    }
    // Les autres bougent aussi pendant notre pause.
    if (compagnons) {
      camera.updateMatrixWorld();
      compagnons.update(dt, o.famille!.autres(), state, camera, renderer);
    }
    if (visionChain && visionLevel > 0.01) visionChain.render(dt);
    else if (fx) fx.render(dt);
    else renderer.render(scene, camera);
    // Mesure des images par seconde.
    frames++;
    fpsTime += dt;
    if (fpsTime >= 2) {
      o.onFps?.(frames / fpsTime);
      frames = 0;
      fpsTime = 0;
    }
  };
  let frames = 0;
  let fpsTime = 0;
  raf = requestAnimationFrame(frame);
  if (import.meta.env.DEV) {
    // Aide au débogage (dev uniquement) : lire l'état, ou téléporter l'oiseau.
    const w = window as unknown as { __envol?: (patch?: Partial<FlightState>) => FlightState };
    (window as unknown as { __envolCam?: unknown }).__envolCam = () => ({ cam: camera.position.toArray(), fov: camera.fov, back: cam.back });
    (window as unknown as { __envolScene?: unknown }).__envolScene = scene;
    (window as unknown as { __envolSky?: unknown }).__envolSky = clock;
    (window as unknown as { __envolInfo?: unknown }).__envolInfo = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, progs: renderer.info.programs?.length, pr: renderer.getPixelRatio() });
    (window as unknown as { __envolSea?: unknown }).__envolSea = sea;
    (window as unknown as { __envolLiving?: unknown }).__envolLiving = { get wild() { return wild; }, get fauna() { return fauna; }, thermals, groundAt, spiderSurface, webcast };
    (window as unknown as { __envolPrises?: unknown }).__envolPrises = prises;
    (window as unknown as { __envolBird?: unknown }).__envolBird = bird.root;
    (window as unknown as { __envolRenderer?: unknown }).__envolRenderer = renderer;
    (window as unknown as { __envolOrbit?: unknown }).__envolOrbit = orbit; // vue libre (captures : idle très négatif = pas de retour)
    // Ce qu'il y a sous un point de l'écran (0..1) : objet, matériau, point touché, couleur du sommet.
    (window as unknown as { __envolPick?: unknown }).__envolPick = (sx: number, sy: number) => {
      const rc = new THREE.Raycaster();
      rc.setFromCamera(new THREE.Vector2(sx * 2 - 1, 1 - sy * 2), camera);
      return rc.intersectObjects(scene.children, true).slice(0, 4).map((h) => {
        const m = h.object as THREE.Mesh;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshLambertMaterial | undefined;
        const col = m.geometry?.attributes?.color, am = m.geometry?.attributes?.aMat;
        const vi = h.face?.a ?? -1;
        return {
          name: m.name, type: m.type, mat: mat?.name, color: mat?.color?.getHexString(),
          vcol: col && vi >= 0 ? [col.getX(vi), col.getY(vi), col.getZ(vi)].map((v) => +v.toFixed(3)) : null,
          aMat: am && vi >= 0 ? am.getX(vi) : null,
          point: h.point.toArray().map((v) => +v.toFixed(2)), dist: +h.distance.toFixed(2),
          parent: m.parent?.name, id: m.id,
        };
      });
    };
    w.__envol = (patch) => {
      if (patch) {
        state = { ...state, ...patch };
        placeCamera(0, true);
      }
      return state;
    };
  }

  // Met le jeu en pause quand l'onglet est caché (économise la batterie du téléphone).
  const onVis = () => {
    if (document.hidden) paused = true;
    last = performance.now();
  };
  document.addEventListener('visibilitychange', onVis);

  return {
    pause: () => (paused = true),
    resume: () => {
      paused = false;
      last = performance.now();
    },
    get paused() {
      return paused;
    },
    setCamera(c) {
      applyCamera(c);
      placeCamera(0, true);
    },
    setSpeed(v) {
      params.cruise = o.bird.speed * v.cruise;
      params.maxFactor = v.max;
      params.airmode = !!v.airmode;
    },
    setViewShift(px) {
      viewShift = Math.round(px);
      resize();
    },
    respawn() {
      state = { ...startState };
      orbit.yaw = orbit.pitch = 0;
      placeCamera(0, true);
    },
    setResolution(r) {
      if (r === resolution) return;
      resolution = r;
      applyRatio();
    },
    setMonde(m) {
      clock.cycle = m.cycle;
      clock.weather = m.meteo;
    },
    startMission(id) {
      mission?.dispose();
      mission = null;
      missionDone = false;
      missionStep = -1;
      const def = MISSIONS.find((m) => m.id === id);
      if (!def) return;
      wild ??= makeWild();
      fauna ??= makeFauna();
      shadows?.flag(scene);
      fx?.adopt(scene);
      world.adopt?.(scene);
      const w = wild;
      const f = fauna;
      mission = def.create(
        {
          decorId: o.decor.id,
          birdId: o.bird.id,
          wingspan: o.bird.wingspan,
          walker: !!o.bird.walker,
          scene,
          groundAt,
          ceiling: world.ceiling,
          placements: world.placements,
          spawn: world.spawn,
          herds: world.herds,
          animals: (sp) => f.find(sp),
          wild: () => w.list,
          fish: () => f.fish(),
          fishShadow: () => f.fishShadow(),
          prises,
          clear: clearAt,
          sea: sea ? { spots: sea.spots, addCrabs: sea.addCrabs } : undefined,
        },
        {
          teleport: (p) => {
            const g = groundAt(p.x, p.z);
            const walker = !!o.bird.walker;
            state = {
              ...state,
              x: p.x,
              z: p.z,
              y: g + params.radius + (walker ? 0 : Math.max(p.above, 1)),
              yaw: p.yaw,
              pitch: p.pitch ?? 0,
              roll: 0,
              speed: walker ? 0 : params.cruise * (p.speed ?? 1),
              vy: 0,
              mode: walker ? 'walk' : 'fly',
              grounded: walker,
              ...(climber ? { sn: [0, 1, 0] as [number, number, number], sf: [-Math.sin(p.yaw), 0, -Math.cos(p.yaw)] as [number, number, number], anchor: null, sv: [0, 0, 0] as [number, number, number] } : {}),
            };
            placeCamera(0, true);
          },
          forceTime: (t) => (clock.force = t),
          boostFish: (on) => f.boostFish(on),
          drum: (pan, gain) => o.onSfx?.({ kind: 'tambour', size: 0.2, strength: gain, pan }),
        },
      );
      shadows?.flag(scene);
      fx?.adopt(scene);
      // Repères de la mission (nid, œufs, brindilles…) au style de la carte.
      world.adopt?.(scene);
    },
    stopMission() {
      mission?.dispose();
      mission = null;
      clock.force = null;
      o.onMission?.(null);
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      fx?.dispose();
      jumpFx?.dispose();
      mission?.dispose();
      compagnons?.dispose();
      living.forEach((d) => d.dispose());
      visionChain?.dispose();
      visionLights?.dispose();
      vision?.dispose();
      bird.dispose();
      world.dispose();
      renderer.dispose();
    },
  };
}
