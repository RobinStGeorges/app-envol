import { describe, expect, it } from 'vitest';
import { inLake, lakeEdge, onPath, PARC, parcHeight, parcPlacements } from '../src/game/parc';
import { CRITTERS, faunaFor, stepCritter, type CritterState } from '../src/game/faune';
import { presenceFor, WILD } from '../src/game/oiseauxSauvages';
import { mulberry32 } from '../src/game/terrain';
import { DECORS } from '../src/lib/catalog';
import { parseSettings } from '../src/lib/settings';

describe('le parc (remplace le jardin)', () => {
  it('le jardin a disparu, le parc est la carte par défaut', () => {
    expect(DECORS.some((d) => d.id === 'jardin')).toBe(false);
    expect(DECORS.some((d) => d.id === 'parc')).toBe(true);
    expect(parseSettings({ decor: 'jardin' }).decor).toBe('parc');
  });
  it('un lac sous le niveau de l’eau, une île au milieu, des berges douces', () => {
    expect(parcHeight(PARC.lake.x, PARC.lake.z + 25)).toBeLessThan(-0.5);
    expect(inLake(PARC.lake.x, PARC.lake.z + 25)).toBe(true);
    expect(parcHeight(PARC.island.x, PARC.island.z)).toBeGreaterThan(0.3);
    expect(inLake(PARC.island.x, PARC.island.z)).toBe(false);
    expect(parcHeight(PARC.spawn.x, PARC.spawn.z)).toBeGreaterThan(0.2);
  });
  it('des allées autour du lac et à travers le parc, jamais dans l’eau', () => {
    let n = 0;
    for (let x = -200; x <= 200; x += 2)
      for (let z = -200; z <= 200; z += 2)
        if (onPath(x, z)) {
          n++;
          expect(lakeEdge(x, z)).toBeGreaterThan(0);
        }
    expect(n).toBeGreaterThan(300);
  });
  it('arbres, fleurs et bancs : ni sur les allées ni dans le lac ; le bosquet du cerf est bien fourni', () => {
    const props = parcPlacements(1);
    const trees = props.filter((p) => p.kind === 'arbre' || p.kind === 'sapin');
    expect(trees.length).toBeGreaterThan(150);
    for (const p of trees) {
      expect(onPath(p.x, p.z)).toBe(false);
      expect(inLake(p.x, p.z)).toBe(false);
    }
    const T = PARC.thicket;
    expect(props.filter((p) => Math.hypot(p.x - T.x, p.z - T.z) < T.r).length).toBeGreaterThan(40);
    expect(props.filter((p) => p.kind === 'banc').length).toBeGreaterThan(10);
  });
  it('des chiens qui courent sans s’enfuir, des canards, un cerf caché qui revient à son bosquet', () => {
    const plan = faunaFor('parc');
    expect(plan.ducks).toBeGreaterThan(4);
    expect(plan.hidden?.[0].sp).toBe(CRITTERS.cerf);
    const dogs = plan.ground.filter((g) => g.sp.playful);
    expect(dogs.length).toBeGreaterThanOrEqual(3);
    const rnd = mulberry32(4);
    const ok = () => true;
    // Chien : le joueur à côté, il ne fuit jamais, et il court souvent.
    let s: CritterState = { x: 0, z: 0, yaw: 0, mode: 'pause', timer: 0, tx: 0, tz: 0, hx: 0, hz: 0, speed: 0, phase: 0 };
    let maxSpeed = 0;
    for (let i = 0; i < 2000; i++) {
      s = stepCritter(s, CRITTERS.border, 1 / 20, rnd, ok, { x: s.x + 1, z: s.z });
      expect(s.mode).not.toBe('fuite');
      maxSpeed = Math.max(maxSpeed, s.speed);
    }
    expect(maxSpeed).toBeGreaterThan(CRITTERS.border.walk * 2);
    // Cerf : il fuit quand on approche, puis revient dans son bosquet.
    let c: CritterState = { x: PARC.thicket.x, z: PARC.thicket.z, yaw: 0, mode: 'pause', timer: 0, tx: 0, tz: 0, hx: PARC.thicket.x, hz: PARC.thicket.z, speed: 0, phase: 0 };
    const player = { x: c.x + 5, z: c.z };
    for (let i = 0; i < 40; i++) c = stepCritter(c, CRITTERS.cerf, 1 / 20, rnd, ok, player);
    expect(Math.hypot(c.x - player.x, c.z - player.z)).toBeGreaterThan(8);
    for (let i = 0; i < 3000; i++) c = stepCritter(c, CRITTERS.cerf, 1 / 20, rnd, ok);
    expect(Math.hypot(c.x - PARC.thicket.x, c.z - PARC.thicket.z)).toBeLessThan(CRITTERS.cerf.range + 3);
  });
  it('oiseaux du parc : pigeons, mouettes, hérons… et pas de vrai gypaète', () => {
    const p = presenceFor('parc');
    expect(p.some((x) => x.sp === WILD.heron)).toBe(true);
    expect(p.some((x) => x.sp === WILD.pigeon)).toBe(true);
    expect(p.find((x) => x.sp === WILD.gypaete)?.chance ?? 0).toBeLessThan(0.01);
  });
});
