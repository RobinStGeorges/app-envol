// Boucle de jeu : rendu Three.js + simulation de vol + caméra qui suit l'oiseau.
// Tout est à l'échelle réelle (mètres) : une mésange de 19 cm d'envergure voit le monde « en grand ».
import { assetUrl } from '../lib/assets';
import * as THREE from 'three';
import { windTime } from './vent';
import { waterTime } from './eau';
import { addCaustics, caustics } from './caustiques';
import { buildRays } from './rayons';
import type { BirdSpec, DecorSpec } from '../lib/catalog';
import type { Controls } from '../lib/controls';
import { buildBird, type BirdModel } from './bird';
import { initialState, step, WALK, type FlightState } from './flight';
import { buildWorld, type WorldInfo } from './world';
import { buildThermalVisuals, liftAt, thermalsFor } from './thermiques';
import { buildSky, SkyClock, type SkyState } from './ciel';
import { buildWildBirds } from './oiseauxSauvages';
import { buildFauna } from './faune';
import { sfxStep } from './bruitages';
import { MISSIONS, type MissionStatus, type MissionTracker } from './missions';
import { buildSpider, type SpiderModel, type V3 } from './araignee';
import { buildFish } from './poisson';
import { buildSeabed, reefEntrance } from './fondsMarins';
import { buildVisionLights, createVisionPass, nightVisionLevel } from './visionNocturne';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Sfx } from './ambiance';

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  bird: BirdSpec;
  decor: DecorSpec;
  /** Appelée à chaque image pour lire les contrôles (manette, tactile, clavier, inclinaison). */
  readControls: () => Controls;
  /** Graphismes réalistes (PC) : ciel, ombres, PBR, vrais arbres, herbe, post-traitement. */
  realistic?: boolean;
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
  /** Message bref pour l'écran (« Pincé par un crabe ! »…). */
  onNotice?: (text: string) => void;
  /** La caméra passe sous l'eau ou en ressort. */
  onUnderwater?: (on: boolean) => void;
  /** Avancement de la mission en cours (null quand elle est arrêtée). */
  onMission?: (s: MissionStatus | null) => void;
  /** Reçoit l'heure et la météo environ une fois par seconde (sons). */
  onSky?: (s: SkyState) => void;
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

export async function startEngine(o: EngineOptions): Promise<Engine> {
  const scene = new THREE.Scene();
  const realistic = !!o.realistic;
  const props = { props: !realistic, mobile: o.detail === 'mobile' };
  let world: WorldInfo;
  if (o.decor.model === 'maison') {
    // Chargé à la demande : le modèle de la maison (~700 Ko) n'est téléchargé que pour cette carte.
    const { buildMaison } = await import('./maison');
    world = await buildMaison(scene, o.decor, import.meta.env.BASE_URL, props);
  } else {
    world = buildWorld(scene, o.decor, props);
  }

  const renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: 'high-performance' });
  let resolution: Resolution = o.resolution ?? 'haute';
  renderer.setPixelRatio(pixelRatioFor(resolution, window.devicePixelRatio));

  // Chat : caméra cadrée sur un animal bas et compact (comme un oiseau de ~20 cm), collisions à sa vraie taille.
  const climber = !!o.bird.climber;
  const base = climber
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
  let bird: BirdModel;
  let spider: SpiderModel | null = null;
  if (climber) {
    const sm = buildSpider(o.bird.wingspan);
    spider = sm;
    bird = { root: sm.root, animate: () => {}, dispose: () => sm.dispose() };
    scene.add(sm.web);
  } else if (o.bird.walker) {
    // Animal terrestre (chat) : modèle Blender + fourrure en coques, pas d'oiseau de secours.
    const { loadGltfChat } = await import('./gltfChat');
    bird = await loadGltfChat(o.bird, assetUrl(`oiseaux/${o.bird.model}-${o.detail ?? 'pc'}.glb`), {
      radius: cam.radius,
      detail: o.detail ?? 'pc',
    });
  } else if (o.bird.swimmer === 'poisson') bird = buildFish(o.bird.length ?? 0.16);
  else bird = buildBird(o.bird);
  if (o.bird.model && !o.bird.walker) {
    try {
      const { loadGltfBird } = await import('./gltfBird');
      const url = assetUrl(`oiseaux/${o.bird.model}-${o.detail ?? 'pc'}.glb`);
      const detailed = await loadGltfBird(o.bird, url);
      bird.dispose();
      bird = detailed;
    } catch (e) {
      console.warn('Modèle détaillé indisponible, oiseau simplifié utilisé', e);
    }
  }
  bird.root.rotation.order = 'YXZ';
  scene.add(bird.root);

  // Mode réaliste : module chargé à la demande (il embarque ez-tree et ses textures, ~4 Mo).
  let fx: import('./realiste').RealisticFx | null = null;
  if (realistic) {
    const { setupRealistic } = await import('./realiste');
    fx = await setupRealistic({
      renderer,
      scene,
      camera,
      decor: o.decor,
      world,
      bird: bird.root,
      wingspan: o.bird.wingspan,
      base: import.meta.env.BASE_URL,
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
  const skyFx = buildSky(scene, track, { mobile, lights: !realistic });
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
  const arrowV = new THREE.Vector3();
  // Chouette : vision nocturne (passe d'image centrée sur le regard). En mode réaliste elle s'ajoute à la
  // chaîne existante ; en style standard, petite chaîne dédiée, utilisée seulement quand il fait nuit.
  const vision = o.bird.nightVision ? createVisionPass() : null;
  let visionChain: EffectComposer | null = null;
  if (vision && fx) fx.addPass(vision);
  else if (vision) {
    visionChain = new EffectComposer(renderer);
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

  const params = {
    cruise: o.bird.speed * (o.speed?.cruise ?? 1),
    maxFactor: o.speed?.max ?? 2.2,
    airmode: !!o.speed?.airmode,
    agility: o.bird.agility,
    worldRadius: world.radius,
    centerX: world.centerX,
    centerZ: world.centerZ,
    ceiling: world.ceiling,
    radius: cam.radius,
    collide: colliders ? colliders.resolve : undefined,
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
  const sp = world.spawn;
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
    target.set(state.x - fx * cam.back + ux * cam.up, state.y - fy * cam.back + uy * cam.up, state.z - fz * cam.back + uz * cam.up);
    // Araignée : si un mur est derrière elle (elle vient de passer une arête), la caméra passe au-dessus d'elle,
    // le long de sa normale, plutôt que de se coller contre elle.
    if (climber && colliders && colliders.blocked(target, cam.near * 1.1)) {
      const d = Math.hypot(cam.back, cam.up);
      target.set(state.x - fx * d * 0.35 + ux * d * 0.95, state.y - fy * d * 0.35 + uy * d * 0.95, state.z - fz * d * 0.35 + uz * d * 0.95);
    }
    // Pas de caméra à travers les murs : on la rapproche de l'oiseau jusqu'au premier obstacle.
    const camBlocked = (q: { x: number; y: number; z: number }, r: number) => !!colliders?.blocked(q, r) || (state.mode === 'swim' && !!sea?.field.hit(q.x, q.y, q.z, r));
    if (colliders || (sea && state.mode === 'swim')) {
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        probe.x = state.x + (target.x - state.x) * k;
        probe.y = state.y + (target.y - state.y) * k;
        probe.z = state.z + (target.z - state.z) * k;
        if (camBlocked(probe, climber ? cam.near * 1.1 : cam.near * 2 + 0.01)) {
          const kk = Math.max(0, (i - 1) / steps);
          target.set(state.x + (target.x - state.x) * kk, state.y + (target.y - state.y) * kk, state.z + (target.z - state.z) * kk);
          snap = true;
          break;
        }
      }
    }
    // Sous l'eau, la caméra peut descendre jusqu'au fond.
    const minY = (state.mode === 'swim' && world.seabed ? world.seabed(target.x, target.z) : groundAt(target.x, target.z)) + cam.near * 3;
    if (target.y < minY) target.y = minY;
    look.set(state.x + fx * base.back + ux * cam.up * 0.4, state.y + fy * base.back + uy * cam.up * 0.4, state.z + fz * base.back + uz * cam.up * 0.4);
    upTarget.set(ux, uy, uz);
    // On lisse le décalage caméra → oiseau (pas la position absolue) : sinon le retard grandit avec la vitesse,
    // invisible pour un gypaète mais énorme pour une mésange de 19 cm.
    const t = snap ? 1 : 1 - Math.exp(-dt * 6);
    camPos.lerp(target.sub(birdPos.set(state.x, state.y, state.z)), t);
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
  const ro = new ResizeObserver(resize);
  ro.observe(o.canvas);
  resize();

  let paused = false;
  let raf = 0;
  let last = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // Basse et moyenne : 60 images/s au plus (écrans à 90-120 Hz des téléphones : moitié moins de calcul, batterie).
    if (resolution !== 'haute' && now - last < 1000 / 60 - 2) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) {
      const c = o.readControls();
      if (climber) {
        // Le fil part vers l'endroit que regarde la caméra, un peu au-dessus (on vise devant et en haut).
        camera.getWorldDirection(aimV).addScaledVector(camera.up, 0.45).normalize();
        c.aim = [aimV.x, aimV.y, aimV.z];
      }
      const hadWeb = !!state.anchor;
      const prev = state;
      state = step(state, c, dt, params, groundAt);
      if ((o.onSfx || o.onHum) && !climber) {
        const sfx = sfxStep(prev, state, {
          walker: !!o.bird.walker,
          size: o.bird.wingspan,
          flapping: c.flap || (!!c.hover && !o.bird.canHover),
          hum: (o.bird.flapRate ?? 1) >= 3,
          // Posé plus haut que le terrain : sur un meuble, un plancher, une marche (sol dur).
          hard: state.y - params.radius - groundAt(state.x, state.z) > 0.03,
          runSpeed: params.cruise * WALK.run * ((params.maxFactor ?? 2.2) / 2.2),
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
      placeCamera(dt);
      world.update?.(dt, camera);
      // Heure et météo : la carte de nuit garde ses lumières (seule la météo y joue).
      windTime.value += dt;
      waterTime.value += dt;
      sky = clock.update(dt);
      caustics.uCausticTime.value += dt;
      caustics.uCausticStrength.value = (night ? 0.1 : 0.45 * Math.max(0, sky.daylight)) * (1 - 0.6 * sky.overcast);
      const shown: SkyState = night ? { ...sky, daylight: 1, warmth: 0, fixedSun: true } : { ...sky, fixedSun: !clock.cycle };
      skyFx.update(shown, camera, dt);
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
        if (st.phase === 'reussie') missionDone = true;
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
      o.onFrame?.(state, state.mode === 'swim' ? state.y : state.y - groundAt(state.x, state.z));
    }
    if (fx) fx.render(dt);
    else if (visionChain && visionLevel > 0.01) visionChain.render(dt);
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
    (window as unknown as { __envolBird?: unknown }).__envolBird = bird.root;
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
      placeCamera(0, true);
    },
    setResolution(r) {
      if (r === resolution) return;
      resolution = r;
      const pr = pixelRatioFor(r, window.devicePixelRatio);
      renderer.setPixelRatio(pr);
      fx?.setPixelRatio(pr);
      visionChain?.setPixelRatio(pr);
      resize();
    },
    setMonde(m) {
      clock.cycle = m.cycle;
      clock.weather = m.meteo;
    },
    startMission(id) {
      mission?.dispose();
      mission = null;
      missionDone = false;
      const def = MISSIONS.find((m) => m.id === id);
      if (!def) return;
      wild ??= makeWild();
      fauna ??= makeFauna();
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
      mission?.dispose();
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
