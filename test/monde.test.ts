import { describe, expect, it } from 'vitest';
import { advanceTime, DAY_LENGTH, nextWeather, SkyClock, skyAt } from '../src/game/ciel';
import { presenceFor, WILD } from '../src/game/oiseauxSauvages';
import { CRITTERS, faunaFor, stepCritter, type CritterState } from '../src/game/faune';
import { liftAt, thermalsFor } from '../src/game/thermiques';
import { initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { mulberry32 } from '../src/game/terrain';
import { parseMonde, parseSettings } from '../src/lib/settings';

describe('heure et météo', () => {
  it('jour à midi, nuit à minuit, aube dorée', () => {
    expect(skyAt(0.5).daylight).toBeGreaterThan(0.95);
    expect(skyAt(0).daylight).toBeLessThan(0.05);
    expect(skyAt(0.5).sun[1]).toBeGreaterThan(0.5);
    const dawn = [0.22, 0.24, 0.26, 0.28].map((t) => skyAt(t).warmth);
    expect(Math.max(...dawn)).toBeGreaterThan(0.5);
    expect(skyAt(0.5).warmth).toBeLessThan(0.05);
  });
  it('un jour dure environ 20 minutes, la nuit passe plus vite', () => {
    let t = 0.5;
    let s = 0;
    while (s < DAY_LENGTH * 2) {
      const n = advanceTime(t, 1);
      s += 1;
      if (n < t) break; // minuit passé
      t = n;
    }
    // De midi à minuit : 6 min de jour puis la nuit en accéléré.
    expect(s).toBeLessThan(DAY_LENGTH / 2);
    expect(s).toBeGreaterThan(DAY_LENGTH / 4);
  });
  it('la météo change sans jamais passer directement du beau temps à la pluie', () => {
    const rnd = mulberry32(3);
    for (let i = 0; i < 200; i++) expect(nextWeather('clair', rnd)).not.toBe('pluie');
    const seen = new Set<string>();
    let w: Parameters<typeof nextWeather>[0] = 'clair';
    for (let i = 0; i < 400; i++) seen.add((w = nextWeather(w, rnd)));
    expect(seen.size).toBe(5);
  });
  it('cycle coupé : retour vers la mi-journée ; météo coupée : retour au beau temps', () => {
    const c = new SkyClock(false, false);
    c.time = 0.9;
    c.to = 'pluie';
    for (let i = 0; i < 600; i++) c.update(0.1);
    expect(Math.abs(c.time - 0.42)).toBeLessThan(0.02);
    expect(c.update(0.1).rain).toBe(0);
  });
  it('carte de nuit : toujours la nuit', () => {
    const c = new SkyClock(true, true, true);
    for (let i = 0; i < 100; i++) c.update(5);
    expect(c.update(0.1).daylight).toBeLessThan(0.05);
  });
  it('réglages : monde vivant activé par défaut, lecture tolérante', () => {
    expect(parseSettings({}).monde).toEqual({ cycle: true, meteo: true, faune: true });
    expect(parseMonde({ cycle: false, meteo: 'x' })).toEqual({ cycle: false, meteo: true, faune: true });
  });
});

describe('oiseaux sauvages adaptés à la carte', () => {
  it('pas de gypaète à la maison (ou alors très rarement), mais bien en montagne', () => {
    const maison = presenceFor('maison').find((p) => p.sp === WILD.gypaete);
    expect(maison?.chance ?? 0).toBeLessThan(0.01);
    expect(presenceFor('montagne').some((p) => p.sp === WILD.gypaete && (p.chance ?? 1) >= 0.3)).toBe(true);
    expect(presenceFor('mer').some((p) => p.sp === WILD.gypaete)).toBe(false);
    expect(presenceFor('foret').some((p) => p.sp === WILD.gypaete)).toBe(false);
  });
  it('mouettes à la mer, chocards en montagne, rien de diurne sur la carte de nuit', () => {
    expect(presenceFor('mer').some((p) => p.sp === WILD.mouette)).toBe(true);
    expect(presenceFor('montagne').some((p) => p.sp === WILD.choucas)).toBe(true);
    expect(presenceFor('maison').some((p) => p.sp === WILD.mouette)).toBe(false);
    expect(presenceFor('nuit').every((p) => p.sp === WILD.hulotte || p.sp === WILD.chauvesouris)).toBe(true);
  });
});

describe('autres animaux', () => {
  it('chaque carte a ses animaux', () => {
    expect(faunaFor('montagne').ground.some((g) => g.sp === CRITTERS.marmotte)).toBe(true);
    expect(faunaFor('foret').ground.some((g) => g.sp === CRITTERS.sanglier)).toBe(true);
    expect(faunaFor('mer').fish).toBe(true);
    expect(faunaFor('nuit').fireflies).toBeGreaterThan(0);
    expect(faunaFor('nuit').butterflies).toBe(0);
  });
  it('un animal se promène sans sortir de son territoire, et fuit le joueur', () => {
    const rnd = mulberry32(9);
    const sp = CRITTERS.chevreuil;
    let s: CritterState = { x: 0, z: 0, yaw: 0, mode: 'pause', timer: 0, tx: 0, tz: 0, hx: 0, hz: 0, speed: 0, phase: 0 };
    let far = 0;
    for (let i = 0; i < 6000; i++) {
      s = stepCritter(s, sp, 1 / 20, rnd, () => true);
      far = Math.max(far, Math.hypot(s.x, s.z));
    }
    expect(far).toBeGreaterThan(5);
    expect(far).toBeLessThan(sp.range + 3);
    const before = Math.hypot(s.x - (s.x + 3), 0);
    const player = { x: s.x + 3, z: s.z };
    for (let i = 0; i < 40; i++) s = stepCritter(s, sp, 1 / 20, rnd, () => true, player);
    expect(s.mode === 'fuite' || s.mode === 'pause').toBe(true);
    expect(Math.hypot(s.x - player.x, s.z - player.z)).toBeGreaterThan(before + 3);
  });
  it('ne va pas là où il ne peut pas (eau, murs)', () => {
    const rnd = mulberry32(2);
    let s: CritterState = { x: 0, z: 0, yaw: 0, mode: 'pause', timer: 0, tx: 0, tz: 0, hx: 0, hz: 0, speed: 0, phase: 0 };
    for (let i = 0; i < 4000; i++) {
      s = stepCritter(s, CRITTERS.lapin, 1 / 20, rnd, (x) => x < 2);
      expect(s.x).toBeLessThan(2);
    }
  });
});

describe('thermiques', () => {
  it('un oiseau qui plane dans un thermique prend de l’altitude, pas à côté', () => {
    const flat = () => 0;
    const list = thermalsFor('jardin', flat);
    expect(list.length).toBeGreaterThan(0);
    const t = list[0];
    expect(liftAt(list, t.x, 20, t.z)).toBeGreaterThan(1);
    expect(liftAt(list, t.x, 20, t.z, 0)).toBe(0);
    const P: FlightParams = { cruise: 10, agility: 1.5, worldRadius: 1000, ceiling: 200, lift: (x, y, z) => liftAt(list, x, y, z) };
    const run = (x: number, z: number) => {
      let s: FlightState = { ...initialState(0), x, z, y: 20, speed: 10 };
      for (let i = 0; i < 120; i++) {
        s = step(s, { turn: 1, climb: 0, flap: false }, 1 / 60, P, flat);
      }
      return s.y;
    };
    expect(run(t.x, t.z)).toBeGreaterThan(run(t.x + 400, t.z + 400) + 1);
  });
  it('la carte de nuit n’a pas de thermique ; la maison, un seul tout petit', () => {
    expect(thermalsFor('nuit', () => 0)).toHaveLength(0);
    expect(thermalsFor('maison', () => 0)).toHaveLength(1);
  });
});
