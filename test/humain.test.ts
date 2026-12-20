import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildHuman, humanStride } from '../src/game/humain';
import { chargeLevel, initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { HumanAnimator, POSE } from '../src/game/poseHumaine';
import { existsSync } from 'node:fs';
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
    walkTune: { run: 3.2, back: 0.5, jump: 0.45, runJump: 0.55, stepUp: 0.24, strideWalk: H * 0.8, strideRun: H * 1.6, doubleJump: 0.9, superJump: 30, charge: 3 },
  };
  const start = (): FlightState => ({ ...initialState(0), y: 0.28, speed: 0, mode: 'walk', grounded: true });
  /** Joue `n` images à 60 i/s ; `flap(i)` dit si « sauter » est tenu à l'image i. Rend l'état et la hauteur atteinte. */
  const play = (n: number, flap: (i: number) => boolean, params: FlightParams = P, s0 = start()) => {
    let s = s0;
    let top = 0;
    for (let i = 0; i < n; i++) {
      s = step(s, { turn: 0, climb: 0, flap: flap(i) }, 1 / 60, params, flat);
      top = Math.max(top, s.y - 0.28);
    }
    return { s, top };
  };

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

  it('double saut : un second appui en l’air relance (pas de triple saut)', () => {
    const simple = play(120, (i) => i < 3).top;
    // Second appui au sommet du premier saut (~0,3 s).
    const double = play(150, (i) => i < 3 || (i >= 18 && i < 21)).top;
    expect(double).toBeGreaterThan(simple + 0.7);
    expect(double).toBeLessThan(1.5);
    // Un troisième appui ne fait rien de plus.
    const triple = play(150, (i) => i < 3 || (i >= 18 && i < 21) || (i >= 40 && i < 43)).top;
    expect(triple).toBeCloseTo(double, 2);
    // Retombé au sol, tout est à nouveau possible.
    const { s } = play(150, (i) => i < 3 || (i >= 18 && i < 21));
    expect(s.grounded).toBe(true);
    expect(s.jumps).toBe(0);
  });

  it('tombé d’un rebord sans sauter : un appui en l’air donne le double saut', () => {
    const ledge = { ...start(), y: 3, grounded: false, airTime: 0.5 };
    const { top } = play(10, (i) => i < 3, P, ledge);
    expect(top).toBeGreaterThan(2.72 + 0.2);
  });

  it('saut chargé : 3 s d’appui → environ 30 m, puis il faut relâcher', () => {
    let s = start();
    let top = 0;
    let launchedAt = -1;
    for (let i = 0; i < 60 * 9; i++) {
      s = step(s, { turn: 0, climb: 0, flap: true }, 1 / 60, P, flat);
      top = Math.max(top, s.y - 0.28);
      if (launchedAt < 0 && s.jumpKind === 'super') launchedAt = i / 60;
    }
    expect(launchedAt).toBeGreaterThan(2.9);
    expect(launchedAt).toBeLessThan(3.4);
    expect(top).toBeGreaterThan(28.5);
    expect(top).toBeLessThan(31);
    // Retombé (~5 s de vol) en tenant toujours la touche : pas de nouveau départ tant qu’on n’a pas relâché.
    expect(s.grounded).toBe(true);
    expect(s.charge).toBe(-1);
    s = step(s, { turn: 0, climb: 0, flap: false }, 1 / 60, P, flat);
    expect(s.charge).toBe(0);
  });

  it('saut chargé : relâché avant 3 s, il ne part pas ; accroupi, on ne marche plus', () => {
    let s = start();
    let top = 0;
    for (let i = 0; i < 60 * 2.6; i++) {
      s = step(s, { turn: 0, climb: 1, flap: true }, 1 / 60, P, flat);
      if (i > 60) top = Math.max(top, s.y - 0.28);
    }
    expect(s.speed).toBeLessThan(0.1); // planté pour charger
    expect(chargeLevel(s, P)).toBeGreaterThan(0.8);
    for (let i = 0; i < 120; i++) s = step(s, { turn: 0, climb: 0, flap: false }, 1 / 60, P, flat);
    expect(top).toBeLessThan(0.5);
    expect(s.jumpKind).toBeUndefined();
    expect(chargeLevel(s, P)).toBe(0);
  });

  it('chute de 30 m : ne traverse pas une table fine', () => {
    // Plateau de 3 cm d’épaisseur à 0,75 m, sous le personnage.
    const table = (q: { x: number; y: number; z: number }, r: number) => {
      const top = 0.75, bottom = 0.72;
      if (Math.abs(q.x) < 1 && Math.abs(q.z) < 1 && q.y - r < top && q.y + r > bottom) {
        return q.y > (top + bottom) / 2 ? { pos: { ...q, y: top + r }, hit: true, onTop: true } : { pos: { ...q, y: bottom - r }, hit: true, onTop: false };
      }
      return { pos: q, hit: false, onTop: false };
    };
    let s: FlightState = { ...start(), y: 30, grounded: false, vy: -24, jumpKind: 'super', jumps: 2 };
    for (let i = 0; i < 300; i++) s = step(s, { turn: 0, climb: 0, flap: false }, 1 / 30, { ...P, collide: table }, flat);
    expect(s.grounded).toBe(true);
    expect(s.y).toBeCloseTo(0.75 + 0.28, 2);
    expect(s.jumpKind).toBeUndefined();
  });

  it('le chat n’a ni double saut ni saut chargé', () => {
    const cat: FlightParams = { ...P, walkTune: undefined, radius: 0.11 };
    const s0 = { ...start(), y: 0.11 };
    const one = play(150, (i) => i < 3, cat, s0).top;
    const two = play(150, (i) => i < 3 || (i >= 25 && i < 28), cat, s0).top;
    expect(two).toBeCloseTo(one, 2);
    const held = play(60 * 5, () => true, cat, s0).top;
    expect(held).toBeLessThan(1.3);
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

describe('animation des humains (poseHumaine)', () => {
  const walk = { mode: 'walk' as const, grounded: true, vy: 0 };
  const run = (a: HumanAnimator, s: Parameters<HumanAnimator['update']>[0], n = 30, dt = 1 / 60) => {
    let p = a.update(s, dt);
    for (let i = 1; i < n; i++) p = a.update(s, dt);
    return p;
  };

  it('à l’arrêt les jambes restent sous le corps ; en marchant, elles s’écartent en sens opposé', () => {
    const a = new HumanAnimator(1.85, 1.4);
    const still = run(a, { ...walk, flapPhase: 0, speed: 0 });
    expect(Math.abs(still.legs[0].hip[0] - still.legs[1].hip[0])).toBeLessThan(0.15);
    const step1 = run(a, { ...walk, flapPhase: 0, speed: 1.4 });
    expect(step1.legs[0].hip[0]).toBeGreaterThan(0.25); // droite devant (talon posé)
    expect(step1.legs[1].hip[0]).toBeLessThan(0); // gauche derrière
    expect(step1.arms[0].upper[0]).toBeLessThan(0); // bras droit en arrière (opposé à la jambe)
  });

  it('en courant, le buste penche et les coudes se plient', () => {
    const a = new HumanAnimator(1.85, 1.4);
    const p = run(a, { ...walk, flapPhase: 1, speed: 4.5 });
    expect(p.spine[0]).toBeLessThan(-0.12);
    expect(p.arms[0].elbow).toBeGreaterThan(1.2);
  });

  it('double saut : salto avant complet pendant la montée', () => {
    const a = new HumanAnimator(1.85, 1.4);
    run(a, { ...walk, flapPhase: 0, speed: 0 }, 5);
    const air = { mode: 'walk' as const, grounded: false, flapPhase: 0, speed: 0, jumpKind: 'double' as const };
    const mid = run(a, { ...air, vy: 2, jumpT: POSE.flipTime / 2 }, 20);
    expect(mid.flip).toBeLessThan(-2.5);
    expect(mid.flip).toBeGreaterThan(-3.8);
    const end = run(a, { ...air, vy: -1, jumpT: POSE.flipTime + 0.1 }, 20);
    expect(end.flip).toBeCloseTo(-Math.PI * 2, 1);
  });

  it('saut chargé : de plus en plus accroupi, puis réception un genou à terre', () => {
    const a = new HumanAnimator(1.85, 1.4);
    const c1 = run(a, { ...walk, flapPhase: 0, speed: 0, charge: 0.8 });
    const c2 = run(a, { ...walk, flapPhase: 0, speed: 0, charge: 2.8 });
    expect(c2.bodyY).toBeLessThan(c1.bodyY - 0.05);
    expect(c2.legs[0].knee).toBeGreaterThan(1.2);
    // En l'air puis retombé à 24 m/s : réception « super-héros ».
    run(a, { mode: 'walk', grounded: false, flapPhase: 0, speed: 0, vy: -24, jumpKind: 'super', jumpT: 4.8 }, 5);
    const land = run(a, { ...walk, flapPhase: 0, speed: 0 }, 20);
    expect(land.bodyY).toBeLessThan(-0.3);
    expect(land.legs[0].knee).toBeGreaterThan(1.8);
    // Puis il se relève.
    const up = run(a, { ...walk, flapPhase: 0, speed: 0 }, 90);
    expect(up.bodyY).toBeGreaterThan(-0.05);
  });

  it('modèles Blender présents (PC et téléphone), le jeu sait les trouver', () => {
    for (const id of ['robin', 'justine']) {
      expect(birdById(id).model).toBe(id);
      for (const lod of ['pc', 'mobile']) expect(existsSync(`public/oiseaux/${id}-${lod}.glb`)).toBe(true);
    }
  });
});

describe('pose de repos mesurée sur les os (modèles Meshy)', () => {
  it('retrouve l’écart du bras et la flexion du coude', async () => {
    const { restPoseOf } = await import('../src/game/gltfHumain');
    const deg = THREE.MathUtils.degToRad;
    const sh = new THREE.Vector3(0.2, 1.45, 0);
    // Bras écarté de 35° de la verticale, avant-bras plié de 10° de plus.
    const el = sh.clone().add(new THREE.Vector3(Math.sin(deg(35)), -Math.cos(deg(35)), 0).multiplyScalar(0.32));
    const wr = el.clone().add(new THREE.Vector3(Math.sin(deg(45)), -Math.cos(deg(45)), 0).multiplyScalar(0.26));
    const r = restPoseOf(sh, el, wr);
    expect(r.armOut).toBeCloseTo(deg(35), 5);
    expect(r.elbow).toBeCloseTo(deg(10), 5);
    // Le bras gauche (x négatif) donne le même écart.
    const m = (v: THREE.Vector3) => new THREE.Vector3(-v.x, v.y, v.z);
    expect(restPoseOf(m(sh), m(el), m(wr)).armOut).toBeCloseTo(deg(35), 5);
  });
  it('os confondus : pose par défaut', async () => {
    const { restPoseOf, REST_POSE } = await import('../src/game/gltfHumain');
    const p = new THREE.Vector3(0, 1, 0);
    expect(restPoseOf(p, p.clone(), p.clone())).toEqual(REST_POSE);
  });
});
