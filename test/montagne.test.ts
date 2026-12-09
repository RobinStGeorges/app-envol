import { describe, expect, it } from 'vitest';
import { montagneHeight, MONTAGNE_MAX, mulberry32, CEILING } from '../src/game/terrain';
import { montagneColor, montagnePlacements, SNOW_LINE, TREE_LINE } from '../src/game/montagne';
import { ibexHerds, IBEX, stepIbex, type IbexState } from '../src/game/bouquetins';

describe('carte montagne', () => {
  it('vallée douce au départ, sommets sous le plafond de vol', () => {
    expect(Math.abs(montagneHeight(0, 0))).toBeLessThan(5);
    let max = -Infinity;
    for (let x = -420; x <= 420; x += 6) for (let z = -420; z <= 420; z += 6) max = Math.max(max, montagneHeight(x, z));
    expect(max).toBeGreaterThan(90); // de vrais sommets
    expect(max).toBeLessThanOrEqual(MONTAGNE_MAX + 1e-6);
    expect(max).toBeLessThan(CEILING - 10);
  });
  it('couleurs : neige en haut, roche sur les falaises, prairie en bas', () => {
    const [r, g, b] = montagneColor(10, SNOW_LINE + 25, 10, 0.95);
    expect(Math.min(r, g, b)).toBeGreaterThan(0.75); // blanc
    const roche = montagneColor(10, 40, 10, 0.5);
    expect(Math.abs(roche[0] - roche[1])).toBeLessThan(0.06); // gris
    const pre = montagneColor(5, 2, 5, 0.99);
    expect(pre[1]).toBeGreaterThan(pre[0]); // vert
  });
  it('les arbres restent sous la limite des arbres, pas au point de départ', () => {
    const props = montagnePlacements(1100);
    const arbres = props.filter((p) => p.kind !== 'rocher');
    expect(arbres.length).toBeGreaterThan(500);
    expect(props.filter((p) => p.kind === 'rocher').length).toBeGreaterThan(60);
    for (const a of arbres) {
      expect(a.y).toBeLessThan(TREE_LINE + 10.01);
      expect(Math.hypot(a.x, a.z)).toBeGreaterThan(14);
    }
  });
});

describe('bouquetins', () => {
  const ground = montagneHeight;
  it('les hardes sont sur les premières pentes, visibles depuis la vallée', () => {
    const herds = ibexHerds(ground);
    expect(herds.length).toBe(3);
    for (const h of herds) {
      expect(Math.hypot(h.x, h.z)).toBeLessThan(120);
      expect(ground(h.x, h.z)).toBeGreaterThan(6);
    }
  });
  it('marchent, s’arrêtent au hasard et restent dans leur territoire', () => {
    const [h] = ibexHerds(ground);
    let s: IbexState = { x: h.x, z: h.z, yaw: 0, mode: 'pause', timer: 0.5, tx: h.x, tz: h.z, hx: h.x, hz: h.z, speed: 0, phase: 0 };
    const rnd = mulberry32(5);
    let marche = 0;
    let arret = 0;
    let parcours = 0;
    for (let i = 0; i < 20 * 60 * 10; i++) {
      const prev = s;
      s = stepIbex(s, 1 / 20, rnd, ground);
      parcours += Math.hypot(s.x - prev.x, s.z - prev.z);
      if (s.mode === 'marche') marche++;
      else arret++;
      expect(Math.hypot(s.x - h.x, s.z - h.z)).toBeLessThan(IBEX.range + 3);
      expect(s.speed).toBeLessThanOrEqual(IBEX.walk + 1e-9);
    }
    expect(marche).toBeGreaterThan(1000); // il marche…
    expect(arret).toBeGreaterThan(1000); // …et il s'arrête
    expect(parcours).toBeGreaterThan(50);
  });
});
