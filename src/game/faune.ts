// Autres animaux du décor, choisis selon la carte : mammifères au sol (chevreuils, renards, lapins,
// marmottes, sangliers, hérissons, chat du quartier), canards sur l'eau, poissons qui sautent, papillons
// le jour, lucioles la nuit. Modèles low-poly très légers ; ils s'écartent quand le joueur arrive trop près.
//   - `faunaFor` (pur, testé) : qui vit où ;
//   - `stepCritter` (pur, testé) : marche / pause / fuite d'un animal au sol ;
//   - `buildFauna` : modèles et animation.
import * as THREE from 'three';
import { mergeStatic, rigRefs } from './fusion';
import { makeCritter, type Rig } from './animaux';
import { blob, countershade, solid } from './formes';
import { mulberry32 } from './terrain';
import { PARC } from './parc';

export interface Critter {
  id: string;
  name: string;
  /** Longueur du corps et hauteur au garrot (m). */
  len: number;
  height: number;
  colors: { body: string; belly: string; head: string; legs: string; accent?: string };
  /** Allure : pas (quadrupède) ou bonds (lapin). */
  gait: 'pas' | 'bond';
  walk: number;
  run: number;
  /** Distance du joueur qui le fait fuir (m). */
  shy: number;
  /** Rayon de son territoire (m). */
  range: number;
  ears?: 'pointe' | 'long' | 'rond';
  tail?: 'touffe' | 'long' | 'court';
  snout?: number;
  /** Piquants (hérisson). */
  spiky?: boolean;
  /** Long cou (cervidés) : 0 = tête dans le prolongement du corps. */
  neck?: number;
  /** Part de la hauteur prise par les pattes. */
  legs?: number;
  /** Reptile : corps plat, pattes écartées sur les côtés, longue queue effilée. */
  reptile?: boolean;
  /** Joueur (chiens) : probabilité de partir en courant plutôt qu'au pas ; ils ne fuient pas. */
  playful?: number;
  /** Bois de cerf. */
  antlers?: boolean;
  /** Revient toujours à son repaire après une fuite (cerf caché). */
  homebody?: boolean;
}

const C = (c: Critter) => c;
export const CRITTERS = {
  chevreuil: C({ id: 'chevreuil', name: 'Chevreuil', len: 1.1, height: 0.72, colors: { body: '#8a5a32', belly: '#c49a6a', head: '#7a5030', legs: '#6a4428', accent: '#f2eee6' }, gait: 'pas', walk: 0.9, run: 7, shy: 14, range: 35, ears: 'pointe', tail: 'court', snout: 0.8, neck: 1, legs: 0.66 }),
  renard: C({ id: 'renard', name: 'Renard', len: 0.7, height: 0.38, colors: { body: '#c8642a', belly: '#f0e6d8', head: '#c8642a', legs: '#2a1e18', accent: '#ffffff' }, gait: 'pas', walk: 1.1, run: 6, shy: 9, range: 45, ears: 'pointe', tail: 'touffe', snout: 1.2 }),
  lapin: C({ id: 'lapin', name: 'Lapin', len: 0.38, height: 0.2, colors: { body: '#8c7660', belly: '#d8ccbc', head: '#8c7660', legs: '#7a6450', accent: '#ffffff' }, gait: 'bond', walk: 0.6, run: 4.5, shy: 5, range: 14, ears: 'long', tail: 'court', snout: 0.5 }),
  marmotte: C({ id: 'marmotte', name: 'Marmotte', len: 0.5, height: 0.2, colors: { body: '#8a6a44', belly: '#b89a70', head: '#6a5236', legs: '#4a3a28' }, gait: 'pas', walk: 0.5, run: 3, shy: 10, range: 12, ears: 'rond', tail: 'long', snout: 0.5 }),
  sanglier: C({ id: 'sanglier', name: 'Sanglier', len: 1.3, height: 0.7, colors: { body: '#3a2e26', belly: '#2e2620', head: '#352a22', legs: '#221a16' }, gait: 'pas', walk: 0.7, run: 5, shy: 10, range: 30, ears: 'pointe', tail: 'court', snout: 1.4, legs: 0.38 }),
  herisson: C({ id: 'herisson', name: 'Hérisson', len: 0.24, height: 0.1, colors: { body: '#5a4a3a', belly: '#9a8270', head: '#a08a76', legs: '#3a2e26' }, gait: 'pas', walk: 0.25, run: 0.4, shy: 0, range: 8, ears: 'rond', snout: 0.8, spiky: true }),
  lezard: C({ id: 'lezard', name: 'Lézard', len: 0.28, height: 0.06, colors: { body: '#8a6a3c', belly: '#d8c08a', head: '#7a5c32', legs: '#6a4e2c' }, gait: 'pas', walk: 0.35, run: 3.2, shy: 4, range: 10, tail: 'long', snout: 0.7, legs: 0.5, reptile: true }),
  labrador: C({ id: 'labrador', name: 'Labrador', len: 0.85, height: 0.56, colors: { body: '#d9a65a', belly: '#e8c48a', head: '#d9a65a', legs: '#c9944a' }, gait: 'pas', walk: 1.3, run: 6.5, shy: 0, range: 45, ears: 'rond', tail: 'long', snout: 1.1, playful: 0.7 }),
  border: C({ id: 'border', name: 'Border collie', len: 0.75, height: 0.5, colors: { body: '#1c1c1c', belly: '#f2f2f2', head: '#1c1c1c', legs: '#f2f2f2', accent: '#f2f2f2' }, gait: 'pas', walk: 1.5, run: 7.5, shy: 0, range: 60, ears: 'pointe', tail: 'touffe', snout: 1.1, playful: 0.85 }),
  beagle: C({ id: 'beagle', name: 'Beagle', len: 0.55, height: 0.36, colors: { body: '#a8682e', belly: '#f2ece0', head: '#a8682e', legs: '#f2ece0', accent: '#f2ece0' }, gait: 'pas', walk: 1.1, run: 5, shy: 0, range: 35, ears: 'rond', tail: 'long', snout: 1, playful: 0.55 }),
  ecureuil: C({ id: 'ecureuil', name: 'Écureuil roux', len: 0.22, height: 0.12, colors: { body: '#b5562a', belly: '#f0e2cc', head: '#b5562a', legs: '#9a4622' }, gait: 'bond', walk: 0.8, run: 4, shy: 5, range: 15, ears: 'pointe', tail: 'touffe', snout: 0.5 }),
  cerf: C({ id: 'cerf', name: 'Cerf', len: 1.7, height: 1.15, colors: { body: '#7a4e2c', belly: '#b08a62', head: '#6e4628', legs: '#5a3a22', accent: '#e8dcc8' }, gait: 'pas', walk: 0.6, run: 9, shy: 13, range: 5, ears: 'pointe', tail: 'court', snout: 0.9, neck: 1, legs: 0.62, antlers: true, homebody: true }),
  chat: C({ id: 'chat', name: 'Chat du quartier', len: 0.46, height: 0.25, colors: { body: '#2a2a2a', belly: '#f2f2f2', head: '#2a2a2a', legs: '#f2f2f2' }, gait: 'pas', walk: 0.6, run: 4, shy: 3, range: 18, ears: 'pointe', tail: 'long', snout: 0.4 }),
};

export interface FaunaPlan {
  ground: { sp: Critter; n: number; when?: 'jour' | 'nuit' }[];
  /** Animaux à un endroit précis (le cerf caché dans son bosquet). */
  hidden?: { sp: Critter; x: number; z: number }[];
  ducks: number;
  fish: boolean;
  butterflies: number;
  fireflies: number;
}

/** Qui vit sur chaque carte (fonction pure, testée). */
export function faunaFor(decorId: string): FaunaPlan {
  const K = CRITTERS;
  switch (decorId) {
    case 'montagne':
      return { ground: [{ sp: K.marmotte, n: 6 }, { sp: K.renard, n: 1 }, { sp: K.chevreuil, n: 2 }], ducks: 0, fish: false, butterflies: 8, fireflies: 0 };
    case 'foret':
      return { ground: [{ sp: K.chevreuil, n: 5 }, { sp: K.sanglier, n: 5 }, { sp: K.renard, n: 2 }, { sp: K.lapin, n: 4 }, { sp: K.herisson, n: 2, when: 'nuit' }], ducks: 0, fish: false, butterflies: 10, fireflies: 40 };
    case 'mer':
      return { ground: [{ sp: K.lapin, n: 3 }, { sp: K.renard, n: 1 }], ducks: 6, fish: true, butterflies: 4, fireflies: 0 };
    case 'maison':
      return { ground: [{ sp: K.chat, n: 2 }, { sp: K.herisson, n: 1, when: 'nuit' }, { sp: K.lapin, n: 2 }], ducks: 0, fish: false, butterflies: 12, fireflies: 15 };
    case 'canyon':
      // Lézards au soleil (de jour), lièvres du désert ; canards sur la mare de l'oasis, papillons autour.
      return { ground: [{ sp: K.lezard, n: 10, when: 'jour' }, { sp: K.lapin, n: 3 }, { sp: K.renard, n: 1, when: 'nuit' }], ducks: 4, fish: false, butterflies: 8, fireflies: 12 };
    case 'nuit':
      return { ground: [{ sp: K.renard, n: 2 }, { sp: K.chevreuil, n: 3 }, { sp: K.herisson, n: 8 }, { sp: K.lapin, n: 4 }], ducks: 0, fish: false, butterflies: 0, fireflies: 90 };
    case 'parc':
    default:
      // Des chiens qui jouent sur les pelouses, des écureuils, des canards sur le lac, et un cerf caché.
      return {
        ground: [
          { sp: K.labrador, n: 1, when: 'jour' },
          { sp: K.border, n: 1, when: 'jour' },
          { sp: K.beagle, n: 1, when: 'jour' },
          { sp: K.ecureuil, n: 5, when: 'jour' },
          { sp: K.lapin, n: 2 },
          { sp: K.herisson, n: 2, when: 'nuit' },
        ],
        hidden: [{ sp: K.cerf, x: PARC.thicket.x, z: PARC.thicket.z }],
        ducks: 9,
        fish: true,
        butterflies: 16,
        fireflies: 25,
      };
  }
}

// ---------------------------------------------------------------------------------------------
// Comportement d'un animal au sol (pur)

export type CritterMode = 'marche' | 'pause' | 'fuite';
export interface CritterState {
  x: number;
  z: number;
  yaw: number;
  mode: CritterMode;
  timer: number;
  tx: number;
  tz: number;
  hx: number;
  hz: number;
  speed: number;
  phase: number;
  /** En train de courir (chiens qui jouent). */
  fast?: boolean;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Un pas de simulation. `ok(x, z)` dit si l'animal peut aller là (pas dans l'eau, pas dans un mur). */
export function stepCritter(
  s: CritterState,
  sp: Critter,
  dt: number,
  rnd: () => number,
  ok: (x: number, z: number) => boolean,
  player?: { x: number; z: number },
): CritterState {
  let st = s;
  // Fuite : le joueur approche → l'animal file à l'opposé, puis se calme plus loin.
  if (player && sp.shy > 0) {
    const d = Math.hypot(s.x - player.x, s.z - player.z);
    if (d < sp.shy && s.mode !== 'fuite') {
      const a = Math.atan2(s.x - player.x, s.z - player.z) + (rnd() - 0.5) * 0.8;
      st = { ...s, mode: 'fuite', timer: 2 + rnd() * 2, tx: s.x + Math.sin(a) * sp.shy * 2, tz: s.z + Math.cos(a) * sp.shy * 2 };
    }
  }
  if (st.mode === 'pause') {
    const timer = st.timer - dt;
    if (timer > 0) return { ...st, timer, speed: Math.max(0, st.speed - dt * 3) };
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * sp.range;
      const tx = st.hx + Math.cos(a) * r;
      const tz = st.hz + Math.sin(a) * r;
      if (ok(tx, tz)) return { ...st, mode: 'marche', tx, tz, timer: 20, fast: rnd() < (sp.playful ?? 0) };
    }
    return { ...st, timer: 1 };
  }
  const dx = st.tx - st.x;
  const dz = st.tz - st.z;
  const dist = Math.hypot(dx, dz);
  const fleeing = st.mode === 'fuite';
  const timer = st.timer - dt;
  if (dist < Math.max(0.3, sp.len * 0.5) || timer <= 0) {
    if (fleeing) return { ...st, mode: 'pause', timer: 1 + rnd() * 2, hx: sp.homebody ? st.hx : st.x, hz: sp.homebody ? st.hz : st.z };
    // Les chiens qui jouent repartent presque aussitôt.
    return { ...st, mode: 'pause', timer: sp.playful ? 0.3 + rnd() * 2.5 : 1.5 + rnd() * 6 };
  }
  const want = Math.atan2(-dx, -dz);
  const diff = wrap(want - st.yaw);
  const turn = fleeing ? 6 : st.fast ? 4.5 : 2;
  const yaw = wrap(st.yaw + Math.max(-turn * dt, Math.min(turn * dt, diff)));
  const target = (fleeing || st.fast ? sp.run : sp.walk) * (Math.abs(diff) > 1.2 ? (st.fast ? 0.6 : 0.3) : 1);
  const speed = st.speed + (target - st.speed) * Math.min(1, dt * (fleeing ? 6 : 2));
  const nx = st.x - Math.sin(yaw) * speed * dt;
  const nz = st.z - Math.cos(yaw) * speed * dt;
  if (!ok(nx, nz)) return { ...st, yaw: wrap(yaw + Math.PI * 0.6), speed: 0, mode: 'pause', timer: 0.5 };
  const stride = Math.max(0.15, sp.len * (sp.gait === 'bond' ? 1.4 : 0.9));
  return { ...st, x: nx, z: nz, yaw, speed, timer, phase: (st.phase + ((speed * dt) / stride) * Math.PI * 2) % (Math.PI * 2) };
}

/** Réaction d'un animal au cri du joueur. Pur. */
export function hearCall(s: CritterState, sp: Critter, p: { x: number; z: number }, range: number, dogs: boolean): CritterState {
  const d = Math.hypot(s.x - p.x, s.z - p.z);
  if (sp.playful && dogs && d < range * 2.5) {
    // Le chien accourt et s'arrête à deux pas.
    const k = Math.max(0, d - 2) / Math.max(d, 0.01);
    return { ...s, mode: 'marche', fast: true, timer: 15, tx: s.x + (p.x - s.x) * k, tz: s.z + (p.z - s.z) * k };
  }
  if (sp.shy > 0 && d < range && s.mode !== 'fuite') {
    const a = Math.atan2(s.x - p.x, s.z - p.z);
    return { ...s, mode: 'fuite', timer: 3, tx: s.x + Math.sin(a) * sp.shy * 2, tz: s.z + Math.cos(a) * sp.shy * 2 };
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// Modèles

const ell = (r: number, sx: number, sy: number, sz: number, color: string, track: <T extends { dispose(): void }>(x: T) => T, mats: Map<string, THREE.Material>) => {
  let m = mats.get(color);
  if (!m) {
    m = track(new THREE.MeshLambertMaterial({ color, flatShading: true }));
    mats.set(color, m);
  }
  const g = track(new THREE.IcosahedronGeometry(r, 1));
  const mesh = new THREE.Mesh(g, m);
  mesh.scale.set(sx, sy, sz);
  return mesh;
};

// ---------------------------------------------------------------------------------------------

export interface Fauna {
  update(dt: number, camera: THREE.Camera, sky: { daylight: number }, player?: { x: number; y: number; z: number }): void;
  /** Positions des animaux d'une espèce (toujours dans le même ordre : un indice = un animal ; missions). */
  find(id: string): { x: number; y: number; z: number }[];
  /** Poisson en plein saut (ou null). */
  fish(): { x: number; y: number; z: number } | null;
  /** Mission de pêche : gros poisson annoncé par son ombre, 3 sauts lents dans la même direction. */
  boostFish(on: boolean): void;
  /** Ombre du poisson qui va sauter (mission de pêche), ou null. */
  fishShadow(): { x: number; z: number } | null;
  /** Cri du joueur : les farouches à moins de `range` m s'enfuient ; `dogs` : les chiens accourent (sifflet). */
  call(p: { x: number; z: number }, range: number, dogs: boolean): void;
  readonly animals: CritterState[];
}

export function buildFauna(
  scene: THREE.Scene,
  decorId: string,
  world: {
    groundAt: (x: number, z: number) => number;
    wet?: (x: number, z: number) => boolean;
    blocked?: (x: number, y: number, z: number, r: number) => boolean;
    centerX: number;
    centerZ: number;
    radius: number;
  },
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { mobile: boolean },
): Fauna {
  const plan = faunaFor(decorId);
  const rnd = mulberry32(0xfa0 + decorId.length);
  const mats = new Map<string, THREE.Material>();
  const k = opts.mobile ? 0.6 : 1;
  const g = world.groundAt;
  const R = Math.min(world.radius * 0.7, 220);
  const dry = (x: number, z: number) =>
    Math.hypot(x - world.centerX, z - world.centerZ) < R && !(world.wet?.(x, z) ?? false) && g(x, z) > -1 && !(world.blocked?.(x, g(x, z) + 0.3, z, 0.25) ?? false);
  const randomSpot = (test: (x: number, z: number) => boolean) => {
    for (let i = 0; i < 60; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * R;
      const x = world.centerX + Math.cos(a) * r;
      const z = world.centerZ + Math.sin(a) * r;
      if (test(x, z)) return { x, z };
    }
    return null;
  };

  // --- Mammifères au sol
  const animals: CritterState[] = [];
  const rigs: Rig[] = [];
  const when: ('jour' | 'nuit' | undefined)[] = [];
  for (const { sp, n, when: w } of plan.ground) {
    const count = Math.max(1, Math.round(n * k));
    // Les petits vivent en petits groupes, les autres seuls.
    let home = randomSpot(dry);
    for (let i = 0; i < count && home; i++) {
      if (sp.id !== 'lapin' && sp.id !== 'marmotte' && i > 0 && rnd() < 0.6) home = randomSpot(dry) ?? home;
      const x = home.x + (rnd() - 0.5) * 4;
      const z = home.z + (rnd() - 0.5) * 4;
      if (!dry(x, z)) continue;
      animals.push({ x, z, yaw: rnd() * 6.28, mode: 'pause', timer: rnd() * 4, tx: x, tz: z, hx: home.x, hz: home.z, speed: 0, phase: rnd() * 6 });
      const rig = makeCritter(sp, track, mats);
      mergeStatic(rig.root, track, rigRefs(rig)); // pièces fixes fusionnées : moins de dessins
      scene.add(rig.root);
      rigs.push(rig);
      when.push(w);
    }
  }

  // Animaux à une place précise (le cerf dans son bosquet) : toujours là, jour et nuit.
  for (const h of plan.hidden ?? []) {
    animals.push({ x: h.x, z: h.z, yaw: rnd() * 6.28, mode: 'pause', timer: 2, tx: h.x, tz: h.z, hx: h.x, hz: h.z, speed: 0, phase: 0 });
    const rig = makeCritter(h.sp, track, mats);
    mergeStatic(rig.root, track, rigRefs(rig));
    scene.add(rig.root);
    rigs.push(rig);
    when.push(undefined);
  }

  // --- Canards sur l'eau
  const ducks: { g: THREE.Group; x: number; z: number; yaw: number; t: number; dive: number }[] = [];
  if (plan.ducks && world.wet) {
    const spot = randomSpot((x, z) => !!world.wet?.(x, z) && g(x, z) <= 0.01);
    if (spot) {
      for (let i = 0; i < Math.round(plan.ducks * k); i++) {
        const d = new THREE.Group();
        const male = i % 2 === 0;
        // Colvert : mâle à tête verte, collier blanc, poitrine brune, flancs gris ; cane brune mouchetée.
        let vc = mats.get('vc');
        if (!vc) {
          vc = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
          mats.set('vc', vc);
        }
        const part = (geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
          const m = new THREE.Mesh(track(geo), vc);
          m.position.set(x, y, z);
          d.add(m);
          return m;
        };
        const chest = new THREE.Color(male ? '#6a3a26' : '#8a6a48'), flank = new THREE.Color(male ? '#b8b4ae' : '#9a7a56'), dark = new THREE.Color(male ? '#2a2422' : '#5a4430');
        part(
          blob(0.12, 0.08, 0.22, (q, out) => out.copy(flank).lerp(chest, Math.max(0, Math.min(1, (-q.z - 0.08) / 0.08))).lerp(dark, Math.max(0, Math.min(1, (q.z - 0.14) / 0.06))).multiplyScalar(q.up > 0.6 ? 0.85 : 1)),
          0,
          0.04,
          0,
        );
        part(blob(0.055, 0.06, 0.065, male ? (q, out) => out.set(q.y < -0.045 ? '#f2f2f2' : '#1f6a3a') : countershade('#7a5a3a', '#a08060')), 0, 0.17, -0.16);
        part(blob(0.03, 0.06, 0.035, male ? solid('#3a4a32') : solid('#8a6a48')), 0, 0.11, -0.15).rotation.x = 0.35;
        part(blob(0.028, 0.012, 0.055, solid(male ? '#e0c040' : '#c08a40')), 0, 0.165, -0.235);
        part(blob(0.05, 0.035, 0.06, solid(male ? '#1a1a1a' : '#6a4a30')), 0, 0.08, 0.2);
        mergeStatic(d, track);
        scene.add(d);
        ducks.push({ g: d, x: spot.x + (rnd() - 0.5) * 4, z: spot.z + (rnd() - 0.5) * 4, yaw: rnd() * 6.28, t: rnd() * 10, dive: 0 });
      }
    }
  }

  // --- Poisson qui saute de temps en temps
  let fish: { m: THREE.Mesh; x: number; z: number; yaw: number; t: number; wait: number } | null = null;
  if (plan.fish && world.wet) {
    const m = ell(1, 0.05, 0.08, 0.22, decorId === 'mer' ? '#b8ccd8' : '#c08040', track, mats);
    m.visible = false;
    scene.add(m);
    fish = { m, x: 0, z: 0, yaw: 0, t: 0, wait: 3 };
  }
  // Pêche : ombre sombre sous la surface, 5 s avant la série de sauts, puis entre deux sauts.
  const shadowMat = track(new THREE.MeshBasicMaterial({ color: '#06131c', transparent: true, opacity: 0, depthWrite: false }));
  const shadowGeo = track(new THREE.CircleGeometry(1, 20));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.scale.set(0.7, 1, 1.5); // exagérée pour qu'on la repère de loin
  shadow.renderOrder = 3;
  shadow.visible = false;
  // Rond clair qui s'élargit à la surface, au-dessus de l'ombre (on la voit même sur les récifs sombres).
  const rippleMat = track(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
  const rippleGeo = track(new THREE.RingGeometry(0.85, 1, 32));
  rippleGeo.rotateX(-Math.PI / 2);
  const ripple = new THREE.Mesh(rippleGeo, rippleMat);
  ripple.renderOrder = 4;
  shadow.add(ripple);
  ripple.position.y = 0.01;
  if (fish) scene.add(shadow);
  /** Série de la pêche : ombre (5 s), puis 3 sauts lents alignés, séparés par une courte plongée. */
  const SERIE = { shadow: 5, jump: 2.4, dive: 0.9, jumps: 3, hop: 3.2, height: 1.6, scale: 2.6 };
  let serie: { phase: 'ombre' | 'saut' | 'plonge' | 'repos'; t: number; k: number; x: number; z: number; yaw: number } = { phase: 'repos', t: 1.5, k: 0, x: 0, z: 0, yaw: 0 };

  // --- Papillons (jour) : petits groupes de deux ailes
  const wingGeo = track(new THREE.CircleGeometry(0.035, 5));
  wingGeo.translate(0.035, 0, 0);
  wingGeo.rotateX(-Math.PI / 2);
  const flyColors = ['#f4d03f', '#ffffff', '#e67e22', '#5dade2', '#d35dbd'];
  const flies: { g: THREE.Group; l: THREE.Mesh; r: THREE.Mesh; x: number; y: number; z: number; t: number; hx: number; hz: number }[] = [];
  for (let i = 0; i < Math.round(plan.butterflies * k); i++) {
    const p = randomSpot(dry);
    if (!p) break;
    const col = flyColors[i % flyColors.length];
    let mat = mats.get('w' + col);
    if (!mat) {
      mat = track(new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
      mats.set('w' + col, mat);
    }
    const grp = new THREE.Group();
    const r = new THREE.Mesh(wingGeo, mat);
    const l = new THREE.Mesh(wingGeo, mat);
    l.scale.x = -1;
    grp.add(r, l);
    scene.add(grp);
    flies.push({ g: grp, l, r, x: p.x, y: g(p.x, p.z) + 0.8, z: p.z, t: rnd() * 10, hx: p.x, hz: p.z });
  }

  // --- Lucioles (nuit) : points lumineux qui clignotent
  let glow: { pts: THREE.Points; mat: THREE.PointsMaterial; data: { x: number; y: number; z: number; t: number }[]; pos: Float32Array; col: Float32Array } | null = null;
  const nGlow = Math.round(plan.fireflies * k);
  if (nGlow) {
    const data: { x: number; y: number; z: number; t: number }[] = [];
    const home = randomSpot(dry) ?? { x: world.centerX, z: world.centerZ };
    for (let i = 0; i < nGlow; i++) {
      const p = rnd() < 0.5 ? randomSpot(dry) : { x: home.x + (rnd() - 0.5) * 40, z: home.z + (rnd() - 0.5) * 40 };
      if (!p) continue;
      data.push({ x: p.x, y: g(p.x, p.z) + 0.4 + rnd() * 1.6, z: p.z, t: rnd() * 20 });
    }
    const pos = new Float32Array(data.length * 3);
    const col = new Float32Array(data.length * 3);
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = track(new THREE.PointsMaterial({ size: 0.12, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
    glow = { pts, mat, data, pos, col };
  }

  const okMove = (x: number, z: number) => dry(x, z);
  let fishBoost = false;
  const fwdV = new THREE.Vector3();
  let time = 0;
  return {
    animals,
    find(id) {
      const out: { x: number; y: number; z: number }[] = [];
      rigs.forEach((r, i) => {
        if (r.sp.id === id) out.push({ x: animals[i].x, y: g(animals[i].x, animals[i].z), z: animals[i].z });
      });
      return out;
    },
    call(p, range, dogs) {
      rigs.forEach((r, i) => {
        animals[i] = hearCall(animals[i], r.sp, p, range, dogs);
      });
    },
    fish() {
      return fish && fish.t > 0 && fish.m.visible ? { x: fish.m.position.x, y: fish.m.position.y, z: fish.m.position.z } : null;
    },
    boostFish(on) {
      fishBoost = on;
      serie = { phase: 'repos', t: 1.5, k: 0, x: 0, z: 0, yaw: 0 };
      if (fish) {
        fish.t = 0;
        fish.m.visible = false;
        // L'ellipsoïde est fait par l'échelle (0,05 × 0,08 × 0,22) : on la multiplie, sans la remplacer.
        fish.m.scale.set(0.05, 0.08, 0.22).multiplyScalar(on ? SERIE.scale : 1);
      }
      shadow.visible = false;
    },
    fishShadow() {
      return shadow.visible && shadowMat.opacity > 0.05 ? { x: shadow.position.x, z: shadow.position.z } : null;
    },
    update(dt, camera, sky, player) {
      time += dt;
      const cam = camera.position;
      const isDay = sky.daylight > 0.35;
      for (let i = 0; i < rigs.length; i++) {
        const rig = rigs[i];
        const w = when[i];
        const active = !w || (w === 'jour' ? isDay : !isDay);
        rig.root.visible = active && Math.hypot(animals[i].x - cam.x, animals[i].z - cam.z) < 160;
        if (!rig.root.visible) continue;
        const s = (animals[i] = stepCritter(animals[i], rig.sp, dt, rnd, okMove, player));
        const sp = rig.sp;
        const y = g(s.x, s.z);
        const moving = s.speed > 0.05;
        const hop = sp.gait === 'bond' && moving ? Math.abs(Math.sin(s.phase)) * sp.height * 0.8 : 0;
        rig.root.position.set(s.x, y + hop, s.z);
        // Inclinaison selon la pente.
        const ahead = g(s.x - Math.sin(s.yaw) * sp.len * 0.5, s.z - Math.cos(s.yaw) * sp.len * 0.5);
        const behind = g(s.x + Math.sin(s.yaw) * sp.len * 0.5, s.z + Math.cos(s.yaw) * sp.len * 0.5);
        rig.root.rotation.set(Math.max(-0.4, Math.min(0.4, Math.atan2(ahead - behind, sp.len))), s.yaw, 0, 'YXZ');
        const amp = Math.min(0.8, s.speed / Math.max(0.1, sp.walk) * 0.35);
        for (const l of rig.legs) {
          const ph = sp.gait === 'bond' ? s.phase + (l.front ? 0 : Math.PI) : s.phase + (l.front ? 0 : Math.PI) + (l.left ? Math.PI : 0);
          l.g.rotation.x = l.rest[0] + (moving ? Math.sin(ph) * amp : 0);
          // Genou qui plie quand la patte revient vers l'avant (en l'air).
          if (l.knee) l.knee.rotation.x = l.rest[1] + (moving ? -Math.max(0, Math.cos(ph)) * amp * (l.front ? 1.6 : 1.1) : 0);
        }
        // Oreilles qui bougent un peu (attention), couchées en fuite.
        for (const [k, e] of rig.ears.entries()) e.rotation.y = (k ? 1 : -1) * (0.2 + (s.mode === 'fuite' ? 0.5 : 0.08 * Math.sin(time * 1.3 + i * 2 + k)));
        // Tête : broute à l'arrêt (sauf le hérisson qui fouine), regarde autour sinon.
        const graze = s.mode === 'pause' && Math.sin(time * 0.4 + i) > 0;
        rig.head.rotation.x = graze ? -0.7 : 0.1 * Math.sin(time + i);
        rig.head.rotation.y = s.mode === 'pause' && !graze ? Math.sin(time * 0.7 + i) * 0.6 : 0;
        if (rig.tail) rig.tail.rotation.y = Math.sin(time * (s.mode === 'fuite' ? 9 : 2) + i) * 0.3;
      }
      for (const d of ducks) {
        d.t += dt;
        // Nage lente en rond, demi-tour au bord de l'eau ; fuit un joueur trop proche.
        const pd = player ? Math.hypot(d.x - player.x, d.z - player.z) : 99;
        const sp = pd < 4 ? 1.2 : 0.25;
        if (pd < 4 && player) d.yaw = Math.atan2(d.x - player.x, d.z - player.z) + Math.PI;
        else d.yaw += Math.sin(d.t * 0.3) * 0.4 * dt;
        const nx = d.x - Math.sin(d.yaw) * sp * dt;
        const nz = d.z - Math.cos(d.yaw) * sp * dt;
        if (world.wet?.(nx, nz)) {
          d.x = nx;
          d.z = nz;
        } else d.yaw += Math.PI * 0.7;
        d.dive = Math.max(0, d.dive - dt);
        if (d.dive === 0 && rnd() < dt * 0.02) d.dive = 1.5; // cul en l'air pour chercher à manger
        const tip = d.dive > 0 ? Math.sin((1.5 - d.dive) / 1.5 * Math.PI) * 1.3 : 0;
        d.g.position.set(d.x, Math.sin(d.t * 1.7) * 0.01, d.z);
        d.g.rotation.set(-tip, d.yaw, 0, 'YXZ');
        d.g.visible = Math.hypot(d.x - cam.x, d.z - cam.z) < 120;
      }
      if (fish && fishBoost) {
        // Pêche : une série lisible. L'ombre prévient, puis le poisson saute 3 fois droit devant lui.
        serie.t -= dt;
        const L = SERIE.hop;
        const wetAt = (x: number, z: number) => !!world.wet?.(x, z) && g(x, z) <= 0.01;
        if (serie.phase === 'repos' && serie.t <= 0) {
          camera.getWorldDirection(fwdV);
          const ahead = Math.atan2(fwdV.z, fwdV.x);
          for (let i = 0; i < 40; i++) {
            const a = ahead + (rnd() - 0.5) * 0.8;
            const rr = 12 + rnd() * 16;
            const x = cam.x + Math.cos(a) * rr;
            const z = cam.z + Math.sin(a) * rr;
            const yaw = rnd() * 6.28;
            // Les trois sauts (et l'ombre qui glisse entre eux) doivent rester dans l'eau.
            let ok = true;
            for (let j = 0; j <= SERIE.jumps * 1.4; j++) if (!wetAt(x - Math.sin(yaw) * L * j, z - Math.cos(yaw) * L * j)) ok = false;
            if (ok) {
              serie = { phase: 'ombre', t: SERIE.shadow, k: 0, x, z, yaw };
              break;
            }
          }
          if (serie.phase === 'repos') serie.t = 0.5;
        }
        const fx = -Math.sin(serie.yaw);
        const fz = -Math.cos(serie.yaw);
        if (serie.phase === 'ombre' || serie.phase === 'plonge') {
          // L'ombre glisse lentement vers le point de saut, de plus en plus nette.
          const total = serie.phase === 'ombre' ? SERIE.shadow : SERIE.dive;
          const u = 1 - Math.max(0, serie.t) / total;
          const sx = serie.x + fx * (serie.k * L - (1 - u) * 0.6);
          const sz = serie.z + fz * (serie.k * L - (1 - u) * 0.6);
          shadow.visible = true;
          shadow.position.set(sx, 0.03, sz);
          shadow.rotation.y = serie.yaw;
          shadow.scale.set(0.7, 1, 1.5);
          shadowMat.opacity = serie.phase === 'ombre' ? 0.3 + 0.4 * u + 0.08 * Math.sin(serie.t * 6) : 0.6;
          // Remous : un rond qui grandit et s'efface, toutes les secondes (compensé de l'ellipse de l'ombre).
          const w = (serie.t * 1.2) % 1;
          ripple.scale.set((1.2 + (1 - w) * 1.6) / 0.7, 1, (1.2 + (1 - w) * 1.6) / 1.5);
          rippleMat.opacity = 0.6 * w;
          fish.m.visible = false;
          if (serie.t <= 0) serie = { ...serie, phase: 'saut', t: SERIE.jump };
        } else if (serie.phase === 'saut') {
          const u = 1 - Math.max(0, serie.t) / SERIE.jump;
          const d = (serie.k + u * 0.8) * L;
          fish.m.visible = true;
          fish.m.position.set(serie.x + fx * d, Math.sin(u * Math.PI) * SERIE.height, serie.z + fz * d);
          fish.m.rotation.set((0.5 - u) * 2.2, serie.yaw, 0, 'YXZ');
          fish.t = 1; // en l'air : attrapable
          shadow.position.set(fish.m.position.x, 0.03, fish.m.position.z);
          shadow.scale.set(0.3, 1, 0.75); // en l'air, l'ombre a la taille du poisson
          shadowMat.opacity = 0.35 * (1 - Math.sin(u * Math.PI) * 0.6);
          rippleMat.opacity = 0;
          if (serie.t <= 0) {
            fish.t = 0;
            fish.m.visible = false;
            serie.k++;
            serie = serie.k >= SERIE.jumps ? { ...serie, phase: 'repos', t: 3 + rnd() * 2 } : { ...serie, phase: 'plonge', t: SERIE.dive };
            if (serie.phase === 'repos') shadow.visible = false;
          }
        }
      } else if (fish) {
        shadow.visible = false;
        fish.wait -= dt;
        if (fish.wait <= 0 && fish.t === 0) {
          // Nouveau saut, dans l'eau pas trop loin de la caméra (pêche : droit devant).
          camera.getWorldDirection(fwdV);
          const ahead = Math.atan2(fwdV.z, fwdV.x);
          for (let i = 0; i < 30; i++) {
            const a = fishBoost ? ahead + (rnd() - 0.5) * 0.9 : rnd() * 6.28;
            const r = fishBoost ? 10 + rnd() * 22 : 8 + rnd() * 40;
            const x = cam.x + Math.cos(a) * r;
            const z = cam.z + Math.sin(a) * r;
            if (world.wet?.(x, z) && g(x, z) <= 0.01) {
              fish.x = x;
              fish.z = z;
              fish.yaw = rnd() * 6.28;
              fish.t = 0.001;
              break;
            }
          }
          fish.wait = fishBoost ? 1.5 + rnd() * 2 : 4 + rnd() * 8;
        }
        if (fish.t > 0) {
          fish.t += dt;
          const T = fishBoost ? 1.3 : 0.8;
          const u = fish.t / T;
          fish.m.visible = u < 1;
          fish.m.position.set(fish.x - Math.sin(fish.yaw) * u * 0.8, Math.sin(u * Math.PI) * (fishBoost ? 1.1 : 0.6), fish.z - Math.cos(fish.yaw) * u * 0.8);
          fish.m.rotation.set((0.5 - u) * 2.4, fish.yaw, 0, 'YXZ');
          if (u >= 1) fish.t = 0;
        }
      }
      const showFlies = isDay;
      for (const f of flies) {
        f.g.visible = showFlies && Math.hypot(f.x - cam.x, f.z - cam.z) < 60;
        if (!f.g.visible) continue;
        f.t += dt;
        // Vol erratique autour de son coin de fleurs.
        f.x += (Math.sin(f.t * 0.9) + (f.hx - f.x) * 0.1) * dt * 0.8;
        f.z += (Math.cos(f.t * 0.7) + (f.hz - f.z) * 0.1) * dt * 0.8;
        f.y = g(f.x, f.z) + 0.6 + Math.sin(f.t * 2.3) * 0.35;
        f.g.position.set(f.x, f.y, f.z);
        f.g.rotation.y = f.t * 0.8;
        const beat = Math.sin(f.t * 22) * 0.9;
        f.r.rotation.z = beat;
        f.l.rotation.z = -beat;
      }
      if (glow) {
        const night = 1 - Math.min(1, sky.daylight * 2.5);
        glow.pts.visible = night > 0.05;
        if (glow.pts.visible) {
          for (let i = 0; i < glow.data.length; i++) {
            const d = glow.data[i];
            d.t += dt;
            glow.pos.set([d.x + Math.sin(d.t * 0.5) * 1.2, d.y + Math.sin(d.t * 0.8) * 0.3, d.z + Math.cos(d.t * 0.4) * 1.2], i * 3);
            const b = Math.max(0, Math.sin(d.t * 1.9)) ** 3 * night;
            glow.col.set([b * 0.85, b, b * 0.3], i * 3);
          }
          glow.pts.geometry.attributes.position.needsUpdate = true;
          glow.pts.geometry.attributes.color.needsUpdate = true;
        }
      }
    },
  };
}
