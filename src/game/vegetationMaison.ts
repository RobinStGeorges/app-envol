// Végétation de la carte « La maison ». La maquette exportée (maison.glb) dessine arbres, arbustes et haies
// avec des formes simples (sphères, cylindres, boîtes) fusionnées dans un grand maillage. Ici :
//   1. `findVegetation` (pur, testé) repère ces formes dans le maillage : houppiers (ellipsoïdes verts),
//      troncs (cylindres fins sous un houppier), haies (boîtes vertes hautes et étroites), plantes grimpantes
//      (plaques vertes contre un mur). Il rend la liste des plantes et les triangles à retirer ;
//   2. `buildVegetation` les redessine : feuillage en touffes bosselées aux couleurs de sommets (plus clair en
//      haut, plus sombre dessous et au cœur), troncs effilés avec leurs branches, haies touffues, le tout au
//      vent et en 3 dessins seulement.
// Rien à refaire après un nouvel export de la maquette : la détection se fait au chargement.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addDetail } from './detail';
import { windTime } from './vent';
import { mulberry32 } from './terrain';

export type V3 = [number, number, number];

export interface Plant {
  /** `fleurs` : touffe d'un massif fleuri (dahlia, saponaire, lavande, thym…), boule de la maquette. */
  kind: 'houppier' | 'haie' | 'grimpante' | 'fleurs';
  /** Centre et demi-dimensions (m) de la forme d'origine. */
  c: V3;
  r: V3;
  /** Couleur d'origine (sRGB, 0..255). */
  color: V3;
  /** Houppier porté par un tronc : pied du tronc (sol) et rayon du tronc. */
  trunk?: { x: number; z: number; y0: number; r: number };
  /** Arbuste en fleurs (rose, mauve, rouge dans la maquette : rhododendron, camélia, lavande…). */
  bloom?: boolean;
}

export interface VegetationInput {
  /** Nombre de sommets et de triangles. */
  vertices: number;
  triangles: number;
  /** Position d'un sommet (repère du monde). */
  vertex(i: number, out: V3): V3;
  /** Les 3 sommets d'un triangle. */
  triangle(t: number, out: V3): V3;
  /** Couleur d'un triangle (sRGB 0..255). */
  color(t: number, out: V3): V3;
  /** Intérieur de la maison : on n'y touche pas (plantes d'intérieur, livres…). */
  inside?(x: number, z: number): boolean;
}

/** Teinte (degrés), saturation, valeur d'une couleur sRGB 0..255. */
export function hsv(c: V3): V3 {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx > 0 ? d / mx : 0, mx];
}

const isLeafGreen = (c: V3) => {
  const [h, s, v] = hsv(c);
  return h >= 35 && h <= 150 && s >= 0.12 && v >= 0.2 && v <= 0.97;
};

/** Espèce d'une touffe de massif d'après sa couleur dans la maquette. Pur. */
export type Fleur = 'lavande' | 'dahlia' | 'saponaire' | 'thym';
export function fleurDe(c: V3): Fleur {
  const [h, s, v] = hsv(c);
  if (s < 0.2) return 'thym';
  if (h >= 215 && h < 290) return 'lavande';
  if ((h >= 290 || h < 12) && v > 0.55 && s < 0.55) return 'saponaire'; // rose clair ; rouge vif : dahlia
  return 'dahlia';
}

/**
 * Touffe de massif (pur) : boule de la maquette (sphère unité étirée) posée au jardin, petite (moins de 0,7 m de
 * demi-axe), hors de la maison.
 */
export function isFlowerClump(scale: V3, bbox: V3, verts: number): boolean {
  const unit = bbox.every((b) => Math.abs(b - 1) < 0.08) && verts >= 100;
  return unit && Math.max(...scale) < 0.7 && Math.min(...scale) > 0.05;
}

/** Couleur d'un massif en fleurs : rose, mauve, lilas, rouge (pas les bruns : h > 25). Pur. */
export const isBloom = (c: V3) => {
  const [h, s, v] = hsv(c);
  return (h >= 270 || h <= 12) && s >= 0.1 && v >= 0.35;
};

/** Feuillage coloré d'un houppier (érable du Japon brun orangé, céanothe bleu) : grandes boules seulement. Pur. */
export const isColoredCrown = (c: V3) => {
  const [h, s, v] = hsv(c);
  return v >= 0.3 && ((h > 12 && h < 35 && s >= 0.3) || (h >= 200 && h < 270 && s >= 0.3));
};

/**
 * Repère la végétation dans un maillage de la maquette (pur). Les pièces sont les composantes connexes du
 * maillage (sommets soudés par position) : une sphère, un cylindre ou une boîte de la maquette chacune.
 */
export function findVegetation(m: VegetationInput): { plants: Plant[]; drop: Uint8Array } {
  const n = m.vertices;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (a: number) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const join = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  // Sommets au même endroit (faces à plat : sommets dédoublés) : soudés.
  const P = new Float64Array(n * 3);
  const v: V3 = [0, 0, 0];
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    m.vertex(i, v);
    P[i * 3] = v[0];
    P[i * 3 + 1] = v[1];
    P[i * 3 + 2] = v[2];
    const k = `${Math.round(v[0] * 1000)},${Math.round(v[1] * 1000)},${Math.round(v[2] * 1000)}`;
    const o = seen.get(k);
    if (o === undefined) seen.set(k, i);
    else join(i, o);
  }
  const t3: V3 = [0, 0, 0];
  for (let t = 0; t < m.triangles; t++) {
    m.triangle(t, t3);
    join(t3[0], t3[1]);
    join(t3[1], t3[2]);
  }
  // Pièces : triangles, boîte englobante, couleur.
  interface Part { tris: number[]; verts: Set<number>; min: V3; max: V3; color: V3 }
  const parts = new Map<number, Part>();
  const col: V3 = [0, 0, 0];
  for (let t = 0; t < m.triangles; t++) {
    m.triangle(t, t3);
    const root = find(t3[0]);
    let p = parts.get(root);
    if (!p) {
      m.color(t, col);
      p = { tris: [], verts: new Set(), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], color: [col[0], col[1], col[2]] };
      parts.set(root, p);
    }
    p.tris.push(t);
    for (const i of t3) {
      if (p.verts.has(i)) continue;
      p.verts.add(i);
      for (let a = 0; a < 3; a++) {
        const x = P[i * 3 + a];
        if (x < p.min[a]) p.min[a] = x;
        if (x > p.max[a]) p.max[a] = x;
      }
    }
  }
  const drop = new Uint8Array(m.triangles);
  const plants: Plant[] = [];
  const crowns: { plant: Plant; part: Part }[] = [];
  const trunks: Part[] = [];
  for (const p of parts.values()) {
    const c: V3 = [(p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2];
    const r: V3 = [(p.max[0] - p.min[0]) / 2, (p.max[1] - p.min[1]) / 2, (p.max[2] - p.min[2]) / 2];
    if (m.inside?.(c[0], c[2])) continue;
    const green = isLeafGreen(p.color);
    const bloom = !green && isBloom(p.color);
    const nt = p.tris.length;
    // Ellipsoïde ? Tous les sommets à « distance 1 » du centre dans le repère des demi-axes.
    let ell = nt >= 60 && r[0] > 0.15 && r[1] > 0.15 && r[2] > 0.15;
    if (ell) {
      for (const i of p.verts) {
        const q = ((P[i * 3] - c[0]) / r[0]) ** 2 + ((P[i * 3 + 1] - c[1]) / r[1]) ** 2 + ((P[i * 3 + 2] - c[2]) / r[2]) ** 2;
        if (Math.abs(q - 1) > 0.3) {
          ell = false;
          break;
        }
      }
    }
    const horiz = Math.max(r[0], r[2]);
    const thin = Math.min(r[0], r[2]);
    const colored = !green && !bloom && horiz > 0.45 && isColoredCrown(p.color);
    if ((green || bloom || colored) && ell && Math.max(r[0], r[1], r[2]) > 0.25) {
      const plant: Plant = { kind: 'houppier', c, r, color: p.color, ...(bloom || colored ? { bloom: true } : {}) };
      crowns.push({ plant, part: p });
      continue;
    }
    // Cône vert (thuya) : trois houppiers empilés, de plus en plus étroits.
    if (green && nt >= 24 && horiz > 0.5 && r[1] > 0.5) {
      let cone = true;
      for (const i of p.verts) {
        const y = P[i * 3 + 1];
        const d = Math.hypot((P[i * 3] - c[0]) / r[0], (P[i * 3 + 2] - c[2]) / r[2]);
        if (!(y < p.min[1] + 0.03) && !(y > p.max[1] - 0.03 && d < 0.1)) {
          cone = false;
          break;
        }
      }
      if (cone) {
        for (const [t, k, q] of [[0.2, 0.92, 0.3], [0.5, 0.62, 0.27], [0.8, 0.34, 0.24]])
          plants.push({ kind: 'houppier', c: [c[0], p.min[1] + 2 * r[1] * t, c[2]], r: [r[0] * k, 2 * r[1] * q, r[2] * k], color: p.color });
        for (const t of p.tris) drop[t] = 1;
        continue;
      }
    }
    if (green && nt === 12 && r[1] > 0.35 && r[1] < 1.6) {
      // Boîte verte haute : haie (étroite et longue) ; plaque très fine plaquée sur un mur : plante grimpante.
      if (thin < 0.08 && r[1] > 0.6 && horiz > 0.3) {
        plants.push({ kind: 'grimpante', c, r, color: p.color });
        for (const t of p.tris) drop[t] = 1;
      } else if (thin < 0.55 && horiz > 0.4) {
        plants.push({ kind: 'haie', c, r, color: p.color });
        for (const t of p.tris) drop[t] = 1;
      }
      continue;
    }
    // Tronc ou branche : pièce fine et haute (cylindre), pas une boîte de 12 triangles.
    if (nt >= 24 && nt !== 36 && r[1] > 0.3 && 2 * r[1] > 2.2 * 2 * horiz && horiz < 0.35 && !ell) trunks.push(p);
  }
  // Un tronc va avec le houppier au-dessus de lui (son sommet sous le houppier ou dedans).
  for (const { plant, part } of crowns) {
    for (const t of part.tris) drop[t] = 1;
    plants.push(plant);
  }
  for (const tp of trunks) {
    const cx = (tp.min[0] + tp.max[0]) / 2, cz = (tp.min[2] + tp.max[2]) / 2;
    let best: Plant | null = null;
    let bestD = Infinity;
    for (const { plant } of crowns) {
      const dx = (cx - plant.c[0]) / Math.max(0.2, plant.r[0]), dz = (cz - plant.c[2]) / Math.max(0.2, plant.r[2]);
      const d = Math.hypot(dx, dz);
      const top = tp.max[1];
      if (d < 1.1 && top > plant.c[1] - plant.r[1] - 0.6 && top < plant.c[1] + plant.r[1] && tp.min[1] < plant.c[1] && d < bestD) {
        best = plant;
        bestD = d;
      }
    }
    if (!best) continue;
    for (const t of tp.tris) drop[t] = 1;
    const tr = Math.max(0.04, Math.min(tp.max[0] - tp.min[0], tp.max[2] - tp.min[2]) / 2);
    if (!best.trunk || tp.min[1] < best.trunk.y0) best.trunk = { x: best.c[0], z: best.c[2], y0: tp.min[1], r: Math.max(tr, best.trunk?.r ?? 0) };
  }
  return { plants, drop };
}

// ---------------------------------------------------------------------------------------------
// Dessin

/** Bruit lisse 3D bon marché (somme de sinus), environ -1..1. */
const wobble = (x: number, y: number, z: number, s: number) =>
  (Math.sin(x * 2.7 + s) * Math.cos(y * 2.3 - s * 0.7) + Math.sin(z * 3.1 + y * 1.3 + s * 1.9) * 0.7 + Math.sin((x + z) * 5.3 - s) * 0.3) / 2;

/** Couleur de feuillage vive tirée de la couleur pâle de la maquette (on garde sa teinte). */
export function leafColor(src: V3, rnd: () => number): THREE.Color {
  const [h0] = hsv(src);
  const h = Math.min(125, Math.max(74, h0)) / 360 + (rnd() - 0.5) * 0.02;
  const out = new THREE.Color();
  out.setHSL(h, 0.42 + rnd() * 0.12, 0.25 + rnd() * 0.08, THREE.SRGBColorSpace);
  return out;
}

interface Builder {
  pos: number[];
  nor: number[];
  col: number[];
  sway: number[];
  idx: number[];
}
const newBuilder = (): Builder => ({ pos: [], nor: [], col: [], sway: [], idx: [] });

/**
 * Ajoute une touffe de feuilles : icosaèdre bosselé (le bruit pousse les sommets le long de la normale).
 * `shade(y)` donne la nuance selon la hauteur dans la plante ; `sway` (0..1) : part de l'oscillation au vent.
 */
function addClump(b: Builder, geo: THREE.BufferGeometry, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, base: THREE.Color, seed: number, shade: (wy: number) => number, sway: (wy: number) => number, flat = 0) {
  const p = geo.attributes.position;
  const o = b.pos.length / 3;
  const tmp = new THREE.Color();
  const k0 = 1 + (Math.sin(seed * 12.9898) * 43758.5453 % 1) * 0.12;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const bump = 1 + wobble(x * 1.7, y * 1.7, z * 1.7, seed) * 0.22;
    const wx = cx + x * sx * bump * k0;
    let wy = cy + y * sy * bump * k0;
    const wz = cz + z * sz * bump * k0;
    if (flat && wy < cy - sy * flat) wy = cy - sy * flat; // dessous aplati (haie taillée, buisson au sol)
    if (flat < 0 && wy > cy + sy * -flat) wy = cy + sy * -flat;
    b.pos.push(wx, wy, wz);
    const nl = Math.hypot(x / sx, y / sy, z / sz) || 1;
    b.nor.push(x / sx / nl, y / sy / nl, z / sz / nl);
    const s = shade(wy) * (0.92 + 0.16 * (0.5 + 0.5 * wobble(wx * 3, wy * 3, wz * 3, seed * 2)));
    tmp.copy(base).multiplyScalar(s);
    b.col.push(tmp.r, tmp.g, tmp.b);
    b.sway.push(sway(wy));
  }
  const ix = geo.index;
  if (ix) for (let i = 0; i < ix.count; i++) b.idx.push(o + ix.getX(i));
  else for (let i = 0; i < p.count; i++) b.idx.push(o + i);
}

function toGeometry(b: Builder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(b.sway, 1));
  g.setIndex(b.idx.length > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** Vent : chaque sommet oscille selon son attribut aSway, avec une phase tirée de sa position. */
function addSway<T extends THREE.Material>(mat: T, amp: number): T {
  const prev = mat.onBeforeCompile;
  mat.userData.shaderExtra = true;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uWindTime = windTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nattribute float aSway;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float ph = position.x * 0.21 + position.z * 0.17;
  float gust = 0.6 + 0.4 * sin(uWindTime * 0.31 + position.x * 0.013);
  float k = aSway * gust * ${amp.toFixed(3)};
  transformed.x += sin(uWindTime * 1.4 + ph) * k + sin(uWindTime * 3.7 + ph * 3.0 + position.y) * k * 0.25;
  transformed.z += cos(uWindTime * 1.1 + ph * 1.3) * k * 0.6;
}`,
      );
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}|houppier${amp}`;
  return mat;
}

export interface VegetationOptions {
  quality: 'bas' | 'normal' | 'max';
  /** Téléphone : touches moins fines. */
  mobile?: boolean;
  track: <T extends { dispose(): void }>(x: T) => T;
  /** Ne pas dessiner les arbres à tronc (le mode réaliste les remplace par de vrais arbres). */
  skipTrees?: boolean;
}

/** Arbre à tronc assez grand pour devenir un vrai arbre en mode réaliste. */
export const isTree = (p: Plant) => p.kind === 'houppier' && !!p.trunk && p.c[1] + p.r[1] - p.trunk.y0 > 2.4;
/** Gros arbuste sans tronc posé au sol (pas une boule taillée sur un pot) : vrai buisson en mode réaliste. */
export const isBush = (p: Plant) => p.kind === 'houppier' && !p.trunk && p.r[1] > 0.55 && Math.max(p.r[0], p.r[2]) > 0.55;

/** Dessine la végétation repérée : feuillage, troncs et branches, haies, grimpantes. */
export function buildVegetation(plants: Plant[], o: VegetationOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const low = o.quality === 'bas';
  const rnd = mulberry32(0x5eed);
  // Icosaèdres soudés (sommets partagés) : les bosses restent continues, pas de fentes entre les faces.
  const clump = [0, 1, 2].map((d) => {
    const g = new THREE.IcosahedronGeometry(1, d);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    return mergeVertices(g);
  });
  const leaves = newBuilder();
  const bark: THREE.BufferGeometry[] = [];
  const barkColor = new THREE.Color();
  for (const pl of plants) {
    if (o.skipTrees && (isTree(pl) || isBush(pl))) continue;
    const base = leafColor(pl.color, rnd);
    const [cx, cy, cz] = pl.c;
    const [rx, ry, rz] = pl.r;
    const seed = rnd() * 100;
    if (pl.kind === 'houppier') {
      const R = (rx + ry + rz) / 3;
      const bottom = cy - ry;
      const top = cy + ry;
      const trunkBase = pl.trunk?.y0 ?? bottom;
      // Clair au sommet (soleil), sombre dessous et au cœur.
      const shade = (wy: number) => 0.55 + 0.65 * Math.min(1, Math.max(0, (wy - bottom) / (top - bottom)));
      const sway = (wy: number) => Math.min(1, Math.max(0, (wy - trunkBase) / Math.max(0.5, top - trunkBase))) ** 1.5;
      // Touffes réparties sur la surface (spirale de Fibonacci) + une au centre pour boucher.
      const nClumps = low ? Math.max(3, Math.min(6, Math.round(R * 2.2))) : Math.max(5, Math.min(13, Math.round(R * 4)));
      const geo = clump[low ? 0 : R > 1.8 && !o.mobile ? 2 : 1];
      const cr = low ? 0.62 : 0.5;
      addClump(leaves, geo, cx, cy, cz, rx * 0.72, ry * 0.72, rz * 0.72, base.clone().multiplyScalar(0.8), seed, shade, sway);
      for (let i = 0; i < nClumps; i++) {
        const t = (i + 0.5) / nClumps;
        const phi = Math.acos(1 - 2 * t);
        const th = i * 2.39996 + seed;
        let ux = Math.sin(phi) * Math.cos(th), uy = Math.cos(phi), uz = Math.sin(phi) * Math.sin(th);
        if (uy < -0.55) uy = -0.55; // peu de touffes tout en dessous
        const l = Math.hypot(ux, uy, uz);
        ux /= l;
        uy /= l;
        uz /= l;
        const d = 0.55 + rnd() * 0.15;
        const s = cr * (0.8 + rnd() * 0.35);
        const tint = base.clone().offsetHSL((rnd() - 0.5) * 0.025, 0, (rnd() - 0.5) * 0.04);
        addClump(leaves, geo, cx + ux * rx * d, cy + uy * ry * d, cz + uz * rz * d, rx * s, ry * s * 0.9, rz * s, tint, seed + i * 7.1, shade, sway);
      }
      // Tronc effilé et 2 à 4 branches maîtresses qui montent dans le houppier.
      if (pl.trunk) {
        const tr = Math.max(0.05, Math.min(0.25, pl.trunk.r * 1.1, R * 0.12));
        const forkY = Math.max(trunkBase + 0.4, bottom + ry * 0.35);
        barkColor.setHSL(0.07 + (rnd() - 0.5) * 0.02, 0.28, 0.22 + rnd() * 0.06, THREE.SRGBColorSpace);
        const seg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number) => {
          const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
          const g = new THREE.CylinderGeometry(r1, r0, len, low ? 5 : 7, 1);
          g.translate(0, len / 2, 0);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize());
          g.applyQuaternion(q);
          g.translate(x0, y0, z0);
          const c = new Float32Array(g.attributes.position.count * 3);
          const cc = barkColor.clone().multiplyScalar(0.9 + rnd() * 0.2);
          for (let i = 0; i < c.length; i += 3) c.set([cc.r, cc.g, cc.b], i);
          g.setAttribute('color', new THREE.BufferAttribute(c, 3));
          g.deleteAttribute('uv');
          bark.push(g);
        };
        // Léger penché, comme un vrai arbre fruitier.
        const lean = (rnd() - 0.5) * R * 0.15;
        const fx = cx + lean, fz = cz + (rnd() - 0.5) * R * 0.15;
        seg(pl.trunk.x, trunkBase - 0.05, pl.trunk.z, fx, forkY, fz, tr, tr * 0.75);
        const nb = low ? 2 : 3 + Math.floor(rnd() * 2);
        for (let k = 0; k < nb; k++) {
          const a = seed + (k / nb) * Math.PI * 2 + rnd() * 0.6;
          const ex = cx + Math.cos(a) * rx * 0.55, ez = cz + Math.sin(a) * rz * 0.55, ey = cy + ry * (0.1 + rnd() * 0.35);
          seg(fx, forkY - 0.05, fz, ex, ey, ez, tr * 0.7, tr * 0.3);
        }
      }
    } else if (pl.kind === 'haie') {
      // Haie taillée : un cœur sombre et des touffes serrées sur toute la longueur, dessus aplati.
      const alongX = rx >= rz;
      const L = alongX ? rx : rz;
      const W = alongX ? rz : rx;
      const step = low ? 0.9 : 0.55;
      const n = Math.max(2, Math.round((2 * L) / step));
      const bottom = cy - ry;
      const top = cy + ry;
      const shade = (wy: number) => 0.6 + 0.55 * Math.min(1, Math.max(0, (wy - bottom) / (top - bottom)));
      const sway = (wy: number) => 0.25 * Math.min(1, Math.max(0, (wy - bottom) / (top - bottom)));
      const rows = low ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const u = -L + (i + 0.5) * ((2 * L) / n);
        for (let j = 0; j < rows; j++) {
          const yy = rows === 1 ? cy : bottom + (j + 0.5) * ((top - bottom) / rows);
          const sv = rows === 1 ? ry : (top - bottom) / rows * 0.75;
          const jitter = (rnd() - 0.5) * step * 0.3;
          const x = alongX ? cx + u + jitter : cx + (rnd() - 0.5) * W * 0.3;
          const z = alongX ? cz + (rnd() - 0.5) * W * 0.3 : cz + u + jitter;
          const sx = alongX ? step * 0.75 : W * 1.15;
          const sz = alongX ? W * 1.15 : step * 0.75;
          const tint = base.clone().offsetHSL((rnd() - 0.5) * 0.02, -0.04, -0.03 + (rnd() - 0.5) * 0.04);
          addClump(leaves, clump[0], x, yy, z, sx, sv * 1.05, sz, tint, seed + i * 3.3 + j, shade, sway, j === rows - 1 ? -0.85 : 0);
        }
      }
    } else {
      // Plante grimpante plaquée contre le mur : touffes aplaties dans l'épaisseur.
      const alongX = rx >= rz;
      const L = alongX ? rx : rz;
      const n = Math.max(2, Math.round((L * ry * 4) / (low ? 1.2 : 0.5)));
      const bottom = cy - ry;
      const shade = (wy: number) => 0.7 + 0.45 * Math.min(1, Math.max(0, (wy - bottom) / (2 * ry)));
      for (let i = 0; i < n; i++) {
        const u = (rnd() * 2 - 1) * L;
        const yy = cy + (rnd() * 2 - 1) * ry * 0.9;
        const s = 0.25 + rnd() * 0.2;
        const x = alongX ? cx + u : cx;
        const z = alongX ? cz : cz + u;
        const tint = base.clone().offsetHSL((rnd() - 0.5) * 0.03, 0, (rnd() - 0.5) * 0.05);
        addClump(leaves, clump[0], x, yy, z, alongX ? s : 0.09, s, alongX ? 0.09 : s, tint, seed + i, shade, () => 0.15);
      }
    }
  }
  for (const g of clump) g.dispose();
  if (leaves.idx.length) {
    const lg = o.track(toGeometry(leaves));
    const lm = o.track(addSway(addDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), { kind: 'feuillage', strength: 1.3 }), low ? 0.05 : 0.08));
    const mesh = new THREE.Mesh(lg, lm);
    mesh.name = 'feuillage';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.noWeb = false;
    group.add(mesh);
  }
  if (bark.length) {
    const bg = o.track(mergeGeometries(bark)!);
    for (const g of bark) g.dispose();
    const bm = o.track(addDetail(new THREE.MeshLambertMaterial({ vertexColors: true }), { kind: 'roche', strength: 0.8 }));
    const mesh = new THREE.Mesh(bg, bm);
    mesh.name = 'troncs';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
