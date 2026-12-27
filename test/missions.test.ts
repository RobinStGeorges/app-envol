import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  angleStep,
  canPlay,
  canyonExit,
  crossedRing,
  findSummit,
  followTimer,
  MISSIONS,
  missionsFor,
  ringCourse,
  type MissionControl,
  type MissionWorld,
} from '../src/game/missions';
import { initialState, type FlightState } from '../src/game/flight';
import { CANYON } from '../src/game/canyon';
import { PARC, parcHeight } from '../src/game/parc';
import { BIRDS, DECORS } from '../src/lib/catalog';
import { formatTime, parseRecords, withSuccess } from '../src/lib/missions';

const bird = (id: string) => BIRDS.find((b) => b.id === id)!;

describe('missions : la liste demandée', () => {
  it('les bonnes missions sur chaque carte', () => {
    const count = Object.fromEntries(DECORS.map((d) => [d.id, missionsFor(d.id).length]));
    expect(count).toEqual({ maison: 4, parc: 6, foret: 4, montagne: 4, mer: 2, canyon: 4, nuit: 3 });
    expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(MISSIONS.length);
  });
  it('certaines missions sont réservées à un animal', () => {
    const m = (id: string) => MISSIONS.find((x) => x.id === id)!;
    expect(canPlay(m('maison-grenier'), bird('chat'))).toBe(true);
    expect(canPlay(m('maison-grenier'), bird('buse'))).toBe(false);
    expect(canPlay(m('foret-sangliers'), bird('hulotte'))).toBe(true);
    expect(canPlay(m('foret-sangliers'), bird('mesange'))).toBe(false);
    expect(canPlay(m('foret-slalom'), bird('chat'))).toBe(false);
    expect(canPlay(m('parc-cerf'), bird('araignee'))).toBe(true);
  });
});

describe('missions : briques de logique', () => {
  it('anneau traversé seulement dans le cercle et dans le bon sens', () => {
    expect(crossedRing([0, 5, 1], [0, 5, -1], [0, 5, 0], [0, 0, -1], 2)).toBe(true);
    expect(crossedRing([3, 5, 1], [3, 5, -1], [0, 5, 0], [0, 0, -1], 2)).toBe(false);
    expect(crossedRing([0, 5, -1], [0, 5, 1], [0, 5, 0], [0, 0, -1], 2)).toBe(false);
  });
  it('suivi : le compte monte, et repart à zéro après une seconde de perte', () => {
    let t = { held: 0, lost: 0 };
    for (let i = 0; i < 50; i++) t = followTimer(t, true, 0.1);
    expect(t.held).toBeCloseTo(5);
    t = followTimer(t, false, 0.5);
    expect(t.held).toBeCloseTo(5);
    t = followTimer(t, false, 0.6);
    expect(t.held).toBe(0);
  });
  it('un tour complet fait 2π', () => {
    let a = 0;
    let p = [10, 0];
    for (let k = 1; k <= 100; k++) {
      const q = [Math.cos((k / 100) * Math.PI * 2) * 10, Math.sin((k / 100) * Math.PI * 2) * 10];
      a += angleStep(p[0], p[1], q[0], q[1], 0, 0);
      p = q;
    }
    expect(Math.abs(a)).toBeCloseTo(Math.PI * 2, 3);
  });
  it('les anneaux du slalom évitent les troncs', () => {
    const trees = Array.from({ length: 400 }, (_, i) => ({ x: ((i * 37) % 200) - 100, z: Math.floor(i / 10) * 7 - 140 }));
    const rings = ringCourse({ x: 0, z: 0, yaw: 0 }, 10, 24, trees, () => 0, 4.5);
    expect(rings).toHaveLength(10);
    for (const r of rings) {
      const clear = Math.min(...trees.map((t) => Math.hypot(t.x - r.c[0], t.z - r.c[2])));
      expect(clear).toBeGreaterThan(1.5);
      expect(r.c[1]).toBeCloseTo(4.5);
    }
  });
  it('sommet trouvé', () => {
    const s = findSummit((x, z) => 100 - Math.hypot(x - 37, z + 21) * 0.5, 200);
    expect(s.x).toBeCloseTo(37, 0);
    expect(s.z).toBeCloseTo(-21, 0);
  });
  it('sortie du labyrinthe : sur le bord, loin de l’oasis par les gorges', () => {
    const e = canyonExit();
    const N = CANYON.n;
    expect(e.i === 0 || e.j === 0 || e.i === N - 1 || e.j === N - 1).toBe(true);
    expect(e.steps).toBeGreaterThan(8);
  });
  it('records : premier passage, record battu ou non', () => {
    let r = parseRecords({ x: { done: true, best: 'n' }, y: 3 });
    expect(r).toEqual({ x: { done: true, best: undefined } });
    const a = withSuccess(r, 'course', 42, true);
    expect(a.record).toBe(true);
    r = a.records;
    expect(withSuccess(r, 'course', 50, true).record).toBe(false);
    expect(withSuccess(r, 'course', 30, true).records.course.best).toBe(30);
    expect(formatTime(83.44)).toBe('1:23,4');
    expect(formatTime(9.96)).toBe('10,0 s');
  });
});

// Petit monde factice pour jouer une mission image par image.
function fakeWorld(decorId: string, groundAt: (x: number, z: number) => number, extra: Partial<MissionWorld> = {}): MissionWorld {
  return {
    decorId,
    birdId: 'buse',
    wingspan: 1.2,
    walker: false,
    scene: new THREE.Scene(),
    groundAt,
    ceiling: 140,
    placements: [],
    spawn: { x: 0, z: 0, yaw: 0 },
    animals: () => [],
    wild: () => [],
    fish: () => null,
    ...extra,
  };
}
function control(onTeleport?: (p: unknown) => void): MissionControl {
  return { teleport: (p) => onTeleport?.(p), forceTime: () => {}, boostFish: () => {}, drum: () => {} };
}
const frame = (s: FlightState, prev: FlightState, flapping = false) => ({ state: s, prev, dt: 0.05, flapping, camera: new THREE.PerspectiveCamera() });

describe('missions : de bout en bout', () => {
  it('maison : les 5 nids, un par un', () => {
    const def = MISSIONS.find((m) => m.id === 'maison-nids')!;
    const t = def.create(fakeWorld('maison', () => 0), control());
    const spots: [number, number, number][] = [
      [7.05, 8.51, 5.75],
      [7.375, 4.1, 0.51],
      [1.6, 5.22, 4.2],
      [12.98, 2.87, -49.3],
      [-14.7, 10.26, -5.85],
    ];
    let s = initialState(0);
    let st = t.update(frame(s, s));
    expect(st.progress).toBe('Nids : 0/5');
    for (const [x, y, z] of spots) {
      const n = { ...s, x, y: y + 0.5, z };
      st = t.update(frame(n, s));
      s = n;
    }
    expect(st.phase).toBe('reussie');
    t.dispose();
  });
  it('parc : un tour du lac à basse altitude réussit, trop haut on recommence', () => {
    const def = MISSIONS.find((m) => m.id === 'parc-lac')!;
    const t = def.create(fakeWorld('parc', parcHeight), control());
    const at = (a: number, h: number): FlightState => {
      const x = PARC.lake.x + Math.cos(a) * (PARC.lake.r + 12);
      const z = PARC.lake.z + Math.sin(a) * (PARC.lake.r + 12);
      return { ...initialState(0), x, z, y: parcHeight(x, z) + h };
    };
    let prev = at(0, 1.5);
    let st = t.update(frame(prev, prev));
    for (let k = 1; k <= 200 && st.phase !== 'reussie'; k++) {
      const s = at((k / 200) * Math.PI * 2 * 1.02, k === 100 ? 8 : 1.5);
      st = t.update(frame(s, prev));
      prev = s;
    }
    expect(st.phase).toBe('en cours'); // le passage à 8 m a remis le tour à zéro
    for (let k = 0; k <= 210 && st.phase !== 'reussie'; k++) {
      const s = at(Math.PI * 2 * 1.02 + (k / 200) * Math.PI * 2, 1.5);
      st = t.update(frame(s, prev));
      prev = s;
    }
    expect(st.phase).toBe('reussie');
  });
  it('montagne : un battement d’ailes renvoie au départ', () => {
    const def = MISSIONS.find((m) => m.id === 'montagne-thermiques')!;
    let teleports = 0;
    const t = def.create(fakeWorld('montagne', (x, z) => 100 - Math.hypot(x, z) * 0.3), control(() => teleports++));
    expect(teleports).toBe(1);
    const s = { ...initialState(0), y: 50 };
    const st = t.update(frame(s, s, true));
    expect(teleports).toBe(2);
    expect(st.message).toMatch(/battement/);
    const top = { ...s, x: 0, z: 0, y: 102 };
    expect(t.update(frame(top, s)).phase).toBe('reussie');
  });
  it('suivre un chien 15 s', () => {
    const def = MISSIONS.find((m) => m.id === 'parc-chien')!;
    let dog = { x: 0, y: 0, z: 0 };
    const t = def.create(fakeWorld('parc', () => 0, { animals: (id) => (id === 'border' ? [dog] : []) }), control());
    let s = { ...initialState(0), y: 3 };
    let st = t.update(frame(s, s));
    for (let i = 0; i < 320 && st.phase !== 'reussie'; i++) {
      dog = { x: dog.x + 0.3, y: 0, z: 0 };
      const n = { ...s, x: dog.x - 5 };
      st = t.update(frame(n, s));
      s = n;
    }
    expect(st.phase).toBe('reussie');
  });
});
