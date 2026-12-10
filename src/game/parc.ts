// Carte « Le parc » (remplace l'ancien jardin) : un grand parc public.
//   - pelouses vallonnées tondues en bandes, allées de sable qui font le tour du lac et traversent le parc ;
//   - un lac au contour irrégulier avec une petite île (saule), des canards ;
//   - bosquets d'arbres, massifs de fleurs, bancs, lampadaires, un kiosque à musique ;
//   - un bosquet épais dans un coin, où se cache un cerf (faune.ts : `hidden`) ;
//   - des chiens qui courent sur les pelouses (ils jouent, ils ne fuient pas).
// Fonctions pures (testées) : `parcHeight`, `onPath`, `inLake`, `parcPlacements`, `PARC`.
import * as THREE from 'three';
import { addWind } from './vent';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, valueNoise } from './terrain';

export const PARC = {
  /** Lac : centre, rayon moyen (m) ; l'île au milieu. */
  lake: { x: 40, z: -70, r: 46 },
  island: { x: 48, z: -76, r: 7 },
  /** Bosquet du cerf (coin nord-ouest), rayon (m). */
  thicket: { x: -150, z: -135, r: 26 },
  /** Kiosque à musique. */
  kiosque: { x: -45, z: 25 },
  /** Départ : sur la pelouse, face au lac. */
  spawn: { x: 10, z: 30, yaw: 0.35 },
  pathHalf: 2.2,
};

/** Rayon du lac dans la direction `a` (contour irrégulier). */
function lakeRadius(a: number): number {
  return PARC.lake.r * (1 + 0.18 * Math.sin(a * 3 + 0.7) + 0.1 * Math.sin(a * 5 + 2.1));
}

/** Distance signée au bord du lac (< 0 dans l'eau). */
export function lakeEdge(x: number, z: number): number {
  const dx = x - PARC.lake.x;
  const dz = z - PARC.lake.z;
  return Math.hypot(dx, dz) - lakeRadius(Math.atan2(dz, dx));
}

export const inLake = (x: number, z: number) => lakeEdge(x, z) < 0 && Math.hypot(x - PARC.island.x, z - PARC.island.z) > PARC.island.r;

/** Allées : une boucle autour du lac (à 9 m du bord) et deux grandes allées droites qui se croisent au kiosque. */
export function pathDistance(x: number, z: number): number {
  const loop = Math.abs(lakeEdge(x, z) - 9);
  // Allée est-ouest (légèrement courbe) et allée nord-sud.
  const ew = Math.abs(z - (PARC.kiosque.z + Math.sin(x * 0.012) * 18));
  const ns = Math.abs(x - (PARC.kiosque.x + Math.sin(z * 0.01 + 1) * 14));
  const kiosk = Math.max(0, Math.hypot(x - PARC.kiosque.x, z - PARC.kiosque.z) - 9);
  return Math.min(loop, ew, ns, kiosk);
}

export const onPath = (x: number, z: number) => pathDistance(x, z) < PARC.pathHalf;

/** Hauteur du sol du parc (pure). */
export function parcHeight(x: number, z: number): number {
  // Douces ondulations, plus marquées loin du centre (buttes boisées sur les bords).
  const r = Math.hypot(x, z);
  // Toujours au-dessus de l'eau (≥ ~0,8 m), sauf le lac.
  let y = 3.2 + Math.sin(x * 0.017) * Math.cos(z * 0.014) * 2 + Math.sin(x * 0.041 + 1.3) * Math.sin(z * 0.037) * 0.5 + Math.max(0, r - 200) * 0.06;
  // Le lac : berges en pente douce jusqu'à 2 m de fond.
  const e = lakeEdge(x, z);
  const lakeK = Math.min(1, Math.max(0, -e / 12));
  const bank = Math.min(1, Math.max(0, e / 10));
  y = y * Math.min(1, Math.max(0.15, bank)) + 0.45 * (1 - bank);
  y -= lakeK * 2.4 + (e < 0 ? 0.6 : 0);
  // L'île remonte au-dessus de l'eau.
  const di = Math.hypot(x - PARC.island.x, z - PARC.island.z);
  if (di < PARC.island.r + 4) y = Math.max(y, 0.9 * (1 - Math.max(0, di - PARC.island.r) / 4) + 0.15);
  // Allées : on lisse le sol (pas de bosses sous le sable).
  return y;
}

// ---------------------------------------------------------------------------------------------
// Placements (purs)

export interface ParcProp {
  kind: 'arbre' | 'sapin' | 'saule' | 'buisson' | 'fleurs' | 'banc' | 'lampadaire';
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
  color?: string;
}

const LEAF = ['#3f7d32', '#4f8f3a', '#5b9b3c', '#6a9e3e', '#7a6e2e'];
const FLOWERS = ['#e0507a', '#f2c230', '#b062d0', '#f08a3a', '#ffffff'];

/** Bosquets, arbres isolés, massifs de fleurs, bancs le long des allées, lampadaires. */
export function parcPlacements(factor = 1): ParcProp[] {
  const rnd = mulberry32(0x9a2c);
  const out: ParcProp[] = [];
  const free = (x: number, z: number, margin: number) =>
    lakeEdge(x, z) > margin && pathDistance(x, z) > PARC.pathHalf + margin && Math.hypot(x - PARC.kiosque.x, z - PARC.kiosque.z) > 14;
  const tree = (x: number, z: number, big = 1) => {
    const k = rnd();
    out.push({
      kind: k < 0.22 ? 'sapin' : 'arbre',
      x,
      y: parcHeight(x, z),
      z,
      s: (0.8 + rnd() * 0.6) * big,
      rot: rnd() * Math.PI * 2,
      color: LEAF[Math.floor(rnd() * LEAF.length)],
    });
  };
  // Bosquets : groupes d'arbres, plus nombreux vers les bords (les grandes pelouses restent dégagées au centre).
  const clumps = Math.round(26 * factor);
  for (let c = 0; c < clumps; c++) {
    const a = rnd() * Math.PI * 2;
    const r = 90 + Math.sqrt(rnd()) * 210;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const n = 4 + Math.floor(rnd() * 8);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 30;
      const z = cz + (rnd() - 0.5) * 30;
      if (free(x, z, 3) && Math.hypot(x - PARC.thicket.x, z - PARC.thicket.z) > PARC.thicket.r + 6) tree(x, z);
    }
  }
  // Grands arbres isolés sur les pelouses, et une rangée le long de l'allée est-ouest.
  for (let i = 0; i < 40 * factor; i++) {
    const x = (rnd() - 0.5) * 360;
    const z = (rnd() - 0.5) * 360;
    if (free(x, z, 5)) tree(x, z, 1.3);
  }
  for (let x = -220; x <= 220; x += 22) {
    for (const side of [-1, 1]) {
      const z = PARC.kiosque.z + Math.sin(x * 0.012) * 18 + side * 6;
      if (free(x, z, 1)) tree(x, z, 1.1);
    }
  }
  // Le bosquet du cerf : une couronne serrée d'arbres et de buissons, avec une petite clairière au milieu.
  const T = PARC.thicket;
  for (let i = 0; i < 70 * Math.max(0.7, factor); i++) {
    const a = rnd() * Math.PI * 2;
    const r = 7 + rnd() * (T.r - 7);
    const x = T.x + Math.cos(a) * r;
    const z = T.z + Math.sin(a) * r;
    if (rnd() < 0.55) tree(x, z, 0.9);
    else out.push({ kind: 'buisson', x, y: parcHeight(x, z), z, s: 1 + rnd() * 0.8, rot: rnd() * 6.28, color: '#3f6f2e' });
  }
  // Saule pleureur sur l'île et au bord du lac.
  out.push({ kind: 'saule', x: PARC.island.x, y: parcHeight(PARC.island.x, PARC.island.z), z: PARC.island.z, s: 1.2, rot: 0 });
  for (let i = 0; i < 5; i++) {
    const a = rnd() * Math.PI * 2;
    const r = lakeRadius(a) + 4 + rnd() * 3;
    const x = PARC.lake.x + Math.cos(a) * r;
    const z = PARC.lake.z + Math.sin(a) * r;
    if (pathDistance(x, z) > PARC.pathHalf + 1.5) out.push({ kind: 'saule', x, y: parcHeight(x, z), z, s: 0.9 + rnd() * 0.3, rot: rnd() * 6.28 });
  }
  // Massifs de fleurs (ronds) le long des allées et autour du kiosque.
  for (let i = 0; i < 60 * factor; i++) {
    const x = (rnd() - 0.5) * 300;
    const z = (rnd() - 0.5) * 300;
    const d = pathDistance(x, z);
    if (d > PARC.pathHalf + 1 && d < PARC.pathHalf + 5 && lakeEdge(x, z) > 2)
      out.push({ kind: 'fleurs', x, y: parcHeight(x, z), z, s: 0.8 + rnd() * 0.8, rot: rnd() * 6.28, color: FLOWERS[Math.floor(rnd() * FLOWERS.length)] });
  }
  // Bancs (face à l'allée) et lampadaires, régulièrement le long de la boucle du lac.
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const r = lakeRadius(a) + 9 + PARC.pathHalf + (k % 2 ? 1.2 : 0.9);
    const x = PARC.lake.x + Math.cos(a) * r;
    const z = PARC.lake.z + Math.sin(a) * r;
    // Le banc regarde vers le lac.
    const rot = Math.atan2(-(PARC.lake.x - x), -(PARC.lake.z - z));
    out.push({ kind: k % 2 ? 'lampadaire' : 'banc', x, y: parcHeight(x, z), z, s: 1, rot });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Couleurs du sol : pelouse tondue en bandes, allées de sable, berges, terre sous les bosquets.

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
const mix = (a: RGB, b: RGB, t: number): RGB => {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const LAWN_A = hex('#7dbb4f');
const LAWN_B = hex('#6aa843');
const PATH = hex('#d8c49a');
const BANK = hex('#8f8a5a');
const MUD = hex('#6b5a3c');
const WILD = hex('#5f8f3c');

export function parcColor(x: number, y: number, z: number): RGB {
  const n = valueNoise(x * 0.08, z * 0.08);
  const p = pathDistance(x, z);
  if (p < PARC.pathHalf) return mix(PATH, [PATH[0] * 0.9, PATH[1] * 0.9, PATH[2] * 0.88], n);
  const e = lakeEdge(x, z);
  if (e < 2.5 && Math.hypot(x - PARC.island.x, z - PARC.island.z) > PARC.island.r) return e < 0 ? MUD : mix(MUD, BANK, e / 2.5);
  if (Math.hypot(x - PARC.thicket.x, z - PARC.thicket.z) < PARC.thicket.r + 4) return mix(WILD, MUD, n * 0.5);
  // Bandes de tonte (orientées selon l'axe nord-sud), herbe plus sauvage loin du centre.
  const stripe = (((Math.floor((x + z * 0.15) / 9) % 2) + 2) % 2) === 0;
  const lawn = mix(stripe ? LAWN_A : LAWN_B, WILD, Math.max(0, Math.hypot(x, z) - 180) / 80);
  return mix(lawn, [lawn[0] * 0.9, lawn[1] * 0.93, lawn[2] * 0.85], n * 0.7);
}

// ---------------------------------------------------------------------------------------------
// Mobilier et végétation (instances)

function paint(g0: THREE.BufferGeometry, color: string, color2 = color, y0 = 0, y1 = 1) {
  const g = g0.index ? g0.toNonIndexed() : g0;
  if (g !== g0) g0.dispose();
  const a = new THREE.Color(color);
  const b = new THREE.Color(color2);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(a).lerp(b, Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0))));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const merge = (parts: THREE.BufferGeometry[]) => {
  for (const p of parts) p.deleteAttribute('uv');
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  for (const p of parts) p.dispose();
  return g;
};

/** Banc : lattes de bois sur pieds en fonte (1,8 m). */
function bancGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.BoxGeometry(1.8, 0.05, 0.12);
    s.translate(0, 0.45, -0.12 + i * 0.14);
    parts.push(paint(s, '#9a6a3c'));
  }
  for (let i = 0; i < 2; i++) {
    const s = new THREE.BoxGeometry(1.8, 0.12, 0.04);
    s.rotateX(-0.25);
    s.translate(0, 0.62 + i * 0.16, 0.2 + i * 0.04);
    parts.push(paint(s, '#9a6a3c'));
  }
  for (const x of [-0.75, 0.75]) {
    const l = new THREE.BoxGeometry(0.06, 0.9, 0.5);
    l.translate(x, 0.45, 0.05);
    parts.push(paint(l, '#2c3a30'));
  }
  return merge(parts);
}

/** Lampadaire de parc : mât vert foncé, lanterne (4 m). */
function lampadaireGeometry() {
  const mast = new THREE.CylinderGeometry(0.06, 0.1, 4, 6);
  mast.translate(0, 2, 0);
  const lamp = new THREE.CylinderGeometry(0.25, 0.15, 0.45, 6);
  lamp.translate(0, 4.15, 0);
  const cap = new THREE.ConeGeometry(0.32, 0.25, 6);
  cap.translate(0, 4.5, 0);
  return merge([paint(mast, '#25352b'), paint(lamp, '#fff2c0'), paint(cap, '#25352b')]);
}

function arbreGeometry() {
  const trunk = new THREE.CylinderGeometry(0.28, 0.42, 4, 6);
  trunk.translate(0, 2, 0);
  const parts = [paint(trunk, '#6b4a2e')];
  const rnd = mulberry32(3);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.IcosahedronGeometry(2.2 + rnd() * 0.8, 0);
    b.translate((rnd() - 0.5) * 2.6, 5.2 + rnd() * 1.8, (rnd() - 0.5) * 2.6);
    parts.push(paint(b, '#ffffff', '#e8f0e0', 3, 8));
  }
  return merge(parts);
}

function sapinGeometry() {
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 2, 5);
  trunk.translate(0, 1, 0);
  const parts = [paint(trunk, '#5a3e26')];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.ConeGeometry(2.4 - i * 0.6, 3, 7);
    c.translate(0, 3 + i * 1.8, 0);
    parts.push(paint(c, '#e0ead8', '#ffffff', 2, 8));
  }
  return merge(parts);
}

/** Saule pleureur : tronc court, dôme de branches retombantes (longs rideaux). */
function sauleGeometry() {
  const trunk = new THREE.CylinderGeometry(0.4, 0.6, 3.5, 6);
  trunk.translate(0, 1.75, 0);
  const parts = [paint(trunk, '#6b5236')];
  const dome = new THREE.SphereGeometry(4.5, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const pos = dome.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // Les bords descendent en rideau, avec des mèches irrégulières.
    const y = pos.getY(i);
    if (y < 2.5) pos.setY(i, y - (2.5 - y) * 1.2 - (Math.sin(i * 7.3) + 1) * 0.4);
  }
  dome.translate(0, 4.2, 0);
  parts.push(paint(dome, '#8fb04a', '#6e9a3e', 0, 8));
  return merge(parts);
}

function buissonGeometry() {
  const rnd = mulberry32(8);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.IcosahedronGeometry(0.9 + rnd() * 0.4, 0);
    g.translate((rnd() - 0.5) * 1.4, 0.7, (rnd() - 0.5) * 1.4);
    parts.push(paint(g, '#ffffff', '#e8efe0', 0, 1.6));
  }
  return merge(parts);
}

/** Massif de fleurs : bordure de terre et touffes de fleurs (couleur par instance). */
function fleursGeometry() {
  const earth = new THREE.CylinderGeometry(1.6, 1.7, 0.2, 10);
  earth.translate(0, 0.05, 0);
  const parts = [paint(earth, '#6b5236')];
  const rnd = mulberry32(12);
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 1.35;
    const f = new THREE.IcosahedronGeometry(0.22, 0);
    f.translate(Math.cos(a) * r, 0.35 + rnd() * 0.15, Math.sin(a) * r);
    parts.push(paint(f, '#ffffff'));
    const leaf = new THREE.IcosahedronGeometry(0.2, 0);
    leaf.translate(Math.cos(a) * r, 0.18, Math.sin(a) * r);
    parts.push(paint(leaf, '#3f7d32'));
  }
  return merge(parts);
}

/** Kiosque à musique : socle, colonnes, toit octogonal. */
function buildKiosque(scene: THREE.Scene, track: <T extends { dispose(): void }>(x: T) => T, y: number) {
  const g = new THREE.Group();
  const white = track(new THREE.MeshLambertMaterial({ color: '#f2efe6', flatShading: true }));
  const roof = track(new THREE.MeshLambertMaterial({ color: '#2f6a5a', flatShading: true }));
  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(6.5, 7, 1, 8)), white);
  base.position.y = 0.5;
  g.add(base);
  const col = track(new THREE.CylinderGeometry(0.15, 0.15, 3.6, 6));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = new THREE.Mesh(col, white);
    c.position.set(Math.cos(a) * 5.6, 2.8, Math.sin(a) * 5.6);
    g.add(c);
  }
  const r = new THREE.Mesh(track(new THREE.ConeGeometry(7.4, 2.6, 8)), roof);
  r.position.y = 5.9;
  g.add(r);
  const top = new THREE.Mesh(track(new THREE.SphereGeometry(0.35, 8, 6)), white);
  top.position.y = 7.3;
  g.add(top);
  g.position.set(PARC.kiosque.x, y, PARC.kiosque.z);
  scene.add(g);
}

/**
 * Construit le parc sur le relief déjà créé : couleurs du sol (pelouses, allées, berges), mobilier, fleurs,
 * kiosque, et en style standard les arbres (en mode réaliste, ils viennent des arbres réalistes).
 */
export function buildParc(
  scene: THREE.Scene,
  ground: THREE.Mesh,
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { mobile: boolean; realistic: boolean },
) {
  let geo = ground.geometry as THREE.BufferGeometry;
  if (!opts.realistic && geo.index) {
    // Couleur par facette : il faut des triangles indépendants.
    const flat = track(geo.toNonIndexed());
    geo.dispose();
    flat.computeVertexNormals();
    ground.geometry = flat;
    geo = flat;
  }
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  if (!opts.realistic) {
    // Facettes : une couleur par triangle (style low-poly) ; le maillage est déjà non indexé.
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const c = parcColor(x, y, z);
      for (let k = 0; k < 3; k++) col.set(c, (i + k) * 3);
    }
  } else {
    // Mode réaliste : l'herbe vient de la texture ; on marque seulement les allées et les berges (pathMask).
    const mask = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const p = pathDistance(x, z);
      const e = lakeEdge(x, z);
      const onIsland = Math.hypot(x - PARC.island.x, z - PARC.island.z) < PARC.island.r;
      mask[i] = p < PARC.pathHalf + 0.6 ? 1 : e < 2.5 && !onIsland ? 0.5 : 0;
    }
    geo.setAttribute('pathMask', new THREE.BufferAttribute(mask, 1));
  }
  if (!opts.realistic) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = ground.material as THREE.MeshLambertMaterial;
  if (!opts.realistic) {
    m.color.set('#ffffff');
    m.vertexColors = true;
    m.needsUpdate = true;
  }

  const props = parcPlacements(opts.mobile ? 0.7 : 1);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const rnd = mulberry32(77);
  const kinds: [ParcProp['kind'], () => THREE.BufferGeometry][] = [
    ['banc', bancGeometry],
    ['lampadaire', lampadaireGeometry],
    ['fleurs', fleursGeometry],
    ['buisson', buissonGeometry],
    ['saule', sauleGeometry],
  ];
  // Arbres : en mode réaliste, les arbres réalistes (world.ts → placements) les remplacent.
  if (!opts.realistic) kinds.push(['arbre', arbreGeometry], ['sapin', sapinGeometry]);
  for (const [kind, make] of kinds) {
    const list = props.filter((p) => p.kind === kind);
    if (!list.length) continue;
    const g = track(make());
    const mat = track(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    // Feuillages au vent (le tronc, en bas, ne bouge pas).
    if (kind === 'arbre') addWind(mat, { base: 3, top: 8, amp: 0.35 });
    else if (kind === 'sapin') addWind(mat, { base: 1.5, top: 9, amp: 0.25 });
    else if (kind === 'saule') addWind(mat, { base: 2, top: 9, amp: 0.45 });
    else if (kind === 'buisson') addWind(mat, { base: 0, top: 1.5, amp: 0.06 });
    const inst = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.05, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      if (p.color) tint.set(p.color);
      else tint.setRGB(1, 1, 1);
      if (kind === 'arbre' || kind === 'sapin' || kind === 'buisson') tint.multiplyScalar(0.9 + rnd() * 0.2);
      if (kind === 'sapin') tint.set('#2f5d34').multiplyScalar(0.9 + rnd() * 0.2);
      inst.setColorAt(i, tint);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = kind !== 'fleurs';
    scene.add(inst);
  }
  buildKiosque(scene, track, parcHeight(PARC.kiosque.x, PARC.kiosque.z) - 0.4);
}
