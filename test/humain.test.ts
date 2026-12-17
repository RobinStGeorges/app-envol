import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildHuman, humanStride } from '../src/game/humain';
import { initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { sfxStep } from '../src/game/bruitages';
import { orbitReturn, LOOK } from '../src/game/engine';
import { birdById } from '../src/lib/catalog';
import { mergeControls, mouseLook, readGamepad, readLookStick, NEUTRAL } from '../src/lib/controls';
import { canPlay, MISSION_INFO, unlockedBirds } from '../src/lib/missionList';

const flat = () => 0;

describe('personnages humains', () => {
  it('Robin mesure 1,85 m, Justine est plus petite, pieds au sol', () => {
    for (const id of ['robin', 'justine']) {
      const spec = birdById(id);
      const radius = 0.28;
      const m = buildHuman(spec, radius);
      m.animate({ mode: 'walk', flapPhase: 0, grounded: true, speed: 0, vy: 0 }, false);
      m.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m.root);
      // Le centre de collision est à `radius` au-dessus du sol : le bas du modèle est à -radius.
      expect(box.min.y).toBeCloseTo(-radius, 1);
      expect(box.max.y - box.min.y).toBeGreaterThan(spec.height! * 0.95);
      expect(box.max.y - box.min.y).toBeLessThan(spec.height! * 1.05);
      m.dispose();
    }
    expect(birdById('robin').height).toBe(1.85);
    expect(birdById('justine').height!).toBeLessThan(1.85);
  });

  it('les pièces fixes sont fusionnées (peu de dessins)', () => {
    const m = buildHuman(birdById('justine'), 0.25);
    let meshes = 0;
    m.root.traverse((o) => ((o as THREE.Mesh).isMesh ? meshes++ : 0));
    expect(meshes).toBeLessThan(30);
    m.dispose();
  });

  it('en marchant, les jambes s’écartent ; à l’arrêt, elles restent sous le corps', () => {
    const m = buildHuman(birdById('robin'), 0.28);
    m.animate({ mode: 'walk', flapPhase: Math.PI / 2, grounded: true, speed: 0, vy: 0 }, false);
    const still = new THREE.Box3().setFromObject(m.root).getSize(new THREE.Vector3()).z;
    m.animate({ mode: 'walk', flapPhase: Math.PI / 2, grounded: true, speed: 1.4, vy: 0 }, false);
    const walking = new THREE.Box3().setFromObject(m.root).getSize(new THREE.Vector3()).z;
    expect(walking).toBeGreaterThan(still + 0.2);
    m.dispose();
  });

  it('foulée proportionnelle à la taille', () => {
    expect(humanStride(1.85).walk).toBeCloseTo(1.48, 2);
    expect(humanStride(1.65).run).toBeGreaterThan(humanStride(1.65).walk * 1.8);
  });

  it('jouables dès le début, missions « tous » mais pas celles des oiseaux ni du chat', () => {
    const have = unlockedBirds({});
    expect(have.has('robin') && have.has('justine')).toBe(true);
    const robin = birdById('robin');
    expect(canPlay({ need: 'tous' }, robin)).toBe(true);
    expect(canPlay({ need: 'oiseau' }, robin)).toBe(false);
    expect(canPlay({ need: 'chat' }, robin)).toBe(false);
    expect(MISSION_INFO.some((m) => m.unlocks === 'robin' || m.unlocks === 'justine')).toBe(false);
  });
});

describe('marche humaine (physique)', () => {
  const H = 1.85;
  const P: FlightParams = {
    cruise: 1.4,
    maxFactor: 2.2,
    agility: 2.4,
    worldRadius: 300,
    ceiling: 140,
    radius: 0.28,
    walker: true,
    walkTune: { run: 3.2, back: 0.5, jump: 0.45, runJump: 0.55, stepUp: 0.24, strideWalk: H * 0.8, strideRun: H * 1.6 },
  };
  const start = (): FlightState => ({ ...initialState(0), y: 0.28, speed: 0, mode: 'walk', grounded: true });

  it('marche à ~1,4 m/s, court à ~4,5 m/s', () => {
    let s = start();
    for (let i = 0; i < 120; i++) s = step(s, { turn: 0, climb: 1, flap: false }, 1 / 60, P, flat);
    expect(s.speed).toBeCloseTo(1.4, 1);
    for (let i = 0; i < 180; i++) s = step(s, { turn: 0, climb: 1, flap: false, hover: true }, 1 / 60, P, flat);
    expect(s.speed).toBeGreaterThan(4.2);
    expect(s.speed).toBeLessThan(4.7);
  });

  it('saute à environ 45 cm (le chat : 1 m)', () => {
    let s = start();
    let top = 0;
    for (let i = 0; i < 90; i++) {
      s = step(s, { turn: 0, climb: 0, flap: i < 3 }, 1 / 60, P, flat);
      top = Math.max(top, s.y - 0.28);
    }
    expect(top).toBeGreaterThan(0.38);
    expect(top).toBeLessThan(0.5);
    expect(s.grounded).toBe(true);
  });

  it('cadence réaliste : un cycle (deux pas) toutes les ~1,05 s au pas', () => {
    let s = { ...start(), speed: 1.4 };
    let phase = 0;
    for (let i = 0; i < 60; i++) {
      const n = step(s, { turn: 0, climb: 1, flap: false }, 1 / 60, P, flat);
      phase += ((n.flapPhase - s.flapPhase + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      s = n;
    }
    const cycles = phase / (Math.PI * 2);
    expect(cycles).toBeGreaterThan(0.8);
    expect(cycles).toBeLessThan(1.1);
  });

  it('deux bruits de pas par cycle (le chat en fait quatre)', () => {
    let s = { ...start(), speed: 1.4 };
    let steps = 0;
    for (let i = 0; i < 60 * 4; i++) {
      const n = step(s, { turn: 0, climb: 1, flap: false }, 1 / 60, P, flat);
      steps += sfxStep(s, n, { walker: true, feet: 2, size: 0.5, flapping: false, hum: false, hard: false, runSpeed: 4.5 }).events.length;
      s = n;
    }
    // ~4 s à ~0,95 cycle/s → ~7-8 pas.
    expect(steps).toBeGreaterThan(5);
    expect(steps).toBeLessThan(10);
  });
});

describe('vue libre', () => {
  it('fusion : vitesse la plus forte, déplacements de souris additionnés', () => {
    const c = mergeControls({ ...NEUTRAL, look: [0.3, 0] }, { ...NEUTRAL, look: [-0.8, 0.2], lookDelta: [0.01, 0] }, { ...NEUTRAL, lookDelta: [0.02, -0.01] });
    expect(c.look).toEqual([-0.8, 0.2]);
    expect(c.lookDelta![0]).toBeCloseTo(0.03);
    expect(c.lookDelta![1]).toBeCloseTo(-0.01);
    expect(mergeControls(NEUTRAL).look).toBeUndefined();
  });
  it('souris : vers le haut = regarder en haut, sauts énormes plafonnés', () => {
    const [x, y] = mouseLook(10, -20, 0.003);
    expect(x).toBeCloseTo(0.03);
    expect(y).toBeCloseTo(0.06);
    expect(mouseLook(5000, 0, 0.003)[0]).toBeCloseTo(0.6);
    expect(mouseLook(NaN, 0, 0.003)).toEqual([0, 0]);
  });
  it('joystick de droite : doigt vers le haut = regarder en haut', () => {
    expect(readLookStick(0, -60, 60)[1]).toBe(1);
    expect(readLookStick(60, 0, 60)[0]).toBe(1);
    expect(readLookStick(3, 2, 60)).toEqual([0, 0]);
  });
  it('manette : l’autre stick tourne la vue', () => {
    const pad = (axes: number[]) => ({ axes, buttons: [] });
    expect(readGamepad(pad([0, 0, 1, -1])).look).toEqual([1, 1]);
    expect(readGamepad(pad([0, 0, 0, 0])).look).toBeUndefined();
  });
  it('retour derrière l’animal : jamais pour l’araignée, vite en vol, en marchant seulement au sol', () => {
    expect(orbitReturn(10, 'walk', 1, { climber: true, walker: true })).toBe(0);
    expect(orbitReturn(0.5, 'fly', 10, {})).toBe(0);
    expect(orbitReturn(2, 'fly', 10, {})).toBeGreaterThan(1);
    expect(orbitReturn(2, 'walk', 0, { walker: true })).toBe(0);
    expect(orbitReturn(2, 'walk', 1.4, { walker: true })).toBeGreaterThan(0);
    expect(LOOK.maxPitch).toBeGreaterThan(1);
  });
});
