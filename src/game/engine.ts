// Boucle de jeu : rendu Three.js + simulation de vol + caméra qui suit l'oiseau.
// Tout est à l'échelle réelle (mètres) : une mésange de 19 cm d'envergure voit le monde « en grand ».
import { assetUrl } from '../lib/assets';
import * as THREE from 'three';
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
  /** Bruitages de l'animal joué (battements d'ailes, pas) et bourdonnement du colibri (0..1, chaque image). */
  onSfx?: (e: Sfx) => void;
  onHum?: (level: number) => void;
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
  dispose(): void;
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  // Chat : caméra cadrée sur un animal bas et compact (comme un oiseau de ~20 cm), collisions à sa vraie taille.
  const base = o.bird.walker
    ? { ...cameraFor(o.bird.wingspan * 0.4), radius: cameraFor(o.bird.wingspan).radius, up: 0.2 }
    : cameraFor(o.bird.wingspan);
  const cam = { ...base };
  const applyCamera = (c: { fov: number; distance: number; height?: number } = { fov: 0, distance: 1 }) => {
    // Distance le long du dos de l'oiseau, hauteur réglée par un angle (degrés) au-dessus de son dos.
    const d = base.back * c.distance;
    const a = ((c.height ?? 12) * Math.PI) / 180;
    cam.back = d * Math.cos(a);
    cam.up = d * Math.sin(a) + base.up * 0.25; // un peu au-dessus de l'axe même à 0°, pour voir par-dessus l'oiseau
    cam.fov = Math.min(110, Math.max(30, base.fov + c.fov));
  };
  applyCamera(o.camera);
  const camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, 2000);
  // Oiseau : modèle détaillé (Blender) s'il existe, sinon oiseau construit en code.
  let bird: BirdModel;
  if (o.bird.walker) {
    // Animal terrestre (chat) : modèle Blender + fourrure en coques, pas d'oiseau de secours.
    const { loadGltfChat } = await import('./gltfChat');
    bird = await loadGltfChat(o.bird, assetUrl(`oiseaux/${o.bird.model}-${o.detail ?? 'pc'}.glb`), {
      radius: cam.radius,
      detail: o.detail ?? 'pc',
    });
  } else bird = buildBird(o.bird);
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
  const wild = monde.faune
    ? buildWildBirds(scene, o.decor.id, groundAt, thermals, track, {
        mobile,
        center: { x: world.centerX, z: world.centerZ },
        radius: world.radius,
        ceiling: world.ceiling,
      })
    : null;
  const fauna = monde.faune
    ? buildFauna(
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
      )
    : null;
  let skyTick = 0;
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
  if (o.bird.walker) {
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
    const p = state.mode === 'fly' ? state.pitch : 0;
    const cp = Math.cos(p), sp = Math.sin(p), sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
    const fx = -sy * cp, fy = sp, fz = -cy * cp; // avant de l'oiseau
    const ux = sy * sp, uy = cp, uz = cy * sp; // dos de l'oiseau
    target.set(state.x - fx * cam.back + ux * cam.up, state.y - fy * cam.back + uy * cam.up, state.z - fz * cam.back + uz * cam.up);
    // Pas de caméra à travers les murs : on la rapproche de l'oiseau jusqu'au premier obstacle.
    if (colliders) {
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        probe.x = state.x + (target.x - state.x) * k;
        probe.y = state.y + (target.y - state.y) * k;
        probe.z = state.z + (target.z - state.z) * k;
        if (colliders.blocked(probe, cam.near * 2 + 0.01)) {
          const kk = Math.max(0, (i - 1) / steps);
          target.set(state.x + (target.x - state.x) * kk, state.y + (target.y - state.y) * kk, state.z + (target.z - state.z) * kk);
          snap = true;
          break;
        }
      }
    }
    const minY = groundAt(target.x, target.z) + cam.near * 3;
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
    camera.fov = cam.fov + Math.min(14, Math.max(0, ((state.speed - params.cruise) / params.cruise) * 12));
    camera.updateProjectionMatrix();
  };
  placeCamera(0, true);

  const resize = () => {
    const w = o.canvas.clientWidth || window.innerWidth;
    const h = o.canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    fx?.resize(w, h);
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
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) {
      const c = o.readControls();
      const prev = state;
      state = step(state, c, dt, params, groundAt);
      if (o.onSfx || o.onHum) {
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
      bird.root.rotation.set(state.pitch, state.yaw, state.roll);
      bird.animate(state, c.flap || (!!c.hover && !o.bird.canHover)); // en freinant, l'oiseau bat des ailes
      placeCamera(dt);
      world.update?.(dt, camera);
      // Heure et météo : la carte de nuit garde ses lumières (seule la météo y joue).
      sky = clock.update(dt);
      const shown: SkyState = night ? { ...sky, daylight: 1, warmth: 0, fixedSun: true } : { ...sky, fixedSun: !clock.cycle };
      skyFx.update(shown, camera, dt);
      fx?.setSky(night ? sky : shown);
      // Les thermiques naissent du soleil : faibles à l'aube, nuls la nuit, cassés par la pluie.
      thermalScale = night ? 0 : Math.max(0, (sky.daylight - 0.2) / 0.8) * (1 - 0.8 * sky.rain) * (1 - 0.4 * sky.overcast);
      thermalViz.update(dt, thermalScale);
      wild?.update(dt, camera, sky);
      fauna?.update(dt, camera, sky, state);
      skyTick -= dt;
      if (skyTick <= 0) {
        skyTick = 1;
        o.onSky?.(sky);
      }
      fx?.update(dt, state);
      o.onFrame?.(state, state.y - groundAt(state.x, state.z));
    }
    if (fx) fx.render(dt);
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
    (window as unknown as { __envolLiving?: unknown }).__envolLiving = { wild, fauna, thermals, groundAt };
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
    setMonde(m) {
      clock.cycle = m.cycle;
      clock.weather = m.meteo;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      fx?.dispose();
      living.forEach((d) => d.dispose());
      bird.dispose();
      world.dispose();
      renderer.dispose();
    },
  };
}
