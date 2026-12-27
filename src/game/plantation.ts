// Où poussent les arbres du mode réaliste, et ce qu'on voit au-delà de la carte (fonctions pures, testées) :
//   - `fillTrees` : bois et lisières ajoutés aux arbres de la carte (eux gardent leur place : des missions s'en servent) ;
//   - `farHeight` : relief lointain (collines, chaînes de montagnes, mesas) qui prolonge la carte jusqu'à l'horizon.
import type { DecorSpec } from '../lib/catalog';
import { heightAt, mulberry32, seedOf, valueNoise, WORLD_RADIUS } from './terrain';
import { lakeEdge, pathDistance, PARC } from './parc';

export interface Plant {
  kind: 'conifer' | 'leafy';
  x: number;
  y: number;
  z: number;
  /** Hauteur (m). */
  h: number;
  rot: number;
  /** Nuance propre à l'arbre (-0,5..0,5). */
  tint: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance (m) jusqu'où va le relief lointain. */
export const FAR_RADIUS = 3600;

/** Hauteur du paysage au-delà de la carte ; égale au relief de la carte jusqu'à `edge`. */
export function farHeight(x: number, z: number, d: Pick<DecorSpec, 'id' | 'hills'>, edge = WORLD_RADIUS * 1.3): number {
  const r = Math.max(Math.abs(x), Math.abs(z));
  // Le relief de la carte, prolongé en douceur (sans suivre ses pentes jusqu'à l'infini).
  const k = r > edge ? edge / r : 1;
  const base = heightAt(x * k, z * k, d);
  const t = smooth(edge, edge + 700, r);
  if (t === 0) return base;
  const n = valueNoise(x * 0.0016 + 40, z * 0.0016 - 13) * 0.68 + valueNoise(x * 0.0051 - 7, z * 0.0051 + 21) * 0.24 + valueNoise(x * 0.017, z * 0.017) * 0.08;
  switch (d.id) {
    case 'montagne': {
      let ridge = 0;
      let amp = 1;
      let f = 0.0013;
      let norm = 0;
      for (let o = 0; o < 5; o++) {
        ridge += (1 - Math.abs(valueNoise(x * f + 9 * o, z * f - 4 * o) * 2 - 1)) ** 2 * amp;
        norm += amp;
        amp *= 0.48;
        f *= 2.15;
      }
      return base + t * (ridge / norm) * 520;
    }
    case 'canyon': {
      // Mesas aux flancs raides, posées sur le plateau.
      const mesa = smooth(0.52, 0.57, n) * 0.6 + smooth(0.6, 0.64, n) * 0.4;
      return base + t * (mesa * 130 - 6);
    }
    case 'mer': {
      const land = smooth(-60, 500, x);
      return base * (1 - t) + t * (land * (20 + n * 170) - (1 - land) * 12);
    }
    default:
      return base * (1 - t) + t * (6 + n * (d.id === 'foret' ? 190 : 130));
  }
}

/** Réglages des bois par carte : écart entre arbres (m), seuil de bruit (plus haut = plus clairsemé), hauteurs, part de conifères. */
interface Wood {
  step: number;
  cover: number;
  h: [number, number];
  conifer: number;
  /** L'endroit convient-il ? (pente en m/m) */
  ok: (x: number, y: number, z: number, slope: number) => boolean;
}
const WOODS: Record<string, Wood> = {
  foret: { step: 7.4, cover: 0.4, h: [12, 23], conifer: 0.5, ok: (x, _y, z) => Math.hypot(x, z) > 15 },
  parc: {
    step: 8.5,
    cover: 0.4,
    h: [10, 19],
    conifer: 0.2,
    ok: (x, _y, z) => Math.hypot(x, z) > 205 && pathDistance(x, z) > 8 && lakeEdge(x, z) > 8 && Math.hypot(x - PARC.thicket.x, z - PARC.thicket.z) > PARC.thicket.r + 6,
  },
  montagne: { step: 6.5, cover: 0.41, h: [8, 17], conifer: 0.93, ok: (x, y, z, s) => Math.hypot(x, z) > 45 && y < 40 && s < 0.75 },
  mer: { step: 9, cover: 0.5, h: [6, 11], conifer: 1, ok: (x, y) => x > 55 && y > 5 },
  nuit: { step: 8, cover: 0.46, h: [11, 20], conifer: 0.5, ok: (x, _y, z) => Math.hypot(x, z) > 40 },
};

/** Bois de la carte (jusqu'à `r0`) puis forêts lointaines (jusqu'à `r1`) ; `spread` écarte les arbres (téléphone). */
export function fillTrees(d: Pick<DecorSpec, 'id' | 'hills'>, r0 = 430, r1 = 1500, spread = 1): Plant[] {
  const w = WOODS[d.id];
  if (!w) return [];
  const rnd = mulberry32(seedOf(d.id) ^ 0xb015);
  const out: Plant[] = [];
  const add = (from: number, to: number, step: number, scale: number) => {
    const n = Math.ceil(to / step);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const x = (i + (rnd() - 0.5) * 0.95) * step;
        const z = (j + (rnd() - 0.5) * 0.95) * step;
        const k = rnd(), hh = rnd(), rot = rnd() * Math.PI * 2, tint = rnd() - 0.5;
        const r = Math.max(Math.abs(x), Math.abs(z));
        if (r < from || r >= to) continue;
        const patch = valueNoise(x * 0.013 + 5, z * 0.013 + 9) * 0.75 + valueNoise(x * 0.05, z * 0.05 + 31) * 0.25;
        if (patch < w.cover) continue;
        const y = farHeight(x, z, d);
        const slope = Math.hypot(farHeight(x + 2, z, d) - y, farHeight(x, z + 2, d) - y) / 2;
        if (!w.ok(x, y, z, slope)) continue;
        // Lisières plus basses que le cœur du bois.
        const edge = 0.7 + 0.3 * smooth(w.cover, w.cover + 0.12, patch);
        out.push({ kind: k < w.conifer ? 'conifer' : 'leafy', x, y, z, h: (w.h[0] + (w.h[1] - w.h[0]) * hh) * edge * scale, rot, tint });
      }
  };
  add(0, r0, w.step * spread, 1);
  add(r0, r1, Math.max(17, w.step * 2.2) * spread, 1.25);
  return out;
}

