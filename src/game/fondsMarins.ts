// Fonds marins du bord de mer : sous la surface, des forêts d'algues qui ondulent, des bancs de coraux
// colorés, des bancs de poissons, et des crabes. Les crabes défendent leur coin : s'ils touchent l'animal,
// il est renvoyé au point de départ (`update` renvoie `pinched`).
//   - `seabedPlacements` (pur, testé) : algues, coraux, rochers ; crabes près des récifs ;
//   - `stepCrab` (pur, testé) : balade de côté, pause, chasse quand l'animal approche ;
//   - récifs creusés de crevasses et de tunnels : `recifs.ts` (les blocs arrêtent l'animal et la caméra).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, valueNoise } from './terrain';
import { reefLayout, RockField, type ReefLayout, type ReefSpot } from './recifs';
import { addCaustics } from './caustiques';

export interface SeaWorld {
  level: number;
  seabed: (x: number, z: number) => number;
  wet: (x: number, z: number) => boolean;
  radius: number;
  /** Point de départ : les premiers récifs sont à portée de nage (45 à 100 m). */
  spawn?: { x: number; z: number };
}

export type SeaKind = 'algue' | 'branche' | 'cerveau' | 'eventail' | 'tubes' | 'rocher';
export interface SeaProp {
  kind: SeaKind;
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
  color: string;
}

const CORAL = ['#ff7a5a', '#ff4f8b', '#b45cff', '#ffd34a', '#4fd2c8', '#ff9f3a', '#f2e6f6', '#e0452a'];
const ALGUES = ['#3f7a3a', '#5a8a2e', '#7a6a2a', '#2f6a4a'];

/** Profondeur d'eau (m) en un point (0 hors de l'eau). */
const depthAt = (w: SeaWorld, x: number, z: number) => (w.wet(x, z) ? w.level - w.seabed(x, z) : 0);

/** Récifs : centres des bancs de coraux, entre 3 et 12 m de fond. Pur. */
export function reefCenters(w: SeaWorld, count = 9, seed = 0x5ea): { x: number; z: number }[] {
  const rnd = mulberry32(seed);
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < count * 60 && out.length < count; i++) {
    const x = (rnd() * 2 - 1) * w.radius * 0.9;
    const z = (rnd() * 2 - 1) * w.radius * 0.9;
    if (Math.hypot(x, z) > w.radius * 0.9) continue;
    const d = depthAt(w, x, z);
    if (d < 3 || d > 12) continue;
    if (out.some((r) => Math.hypot(r.x - x, r.z - z) < 35)) continue;
    if (w.spawn && out.length < 3 && i < count * 40) {
      const d = Math.hypot(x - w.spawn.x, z - w.spawn.z);
      if (d < 45 || d > 100) continue;
    }
    out.push({ x, z });
  }
  return out;
}

/** Massifs des récifs (crevasses, tunnels, arches). Pur. */
export function reefLayouts(w: SeaWorld): ReefLayout[] {
  return reefCenters(w).map((r, i) => reefLayout(w, r.x, r.z, 0x7ee + i * 977));
}

/** Algues, coraux et rochers sous l'eau (`field` : blocs des récifs, pour ne rien planter dedans). Pur. */
export function seabedPlacements(w: SeaWorld, factor = 1, seed = 0x5eab, field?: RockField): SeaProp[] {
  const rnd = mulberry32(seed);
  const out: SeaProp[] = [];
  const reefs = reefCenters(w);
  const inRock = (x: number, z: number) => !!field?.hit(x, w.seabed(x, z) + 0.25, z, 0.15);
  // Coraux sur le dessus des blocs (et quelques-uns accrochés à flanc).
  if (field)
    for (const k of field.rocks) {
      if (rnd() > (k.top ? 0.6 : 0.15) * factor) continue;
      const a = rnd() * Math.PI * 2;
      const up = k.top ? 0.8 : 0.35;
      const x = k.x + Math.cos(a) * k.r * (k.top ? 0.25 : 0.85);
      const z = k.z + Math.sin(a) * k.r * (k.top ? 0.25 : 0.85);
      const kk = rnd();
      const kind: SeaKind = kk < 0.35 ? 'branche' : kk < 0.55 ? 'cerveau' : kk < 0.8 ? 'eventail' : 'tubes';
      out.push({ kind, x, y: k.y + k.r * up, z, s: 0.4 + rnd() * 0.5, rot: rnd() * Math.PI * 2, color: CORAL[Math.floor(rnd() * CORAL.length)] });
    }
  // Bancs de coraux : serrés autour de chaque récif.
  for (const r of reefs) {
    const n = Math.round((40 + rnd() * 30) * factor);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * 14;
      const x = r.x + Math.cos(a) * d;
      const z = r.z + Math.sin(a) * d;
      if (depthAt(w, x, z) < 1.5 || inRock(x, z)) continue;
      const k = rnd();
      const kind: SeaKind = k < 0.3 ? 'branche' : k < 0.5 ? 'cerveau' : k < 0.7 ? 'eventail' : k < 0.88 ? 'tubes' : 'rocher';
      out.push({ kind, x, y: w.seabed(x, z), z, s: 0.5 + rnd() * 0.9, rot: rnd() * Math.PI * 2, color: kind === 'rocher' ? '#7d7a74' : CORAL[Math.floor(rnd() * CORAL.length)] });
    }
  }
  // Forêts d'algues : en touffes, entre 1,5 et 14 m de fond.
  const patches = Math.round(30 * factor);
  for (let p = 0; p < patches; p++) {
    let cx = 0;
    let cz = 0;
    for (let t = 0; t < 40; t++) {
      cx = (rnd() * 2 - 1) * w.radius * 0.9;
      cz = (rnd() * 2 - 1) * w.radius * 0.9;
      const d = depthAt(w, cx, cz);
      if (d > 1.5 && d < 14) break;
    }
    const n = 10 + Math.floor(rnd() * 20);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 12;
      const z = cz + (rnd() - 0.5) * 12;
      const d = depthAt(w, x, z);
      if (d < 1.2 || inRock(x, z)) continue;
      // Les algues montent jusqu'à ~70 % de la profondeur (sans percer la surface).
      out.push({ kind: 'algue', x, y: w.seabed(x, z), z, s: Math.min(d * 0.7, 1.5 + rnd() * 5), rot: rnd() * Math.PI * 2, color: ALGUES[Math.floor(rnd() * ALGUES.length)] });
    }
  }
  return out;
}

/**
 * Entrée d'un récif : un point d'eau libre (assez de fond, hors des blocs) à 16-26 m du centre, du côté
 * de `from` de préférence. Là où l'on revient après un pincement de crabe. Pur.
 */
export function reefEntrance(w: SeaWorld, reef: { x: number; z: number }, from: { x: number; z: number }, field?: RockField): { x: number; y: number; z: number; yaw: number } | null {
  const a0 = Math.atan2(from.z - reef.z, from.x - reef.x);
  for (const dist of [18, 22, 26, 16])
    for (let k = 0; k < 12; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35;
      const x = reef.x + Math.cos(a) * dist;
      const z = reef.z + Math.sin(a) * dist;
      if (!w.wet(x, z)) continue;
      const depth = w.level - w.seabed(x, z);
      if (depth < 2) continue;
      const y = Math.max(w.seabed(x, z) + 1.2, w.level - Math.min(1.5, depth / 2));
      if (field?.hit(x, y, z, 0.6)) continue;
      // Tourné vers le récif (avant = -Z : cap = atan2(-dx, -dz)).
      return { x, y, z, yaw: Math.atan2(-(reef.x - x), -(reef.z - z)) };
    }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Crabes

export interface CrabState {
  x: number;
  z: number;
  /** Orientation du corps ; le crabe avance de côté (le long de son axe x local). */
  yaw: number;
  mode: 'balade' | 'pause' | 'chasse';
  timer: number;
  dir: number;
  hx: number;
  hz: number;
  phase: number;
  /** Après avoir pincé : il se calme un moment. */
  calm: number;
  /** Rayon de son territoire (gardiens : petit). */
  range?: number;
}

export const CRAB = { walk: 0.35, chase: 1.1, see: 5, range: 8, reach: 0.32 };

/** Un pas de crabe. `player` : position de l'animal (null s'il est loin ou hors de l'eau). Pur. */
export function stepCrab(s: CrabState, dt: number, rnd: () => number, ok: (x: number, z: number) => boolean, player: { x: number; y: number; z: number } | null, floorY: number): CrabState {
  let st = { ...s, calm: Math.max(0, s.calm - dt) };
  const near = player && st.calm <= 0 && Math.hypot(player.x - s.x, player.z - s.z) < CRAB.see && player.y - floorY < 2.5;
  if (near) {
    // Chasse : il se tourne de profil vers l'animal et fonce de côté, pinces levées.
    const a = Math.atan2(player!.z - s.z, player!.x - s.x);
    st = { ...st, mode: 'chasse', yaw: -a, dir: 1 };
  } else if (st.mode === 'chasse') st = { ...st, mode: 'pause', timer: 1 + rnd() };
  if (st.mode === 'pause') {
    st.timer -= dt;
    if (st.timer <= 0) st = { ...st, mode: 'balade', timer: 1.5 + rnd() * 3, dir: rnd() < 0.5 ? -1 : 1, yaw: st.yaw + (rnd() - 0.5) * 1.2 };
    return st;
  }
  const speed = st.mode === 'chasse' ? CRAB.chase : CRAB.walk;
  // Axe de côté : (cos yaw, -sin yaw) en x/z (cohérent avec la rotation Y du modèle).
  const dx = Math.cos(st.yaw) * st.dir * speed * dt;
  const dz = -Math.sin(st.yaw) * st.dir * speed * dt;
  let x = st.x + dx;
  let z = st.z + dz;
  // Pas trop loin de chez lui, pas hors de l'eau.
  if (!ok(x, z) || Math.hypot(x - st.hx, z - st.hz) > (st.mode === 'chasse' ? 2 : 1) * (st.range ?? CRAB.range)) {
    x = st.x;
    z = st.z;
    st.dir = -st.dir;
  }
  st.timer -= dt;
  if (st.mode === 'balade' && st.timer <= 0) st = { ...st, mode: 'pause', timer: 0.6 + rnd() * 2.5 };
  return { ...st, x, z, phase: st.phase + dt * speed * 40 };
}

// ---------------------------------------------------------------------------------------------
// Modèles

function vcolor(g: THREE.BufferGeometry, c0: string, c1 = c0, y0 = 0, y1 = 1) {
  const g2 = g.index ? g.toNonIndexed() : g;
  if (g2 !== g) g.dispose();
  const a = new THREE.Color(c0);
  const b = new THREE.Color(c1);
  const pos = g2.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(a).lerp(b, Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0))));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g2.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g2;
}
const merge = (parts: THREE.BufferGeometry[]) => {
  for (const p of parts) {
    p.deleteAttribute('uv');
    if (!p.attributes.normal) p.computeVertexNormals();
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  for (const p of parts) p.dispose();
  return g;
};

/** Algue : ruban vertical (hauteur 1), plus clair au bout ; ondule dans le shader. */
function algueGeometry() {
  const g = new THREE.PlaneGeometry(0.22, 1, 1, 8);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setX(i, pos.getX(i) * (1 - y * 0.6) + Math.sin(y * 7) * 0.04);
    pos.setZ(i, Math.sin(y * 5 + 1) * 0.05);
  }
  const g2 = g.clone();
  g2.rotateY(Math.PI / 2);
  return merge([vcolor(g, '#ffffff', '#cfe8a8', 0, 1), vcolor(g2, '#ffffff', '#cfe8a8', 0, 1)]);
}

function brancheGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(21);
  const grow = (x: number, y: number, z: number, ax: number, az: number, len: number, r: number, depth: number) => {
    const g = new THREE.CylinderGeometry(r * 0.7, r, len, 5);
    g.translate(0, len / 2, 0);
    g.rotateX(ax);
    g.rotateZ(az);
    g.translate(x, y, z);
    parts.push(vcolor(g, '#ffffff'));
    if (depth > 2) return;
    const tip = new THREE.Vector3(0, len, 0).applyEuler(new THREE.Euler(ax, 0, az));
    for (let k = 0; k < 2; k++) grow(x + tip.x, y + tip.y, z + tip.z, ax + (rnd() - 0.5) * 1.1, az + (rnd() - 0.5) * 1.1, len * 0.7, r * 0.7, depth + 1);
  };
  for (let k = 0; k < 3; k++) grow((rnd() - 0.5) * 0.2, 0, (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.8, 0.35, 0.05, 0);
  return merge(parts);
}

function cerveauGeometry() {
  const g = new THREE.IcosahedronGeometry(0.45, 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    // Circonvolutions : sillons sinueux.
    const k = 1 + 0.06 * Math.sin(v.x * 18 + Math.sin(v.z * 12) * 2) * Math.cos(v.z * 15);
    v.multiplyScalar(k);
    v.y = Math.max(-0.05, v.y * 0.7);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.translate(0, 0.1, 0);
  return merge([vcolor(g, '#d8d8d8', '#ffffff', 0, 0.4)]);
}

/** Gorgone (éventail) : disque vertical percé, nervuré. */
function eventailGeometry() {
  const g = new THREE.CircleGeometry(0.6, 16, 0, Math.PI);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 6) * 0.03);
  const stem = new THREE.CylinderGeometry(0.02, 0.03, 0.15, 5);
  stem.translate(0, -0.05, 0);
  g.translate(0, 0.08, 0);
  return merge([vcolor(g, '#ffffff', '#f0f0f0', 0, 0.6), vcolor(stem, '#bbbbbb')]);
}

function tubesGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(5);
  for (let i = 0; i < 6; i++) {
    const h = 0.25 + rnd() * 0.5;
    const g = new THREE.CylinderGeometry(0.06, 0.05, h, 7, 1, true);
    g.translate((rnd() - 0.5) * 0.35, h / 2, (rnd() - 0.5) * 0.35);
    parts.push(vcolor(g, '#cccccc', '#ffffff', 0, h));
  }
  return merge(parts);
}

function rocherGeometry() {
  const g = new THREE.DodecahedronGeometry(0.6, 0);
  g.scale(1.2, 0.6, 1);
  return merge([vcolor(g, '#ffffff')]);
}

/** Bloc de roche corallienne (rayon 1) : bosselé, incrusté de taches roses et mauves, plus clair dessus. */
function blocGeometry(detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = valueNoise(v.x * 2.3 + 7, v.z * 2.3 + v.y * 1.7) * 0.22 + valueNoise(v.x * 6 + 1, v.y * 6 - v.z * 3) * 0.08;
    v.multiplyScalar(0.9 + n);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  const g2 = g.toNonIndexed();
  g.dispose();
  g2.computeVertexNormals();
  const p2 = g2.attributes.position;
  const col = new Float32Array(p2.count * 3);
  const c = new THREE.Color();
  const pink = new THREE.Color('#ffb4c8');
  const mauve = new THREE.Color('#c9a8ff');
  const moss = new THREE.Color('#b8d890');
  for (let i = 0; i < p2.count; i++) {
    const x = p2.getX(i), y = p2.getY(i), z = p2.getZ(i);
    c.setScalar(0.72 + 0.28 * Math.max(0, y)); // dessus plus clair, dessous dans l'ombre
    const n = valueNoise(x * 5 + 3, z * 5 + y * 4);
    if (n > 0.7) c.multiply(pink);
    else if (n < 0.18) c.multiply(mauve);
    else if (y > 0.55 && valueNoise(x * 3, z * 3 + 9) > 0.55) c.multiply(moss);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g2.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g2;
}

/** Poisson de banc : fuseau + queue (longueur 1). */
function smallFishGeometry() {
  const body = new THREE.ConeGeometry(0.16, 0.75, 6);
  body.rotateX(-Math.PI / 2);
  body.scale(0.6, 1, 1);
  body.translate(0, 0, -0.05);
  const head = new THREE.SphereGeometry(0.16, 6, 5);
  head.scale(0.6, 1, 0.9);
  head.translate(0, 0, -0.4);
  const tail = new THREE.BufferGeometry();
  tail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, 0, 0.18, 0.55, 0, -0.18, 0.55], 3));
  return merge([vcolor(body, '#ffffff'), vcolor(head, '#ffffff'), vcolor(tail, '#e8e8e8')]);
}

interface Crab {
  g: THREE.Group;
  legs: THREE.Object3D[];
  claws: THREE.Object3D[];
  s: CrabState;
}

function makeCrab(track: <T extends { dispose(): void }>(x: T) => T, mats: { shell: THREE.Material; dark: THREE.Material; eye: THREE.Material }, size: number): Omit<Crab, 's'> {
  const g = new THREE.Group();
  const body = new THREE.Mesh(track(new THREE.SphereGeometry(1, 12, 8)), mats.shell);
  body.scale.set(size * 0.5, size * 0.18, size * 0.36);
  body.position.y = size * 0.22;
  g.add(body);
  for (const s of [-1, 1]) {
    // Yeux pédonculés.
    const stalk = new THREE.Mesh(track(new THREE.CylinderGeometry(size * 0.02, size * 0.02, size * 0.12, 4)), mats.shell);
    stalk.position.set(s * size * 0.1, size * 0.38, -size * 0.28);
    g.add(stalk);
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(size * 0.035, 6, 4)), mats.eye);
    eye.position.set(s * size * 0.1, size * 0.45, -size * 0.28);
    g.add(eye);
  }
  const legs: THREE.Object3D[] = [];
  const legGeo = track(new THREE.CylinderGeometry(size * 0.025, size * 0.018, size * 0.42, 4));
  legGeo.translate(0, -size * 0.21, 0);
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const hip = new THREE.Group();
      hip.position.set(s * size * 0.42, size * 0.22, (-0.15 + i * 0.12) * size);
      hip.rotation.z = s * 1.1;
      const leg = new THREE.Mesh(legGeo, mats.shell);
      hip.add(leg);
      g.add(hip);
      legs.push(hip);
    }
  const claws: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * size * 0.3, size * 0.25, -size * 0.32);
    const fore = new THREE.Mesh(track(new THREE.CylinderGeometry(size * 0.04, size * 0.05, size * 0.3, 5)), mats.shell);
    fore.rotation.x = Math.PI / 2;
    fore.position.z = -size * 0.15;
    arm.add(fore);
    const pince = new THREE.Mesh(track(new THREE.SphereGeometry(size * 0.12, 8, 6)), mats.shell);
    pince.scale.set(0.8, 0.6, 1.3);
    pince.position.z = -size * 0.36;
    arm.add(pince);
    const tip = new THREE.Mesh(track(new THREE.ConeGeometry(size * 0.04, size * 0.14, 4)), mats.dark);
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -size * 0.5;
    arm.add(tip);
    arm.rotation.y = s * 0.35;
    g.add(arm);
    claws.push(arm);
  }
  return { g, legs, claws };
}

export interface Seabed {
  /** Renvoie `pinched: true` si un crabe vient de toucher l'animal. */
  update(dt: number, player: { x: number; y: number; z: number }, cameraUnderwater: boolean): { pinched: boolean };
  /** Crabes (inspection, tests). */
  readonly crabs: CrabState[];
  /** Centres des récifs (inspection). */
  readonly reefs: { x: number; z: number }[];
  /** Blocs des récifs : collisions de l'animal et de la caméra. */
  readonly field: RockField;
  /** Coins des récifs : milieu des tunnels, culs-de-sac (missions). */
  readonly spots: ReefSpot[];
  /** Ajoute des crabes gardiens (petit territoire) ; renvoie de quoi les retirer. */
  addCrabs(points: { x: number; z: number }[], range: number): () => void;
}

export function buildSeabed(scene: THREE.Scene, w: SeaWorld, track: <T extends { dispose(): void }>(x: T) => T, opts: { mobile: boolean }): Seabed {
  const layouts = reefLayouts(w);
  const field = new RockField(layouts.flatMap((l) => l.rocks));
  const spots = layouts.flatMap((l) => l.spots);
  const props = seabedPlacements(w, opts.mobile ? 0.6 : 1, undefined, field);
  const time = { value: 0 };
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const groups: THREE.Object3D[] = [];
  const kinds: [SeaKind, () => THREE.BufferGeometry][] = [
    ['algue', algueGeometry],
    ['branche', brancheGeometry],
    ['cerveau', cerveauGeometry],
    ['eventail', eventailGeometry],
    ['tubes', tubesGeometry],
    ['rocher', rocherGeometry],
  ];
  // Tout est rangé par cases de 40 m : chaque case est un dessin à part, que Three.js ne dessine pas hors champ,
  // et que l'on cache au-delà de ce que laisse voir l'eau (brouillard). Sinon les ~4 000 blocs des récifs
  // seraient dessinés en permanence, même depuis la plage.
  const CELL = 40;
  const chunks: { mesh: THREE.Object3D; x: number; z: number; r: number }[] = [];
  const byCell = <T extends { x: number; z: number }>(items: T[]) => {
    const m = new Map<string, T[]>();
    for (const it of items) {
      const k = `${Math.floor(it.x / CELL)},${Math.floor(it.z / CELL)}`;
      const l = m.get(k);
      if (l) l.push(it);
      else m.set(k, [it]);
    }
    return [...m.values()];
  };
  const addChunk = (inst: THREE.InstancedMesh, pad: number) => {
    inst.computeBoundingSphere();
    const bs = inst.boundingSphere!;
    bs.radius += pad; // les algues ondulent hors de leur boîte
    scene.add(inst);
    groups.push(inst);
    chunks.push({ mesh: inst, x: bs.center.x, z: bs.center.z, r: bs.radius });
  };
  for (const [kind, make] of kinds) {
    const all = props.filter((p) => p.kind === kind);
    if (!all.length) continue;
    const geo = track(make());
    const mat = track(new THREE.MeshLambertMaterial({ vertexColors: true, side: kind === 'algue' || kind === 'eventail' || kind === 'tubes' ? THREE.DoubleSide : THREE.FrontSide }));
    if (kind === 'algue' || kind === 'eventail') {
      // Ondulation dans le courant (dans le shader : rien à recalculer côté processeur).
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
            float k = position.y * position.y;
            transformed.x += sin(uTime * 1.1 + ph + position.y * 2.2) * 0.16 * k;
            transformed.z += cos(uTime * 0.8 + ph * 1.3 + position.y * 1.7) * 0.1 * k;`,
          );
      };
      mat.customProgramCacheKey = () => 'courant';
    }
    addCaustics(mat);
    for (const list of byCell(all)) {
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((p, i) => {
        dummy.position.set(p.x, p.y - 0.05, p.z);
        dummy.rotation.set(0, p.rot, 0);
        // Les algues : échelle verticale = leur hauteur.
        if (kind === 'algue') dummy.scale.set(1, p.s, 1);
        else dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, tint.set(p.color));
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.userData.noWeb = kind === 'algue';
      addChunk(inst, kind === 'algue' ? 1 : 0.2);
    }
  }

  // --- Blocs des récifs (une seule géométrie, instanciée par case, teinte par bloc).
  if (field.rocks.length) {
    const ROCK = ['#8c7466', '#7a6a74', '#9a8574', '#6f6a60', '#a38a80', '#86707a'];
    const rockGeo = track(blocGeometry(opts.mobile ? 1 : 2));
    const rockMat = addCaustics(track(new THREE.MeshLambertMaterial({ vertexColors: true })));
    for (const list of byCell(field.rocks)) {
      const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, list.length);
      list.forEach((k, i) => {
        dummy.position.set(k.x, k.y, k.z);
        dummy.rotation.set(0, k.tint * 13, 0); // seulement autour de la verticale : le dessus reste clair
        dummy.scale.set(k.r * 1.05, k.r * 0.95, k.r * 1.05);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
        rockMesh.setColorAt(i, tint.set(ROCK[Math.floor(k.tint * ROCK.length)]));
      });
      rockMesh.instanceMatrix.needsUpdate = true;
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
      addChunk(rockMesh, 0);
    }
  }

  // --- Bancs de poissons : chaque banc suit un centre qui tourne lentement ; chaque poisson a sa place
  // dans le banc (ellipsoïde), ondule, et s'écarte quand l'animal approche.
  const reefs = reefCenters(w);
  const rnd = mulberry32(0xf15);
  const nSchools = Math.min(reefs.length, opts.mobile ? 5 : 8);
  const perSchool = opts.mobile ? 14 : 24;
  const schoolColors = ['#c8d4e0', '#f2c230', '#5aa8e8', '#ff8a4a', '#e8e8f0', '#7ad0b0', '#f06a8a', '#b0c0ff'];
  const fishInst = new THREE.InstancedMesh(track(smallFishGeometry()), track(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), Math.max(1, nSchools * perSchool));
  fishInst.frustumCulled = false;
  const schools = Array.from({ length: nSchools }, (_, i) => {
    const r = reefs[i];
    const depth = w.level - w.seabed(r.x, r.z);
    return {
      cx: r.x,
      cz: r.z,
      depth,
      rad: 8 + rnd() * 10,
      speed: (0.12 + rnd() * 0.12) * (rnd() < 0.5 ? -1 : 1),
      a: rnd() * Math.PI * 2,
      size: 0.12 + rnd() * 0.14,
      hidden: false,
      fish: Array.from({ length: perSchool }, () => ({ ox: (rnd() - 0.5) * 3, oy: (rnd() - 0.5) * 1.2, oz: (rnd() - 0.5) * 3, ph: rnd() * 6.28, push: new THREE.Vector3() })),
    };
  });
  schools.forEach((s, i) => s.fish.forEach((_, k) => fishInst.setColorAt(i * perSchool + k, tint.set(schoolColors[i % schoolColors.length]))));
  if (fishInst.instanceColor) fishInst.instanceColor.needsUpdate = true;
  scene.add(fishInst);

  // --- Crabes
  const ok = (x: number, z: number) => w.wet(x, z) && w.level - w.seabed(x, z) > 0.4 && !field.hit(x, w.seabed(x, z) + 0.15, z, 0.12);
  const shell = track(new THREE.MeshLambertMaterial({ color: '#d2452a', flatShading: true }));
  const dark = track(new THREE.MeshLambertMaterial({ color: '#2a1a14' }));
  const eye = track(new THREE.MeshLambertMaterial({ color: '#0a0a0a' }));
  const crabs: Crab[] = [];
  const crnd = mulberry32(0xc4ab);
  const nCrabs = opts.mobile ? 8 : 14;
  for (let i = 0; i < nCrabs; i++) {
    // Près d'un récif, ou sur le sable peu profond.
    const r = reefs[i % Math.max(1, reefs.length)] ?? { x: -60, z: 0 };
    let x = r.x;
    let z = r.z;
    for (let t = 0; t < 30; t++) {
      x = r.x + (crnd() - 0.5) * 26;
      z = r.z + (crnd() - 0.5) * 26;
      if (ok(x, z) && w.level - w.seabed(x, z) > 1) break;
    }
    const m = makeCrab(track, { shell, dark, eye }, 0.18 + crnd() * 0.1);
    scene.add(m.g);
    crabs.push({ ...m, s: { x, z, yaw: crnd() * 6.28, mode: 'pause', timer: crnd() * 3, dir: 1, hx: x, hz: z, phase: 0, calm: 0 } });
  }
  const addCrabs = (points: { x: number; z: number }[], range: number) => {
    const added: Crab[] = [];
    for (const p of points) {
      const m = makeCrab(track, { shell, dark, eye }, 0.24 + crnd() * 0.06);
      scene.add(m.g);
      const c: Crab = { ...m, s: { x: p.x, z: p.z, yaw: crnd() * 6.28, mode: 'pause', timer: crnd() * 2, dir: 1, hx: p.x, hz: p.z, phase: 0, calm: 0, range } };
      crabs.push(c);
      added.push(c);
    }
    return () => {
      for (const c of added) {
        scene.remove(c.g);
        const i = crabs.indexOf(c);
        if (i >= 0) crabs.splice(i, 1);
      }
    };
  };

  // --- Bulles et particules en suspension autour de la caméra quand elle est sous l'eau.
  const nB = opts.mobile ? 120 : 260;
  const bPos = new Float32Array(nB * 3);
  const bData = Array.from({ length: nB }, () => [(rnd() - 0.5) * 16, (rnd() - 0.5) * 10, (rnd() - 0.5) * 16, rnd()]);
  const bGeo = track(new THREE.BufferGeometry());
  bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  const moteMat = track(new THREE.PointsMaterial({ color: '#e8fbff', size: 0.04, transparent: true, opacity: 0.6, depthWrite: false }));
  // Une particule collée à la caméra deviendrait un gros carré : taille plafonnée à l'écran.
  moteMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', 'gl_PointSize = min(gl_PointSize, 4.0);\n#include <fog_vertex>');
  };
  const motes = new THREE.Points(bGeo, moteMat);
  motes.frustumCulled = false;
  scene.add(motes);

  const cam = new THREE.Vector3();
  let t = 0;
  return {
    reefs,
    field,
    spots,
    addCrabs,
    get crabs() {
      return crabs.map((c) => c.s);
    },
    update(dt, player, cameraUnderwater) {
      t += dt;
      time.value = t;
      const playerUnder = player.y < w.level;
      // Ce que laisse voir l'eau : ~50 m dessous (brouillard), un peu plus depuis la surface ; rien de haut.
      const range = cameraUnderwater ? 50 : player.y < 20 ? 60 : 0;
      for (const c of chunks) c.mesh.visible = range > 0 && Math.hypot(c.x - player.x, c.z - player.z) < range + c.r;
      // Bancs (les lointains ne sont ni calculés ni dessinés).
      let k = 0;
      for (const s of schools) {
        if (range === 0 || Math.hypot(s.cx - player.x, s.cz - player.z) > range + s.rad + 6) {
          if (!s.hidden) {
            dummy.scale.setScalar(0);
            dummy.updateMatrix();
            for (let i = 0; i < s.fish.length; i++) fishInst.setMatrixAt(k + i, dummy.matrix);
            s.hidden = true;
          }
          k += s.fish.length;
          continue;
        }
        s.hidden = false;
        s.a += s.speed * dt * (6 / s.rad);
        const cx = s.cx + Math.cos(s.a) * s.rad;
        const cz = s.cz + Math.sin(s.a) * s.rad;
        const cy = w.level - s.depth * 0.5;
        const heading = s.a + (s.speed > 0 ? Math.PI / 2 : -Math.PI / 2);
        for (const f of s.fish) {
          const wob = Math.sin(t * 1.3 + f.ph);
          let x = cx + f.ox + Math.cos(t * 0.7 + f.ph) * 0.4;
          let y = cy + f.oy + wob * 0.2;
          let z = cz + f.oz + Math.sin(t * 0.6 + f.ph) * 0.4;
          // L'animal approche : le poisson s'écarte (et revient doucement à sa place ensuite).
          const dx = x + f.push.x - player.x;
          const dy = y + f.push.y - player.y;
          const dz = z + f.push.z - player.z;
          const d = Math.hypot(dx, dy, dz);
          if (playerUnder && d < 2.5) f.push.addScaledVector(new THREE.Vector3(dx, dy, dz).normalize(), (2.5 - d) * 4 * dt);
          f.push.multiplyScalar(Math.max(0, 1 - dt * 0.6));
          x += f.push.x;
          y = Math.min(w.level - 0.3, Math.max(w.seabed(x, z) + 0.3, y + f.push.y));
          z += f.push.z;
          dummy.position.set(x, y, z);
          dummy.rotation.set(0, -heading + Math.PI + Math.sin(t * 8 + f.ph) * 0.15, 0);
          dummy.scale.setScalar(s.size);
          dummy.updateMatrix();
          fishInst.setMatrixAt(k++, dummy.matrix);
        }
      }
      fishInst.instanceMatrix.needsUpdate = true;
      // Crabes.
      let pinched = false;
      for (const c of crabs) {
        const dc = Math.hypot(c.s.x - player.x, c.s.z - player.z);
        c.g.visible = range > 0 && dc < Math.min(range, 45);
        if (dc > 80) continue; // loin de tout regard : il attend
        const floor = w.seabed(c.s.x, c.s.z);
        c.s = stepCrab(c.s, dt, crnd, ok, playerUnder ? player : null, floor);
        const y = w.seabed(c.s.x, c.s.z);
        c.g.position.set(c.s.x, y, c.s.z);
        c.g.rotation.y = c.s.yaw;
        const walking = c.s.mode !== 'pause';
        c.legs.forEach((l, i) => (l.rotation.x = walking ? Math.sin(c.s.phase + i * 1.3) * 0.5 : 0));
        c.claws.forEach((cl, i) => {
          cl.rotation.x = c.s.mode === 'chasse' ? -0.6 + Math.sin(t * 10 + i) * 0.25 : Math.sin(t * 1.5 + i) * 0.1;
        });
        if (playerUnder && c.s.calm <= 0 && Math.hypot(player.x - c.s.x, player.y - (y + 0.08), player.z - c.s.z) < CRAB.reach) {
          pinched = true;
          c.s = { ...c.s, calm: 4, mode: 'pause', timer: 2 };
        }
      }
      // Particules autour de la caméra.
      motes.visible = cameraUnderwater;
      if (cameraUnderwater) {
        cam.set(player.x, player.y, player.z);
        for (let i = 0; i < nB; i++) {
          const b = bData[i];
          b[1] += dt * (0.15 + b[3] * 0.3);
          if (b[1] > 5) b[1] -= 10;
          const y = Math.min(w.level - 0.05, cam.y + b[1]);
          bPos.set([cam.x + b[0] + Math.sin(t + i) * 0.2, y, cam.z + b[2]], i * 3);
        }
        bGeo.attributes.position.needsUpdate = true;
      }
      return { pinched };
    },
  };
}
