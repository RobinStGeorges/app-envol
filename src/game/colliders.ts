// Collisions de l'oiseau (une sphère) contre des boîtes orientées : murs, meubles, toit, escaliers…
// Fonctions pures, sans Three.js. Format compact d'une boîte (exporté depuis la maquette) :
//   [cx, cy, cz, hx, hy, hz]                  boîte alignée sur les axes (centre + demi-tailles)
//   [cx, cy, cz, hx, hy, hz, qx, qy, qz, qw]  boîte tournée (quaternion)

export type RawBox = number[];

interface Box {
  c: [number, number, number];
  h: [number, number, number];
  /** Matrice de rotation 3×3 (lignes), null si alignée sur les axes. */
  r: number[] | null;
  /** Rayon de la sphère englobante (tri rapide). */
  reach: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Collision {
  /** Position corrigée (hors des boîtes). */
  pos: Vec3;
  hit: boolean;
  /** Vrai si l'oiseau est posé sur une surface (repoussé vers le haut). */
  onTop: boolean;
}

export interface Colliders {
  readonly count: number;
  resolve(p: Vec3, radius: number): Collision;
  /** Le point est-il dans une boîte (gonflée de `radius`) ? Sert à la caméra. */
  blocked(p: Vec3, radius: number): boolean;
  /**
   * Surface de boîte la plus proche à moins de `maxDist` (araignée qui grimpe) : point de contact et normale
   * sortante. Près d'une arête, la normale est arrondie (direction point → araignée) : elle passe d'une face
   * à l'autre en douceur. `dist` < 0 si le point est dans la boîte.
   */
  nearest(p: Vec3, maxDist: number): SurfaceHit | null;
}

export interface SurfaceHit {
  point: Vec3;
  normal: Vec3;
  dist: number;
}

const CELL = 2;

function quatToMat(x: number, y: number, z: number, w: number): number[] {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

export function parseBoxes(raw: readonly RawBox[]): Box[] {
  const out: Box[] = [];
  for (const e of raw) {
    if (!Array.isArray(e) || e.length < 6 || !e.slice(0, 6).every(Number.isFinite)) continue;
    const h: [number, number, number] = [Math.abs(e[3]), Math.abs(e[4]), Math.abs(e[5])];
    const r = e.length >= 10 && e.slice(6, 10).every(Number.isFinite) ? quatToMat(e[6], e[7], e[8], e[9]) : null;
    out.push({ c: [e[0], e[1], e[2]], h, r, reach: Math.hypot(h[0], h[1], h[2]) });
  }
  return out;
}

/** Monde → repère local de la boîte (rotation inverse = transposée). */
function toLocal(b: Box, x: number, y: number, z: number): [number, number, number] {
  const dx = x - b.c[0], dy = y - b.c[1], dz = z - b.c[2];
  if (!b.r) return [dx, dy, dz];
  const m = b.r;
  return [m[0] * dx + m[3] * dy + m[6] * dz, m[1] * dx + m[4] * dy + m[7] * dz, m[2] * dx + m[5] * dy + m[8] * dz];
}

function toWorldDir(b: Box, lx: number, ly: number, lz: number): [number, number, number] {
  if (!b.r) return [lx, ly, lz];
  const m = b.r;
  return [m[0] * lx + m[1] * ly + m[2] * lz, m[3] * lx + m[4] * ly + m[5] * lz, m[6] * lx + m[7] * ly + m[8] * lz];
}

/** Déplacement (dans le repère local) qui sort la sphère de la boîte, ou null si pas de contact. */
function push(b: Box, l: [number, number, number], radius: number): [number, number, number] | null {
  const q = [0, 0, 0];
  for (let i = 0; i < 3; i++) q[i] = Math.max(-b.h[i], Math.min(b.h[i], l[i]));
  const d = [l[0] - q[0], l[1] - q[1], l[2] - q[2]];
  const dist = Math.hypot(d[0], d[1], d[2]);
  if (dist >= radius) return null;
  if (dist > 1e-9) {
    const k = (radius - dist) / dist;
    return [d[0] * k, d[1] * k, d[2] * k];
  }
  // Centre à l'intérieur : sortir par la face la plus proche.
  let axis = 0;
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const gap = b.h[i] - Math.abs(l[i]);
    if (gap < best) {
      best = gap;
      axis = i;
    }
  }
  const out: [number, number, number] = [0, 0, 0];
  out[axis] = (l[axis] >= 0 ? 1 : -1) * (best + radius);
  return out;
}

export function buildColliders(raw: readonly RawBox[]): Colliders {
  const boxes = parseBoxes(raw);
  // Grille horizontale (x, z) pour ne tester que les boîtes proches.
  const grid = new Map<string, number[]>();
  const key = (i: number, j: number) => `${i},${j}`;
  boxes.forEach((b, idx) => {
    const i0 = Math.floor((b.c[0] - b.reach) / CELL), i1 = Math.floor((b.c[0] + b.reach) / CELL);
    const j0 = Math.floor((b.c[2] - b.reach) / CELL), j1 = Math.floor((b.c[2] + b.reach) / CELL);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        const list = grid.get(k);
        if (list) list.push(idx);
        else grid.set(k, [idx]);
      }
  });
  const near = (x: number, z: number) => grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];

  return {
    count: boxes.length,
    resolve(p, radius) {
      let { x, y, z } = p;
      let hit = false;
      let onTop = false;
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (const idx of near(x, z)) {
          const b = boxes[idx];
          if (Math.abs(y - b.c[1]) > b.reach + radius) continue;
          const d = push(b, toLocal(b, x, y, z), radius);
          if (!d) continue;
          const w = toWorldDir(b, d[0], d[1], d[2]);
          x += w[0];
          y += w[1];
          z += w[2];
          hit = moved = true;
          if (w[1] > 0 && w[1] >= Math.abs(w[0]) && w[1] >= Math.abs(w[2])) onTop = true;
        }
        if (!moved) break;
      }
      return { pos: { x, y, z }, hit, onTop };
    },
    nearest(p, maxDist) {
      let best: SurfaceHit | null = null;
      const seen = new Set<number>();
      // Cellules voisines aussi : une surface peut être à cheval sur deux cases.
      for (const dx of [-1, 0, 1])
        for (const dz of [-1, 0, 1]) {
          const list = grid.get(key(Math.floor(p.x / CELL) + dx, Math.floor(p.z / CELL) + dz));
          if (!list) continue;
          for (const idx of list) {
            if (seen.has(idx)) continue;
            seen.add(idx);
            const b = boxes[idx];
            if (Math.abs(p.y - b.c[1]) > b.reach + maxDist) continue;
            const l = toLocal(b, p.x, p.y, p.z);
            const q = [0, 0, 0];
            for (let i = 0; i < 3; i++) q[i] = Math.max(-b.h[i], Math.min(b.h[i], l[i]));
            const d = [l[0] - q[0], l[1] - q[1], l[2] - q[2]];
            let dist = Math.hypot(d[0], d[1], d[2]);
            let n: [number, number, number];
            if (dist > 1e-9) n = [d[0] / dist, d[1] / dist, d[2] / dist];
            else {
              // À l'intérieur : face la plus proche.
              let axis = 0;
              let gap = Infinity;
              for (let i = 0; i < 3; i++) {
                const g = b.h[i] - Math.abs(l[i]);
                if (g < gap) {
                  gap = g;
                  axis = i;
                }
              }
              n = [0, 0, 0];
              n[axis] = l[axis] >= 0 ? 1 : -1;
              q[axis] = n[axis] * b.h[axis];
              dist = -gap;
            }
            if (dist > maxDist || (best && dist >= best.dist)) continue;
            const w = toWorldDir(b, q[0], q[1], q[2]);
            const nw = toWorldDir(b, n[0], n[1], n[2]);
            best = { point: { x: b.c[0] + w[0], y: b.c[1] + w[1], z: b.c[2] + w[2] }, normal: { x: nw[0], y: nw[1], z: nw[2] }, dist };
          }
        }
      return best;
    },
    blocked(p, radius) {
      for (const idx of near(p.x, p.z)) {
        const b = boxes[idx];
        if (Math.abs(p.y - b.c[1]) > b.reach + radius) continue;
        if (push(b, toLocal(b, p.x, p.y, p.z), radius)) return true;
      }
      return false;
    },
  };
}
