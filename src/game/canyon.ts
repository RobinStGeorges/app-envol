// Carte « Grand Canyon » : un labyrinthe de gorges creusées dans un plateau de grès rouge.
//   - le plan du labyrinthe (`canyonMaze`, pur, testé) : grille de 11 × 11 cases de 40 m, couloirs tracés par
//     un parcours en profondeur depuis le centre (tout est relié), plus quelques passages en plus pour faire
//     des boucles ;
//   - le relief (`canyonHeight`, pur) : fond de gorge sablonneux à 3 m, couloirs de 20 m de large au moins
//     (on y vole sans peine), falaises en gradins (strates) jusqu'au plateau à ~62 m ; les couloirs ondulent ;
//   - au centre, une oasis : grande place ronde, mare (sous le niveau de l'eau), herbe et palmiers ;
//   - `buildCanyon` : couleurs des strates, cactus, palmiers, buissons, blocs, ciel et mesas lointaines.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, valueNoise } from './terrain';

export const CANYON = {
  /** Taille d'une case du labyrinthe (m) et nombre de cases par côté (impair : une case au centre). */
  cell: 40,
  n: 11,
  /** Demi-largeur des couloirs (m) au fond, et largeur des falaises (m). */
  half: 10,
  wall: 9,
  /** Fond des gorges et plateau (m). */
  floor: 3,
  plateau: 62,
  /** Rayon de la place de l'oasis, de la mare et de la zone d'herbe (m). */
  plaza: 52,
  pond: 15,
  grass: 34,
  /** Plafond de vol : on peut passer au-dessus des murs, mais pas monter très haut. */
  ceiling: 100,
};

/** Passages ouverts : `open[i][j]` = bits 1 (est, +x), 2 (sud, +z). Fonction pure, reproductible. */
export function canyonMaze(seed = 0xca1170): { open: number[][] } {
  const N = CANYON.n;
  const open = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  const seen = Array.from({ length: N }, () => new Array<boolean>(N).fill(false));
  const rnd = mulberry32(seed);
  const c = (N - 1) / 2;
  const link = (i: number, j: number, di: number, dj: number) => {
    if (di === 1) open[i][j] |= 1;
    else if (di === -1) open[i - 1][j] |= 1;
    else if (dj === 1) open[i][j] |= 2;
    else open[i][j - 1] |= 2;
  };
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  // Parcours en profondeur (pile explicite) depuis la case centrale.
  const stack: [number, number][] = [[c, c]];
  seen[c][c] = true;
  while (stack.length) {
    const [i, j] = stack[stack.length - 1];
    const next = dirs
      .map(([di, dj]) => [i + di, j + dj, di, dj] as const)
      .filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !seen[a][b]);
    if (!next.length) {
      stack.pop();
      continue;
    }
    const [a, b, di, dj] = next[Math.floor(rnd() * next.length)];
    link(i, j, di, dj);
    seen[a][b] = true;
    stack.push([a, b]);
  }
  // L'oasis est un carrefour : ouverte dans les quatre directions.
  for (const [di, dj] of dirs) link(c, c, di, dj);
  // Quelques boucles (environ 12 % de murs en moins) pour ne pas avoir que des impasses.
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      if (i < N - 1 && rnd() < 0.12) open[i][j] |= 1;
      if (j < N - 1 && rnd() < 0.12) open[i][j] |= 2;
    }
  return { open };
}

// Calculé au premier usage (terrain.ts importe ce module : pas de calcul pendant le chargement).
let maze: { open: number[][] } | null = null;
const MAZE = () => (maze ??= canyonMaze());
const ORIGIN = -((CANYON.n - 1) / 2) * CANYON.cell;
const centerOf = (i: number) => ORIGIN + i * CANYON.cell;

/** Distance d'un point au segment [a, b]. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}

/** Distance à l'axe du couloir le plus proche (m), place de l'oasis comprise. */
export function canyonDistance(x: number, z: number): number {
  const N = CANYON.n;
  const C = CANYON.cell;
  // Couloirs qui ondulent : on déforme la position avant de mesurer.
  const wx = x + (valueNoise(x * 0.018 + 5, z * 0.018) - 0.5) * 14;
  const wz = z + (valueNoise(x * 0.018 - 3, z * 0.018 + 8) - 0.5) * 14;
  const ci = Math.round((wx - ORIGIN) / C);
  const cj = Math.round((wz - ORIGIN) / C);
  let d = Math.max(0, Math.hypot(x, z) - CANYON.plaza);
  for (let i = ci - 1; i <= ci + 1; i++)
    for (let j = cj - 1; j <= cj + 1; j++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const o = MAZE().open[i][j];
      const ax = centerOf(i);
      const az = centerOf(j);
      // Le centre de chaque case fait partie du réseau (carrefour), puis ses passages vers l'est et le sud.
      d = Math.min(d, Math.hypot(wx - ax, wz - az));
      if (o & 1) d = Math.min(d, segDist(wx, wz, ax, az, ax + C, az));
      if (o & 2) d = Math.min(d, segDist(wx, wz, ax, az, ax, az + C));
    }
  return d;
}

/** Falaise en gradins : 3 strates, chacune une paroi raide puis une corniche. */
function terraces(t: number): number {
  const steps = 3;
  const s = Math.min(1, Math.max(0, t)) * steps;
  const k = Math.min(steps - 1, Math.floor(s));
  const f = s - k;
  const cliff = Math.min(1, Math.max(0, (f - 0.15) / 0.6));
  const e = cliff * cliff * (3 - 2 * cliff);
  return (k + e) / steps;
}

/** Hauteur du sol du canyon (fonction pure). */
export function canyonHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Mare de l'oasis : cuvette sous le niveau de l'eau (0).
  if (r < CANYON.pond + 6) {
    const k = Math.max(0, 1 - r / CANYON.pond);
    const rim = Math.min(1, Math.max(0, (r - CANYON.pond) / 6));
    return CANYON.floor * rim + (1 - rim) * (0.6 - k * 2.6);
  }
  const width = CANYON.half + (valueNoise(x * 0.03 + 1, z * 0.03 - 2) - 0.5) * 4;
  const e = canyonDistance(x, z) - width;
  // Fond : sable légèrement ondulé (petites dunes).
  const floor = CANYON.floor + (valueNoise(x * 0.09, z * 0.09) - 0.5) * 0.8;
  if (e <= 0) return floor;
  // Plateau : un peu bosselé, plus haut vers le bord du monde.
  const top = CANYON.plateau + (valueNoise(x * 0.012 + 7, z * 0.012 + 3) - 0.5) * 10 + Math.max(0, r - 300) * 0.1;
  return floor + (top - floor) * terraces(e / CANYON.wall);
}

// ---------------------------------------------------------------------------------------------
// Couleurs : strates de grès (rouge, orange, crème, brun), sable au fond, herbe à l'oasis.

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
const mix = (a: RGB, b: RGB, t: number): RGB => {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const STRATES = ['#b4532e', '#c66a3a', '#9e4428', '#d9a066', '#bd5f34', '#e2bf8a', '#a85131', '#c9844a'].map(hex); // = STRATA_HEX
const SABLE = hex('#dcb47a');
const SABLE2 = hex('#cfa066');
const HERBE = hex('#6f9a3c');
const HERBE2 = hex('#93ae4c');
const PLATEAU = hex('#c08a55');
const BROUSSAILLE = hex('#8f8a52');

/** Couleur du sol (fonction pure) selon la position, l'altitude et la pente (`ny`). */
export function canyonColor(x: number, y: number, z: number, ny: number): RGB {
  const n1 = valueNoise(x * 0.06, z * 0.06);
  const r = Math.hypot(x, z);
  if (r < CANYON.grass + n1 * 8 && y < CANYON.floor + 2) return mix(HERBE, HERBE2, n1 + valueNoise(x * 0.3, z * 0.3) * 0.4 - 0.3);
  if (y < CANYON.floor + 1.2) return mix(SABLE, SABLE2, n1);
  if (ny > 0.85 && y > CANYON.plateau - 12) return mix(PLATEAU, BROUSSAILLE, valueNoise(x * 0.04 + 3, z * 0.04) * 1.4 - 0.5);
  // Strates horizontales (légèrement ondulées) ; les corniches plates sont plus claires (sable déposé).
  const band = (y + (valueNoise(x * 0.02, z * 0.02) - 0.5) * 3) / 5.5;
  const c = STRATES[((Math.floor(band) % STRATES.length) + STRATES.length) % STRATES.length];
  return ny > 0.8 ? mix(c, SABLE, 0.45) : mix(c, [c[0] * 0.8, c[1] * 0.78, c[2] * 0.76], n1 * 0.6);
}

/** Pose les couleurs sur le relief : par facette (style standard) ou par sommet (relief lissé, mode réaliste). */
export function paintCanyon(geo: THREE.BufferGeometry, perFace: boolean) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  if (perFace) {
    for (let i = 0; i < pos.count; i += 3) {
      const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const c = canyonColor(x, y, z, nor.getY(i));
      for (let k = 0; k < 3; k++) col.set(c, (i + k) * 3);
    }
  } else for (let i = 0; i < pos.count; i++) col.set(canyonColor(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getY(i)), i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Palette des strates (du bas vers le haut, en boucle), partagée par le shader. */
export const STRATA_HEX = ['#b4532e', '#c66a3a', '#9e4428', '#d09560', '#bd5f34', '#d6aa78', '#a85131', '#c9844a'];
/** Épaisseur d'une strate (m). */
export const STRATA_H = 5.5;

/** Code GLSL : couleur de strate à la hauteur monde `p.y` (légèrement ondulée), et pente d'après la normale. */
const STRATA_GLSL = `
  uniform vec3 uStrata[8];
  vec3 strataAt(vec3 p) {
    float y = p.y + sin(p.x * 0.051) * 1.3 + sin(p.z * 0.043 + 1.7) * 1.3 + sin((p.x + p.z) * 0.13) * 0.4;
    float k = mod(floor(y / ${STRATA_H.toFixed(1)}), 8.0);
    vec3 c = uStrata[0];
    for (int i = 1; i < 8; i++) if (abs(k - float(i)) < 0.5) c = uStrata[i];
    // Fin liseré plus sombre en bas de chaque strate.
    float f = fract(y / ${STRATA_H.toFixed(1)});
    return c * mix(0.82, 1.0, smoothstep(0.0, 0.12, f));
  }
`;

/**
 * Strates de grès sur les falaises, calculées par pixel selon l'altitude : des bandes horizontales nettes,
 * quelle que soit la finesse du maillage. Le fond (sable, herbe, plateau) garde la couleur de ses sommets.
 */
export function addStrata(mat: THREE.Material, opts: { normal: 'derivees' | 'varying' }) {
  const prev = mat.onBeforeCompile;
  const palette = STRATA_HEX.map((h) => new THREE.Color(h));
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uStrata = { value: palette };
    if (!sh.vertexShader.includes('varying vec3 vWPos;')) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;');
    }
    const n =
      opts.normal === 'varying'
        ? 'vec3 sn = normalize(vWNorm);'
        : 'vec3 sn = normalize(cross(dFdx(vWPos), dFdy(vWPos)));';
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + STRATA_GLSL).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        ${n}
        float steep = 1.0 - smoothstep(0.5, 0.8, abs(sn.y));
        // Au-dessus du sable du fond seulement.
        steep *= smoothstep(${(CANYON.floor - 0.6).toFixed(1)}, ${(CANYON.floor + 0.6).toFixed(1)}, vWPos.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, strataAt(vWPos), steep);
      }`,
    );
  };
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------
// Végétation et blocs

export interface CanyonProp {
  kind: 'saguaro' | 'tonneau' | 'buisson' | 'bloc' | 'palmier';
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
}

/** Emplacements (fonction pure) : cactus et buissons au fond des gorges et sur le plateau, palmiers à l'oasis. */
export function canyonPlacements(count: number): CanyonProp[] {
  const rnd = mulberry32(0xcac7);
  const out: CanyonProp[] = [];
  const R = 330;
  let tries = 0;
  while (out.length < count && tries++ < count * 30) {
    const x = (rnd() * 2 - 1) * R;
    const z = (rnd() * 2 - 1) * R;
    const r = Math.hypot(x, z);
    if (r > R || r < CANYON.grass + 4) continue;
    const y = canyonHeight(x, z);
    const slope = Math.max(Math.abs(canyonHeight(x + 1.5, z) - y), Math.abs(canyonHeight(x, z + 1.5) - y)) / 1.5;
    if (slope > 0.35) continue; // pas sur les falaises
    const k = rnd();
    const rot = rnd() * Math.PI * 2;
    const onFloor = y < CANYON.floor + 2;
    if (k < 0.3) out.push({ kind: 'saguaro', x, y, z, s: 0.7 + rnd() * 0.6, rot });
    else if (k < 0.48) out.push({ kind: 'tonneau', x, y, z, s: 0.6 + rnd() * 0.7, rot });
    else if (k < 0.82) out.push({ kind: 'buisson', x, y, z, s: 0.6 + rnd() * 0.8, rot });
    else if (onFloor || rnd() < 0.4) out.push({ kind: 'bloc', x, y, z, s: 0.6 + rnd() * 2.2, rot });
  }
  // Palmiers autour de la mare.
  const prnd = mulberry32(0x9a1);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + prnd() * 0.4;
    const d = CANYON.pond + 3 + prnd() * 12;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    out.push({ kind: 'palmier', x, y: canyonHeight(x, z), z, s: 0.8 + prnd() * 0.45, rot: prnd() * Math.PI * 2 });
  }
  return out;
}

function paint(g: THREE.BufferGeometry, c0: string, c1 = c0, y0 = 0, y1 = 1) {
  const a = new THREE.Color(c0);
  const b = new THREE.Color(c1);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(a).lerp(b, Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0))));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.index ? g.toNonIndexed() : g;
}

const merge = (parts: THREE.BufferGeometry[]) => {
  for (const p of parts) p.deleteAttribute('uv');
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  for (const p of parts) p.dispose();
  return g;
};

/** Saguaro : tronc côtelé et deux bras qui remontent (hauteur ~5 m). */
function saguaroGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.32, 0.38, 5, 8, 4);
  trunk.translate(0, 2.5, 0);
  parts.push(paint(trunk, '#3f6b33', '#5d8a44', 0, 5));
  const top = new THREE.SphereGeometry(0.32, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  top.translate(0, 5, 0);
  parts.push(paint(top, '#5d8a44'));
  for (const [side, h, up] of [
    [1, 2.1, 1.6],
    [-1, 2.8, 1.2],
  ] as const) {
    const out = new THREE.CylinderGeometry(0.22, 0.22, 0.9, 7);
    out.rotateZ(Math.PI / 2);
    out.translate(side * 0.75, h, 0);
    parts.push(paint(out, '#466f37'));
    const arm = new THREE.CylinderGeometry(0.22, 0.24, up, 7);
    arm.translate(side * 1.15, h + up / 2 - 0.1, 0);
    parts.push(paint(arm, '#466f37', '#5d8a44', h, h + up));
    const cap = new THREE.SphereGeometry(0.22, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.translate(side * 1.15, h + up - 0.1, 0);
    parts.push(paint(cap, '#5d8a44'));
  }
  return merge(parts);
}

/** Cactus tonneau : boule côtelée avec une couronne de fleurs jaunes. */
function tonneauGeometry(): THREE.BufferGeometry {
  const b = new THREE.SphereGeometry(0.45, 10, 6);
  b.scale(1, 1.2, 1);
  b.translate(0, 0.42, 0);
  const pos = b.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // Côtes : on creuse un sillon sur deux.
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const k = 1 - 0.08 * Math.max(0, Math.cos(a * 10));
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  const flowers = new THREE.ConeGeometry(0.2, 0.18, 6);
  flowers.translate(0, 0.98, 0);
  return merge([paint(b, '#4d7a3a', '#6f9a4a', 0, 1), paint(flowers, '#f2c230')]);
}

/** Buisson du désert (armoise) : touffe gris-vert. */
function buissonGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(31);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.IcosahedronGeometry(0.45 + rnd() * 0.25, 0);
    g.scale(1, 0.7, 1);
    g.translate((rnd() - 0.5) * 0.8, 0.3 + rnd() * 0.15, (rnd() - 0.5) * 0.8);
    parts.push(paint(g, '#7d8659', '#a0a874', 0, 0.8));
  }
  return merge(parts);
}

function blocGeometry(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(1, 0);
  const pos = g.attributes.position;
  const rnd = mulberry32(5);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.9 + rnd() * 0.3) * 1.2, Math.max(-0.3, pos.getY(i) * 0.7), pos.getZ(i) * (0.9 + rnd() * 0.3));
  return merge([paint(g, '#9a4a2c', '#c27a48', -0.3, 0.8)]);
}

/** Palmier dattier : stipe un peu courbé, palmes retombantes, régimes de dattes (hauteur ~9 m). */
function palmierGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const H = 8.5;
  for (let k = 0; k < 6; k++) {
    const y0 = (k / 6) * H;
    const seg = new THREE.CylinderGeometry(0.26 - k * 0.012, 0.3 - k * 0.012, H / 6 + 0.05, 7);
    seg.translate(Math.sin((k / 6) * 1.2) * 0.9, y0 + H / 12, 0);
    parts.push(paint(seg, '#8a6a46', '#a5855c', y0, y0 + H / 6));
  }
  const topX = Math.sin(1.2) * 0.9;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    // Palme : feuille longue (plan plié) inclinée vers le bas.
    const leaf = new THREE.PlaneGeometry(0.9, 3.6, 1, 4);
    const lp = leaf.attributes.position;
    for (let v = 0; v < lp.count; v++) {
      const t = (lp.getY(v) + 1.8) / 3.6; // 0 à la base, 1 au bout
      lp.setZ(v, -t * t * 1.6 + Math.abs(lp.getX(v)) * 0.4);
      lp.setX(v, lp.getX(v) * (1 - t * 0.7));
    }
    leaf.translate(0, 1.8, 0);
    leaf.rotateX(-Math.PI / 2 + 0.35);
    leaf.rotateY(a);
    leaf.translate(topX, H, 0);
    parts.push(paint(leaf, '#3f7a34', '#7aa64a', H - 2, H + 1));
  }
  const dates = new THREE.IcosahedronGeometry(0.35, 0);
  dates.translate(topX + 0.3, H - 0.5, 0.2);
  parts.push(paint(dates, '#c27a2a'));
  return merge(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

export interface CanyonExtras {
  update(dt: number, camera?: THREE.Camera): void;
}

/**
 * Construit le canyon : couleurs du relief (déjà construit), végétation instanciée, et en style standard
 * le ciel en dégradé et des mesas lointaines. `realistic` : relief lissé, ciel et lumières gérés ailleurs.
 */
export function buildCanyon(
  scene: THREE.Scene,
  ground: THREE.Mesh,
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { mobile: boolean; realistic: boolean },
): CanyonExtras {
  const geo = ground.geometry as THREE.BufferGeometry;
  if (!opts.realistic) {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (flat !== geo) {
      ground.geometry = track(flat);
      geo.dispose();
    }
    flat.computeVertexNormals();
    paintCanyon(flat, true);
    const m = ground.material as THREE.MeshLambertMaterial;
    m.color.set('#ffffff');
    m.vertexColors = true;
    m.flatShading = true;
    addStrata(m, { normal: 'derivees' });
  } else {
    geo.computeVertexNormals();
    paintCanyon(geo, false);
  }

  // Végétation et blocs, en instances.
  const props = canyonPlacements(opts.mobile ? 700 : 1200);
  const kinds: [CanyonProp['kind'], THREE.BufferGeometry][] = [
    ['saguaro', saguaroGeometry()],
    ['tonneau', tonneauGeometry()],
    ['buisson', buissonGeometry()],
    ['bloc', blocGeometry()],
    ['palmier', palmierGeometry()],
  ];
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const rnd = mulberry32(99);
  for (const [kind, g] of kinds) {
    track(g);
    const list = props.filter((p) => p.kind === kind);
    if (!list.length) continue;
    const mat = track(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: kind === 'palmier' ? THREE.DoubleSide : THREE.FrontSide }));
    const inst = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y - (kind === 'bloc' ? 0.2 * p.s : 0.05), p.z);
      dummy.rotation.set(0, p.rot, kind === 'saguaro' || kind === 'palmier' ? (rnd() - 0.5) * 0.08 : 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const v = 0.85 + rnd() * 0.3;
      tint.setRGB(v, v, v * (0.95 + rnd() * 0.08));
      inst.setColorAt(i, tint);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = kind === 'saguaro' || kind === 'palmier';
    scene.add(inst);
  }

  if (opts.realistic) return { update() {} };

  // --- Style standard : lumière chaude et rasante, ciel en dégradé, horizon poudreux.
  scene.traverse((o) => {
    const h = o as THREE.HemisphereLight;
    if (h.isHemisphereLight) {
      h.color.set('#dfe9ff');
      h.groundColor.set('#a0603a');
      h.intensity = 1.15;
    }
    const d = o as THREE.DirectionalLight;
    if (d.isDirectionalLight) {
      d.color.set('#ffe9c8');
      d.intensity = 1.8;
      d.position.set(-110, 120, 60);
    }
  });
  const horizon = new THREE.Color('#f0d7b0');
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, 150, 760);
  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color('#4a8ad4') }, bottom: { value: horizon.clone() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(bottom, top, pow(clamp(h*1.5+0.04,0.0,1.0),0.65)), 1.0); }',
    }),
  );
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(950, 24, 12)), skyMat);
  sky.name = 'ciel-degrade';
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.userData.noWeb = true;
  scene.add(sky);
  // Mesas et buttes lointaines : silhouettes plates à sommet tabulaire, rouges pâlies par la distance.
  for (const [R, h, color, seed] of [
    [700, 110, '#c99172', 4],
    [860, 150, '#dcb49c', 11],
  ] as const) {
    const n = 90;
    const verts: number[] = [];
    const prnd = mulberry32(seed);
    const tops: number[] = [];
    for (let i = 0; i <= n; i++) {
      // Profil en créneaux : plateaux plats, coupures nettes.
      const v = valueNoise(i * 0.22 + seed, seed);
      tops.push(i === n ? tops[0] : v > 0.45 ? h * (0.75 + prnd() * 0.08) : h * (0.25 + v * 0.3));
    }
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const p = (a: number, y: number) => [Math.cos(a) * R, y, Math.sin(a) * R];
      verts.push(...p(a0, -40), ...p(a1, -40), ...p(a1, tops[i]), ...p(a0, -40), ...p(a1, tops[i]), ...p(a0, tops[i]));
    }
    const g = track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const m = new THREE.Mesh(g, track(new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide })));
    m.renderOrder = -9;
    m.userData.noWeb = true;
    scene.add(m);
  }
  return {
    update(_dt, camera) {
      if (camera) sky.position.copy(camera.position);
    },
  };
}
