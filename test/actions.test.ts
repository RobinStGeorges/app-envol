import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BREAK_SPEED, Prises, canCarry, fallStep, makeItem, scatter, type ItemKind } from '../src/game/prises';
import { criLength, criOf } from '../src/game/cris';
import { CRITTERS, hearCall, type CritterState } from '../src/game/faune';
import { MISSIONS, type MissionControl, type MissionStatus, type MissionWorld } from '../src/game/missions';
import { initialState, type FlightState } from '../src/game/flight';
import { BIRDS } from '../src/lib/catalog';
import { MISSION_INFO, canPlay } from '../src/lib/missionList';
import { controlsHelp } from '../src/lib/aide';
import { DEFAULT_BINDINGS, XBOX, mergeControls, parseBindings, readGamepad, readKeyboard } from '../src/lib/controls';
import { parcHeight, parcPlacements } from '../src/game/parc';

const bird = (id: string) => BIRDS.find((b) => b.id === id)!;
const track = <T>(x: T) => x;
const at = (x: number, y: number, z: number, p: Partial<FlightState> = {}): FlightState => ({ ...initialState(0), x, y, z, ...p });

describe('commandes : saisir et crier', () => {
  it('clavier E / F, manette X / Y', () => {
    expect(readKeyboard(new Set(['KeyE']))).toMatchObject({ act: true, call: false });
    expect(readKeyboard(new Set(['KeyF']))).toMatchObject({ act: false, call: true });
    const buttons = Array.from({ length: 16 }, (_, i) => ({ pressed: i === XBOX.X, value: 0 }));
    expect(readGamepad({ axes: [0, 0, 0, 0], buttons })).toMatchObject({ act: true, call: false });
    expect(mergeControls({ turn: 0, climb: 0, flap: false, call: true }, { turn: 0, climb: 0, flap: false }).call).toBe(true);
  });
  it('anciens réglages : touches par défaut, sans voler une touche déjà choisie', () => {
    const { act: _a, call: _c, ...old } = DEFAULT_BINDINGS.keys;
    expect(parseBindings({ keys: old }).keys.act).toEqual(['KeyE']);
    const p = parseBindings({ keys: { ...old, flap: ['Space', 'KeyF'] } });
    expect(p.keys.call).toEqual([]);
    expect(p.keys.flap).toEqual(['Space', 'KeyF']);
  });
  it('aide : seulement ce que l’animal sait faire, « Pause » reste en dernier', () => {
    const rows = controlsHelp({ cry: 'Miauler', carries: true, walker: true }, 'clavier', (a) => a);
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['Saisir / lâcher', 'Miauler']));
    expect(rows.at(-1)!.action).toBe('Pause');
    expect(controlsHelp({ climber: true, walker: true }, 'clavier', (a) => a).some((r) => r.action === 'Saisir / lâcher')).toBe(false);
  });
});

describe('objets', () => {
  it('chacun porte selon sa taille', () => {
    const can = (id: string, k: ItemKind) => canCarry(bird(id), k);
    expect(can('mesange', 'brindille')).toBe(true);
    expect(can('mesange', 'noix')).toBe(false);
    expect(can('colibri', 'brindille')).toBe(false);
    expect(can('pie', 'noix')).toBe(true);
    expect(can('hulotte', 'proie')).toBe(true);
    expect(can('buse', 'os')).toBe(false);
    expect(can('gypaete', 'os')).toBe(true);
    for (const k of ['brindille', 'proie'] as const) for (const id of ['araignee', 'shubunkin']) expect(can(id, k)).toBe(false);
  });
  const drop = (h: number) => {
    let p = { x: 0, y: h, z: 0, vx: 5, vy: 0, vz: 0 };
    for (let i = 0; i < 2000; i++) {
      const r = fallStep(p, 1 / 60, 0);
      p = r.p;
      if (r.impact !== null) return { impact: r.impact, x: p.x };
    }
    throw new Error('jamais au sol');
  };
  it('chute : l’élan est gardé, un os casse à 30 m mais pas à 15 m', () => {
    expect(drop(30).impact).toBeGreaterThan(BREAK_SPEED);
    expect(drop(15).impact).toBeLessThan(BREAK_SPEED);
    expect(drop(30).x).toBeGreaterThan(8);
  });
  it('saisir, porter, lâcher ; appuyer un peu trop tôt marche', () => {
    const p = new Prises(new THREE.Scene(), bird('pie'), () => 0);
    const it0 = p.add('noix', 0, 0, makeItem('noix', track));
    p.update(0.1, at(0, 1, 2), true);
    expect(p.held).toHaveLength(0);
    expect(p.update(0.1, at(0, 0.5, 0.5), false).grabbed).toBe(it0);
    p.update(0.1, at(10, 5, 0), false);
    expect(it0.x).toBeCloseTo(10, 0);
    expect(p.update(0.1, at(10, 5, 0), true).dropped).toBe(it0);
    for (let i = 0; i < 40; i++) p.update(0.05, at(20, 5, 0), false);
    expect(it0).toMatchObject({ state: 'pose', y: 0 });
  });
  it('un objet lâché au-dessus d’un toit reste sur le toit', () => {
    const p = new Prises(new THREE.Scene(), bird('pie'), () => 0, (_x, y) => y < 3);
    const n = p.add('noix', 0, 0, makeItem('noix', track), 5);
    p.update(0.05, at(0, 5, 0), true);
    p.update(0.05, at(0, 5, 0), true);
    for (let i = 0; i < 60; i++) p.update(0.05, at(9, 9, 9), false);
    expect(n.state).toBe('pose');
    expect(n.y).toBeGreaterThanOrEqual(3);
  });
  it('emplacements tirés : écartés et libres', () => {
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts = scatter(6, { x: 0, z: 0 }, 5, 20, 3, (x) => x > 0, rnd);
    expect(pts).toHaveLength(6);
    for (const q of pts) expect(q.x > 0 && Math.hypot(q.x, q.z) >= 5 && Math.hypot(q.x, q.z) <= 20).toBe(true);
  });
});

describe('cris', () => {
  it('tous les animaux ont une voix, sauf l’araignée et le poisson', () => {
    for (const b of BIRDS) {
      const c = criOf(b.id);
      expect(!!c, b.id).toBe(!['araignee', 'shubunkin'].includes(b.id));
      if (c) expect(criLength(c)).toBeLessThan(3);
    }
  });
  it('les farouches fuient, les chiens accourent au sifflet seulement', () => {
    const s: CritterState = { x: 10, z: 0, yaw: 0, mode: 'pause', timer: 5, tx: 10, tz: 0, hx: 10, hz: 0, speed: 0, phase: 0 };
    const me = { x: 0, z: 0 };
    expect(hearCall(s, CRITTERS.lapin, me, 20, false)).toMatchObject({ mode: 'fuite' });
    expect(hearCall(s, CRITTERS.lapin, me, 20, false).tx).toBeGreaterThan(10);
    expect(hearCall(s, CRITTERS.lapin, me, 5, false)).toBe(s);
    expect(hearCall(s, CRITTERS.labrador, me, 20, false)).toBe(s);
    expect(hearCall(s, CRITTERS.labrador, me, 20, true).tx).toBeCloseTo(2);
  });
});

// Mission jouée image par image, avec de vrais objets.
function play(id: string, birdId: string, extra: Partial<MissionWorld> = {}) {
  const b = bird(birdId);
  const scene = new THREE.Scene();
  const groundAt = extra.groundAt ?? (() => 0);
  const prises = new Prises(scene, b, groundAt);
  const w: MissionWorld = {
    decorId: '', birdId, wingspan: b.wingspan, walker: !!b.walker, scene, groundAt, ceiling: 200, placements: [],
    spawn: { x: 0, z: 0, yaw: 0 }, animals: () => [], wild: () => [], fish: () => null, clear: () => true, prises, ...extra,
  };
  const ctl: MissionControl = { teleport() {}, forceTime() {}, boostFish() {}, drum() {} };
  const m = MISSIONS.find((x) => x.id === id)!.create(w, ctl);
  let prev = at(0, 50, 0);
  let st!: MissionStatus;
  const go = (s: FlightState, press = false, flapping = false, dt = 0.05) => {
    prises.update(dt, s, press);
    st = m.update({ state: s, prev, dt, flapping, camera: new THREE.PerspectiveCamera() });
    prev = s;
    return st;
  };
  return { go, prises, m, scene, last: () => st };
}

describe('nouvelles missions, de bout en bout', () => {
  it('chacune a au moins un animal capable de la jouer, qui peut porter ce qu’il faut', () => {
    const kinds: Record<string, ItemKind> = { 'maison-nid': 'brindille', 'maison-souris': 'proie', 'parc-provisions': 'noix', 'parc-dechets': 'dechet', 'montagne-os': 'os', 'nuit-campagnols': 'proie' };
    for (const m of MISSION_INFO) expect(BIRDS.some((b) => canPlay(m, b)), m.id).toBe(true);
    for (const [id, k] of Object.entries(kinds)) for (const b of BIRDS) if (canPlay(MISSION_INFO.find((m) => m.id === id)!, b)) expect(canCarry(b, k), `${id} ${b.id}`).toBe(true);
  });
  it.each([
    ['maison-nid', 'mesange', 'brindille', 5, [7.375, 4.1, 0.51]],
    ['parc-provisions', 'pie', 'noix', 4, null],
  ] as const)('%s : une par une', (id, b, kind, n, site) => {
    const place = id.startsWith('parc') ? { groundAt: parcHeight, placements: parcPlacements() } : {};
    const g = play(id, b, place as Partial<MissionWorld>);
    g.go(at(0, 50, 0));
    const beacon = g.scene.children.at(-1)!.position;
    const s: readonly number[] = site ?? beacon.toArray();
    for (let k = 0; k < n; k++) {
      expect(g.last().phase).toBe('en cours');
      const i = g.prises.items.find((q) => q.kind === kind && q.state === 'pose')!;
      g.go(at(i.x, i.y + 0.4, i.z), true);
      expect(g.prises.held).toHaveLength(1);
      g.go(at(s[0], s[1] + 0.3, s[2]));
    }
    expect(g.last().phase).toBe('reussie');
    g.m.dispose();
    expect(g.scene.children).toHaveLength(0);
    expect(g.prises.items).toHaveLength(0);
  });
  it('parc-dechets : tout dans le sac, puis un seul passage à la corbeille', () => {
    const g = play('parc-dechets', 'robin', { groundAt: parcHeight });
    for (const i of [...g.prises.items]) g.go(at(i.x, i.y + 0.3, i.z), true);
    expect(g.prises.held).toHaveLength(6);
    expect(g.go(at(0, 50, 0)).progress).toMatch(/6 dans le sac/);
    const s = g.scene.children.at(-1)!.position;
    expect(g.go(at(s.x, s.y + 0.3, s.z)).phase).toBe('reussie');
  });
  it('maison-souris : en courant elles fuient, au pas on les attrape', () => {
    const g = play('maison-souris', 'chat');
    const i = g.prises.items[0];
    expect(g.go(at(i.x + 3, 0.1, i.z, { speed: 3.5, grounded: true, mode: 'walk' })).message).toMatch(/entendu/);
    for (let k = 0; k < 3; k++) {
      const q = g.prises.items[0];
      g.go(at(q.x + 0.6, 0.1, q.z, { speed: 0.8, grounded: true, mode: 'walk' }), true);
      g.go(at(50, 0.1, 50, { grounded: true, mode: 'walk' }));
    }
    expect(g.last().phase).toBe('reussie');
  });
  it('nuit-campagnols : un battement d’ailes les fait fuir, pas le vol plané', () => {
    const g = play('nuit-campagnols', 'hulotte');
    const i = g.prises.items[0];
    expect(g.go(at(i.x + 3, 2, i.z, { mode: 'fly' })).message).toBeUndefined();
    expect(g.go(at(i.x + 3, 2, i.z, { mode: 'fly' }), false, true).message).toMatch(/ailes/);
  });
  it('montagne-os : trop bas l’os reste entier, de haut il casse', () => {
    const g = play('montagne-os', 'gypaete');
    const once = (h: number) => {
      const i = g.prises.items.find((q) => !q.broken)!;
      g.go(at(i.x, i.y + 1, i.z), true);
      g.go(at(i.x, h, i.z, { speed: 0 }));
      g.go(at(i.x, h, i.z, { speed: 0 }), true);
      for (let k = 0; k < 120; k++) g.go(at(i.x, h, i.z, { speed: 0 }));
    };
    once(10);
    expect(g.last().progress).toMatch(/0\/3/);
    for (let k = 0; k < 3; k++) once(40);
    expect(g.last().phase).toBe('reussie');
  });
  it('parc-moucherons : 12 nuages au-dessus de l’eau', () => {
    const g = play('parc-moucherons', 'hirondelle', { groundAt: parcHeight });
    for (let k = 0; k < 12; k++) {
      const t = g.go(at(0, 50, 0)).target!;
      expect(t).toBeTruthy();
      g.go(at(...t));
    }
    expect(g.last().phase).toBe('reussie');
  });
  it('canyon-nectar : il faut rester sur place', () => {
    const g = play('canyon-nectar', 'colibri');
    const f = g.scene.children.map((c) => c.position.clone());
    expect(f).toHaveLength(6);
    for (let k = 0; k < 40; k++) g.go(at(f[0].x, 1.4, f[0].z, { mode: 'fly' }));
    expect(g.last().progress).toMatch(/0\/6/);
    for (const p of f) for (let k = 0; k < 26; k++) g.go(at(p.x, 1.4, p.z, { mode: 'hover' }));
    expect(g.last().phase).toBe('reussie');
  });
});
