import { describe, expect, it } from 'vitest';
import { crossed, sfxStep, type SfxContext } from '../src/game/bruitages';
import { initialState, step, type FlightParams, type FlightState } from '../src/game/flight';

const flat = () => 0;
const bird: SfxContext = { walker: false, size: 0.19, flapping: true, hum: false, hard: false, runSpeed: 4 };

function run(s0: FlightState, p: FlightParams, ctl: Parameters<typeof step>[1], ctx: SfxContext, secs: number) {
  let s = s0;
  let hum = 0;
  const events: string[] = [];
  for (let i = 0; i < secs * 60; i++) {
    const n = step(s, ctl, 1 / 60, p, flat);
    const r = sfxStep(s, n, ctx);
    events.push(...r.events.map((e) => e.kind));
    hum = r.hum;
    s = n;
  }
  return { events, hum, s };
}

describe('bruitages', () => {
  it('passage de phase dans les deux sens, à travers 2π', () => {
    expect(crossed(6.2, 0.1, 0)).toBe(true);
    expect(crossed(1.4, 1.7, Math.PI / 2)).toBe(true);
    expect(crossed(1.7, 1.4, Math.PI / 2)).toBe(true);
    expect(crossed(1.0, 1.4, Math.PI / 2)).toBe(false);
  });
  it('un battement d’ailes par cycle quand l’oiseau accélère, rien en plané', () => {
    const p: FlightParams = { cruise: 8, agility: 2, worldRadius: 500, ceiling: 200 };
    const s0: FlightState = { ...initialState(0), y: 30, speed: 8 };
    const flap = run(s0, p, { turn: 0, climb: 0, flap: true }, bird, 2);
    // 14 rad/s ≈ 2,2 battements par seconde.
    expect(flap.events.filter((k) => k === 'aile').length).toBeGreaterThanOrEqual(4);
    expect(flap.events.filter((k) => k === 'aile').length).toBeLessThanOrEqual(5);
    const glide = run(s0, p, { turn: 0, climb: 0, flap: false }, { ...bird, flapping: false }, 2);
    expect(glide.events).toHaveLength(0);
  });
  it('colibri : bourdonnement continu, pas de coups séparés', () => {
    const p: FlightParams = { cruise: 6, agility: 3, worldRadius: 500, ceiling: 200, flapRate: 4 };
    const r = run({ ...initialState(0), y: 10, speed: 6 }, p, { turn: 0, climb: 0, flap: true }, { ...bird, hum: true }, 1);
    expect(r.events).toHaveLength(0);
    expect(r.hum).toBe(1);
  });
  it('chat : des pas en marchant, plus serrés en courant, une réception après un saut', () => {
    const p: FlightParams = { cruise: 0.9, agility: 2.8, worldRadius: 300, ceiling: 140, radius: 0.11, walker: true };
    const cat: SfxContext = { walker: true, size: 0.5, flapping: false, hum: false, hard: false, runSpeed: 3.8 };
    const s0: FlightState = { ...initialState(0), y: 0.11, speed: 0, mode: 'walk', grounded: true };
    const walk = run(s0, p, { turn: 0, climb: 1, flap: false }, cat, 3);
    const trot = run(s0, p, { turn: 0, climb: 1, flap: false, hover: true }, cat, 3);
    const nWalk = walk.events.filter((k) => k === 'patte').length;
    const nRun = trot.events.filter((k) => k === 'patte').length;
    expect(nWalk).toBeGreaterThan(4);
    expect(nRun).toBeGreaterThan(nWalk);
    const still = run(s0, p, { turn: 0, climb: 0, flap: false }, cat, 1);
    expect(still.events).toHaveLength(0);
    const jump = run({ ...walk.s }, p, { turn: 0, climb: 0, flap: true }, cat, 1.5);
    expect(jump.events).toContain('reception');
  });
});
