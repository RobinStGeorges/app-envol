// Oiseaux sauvages qui volent autour du joueur, choisis selon la carte (pas de gypaète au-dessus de la
// maison… ou alors très, très rarement). Modèles très légers (3 maillages par oiseau) : on les voit surtout
// de loin, et il en faut une vingtaine sans ralentir un téléphone.
//
// Comportements :
//   - plane   : rapace qui tourne en cercles, de préférence dans un thermique, et monte doucement ;
//   - vol     : passereau ou corvidé qui va d'un point à un autre en alternant battements et glissades ;
//   - groupe  : petite troupe (étourneaux, moineaux, choucas) qui suit un meneur ;
//   - rase    : hirondelles qui chassent au ras du sol, en virages vifs ;
//   - cercle  : mouettes et goélands qui tournent sans fin au-dessus de l'eau ;
//   - zigzag  : chauves-souris, vol erratique (le soir et la nuit).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Thermal } from './thermiques';

type Behavior = 'plane' | 'vol' | 'groupe' | 'rase' | 'cercle' | 'zigzag';

export interface WildSpecies {
  id: string;
  name: string;
  /** Envergure (m). */
  span: number;
  /** Couleurs : dos, ventre, ailes, tête, bec. */
  colors: [string, string, string, string, string];
  behavior: Behavior;
  speed: number;
  /** Altitude au-dessus du sol (m). */
  alt: [number, number];
  /** Ailes longues et étroites (rapaces, mouettes) vs courtes et rondes (passereaux). */
  wing?: number;
  /** Battements par seconde. */
  flap: number;
}

const S = (id: string, name: string, span: number, colors: WildSpecies['colors'], behavior: Behavior, speed: number, alt: [number, number], flap: number, wing = 1): WildSpecies => ({
  id, name, span, colors, behavior, speed, alt, flap, wing,
});

export const WILD = {
  buse: S('buse', 'Buse variable', 1.2, ['#5f4128', '#eadfca', '#5a3d25', '#6b4a2e', '#3a3a3a'], 'plane', 9, [25, 70], 2.5, 1.25),
  milan: S('milan', 'Milan royal', 1.6, ['#8a4a24', '#b7623a', '#3a2a22', '#d8d0c4', '#e0b030'], 'plane', 10, [30, 80], 2, 1.4),
  gypaete: S('gypaete', 'Gypaète barbu', 2.7, ['#3a3d42', '#d98a4a', '#2c2f34', '#ead9b8', '#8f8a80'], 'plane', 13, [40, 110], 1.2, 1.5),
  aigle: S('aigle', 'Aigle royal', 2.1, ['#4a3222', '#5a3e2a', '#3a281c', '#b58a4a', '#2a2a2a'], 'plane', 12, [45, 110], 1.4, 1.4),
  pie: S('pie', 'Pie bavarde', 0.55, ['#15171c', '#f6f6f6', '#1f3f6e', '#15171c', '#111111'], 'vol', 7, [3, 14], 6),
  corneille: S('corneille', 'Corneille', 0.95, ['#141418', '#1c1c22', '#18181c', '#141418', '#0c0c0c'], 'vol', 8, [5, 25], 4),
  choucas: S('choucas', 'Chocard à bec jaune', 0.8, ['#121216', '#16161a', '#141418', '#121216', '#f0d23a'], 'groupe', 8, [15, 60], 4.5),
  pigeon: S('pigeon', 'Pigeon ramier', 0.75, ['#7d8590', '#a8aeb6', '#6e7580', '#7a8a9a', '#d7b4a0'], 'vol', 10, [6, 22], 6),
  moineau: S('moineau', 'Moineau', 0.23, ['#7a5a3e', '#cfc6b6', '#6a4c32', '#8a8a8a', '#3a3a3a'], 'groupe', 7, [2, 8], 14, 0.9),
  etourneau: S('etourneau', 'Étourneau', 0.38, ['#1d2226', '#2a3036', '#1b1f24', '#1d2226', '#e6c84a'], 'groupe', 11, [6, 30], 12),
  mesange: S('mesange', 'Mésange bleue', 0.19, ['#7d9b4a', '#f1d23a', '#3f78c9', '#3f78c9', '#2b2b2b'], 'vol', 5, [2, 7], 16, 0.9),
  merle: S('merle', 'Merle noir', 0.36, ['#121212', '#1a1a1a', '#151515', '#121212', '#f0a020'], 'vol', 7, [1.5, 6], 10),
  geai: S('geai', 'Geai des chênes', 0.54, ['#c8a690', '#d8c0b0', '#2a2a3a', '#d0b8a8', '#2a2a2a'], 'vol', 7, [4, 16], 7),
  hirondelle: S('hirondelle', 'Hirondelle', 0.3, ['#1c2b5c', '#f3ece0', '#18213f', '#1c2b5c', '#1a1a1a'], 'rase', 10, [1.5, 8], 9, 1.2),
  hirondelleRoche: S('hirondelleRoche', 'Hirondelle de rochers', 0.33, ['#7a6a5a', '#c8b8a4', '#6a5a4a', '#7a6a5a', '#1a1a1a'], 'rase', 10, [8, 40], 9, 1.2),
  mouette: S('mouette', 'Mouette rieuse', 1.0, ['#b8c0c8', '#ffffff', '#c3cbd3', '#3a2a26', '#b0302a'], 'cercle', 8, [6, 30], 3, 1.35),
  goeland: S('goeland', 'Goéland argenté', 1.4, ['#aab4be', '#ffffff', '#a2acb6', '#ffffff', '#f0c030'], 'cercle', 9, [10, 45], 2.5, 1.4),
  cormoran: S('cormoran', 'Grand cormoran', 1.4, ['#141614', '#1e2220', '#121412', '#1c201e', '#d8c060'], 'vol', 12, [1.5, 6], 5),
  canard: S('canard', 'Canard colvert', 0.9, ['#7a6a58', '#a89a88', '#6a5a4a', '#1f6a3a', '#e0c040'], 'groupe', 14, [4, 20], 8),
  hulotte: S('hulotte', 'Chouette hulotte', 0.95, ['#7f5f45', '#cfb08c', '#6e5139', '#7f5f45', '#d8c79a'], 'vol', 6, [4, 14], 4),
  urubu: S('urubu', 'Urubu à tête rouge', 1.75, ['#2e2620', '#3a3028', '#2a231e', '#b8392e', '#efe6d0'], 'plane', 10, [20, 75], 1.3, 1.45),
  corbeau: S('corbeau', 'Grand corbeau', 1.2, ['#101014', '#16161a', '#121216', '#101014', '#0b0b0b'], 'vol', 9, [8, 50], 3.5, 1.1),
  heron: S('heron', 'Héron cendré', 1.7, ['#8e969e', '#d8dce0', '#7d858e', '#e8eaec', '#d8b040'], 'vol', 7, [4, 25], 2, 1.3),
  chauvesouris: S('chauvesouris', 'Pipistrelle', 0.22, ['#3a2e26', '#4a3c32', '#2a2220', '#3a2e26', '#1a1a1a'], 'zigzag', 6, [2, 10], 10, 0.9),
} satisfies Record<string, WildSpecies>;

/** Qui vole sur chaque carte : espèce, combien à la fois, et à quel moment (jour, nuit, rare). */
export interface Presence {
  sp: WildSpecies;
  /** Nombre d'oiseaux (un groupe compte comme un). */
  n: number;
  /** Taille des groupes. */
  group?: [number, number];
  /** Probabilité d'apparition à chaque tirage (les raretés : 0,03 = environ une fois toutes les 5 à 10 minutes). */
  chance?: number;
  /** Seulement de jour / seulement le soir et la nuit. */
  when?: 'jour' | 'nuit';
}

/** Table de présence par carte (fonction pure, testée). */
export function presenceFor(decorId: string): Presence[] {
  const W = WILD;
  switch (decorId) {
    case 'montagne':
      return [
        { sp: W.gypaete, n: 1, chance: 0.5, when: 'jour' },
        { sp: W.aigle, n: 1, chance: 0.3, when: 'jour' },
        { sp: W.buse, n: 2, when: 'jour' },
        { sp: W.choucas, n: 2, group: [5, 9], when: 'jour' },
        { sp: W.hirondelleRoche, n: 3, when: 'jour' },
        { sp: W.corneille, n: 1, when: 'jour' },
        { sp: W.chauvesouris, n: 2, when: 'nuit' },
      ];
    case 'mer':
      return [
        { sp: W.mouette, n: 5 },
        { sp: W.goeland, n: 3 },
        { sp: W.cormoran, n: 2, when: 'jour' },
        { sp: W.canard, n: 1, group: [4, 7], chance: 0.4 },
        { sp: W.milan, n: 1, chance: 0.1, when: 'jour' },
      ];
    case 'maison':
      return [
        { sp: W.moineau, n: 2, group: [4, 8], when: 'jour' },
        { sp: W.mesange, n: 2, when: 'jour' },
        { sp: W.merle, n: 2 },
        { sp: W.pie, n: 2, when: 'jour' },
        { sp: W.pigeon, n: 2, when: 'jour' },
        { sp: W.hirondelle, n: 3, when: 'jour' },
        { sp: W.etourneau, n: 1, group: [10, 18], chance: 0.25, when: 'jour' },
        { sp: W.buse, n: 1, chance: 0.08, when: 'jour' },
        { sp: W.gypaete, n: 1, chance: 0.004, when: 'jour' }, // une vraie rareté
        { sp: W.chauvesouris, n: 3, when: 'nuit' },
        { sp: W.hulotte, n: 1, chance: 0.3, when: 'nuit' },
      ];
    case 'foret':
      return [
        { sp: W.geai, n: 2, when: 'jour' },
        { sp: W.pie, n: 1, when: 'jour' },
        { sp: W.merle, n: 2 },
        { sp: W.pigeon, n: 2, when: 'jour' },
        { sp: W.buse, n: 2, when: 'jour' },
        { sp: W.corneille, n: 1, group: [2, 4], when: 'jour' },
        { sp: W.hulotte, n: 1, when: 'nuit' },
        { sp: W.chauvesouris, n: 3, when: 'nuit' },
      ];
    case 'canyon':
      return [
        { sp: W.urubu, n: 3, when: 'jour' },
        { sp: W.aigle, n: 1, chance: 0.4, when: 'jour' },
        { sp: W.corbeau, n: 2, when: 'jour' },
        { sp: W.hirondelleRoche, n: 4, when: 'jour' },
        { sp: W.chauvesouris, n: 3, when: 'nuit' },
      ];
    case 'nuit':
      return [
        { sp: W.hulotte, n: 2 },
        { sp: W.chauvesouris, n: 6 },
      ];
    case 'parc':
    default:
      return [
        { sp: W.pigeon, n: 3, when: 'jour' },
        { sp: W.moineau, n: 2, group: [4, 8], when: 'jour' },
        { sp: W.mesange, n: 2, when: 'jour' },
        { sp: W.merle, n: 2 },
        { sp: W.pie, n: 2, when: 'jour' },
        { sp: W.corneille, n: 1, when: 'jour' },
        { sp: W.hirondelle, n: 3, when: 'jour' },
        { sp: W.mouette, n: 2, when: 'jour' },
        { sp: W.heron, n: 1, chance: 0.5, when: 'jour' },
        { sp: W.canard, n: 1, group: [3, 6], chance: 0.4, when: 'jour' },
        { sp: W.etourneau, n: 1, group: [12, 22], chance: 0.3, when: 'jour' },
        { sp: W.buse, n: 1, chance: 0.3, when: 'jour' },
        { sp: W.gypaete, n: 1, chance: 0.005, when: 'jour' },
        { sp: W.chauvesouris, n: 3, when: 'nuit' },
      ];
  }
}

// ---------------------------------------------------------------------------------------------
// Modèle léger : corps (avec tête, bec, queue) + deux ailes, couleurs par sommet.

function paint(g: THREE.BufferGeometry, color: string | ((y: number, z: number) => THREE.Color)) {
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const fixed = typeof color === 'string' ? new THREE.Color(color) : null;
  for (let i = 0; i < pos.count; i++) {
    const c = fixed ?? (color as (y: number, z: number) => THREE.Color)(pos.getY(i), pos.getZ(i));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

interface Model {
  body: THREE.BufferGeometry;
  wing: THREE.BufferGeometry;
  mat: THREE.Material;
  /** Échelle : modèle d'envergure 1. */
}

export function makeModel(sp: WildSpecies): Model {
  const [back, belly, wings, head, beak] = sp.colors.map((c) => new THREE.Color(c));
  const long = sp.wing ?? 1;
  // Unités : envergure 1. Corps ≈ 0,32 de long pour un passereau, plus court relativement chez les grands voiliers.
  const bodyLen = 0.36 / Math.sqrt(long);
  const b = new THREE.IcosahedronGeometry(1, 1);
  b.scale(bodyLen * 0.22, bodyLen * 0.2, bodyLen * 0.5);
  paint(b, (y) => (y > 0 ? back : belly));
  const h = new THREE.IcosahedronGeometry(1, 1);
  h.scale(bodyLen * 0.15, bodyLen * 0.15, bodyLen * 0.16);
  h.translate(0, bodyLen * 0.08, -bodyLen * 0.52);
  paint(h, head.getStyle());
  const k = new THREE.ConeGeometry(bodyLen * 0.05, bodyLen * 0.16, 4).toNonIndexed();
  k.rotateX(-Math.PI / 2);
  k.translate(0, bodyLen * 0.06, -bodyLen * 0.72);
  paint(k, beak.getStyle());
  const t = new THREE.BufferGeometry();
  const tl = bodyLen * 0.55;
  t.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, bodyLen * 0.35, -bodyLen * 0.2, 0, bodyLen * 0.35 + tl, bodyLen * 0.2, 0, bodyLen * 0.35 + tl], 3));
  t.computeVertexNormals();
  paint(t, back.getStyle());
  for (const g of [b, h, k, t]) g.deleteAttribute('uv');
  const body = mergeGeometries([b, h, k, t])!;
  body.computeVertexNormals();
  for (const g of [b, h, k, t]) g.dispose();
  // Aile droite (x > 0) : bras large, main pointue ; bord d'attaque vers l'avant (-z). Couleur : ailes, pointe plus foncée.
  const chord = 0.2 / Math.sqrt(long);
  const w = new THREE.BufferGeometry();
  const P = [
    [0.04, 0, -chord * 0.5],
    [0.25, 0, -chord * 0.55],
    [0.5, 0, -chord * 0.25],
    [0.5, 0, chord * 0.2],
    [0.25, 0, chord * 0.5],
    [0.04, 0, chord * 0.45],
  ];
  const tri = [0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4];
  w.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap((i) => P[i]), 3));
  w.computeVertexNormals();
  paint(w, () => wings);
  const tip = wings.clone().multiplyScalar(0.65);
  const pos = w.attributes.position;
  const col = w.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) if (pos.getX(i) > 0.4) col.setXYZ(i, tip.r, tip.g, tip.b);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
  return { body, wing: w, mat };
}

interface Bird {
  sp: WildSpecies;
  root: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  speed: number;
  phase: number;
  /** Battre (1) ou planer (0), et temps restant dans cet état. */
  flapping: number;
  flapTimer: number;
  tx: number;
  ty: number;
  tz: number;
  /** Cercle (rapaces, mouettes). */
  cx: number;
  cz: number;
  cr: number;
  dir: number;
  /** Meneur (groupes) et décalage dans la troupe. */
  leader: Bird | null;
  off: THREE.Vector3;
  age: number;
}

export interface WildBirds {
  update(dt: number, camera: THREE.Camera, sky: { daylight: number; rain: number }): void;
  readonly count: number;
  /** Position de chaque oiseau (inspection, tests). */
  readonly list: { id: string; x: number; y: number; z: number }[];
}

export function buildWildBirds(
  scene: THREE.Scene,
  decorId: string,
  groundAt: (x: number, z: number) => number,
  thermals: Thermal[],
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { mobile: boolean; center: { x: number; z: number }; radius: number; ceiling: number },
): WildBirds {
  const table = presenceFor(decorId);
  const models = new Map<string, Model>();
  const model = (sp: WildSpecies) => {
    let m = models.get(sp.id);
    if (!m) {
      m = makeModel(sp);
      track(m.body);
      track(m.wing);
      track(m.mat);
      models.set(sp.id, m);
    }
    return m;
  };
  const birds: Bird[] = [];
  const near = Math.min(opts.radius * 0.9, 160);
  const rnd = Math.random;

  const spawn = (sp: WildSpecies, around: { x: number; z: number }, leader: Bird | null = null): Bird => {
    const m = model(sp);
    const root = new THREE.Group();
    root.add(new THREE.Mesh(m.body, m.mat));
    const wingR = new THREE.Mesh(m.wing, m.mat);
    const wingL = new THREE.Mesh(m.wing, m.mat);
    wingL.scale.x = -1;
    root.add(wingR, wingL);
    root.scale.setScalar(sp.span);
    root.rotation.order = 'YXZ';
    scene.add(root);
    const a = rnd() * Math.PI * 2;
    const d = leader ? 0 : near * (0.4 + rnd() * 0.6);
    const x = leader ? leader.x : around.x + Math.cos(a) * d;
    const z = leader ? leader.z : around.z + Math.sin(a) * d;
    const g = groundAt(x, z);
    const y = leader ? leader.y : Math.min(opts.ceiling - 3, g + sp.alt[0] + rnd() * (sp.alt[1] - sp.alt[0]));
    const b: Bird = {
      sp, root, wingL, wingR, x, y, z, yaw: rnd() * Math.PI * 2, pitch: 0, speed: sp.speed, phase: rnd() * 6, flapping: 1, flapTimer: rnd() * 2,
      tx: x, ty: y, tz: z, cx: x, cz: z, cr: 15 + rnd() * 25, dir: rnd() < 0.5 ? 1 : -1, leader,
      off: new THREE.Vector3((rnd() - 0.5) * 8, (rnd() - 0.5) * 3, (rnd() - 0.5) * 8).multiplyScalar(Math.max(1, sp.span * 3)), age: 0,
    };
    if (sp.behavior === 'plane' || sp.behavior === 'cercle') {
      // Les rapaces cherchent un thermique proche.
      const th = thermals.filter((t) => Math.hypot(t.x - x, t.z - z) < 200);
      if (sp.behavior === 'plane' && th.length) {
        const t = th[Math.floor(rnd() * th.length)];
        b.cx = t.x;
        b.cz = t.z;
        b.cr = Math.max(10, t.r * (0.5 + rnd() * 0.4));
      } else {
        b.cx = x;
        b.cz = z;
        b.cr = sp.behavior === 'cercle' ? 12 + rnd() * 30 : 20 + rnd() * 25;
      }
    }
    pickTarget(b);
    birds.push(b);
    return b;
  };

  function pickTarget(b: Bird) {
    const sp = b.sp;
    const range = sp.behavior === 'rase' ? 25 : sp.behavior === 'zigzag' ? 15 : 60;
    const a = rnd() * Math.PI * 2;
    b.tx = b.x + Math.cos(a) * range * (0.4 + rnd() * 0.6);
    b.tz = b.z + Math.sin(a) * range * (0.4 + rnd() * 0.6);
    // Ne pas s'éloigner du monde jouable.
    const dc = Math.hypot(b.tx - opts.center.x, b.tz - opts.center.z);
    if (dc > opts.radius * 0.85) {
      b.tx = opts.center.x + ((b.tx - opts.center.x) * opts.radius * 0.6) / dc;
      b.tz = opts.center.z + ((b.tz - opts.center.z) * opts.radius * 0.6) / dc;
    }
    b.ty = Math.min(opts.ceiling - 3, groundAt(b.tx, b.tz) + sp.alt[0] + rnd() * (sp.alt[1] - sp.alt[0]));
  }

  const removeBird = (b: Bird) => {
    scene.remove(b.root);
    birds.splice(birds.indexOf(b), 1);
  };

  // Population : chaque entrée de la table garde son nombre d'oiseaux ; les raretés sont tirées de temps en temps.
  const alive = new Map<Presence, Bird[]>();
  let census = 0;
  const populate = (center: { x: number; z: number }, daylight: number, first: boolean) => {
    const isDay = daylight > 0.35;
    for (const p of table) {
      const list = (alive.get(p) ?? []).filter((b) => birds.includes(b));
      alive.set(p, list);
      const ok = !p.when || (p.when === 'jour' ? isDay : !isDay);
      const leaders = list.filter((b) => !b.leader);
      const n = Math.max(1, Math.round(p.n * (opts.mobile ? 0.7 : 1)));
      if (!ok) {
        // Hors de son heure : l'oiseau s'en va (il disparaît quand il est loin).
        for (const b of list) b.age = 1e9;
        continue;
      }
      if (leaders.length >= n) continue;
      if (p.chance !== undefined && rnd() > p.chance * (first ? 1 : 0.5)) continue;
      const leader = spawn(p.sp, center);
      list.push(leader);
      if (p.group) {
        const size = Math.round(p.group[0] + rnd() * (p.group[1] - p.group[0]) * (opts.mobile ? 0.6 : 1));
        for (let i = 1; i < size; i++) list.push(spawn(p.sp, center, leader));
      }
    }
  };

  const fwd = new THREE.Vector3();
  let started = false;
  return {
    get count() {
      return birds.length;
    },
    get list() {
      return birds.map((b) => ({ id: b.sp.id, x: b.x, y: b.y, z: b.z }));
    },
    update(dt, camera, sky) {
      const cam = camera.position;
      if (!started) {
        started = true;
        populate({ x: cam.x, z: cam.z }, sky.daylight, true);
      }
      census -= dt;
      if (census <= 0) {
        census = 12;
        // Trop loin, ou parti (hors de son heure) : on le retire ; puis on complète la population.
        for (const b of [...birds]) {
          const d = Math.hypot(b.x - cam.x, b.z - cam.z);
          if (d > near * 1.6 || (b.age > 1e8 && d > 60)) removeBird(b);
        }
        populate({ x: cam.x, z: cam.z }, sky.daylight, false);
      }
      for (const b of birds) {
        const sp = b.sp;
        b.age += dt;
        let flap = 1;
        if (b.leader && birds.includes(b.leader)) {
          // Troupe : suit le meneur avec un décalage qui ondule.
          const L = b.leader;
          const wob = Math.sin(b.age * 1.3 + b.phase) * 0.6;
          const tx = L.x + b.off.x * (1 + wob * 0.2);
          const ty = L.y + b.off.y;
          const tz = L.z + b.off.z;
          const dx = tx - b.x;
          const dz = tz - b.z;
          b.yaw = Math.atan2(-(dx - Math.sin(L.yaw) * 3), -(dz - Math.cos(L.yaw) * 3));
          b.x += (dx * 1.6 - Math.sin(L.yaw) * L.speed) * dt;
          b.z += (dz * 1.6 - Math.cos(L.yaw) * L.speed) * dt;
          b.y += (ty - b.y) * Math.min(1, dt * 1.5);
          b.speed = L.speed;
          flap = L.flapping;
        } else {
          b.leader = null;
          switch (sp.behavior) {
            case 'plane':
            case 'cercle': {
              // Tour de cercle : la vitesse angulaire suit la vitesse de vol ; monte en thermique, sinon lente dérive.
              const ang = Math.atan2(b.z - b.cz, b.x - b.cx) + (b.dir * sp.speed * 0.7 * dt) / b.cr;
              const nx = b.cx + Math.cos(ang) * b.cr;
              const nz = b.cz + Math.sin(ang) * b.cr;
              b.yaw = Math.atan2(-(nx - b.x), -(nz - b.z));
              b.x = nx;
              b.z = nz;
              const g = groundAt(b.x, b.z);
              const top = Math.min(opts.ceiling - 3, g + sp.alt[1]);
              b.y += (sp.behavior === 'plane' && b.y < top ? 0.8 : (b.ty - b.y) * 0.1) * dt;
              if (b.y >= top - 1 && sp.behavior === 'plane' && rnd() < dt * 0.05) {
                // En haut du thermique : glisse vers un autre point du ciel.
                b.cx += (rnd() - 0.5) * 120;
                b.cz += (rnd() - 0.5) * 120;
                b.ty = g + sp.alt[0];
              }
              b.y = Math.max(b.y, g + 4);
              flap = sp.behavior === 'cercle' ? (Math.sin(b.age * 0.7 + b.phase) > 0.6 ? 1 : 0) : 0;
              b.speed = sp.speed * 0.7;
              break;
            }
            default: {
              const dx = b.tx - b.x;
              const dz = b.tz - b.z;
              const dist = Math.hypot(dx, dz);
              if (dist < 3) pickTarget(b);
              const want = Math.atan2(-dx, -dz);
              const turn = sp.behavior === 'rase' || sp.behavior === 'zigzag' ? 4 : 1.6;
              const diff = Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw));
              b.yaw += Math.max(-turn * dt, Math.min(turn * dt, diff + (sp.behavior === 'zigzag' ? Math.sin(b.age * 9) * 0.8 : 0)));
              // Vol ondulé des petits oiseaux : quelques battements puis ailes plaquées.
              b.flapTimer -= dt;
              if (b.flapTimer <= 0) {
                b.flapping = b.flapping ? 0 : 1;
                b.flapTimer = b.flapping ? 0.4 + rnd() * 0.8 : sp.span < 0.6 ? 0.2 + rnd() * 0.3 : 0.6 + rnd() * 1.2;
              }
              flap = sp.behavior === 'rase' || sp.behavior === 'zigzag' ? 1 : b.flapping;
              b.speed += (sp.speed * (flap ? 1 : 0.9) - b.speed) * dt;
              b.x += -Math.sin(b.yaw) * b.speed * dt;
              b.z += -Math.cos(b.yaw) * b.speed * dt;
              const g = groundAt(b.x, b.z);
              const ty = Math.max(b.ty, g + sp.alt[0]);
              const vy = (ty - b.y) * 0.8 + (flap ? 0 : -0.6);
              b.y = Math.max(g + 1, b.y + vy * dt);
              b.pitch = Math.max(-0.4, Math.min(0.4, vy / Math.max(1, b.speed)));
            }
          }
        }
        // Dessin : ailes qui battent (ou tendues en plané), corps incliné dans les virages.
        b.phase += dt * sp.flap * Math.PI * 2 * (flap ? 1 : 0.1);
        const beat = flap ? Math.sin(b.phase) * 0.9 : sp.span < 0.6 && !b.leader && sp.behavior === 'vol' ? -1.2 : 0.05 + Math.sin(b.phase) * 0.04;
        b.wingR.rotation.z = beat;
        b.wingL.rotation.z = -beat;
        b.root.position.set(b.x, b.y, b.z);
        const bank = sp.behavior === 'plane' || sp.behavior === 'cercle' ? -b.dir * 0.35 : 0;
        b.root.rotation.set(b.pitch, b.yaw, bank);
        fwd.set(0, 0, 0);
        // Pas d'animation pour les oiseaux très loin (petits points dans le ciel).
        b.root.visible = Math.hypot(b.x - cam.x, b.y - cam.y, b.z - cam.z) < (sp.span > 1 ? 600 : 250);
      }
    },
  };
}
