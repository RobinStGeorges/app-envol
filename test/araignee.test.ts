import { describe, expect, it } from 'vitest';
import { buildColliders } from '../src/game/colliders';
import { initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { rotateAround, rotateFromTo, type V3 } from '../src/game/araignee';
import type { Controls } from '../src/lib/controls';

// Pièce : sol à y = 0 (relief), mur en x ∈ [2, 2.2] haut de 2,5 m, plafond à 2,5 m, table (0,7 m) vers z = -3.
const boxes = buildColliders([
  [2.1, 1.25, 0, 0.1, 1.25, 10], // mur
  [0, 2.6, 0, 10, 0.1, 10], // plafond (dessous à 2,5 m)
  [-1, 0.35, -3, 0.5, 0.35, 0.4], // table
]);
const R = 0.009;
const surface = (q: V3, maxDist: number) => {
  let best: { point: V3; normal: V3; dist: number } | null = null;
  const h = boxes.nearest({ x: q[0], y: q[1], z: q[2] }, maxDist);
  if (h) best = { point: [h.point.x, h.point.y, h.point.z], normal: [h.normal.x, h.normal.y, h.normal.z], dist: h.dist };
  const d = q[1];
  if (d <= maxDist && (!best || d < best.dist)) best = { point: [q[0], 0, q[2]], normal: [0, 1, 0], dist: d };
  return best;
};
/** Fil : premier point d'une boîte ou du sol le long du rayon. */
const webcast = (from: V3, dir: V3, max: number): V3 | null => {
  for (let t = 0.01; t < max; t += 0.01) {
    const x = from[0] + dir[0] * t, y = from[1] + dir[1] * t, z = from[2] + dir[2] * t;
    if (y <= 0 || boxes.blocked({ x, y, z }, 0.001)) return [x, y, z];
  }
  return null;
};
const P: FlightParams = { cruise: 0.3, agility: 3, worldRadius: 500, ceiling: 100, radius: R, walker: true, spider: { surface, webcast } };
const start = (x: number, z: number, yaw: number): FlightState => ({
  ...initialState(0),
  x, y: R, z, yaw, speed: 0, mode: 'walk', grounded: true,
  sn: [0, 1, 0], sf: [-Math.sin(yaw), 0, -Math.cos(yaw)], anchor: null, rope: 0,
});
const C = (o: Partial<Controls> = {}): Controls => ({ turn: 0, climb: 0, flap: false, ...o });
const run = (s: FlightState, c: Controls, secs: number, each?: (s: FlightState) => void) => {
  for (let i = 0; i < secs * 60; i++) {
    s = step(s, c, 1 / 60, P);
    each?.(s);
  }
  return s;
};

describe('araignée', () => {
  it('rotations utilitaires', () => {
    const v = rotateAround([1, 0, 0], [0, 1, 0], Math.PI / 2);
    expect(v[2]).toBeCloseTo(-1);
    const w = rotateFromTo([0, 0, -1], [0, 1, 0], [-1, 0, 0]);
    expect(w[1]).toBeCloseTo(0);
  });

  it('marche jusqu’au mur, grimpe dessus, puis passe au plafond', () => {
    // Cap vers +x (yaw = -π/2) : droit sur le mur.
    let s = start(1, 0, -Math.PI / 2);
    s = run(s, C({ climb: 1, hover: true }), 2);
    expect(s.x).toBeGreaterThan(1.9);
    expect(s.y).toBeGreaterThan(0.3); // sur le mur
    expect(s.sn![0]).toBeLessThan(-0.9); // haut = normale du mur (vers -x)
    expect(s.mode).toBe('walk');
    s = run(s, C({ climb: 1, hover: true }), 3);
    expect(s.y).toBeGreaterThan(2.45); // au plafond
    expect(s.sn![1]).toBeLessThan(-0.9); // tête en bas
    expect(s.x).toBeLessThan(2);
    // Tient au plafond sans tomber.
    const y = s.y;
    s = run(s, C(), 2);
    expect(s.mode).toBe('walk');
    expect(s.y).toBeCloseTo(y, 3);
  });

  it('grimpe sur la table par le côté et en fait le tour par l’arête', () => {
    let s = start(-1, -2, 0); // cap vers -z : vers la table
    let maxY = 0;
    s = run(s, C({ climb: 1 }), 6, (q) => (maxY = Math.max(maxY, q.y)));
    expect(maxY).toBeGreaterThan(0.69);
    expect(s.mode).toBe('walk');
  });

  it('tire un fil au plafond, se balance, le lâche et retombe sur ses pattes', () => {
    let s = start(0, 0, 0);
    // Fil vers le haut et devant.
    s = step(s, C({ land: true, aim: [0, 0.8, -0.6] }), 1 / 60, P);
    expect(s.anchor).not.toBeNull();
    expect(s.anchor![1]).toBeCloseTo(2.5, 1);
    s = run(s, C({ land: true }), 0.05);
    // Saut puis remontée le long du fil : elle quitte le sol et reste au bout du fil.
    s = step(s, C({ flap: true }), 1 / 60, P);
    let maxRope = 0;
    s = run(s, C({ climb: 1 }), 1.5, (q) => {
      if (q.anchor) maxRope = Math.max(maxRope, Math.hypot(q.x - q.anchor[0], q.y - q.anchor[1], q.z - q.anchor[2]) - (q.rope ?? 0));
    });
    expect(s.mode).toBe('fly');
    expect(s.y).toBeGreaterThan(0.5);
    expect(maxRope).toBeLessThan(1e-6); // jamais plus loin que la longueur du fil
    // Balancier : elle passe d'un côté à l'autre du point d'accroche.
    let minZ = Infinity, maxZ = -Infinity;
    s = run(s, C(), 3, (q) => ((minZ = Math.min(minZ, q.z - q.anchor![2])), (maxZ = Math.max(maxZ, q.z - q.anchor![2]))));
    expect(minZ).toBeLessThan(-0.1);
    expect(maxZ).toBeGreaterThan(0.1);
    // Lâcher : appui sur le bouton du fil.
    s = step(s, C({ land: true }), 1 / 60, P);
    expect(s.anchor).toBeNull();
    s = run(s, C(), 3);
    expect(s.mode).toBe('walk');
    expect(s.y).toBeCloseTo(R, 3);
  });

  it('saute de la table avec un fil accroché : reste pendue au bout', () => {
    // Au bord de la table (bord à z = -2,6), cap vers +z, fil au plafond juste au-dessus.
    let s: FlightState = { ...start(-1, -2.61, Math.PI), y: 0.7 + R, sf: [0, 0, 1] };
    s = step(s, C({ land: true, aim: [0, 1, 0] }), 1 / 60, P);
    expect(s.anchor).not.toBeNull();
    s = { ...s, speed: 0.3 };
    s = step(s, C({ flap: true, climb: 1 }), 1 / 60, P);
    expect(s.mode).toBe('fly');
    s = run(s, C(), 5);
    expect(s.anchor).not.toBeNull();
    expect(s.y).toBeGreaterThan(0.3); // pendue (ou accrochée au flanc de la table), pas au sol
  });
});

describe('araignée : saut et fil', () => {
  it('avec un fil, la touche de saut fait sauter puis remonter le fil tant qu’elle est maintenue', () => {
    let s = start(0, 0, 0);
    s = step(s, C({ land: true, aim: [0, 1, 0] }), 1 / 60, P); // fil au plafond (2,5 m) juste au-dessus
    s = run(s, C(), 0.05);
    const rope0 = s.rope!;
    s = run(s, C({ flap: true }), 1); // appui maintenu : saut puis remontée
    expect(s.mode).toBe('fly');
    expect(s.rope!).toBeLessThan(rope0 - 2);
    expect(s.y).toBeGreaterThan(2);
    // Relâché : elle reste pendue là.
    const y = s.y;
    s = run(s, C(), 1);
    expect(Math.abs(s.y - y)).toBeLessThan(0.1);
  });
});
