// Récifs du bord de mer : de gros massifs de roche corallienne qu'on visite à la nage. Chaque récif est
// creusé d'une crevasse sinueuse (deux murs de blocs, ~2,4 m d'écart), d'une branche qui part de côté, et
// d'un tunnel (blocs en voûte au-dessus de la crevasse) quand il y a assez de fond ; une arche isolée à côté.
//   - `reefLayout` (pur, testé) : blocs (sphères) et « coins » (fond de tunnel, cul-de-sac) ;
//   - `RockField` (pur, testé) : grille de recherche ; `push` écarte un corps des blocs, `hit` dit si un
//     point est dans un bloc (caméra, crabes).
import { mulberry32 } from './terrain';

export interface ReefWorld {
  level: number;
  seabed: (x: number, z: number) => number;
  wet: (x: number, z: number) => boolean;
}

export interface Rock {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Teinte (0..1) : choisit la couleur de la roche et de ses incrustations. */
  tint: number;
  /** Le dessus est-il dégagé (on peut y poser un corail) ? */
  top: boolean;
}

export interface ReefSpot {
  x: number;
  y: number;
  z: number;
  kind: 'tunnel' | 'impasse';
}

export interface ReefLayout {
  rocks: Rock[];
  spots: ReefSpot[];
  /** Ligne médiane des passages (crevasse, branche) : rien ne doit la boucher. */
  path: { x: number; z: number }[];
}

export const REEF = {
  /** Écart entre les murs de la crevasse (m). */
  gap: 2.4,
  /** Longueur de la crevasse principale et de la branche (m). */
  length: 26,
  branch: 11,
  /** Fond minimal pour un tunnel (m). */
  tunnelDepth: 4.6,
  /** Les blocs restent à cette distance sous la surface. */
  margin: 0.4,
};

/** Un récif autour de (cx, cz). Pur. */
export function reefLayout(w: ReefWorld, cx: number, cz: number, seed: number): ReefLayout {
  const rnd = mulberry32(seed);
  const rocks: Rock[] = [];
  const spots: ReefSpot[] = [];
  const depth = w.level - w.seabed(cx, cz);
  const wallH = Math.min(4.5, Math.max(1.4, depth - 2));
  const canTunnel = depth >= REEF.tunnelDepth;
  const step = 1.2;

  // Lignes médianes : la crevasse traverse le récif en serpentant ; la branche part d'un côté.
  const walk = (x0: number, z0: number, a0: number, len: number) => {
    const pts: { x: number; z: number; a: number }[] = [];
    let a = a0;
    let x = x0;
    let z = z0;
    for (let d = 0; d <= len; d += step) {
      pts.push({ x, z, a });
      a += (rnd() - 0.5) * 0.32;
      x += Math.cos(a) * step;
      z += Math.sin(a) * step;
    }
    return pts;
  };
  const a0 = rnd() * Math.PI * 2;
  const main = walk(cx - (Math.cos(a0) * REEF.length) / 2, cz - (Math.sin(a0) * REEF.length) / 2, a0, REEF.length);
  const bi = Math.floor(main.length * (0.25 + rnd() * 0.15));
  const side = rnd() < 0.5 ? -1 : 1;
  const branch = walk(main[bi].x, main[bi].z, main[bi].a + side * (1 + rnd() * 0.4), REEF.branch).slice(1);
  const path = [...main, ...branch];
  // Tunnel : le tiers central de la crevasse (après la branche).
  const t0 = Math.floor(main.length * 0.48);
  const t1 = Math.floor(main.length * 0.78);

  const free = (x: number, z: number, r: number) => {
    // Un bloc de mur ne doit pas mordre dans un passage (ni dans la branche qui croise le mur).
    for (const p of path) if (Math.hypot(x - p.x, z - p.z) < REEF.gap / 2 + r * 0.75) return false;
    return true;
  };
  const push = (x: number, y: number, z: number, r: number, top: boolean) => {
    if (!w.wet(x, z)) return;
    if (y + r > w.level - REEF.margin) return;
    rocks.push({ x, y, z, r, tint: rnd(), top });
  };

  // Murs : blocs empilés de chaque côté, plus une rangée extérieure plus basse (le massif a de l'épaisseur).
  const wall = (pts: { x: number; z: number; a: number }[]) => {
    for (const p of pts) {
      const nx = -Math.sin(p.a);
      const nz = Math.cos(p.a);
      for (const s of [-1, 1])
        for (const [off, hMax] of [
          [0, wallH],
          [1.5, wallH * 0.7],
        ]) {
          let y = 0;
          const r0 = 0.85 + rnd() * 0.45;
          const o = REEF.gap / 2 + r0 * 0.85 + off * r0;
          const x = p.x + nx * s * o + (rnd() - 0.5) * 0.3;
          const z = p.z + nz * s * o + (rnd() - 0.5) * 0.3;
          if (!free(x, z, r0)) continue;
          const floor = w.seabed(x, z);
          for (let k = 0; y < hMax; k++) {
            const r = r0 * (1 - k * 0.12);
            const cy = floor + y + r * 0.6;
            const last = cy + r * 0.9 >= floor + hMax;
            push(x + (rnd() - 0.5) * 0.25, cy, z + (rnd() - 0.5) * 0.25, r, last);
            y += r * 1.15;
          }
        }
    }
  };
  wall(main);
  wall(branch);

  // Voûte du tunnel : gros blocs posés en travers, au sommet des murs.
  if (canTunnel) {
    for (let i = t0; i <= t1; i++) {
      const p = main[i];
      const floor = w.seabed(p.x, p.z);
      const r = 1.3 + rnd() * 0.2;
      push(p.x, floor + wallH + 0.15, p.z, r, true);
      const nx = -Math.sin(p.a);
      const nz = Math.cos(p.a);
      for (const s of [-1, 1]) push(p.x + nx * s * 0.9, floor + wallH + 0.35, p.z + nz * s * 0.9, r * 0.9, true);
    }
    const m = main[Math.floor((t0 + t1) / 2)];
    spots.push({ x: m.x, y: w.seabed(m.x, m.z), z: m.z, kind: 'tunnel' });
  }
  // Cul-de-sac au bout de la branche : on le ferme d'un bloc.
  const end = branch[branch.length - 1];
  if (end) {
    const a = end.a;
    const r = 1.2;
    push(end.x + Math.cos(a) * (r + 0.9), w.seabed(end.x, end.z) + r * 0.6, end.z + Math.sin(a) * (r + 0.9), r, false);
    push(end.x + Math.cos(a) * (r + 0.9), w.seabed(end.x, end.z) + r * 1.8, end.z + Math.sin(a) * (r + 0.9), r * 0.85, true);
    spots.push({ x: end.x, y: w.seabed(end.x, end.z), z: end.z, kind: 'impasse' });
  }

  // Arche isolée à côté du récif : deux piliers et un linteau.
  const aa = a0 + Math.PI / 2 + (rnd() - 0.5) * 0.6;
  const ax = cx + Math.cos(aa) * 13;
  const az = cz + Math.sin(aa) * 13;
  const archH = Math.min(3.2, depth - 2.2);
  if (archH > 1.6 && w.wet(ax, az)) {
    const floor = w.seabed(ax, az);
    const px = Math.cos(aa);
    const pz = Math.sin(aa);
    for (const s of [-1, 1]) for (let y = 0; y < archH; y += 0.9) push(ax + px * s * 1.9, floor + y + 0.5, az + pz * s * 1.9, 0.75, false);
    for (let k = -2; k <= 2; k++) push(ax + px * k * 0.85, floor + archH + 0.5, az + pz * k * 0.85, 0.7, true);
  }
  return { rocks, spots, path };
}

/** Blocs de tous les récifs, rangés dans une grille pour les recherches de voisinage. */
export class RockField {
  readonly rocks: Rock[];
  private cells = new Map<number, number[]>();
  private readonly size = 4;
  private maxR = 0;

  constructor(rocks: Rock[]) {
    this.rocks = rocks;
    rocks.forEach((r, i) => {
      this.maxR = Math.max(this.maxR, r.r);
      const k = this.key(Math.floor(r.x / this.size), Math.floor(r.z / this.size));
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    });
  }

  private key(i: number, j: number) {
    return (i + 4096) * 8192 + (j + 4096);
  }

  /** Blocs proches de (x, z) dans un rayon `rad`. */
  near(x: number, z: number, rad: number, out: Rock[] = []): Rock[] {
    out.length = 0;
    const reach = rad + this.maxR;
    const i0 = Math.floor((x - reach) / this.size);
    const i1 = Math.floor((x + reach) / this.size);
    const j0 = Math.floor((z - reach) / this.size);
    const j1 = Math.floor((z + reach) / this.size);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const list = this.cells.get(this.key(i, j));
        if (list) for (const k of list) out.push(this.rocks[k]);
      }
    return out;
  }

  /** Le point (avec un rayon `r`) touche-t-il un bloc ? */
  hit(x: number, y: number, z: number, r: number): boolean {
    for (const k of this.near(x, z, r, this.tmp)) if (Math.hypot(x - k.x, y - k.y, z - k.z) < k.r * 0.95 + r) return true;
    return false;
  }

  /** Écarte un corps de rayon `r` des blocs (renvoie la position corrigée, ou null si rien ne touche). */
  push(x: number, y: number, z: number, r: number): [number, number, number] | null {
    let moved = false;
    for (let it = 0; it < 3; it++) {
      let any = false;
      for (const k of this.near(x, z, r, this.tmp)) {
        const dx = x - k.x;
        const dy = y - k.y;
        const dz = z - k.z;
        const d = Math.hypot(dx, dy, dz);
        const min = k.r * 0.95 + r;
        if (d >= min) continue;
        any = moved = true;
        if (d < 1e-6) {
          y = k.y + min;
          continue;
        }
        const f = (min - d) / d;
        x += dx * f;
        y += dy * f;
        z += dz * f;
      }
      if (!any) break;
    }
    return moved ? [x, y, z] : null;
  }

  private tmp: Rock[] = [];
}
