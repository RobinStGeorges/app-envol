import { describe, expect, it } from 'vitest';
import { boundaryTurn, initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { NEUTRAL, type Controls } from '../src/lib/controls';

const P: FlightParams = { cruise: 12, agility: 2, worldRadius: 300, ceiling: 140 };
const run = (s: FlightState, c: Controls, seconds: number, ground = () => 0) => {
  for (let t = 0; t < seconds; t += 1 / 60) s = step(s, c, 1 / 60, P, ground);
  return s;
};
const start = () => ({ ...initialState(0), y: 40, speed: 12 });

describe('vol', () => {
  it('avance tout droit vers -z sans commande', () => {
    const s = run(start(), NEUTRAL, 2);
    expect(s.z).toBeLessThan(-15);
    expect(Math.abs(s.x)).toBeLessThan(0.01);
  });
  it('virer à droite fait tourner dans le sens horaire (x augmente)', () => {
    const s = run(start(), { turn: 1, climb: 0, flap: false }, 1);
    expect(s.yaw).toBeLessThan(0);
    expect(s.x).toBeGreaterThan(0);
    expect(s.roll).toBeLessThan(0); // aile droite vers le bas
  });
  it('garder « monter » enfoncé fait un looping complet, et recommence', () => {
    let s = start();
    let maxPitch = 0, wraps = 0, prev = s.pitch;
    for (let t = 0; t < 8; t += 1 / 60) {
      s = step(s, { turn: 0, climb: 1, flap: false }, 1 / 60, P);
      maxPitch = Math.max(maxPitch, s.pitch);
      if (s.pitch < prev - 3) wraps++;
      prev = s.pitch;
    }
    expect(maxPitch).toBeGreaterThan(Math.PI * 1.5); // passé sur le dos puis nez vers le bas
    expect(wraps).toBeGreaterThanOrEqual(1); // tour complet, de nouveau à l'horizontale
  });
  it('lâché après la verticale, l’oiseau finit son looping et revient à plat', () => {
    let s = start();
    while (s.pitch < Math.PI / 2 + 0.1) s = step(s, { turn: 0, climb: 1, flap: false }, 1 / 60, P);
    s = run(s, NEUTRAL, 6);
    expect(Math.abs(s.pitch)).toBeLessThan(0.1);
    expect(s.y).toBeGreaterThan(30);
  });
  it('lâché avant la verticale, pas de looping : retour doux à l’horizontale', () => {
    const s = run(run(start(), { turn: 0, climb: 1, flap: false }, 0.4), NEUTRAL, 3);
    expect(Math.abs(s.pitch)).toBeLessThan(0.1);
  });
  it('monter fait prendre de l’altitude, piquer accélère', () => {
    const up = run(start(), { turn: 0, climb: 1, flap: false }, 2);
    expect(up.y).toBeGreaterThan(45);
    const dive = run(start(), { turn: 0, climb: -1, flap: false }, 1.5);
    expect(dive.speed).toBeGreaterThan(14);
    expect(dive.y).toBeLessThan(40);
  });
  it('en planant sans battre des ailes, on redescend doucement', () => {
    expect(run(start(), NEUTRAL, 5).y).toBeLessThan(40);
  });
  it('battre des ailes fait remonter', () => {
    expect(run(start(), { turn: 0, climb: 0, flap: true }, 3).y).toBeGreaterThan(40);
  });
  it('ne passe jamais sous le sol ni au-dessus du plafond', () => {
    const low = run(start(), { turn: 0, climb: -1, flap: false }, 10, () => 5);
    expect(low.y).toBeGreaterThanOrEqual(5);
    expect(low.grounded).toBe(true);
    const high = run(start(), { turn: 0, climb: 1, flap: true }, 60);
    expect(high.y).toBeLessThanOrEqual(P.ceiling);
  });
  it('la vitesse reste bornée', () => {
    const s = run(start(), { turn: 0, climb: -1, flap: true }, 10, () => -1000);
    expect(s.speed).toBeLessThanOrEqual(P.cruise * 2.2);
  });
  it('un énorme dt (onglet en pause) ne fait pas de saut', () => {
    const s = step(start(), NEUTRAL, 10, P);
    expect(Math.abs(s.z)).toBeLessThan(1);
  });
  it('ne modifie pas l’état reçu', () => {
    const s = start();
    const copy = { ...s };
    step(s, { turn: 1, climb: 1, flap: true }, 0.016, P);
    expect(s).toEqual(copy);
  });
});

describe('bord du monde', () => {
  it('rien au centre', () => {
    expect(boundaryTurn({ x: 0, z: 0, yaw: 0 }, 300)).toBe(0);
  });
  it('ramène vers le centre quand on s’éloigne', () => {
    // À l'est (x = 290), en volant vers l'est (yaw = -π/2) : il faut tourner.
    const pull = boundaryTurn({ x: 290, z: 0, yaw: -Math.PI / 2 }, 300);
    expect(Math.abs(pull)).toBeGreaterThan(0.5);
    let s: FlightState = { ...initialState(0), x: 290, y: 40, yaw: -Math.PI / 2, speed: 12 };
    s = run(s, NEUTRAL, 8);
    expect(Math.hypot(s.x, s.z)).toBeLessThan(300);
  });
});

describe('vitesse maximale réglable', () => {
  it('en piqué, la vitesse plafonne à maxFactor × croisière', async () => {
    const { step, initialState } = await import('../src/game/flight');
    const p = { cruise: 7, agility: 3, worldRadius: 1000, ceiling: 500, maxFactor: 1.3 };
    let s = { ...initialState(0), y: 400, speed: 7 };
    for (let i = 0; i < 600; i++) s = step(s, { turn: 0, climb: -1, flap: true }, 1 / 60, p);
    expect(s.speed).toBeLessThanOrEqual(7 * 1.3 + 1e-6);
    expect(s.speed).toBeGreaterThan(7 * 1.2);
  });
});

describe('chat : courir et sauter en même temps', () => {
  it('saute au galop, même en descente', () => {
    const g = (x: number, z: number) => -0.25 * z + 0.05 * Math.sin(x * 3); // pente descendante vers +z… et l'avant est -z
    const p = { cruise: 0.9, maxFactor: 2.2, agility: 2.8, worldRadius: 300, ceiling: 140, radius: 0.11, walker: true } as Parameters<typeof step>[3];
    for (const dir of [0, Math.PI]) {
      let s: FlightState = { ...initialState(0), x: 0, z: 0, yaw: dir, y: g(0, 0) + 0.11, speed: 0, mode: 'walk', grounded: true };
      for (let i = 0; i < 120; i++) s = step(s, { turn: 0, climb: 1, flap: false, hover: true }, 1 / 60, p, g);
      expect(s.speed).toBeGreaterThan(3);
      let jumps = 0;
      for (let k = 0; k < 10; k++) {
        const vy0 = s.vy;
        s = step(s, { turn: 0, climb: 1, flap: true, hover: true }, 1 / 60, p, g);
        if (s.vy > 2 && vy0 <= 0.5) jumps++;
        for (let i = 0; i < 90; i++) s = step(s, { turn: 0, climb: 1, flap: false, hover: true }, 1 / 60, p, g);
      }
      expect(jumps).toBe(10);
    }
  });
});

describe('airmode', () => {
  const P: FlightParams = { cruise: 10, agility: 2, worldRadius: 1000, ceiling: 500, airmode: true };
  const s0: FlightState = { ...initialState(0), y: 200, speed: 10 };
  const fly = (s: FlightState, climb: number, secs: number, p = P) => {
    for (let i = 0; i < secs * 60; i++) s = step(s, { turn: 0, climb, flap: true }, 1 / 60, p);
    return s;
  };
  it("l'assiette reste où on la laisse (pas de retour à plat)", () => {
    const up = fly(s0, 1, 0.3);
    expect(up.pitch).toBeGreaterThan(0.5);
    const held = fly(up, 0, 1);
    expect(held.pitch).toBeCloseTo(up.pitch, 5);
    const down = fly(s0, -1, 0.3);
    expect(down.pitch).toBeLessThan(-0.5);
    expect(fly(down, 0, 1).pitch).toBeCloseTo(down.pitch, 5);
  });
  it('pas de looping automatique : on peut rester sur le dos, et tourner dans les deux sens', () => {
    let s = fly(s0, 1, 0.1);
    let t = 0;
    while (Math.abs(s.pitch) < Math.PI * 0.9 && t++ < 600) s = fly(s, 1, 1 / 60);
    expect(Math.cos(s.pitch)).toBeLessThan(-0.9); // sur le dos
    const back = fly(s, 0, 1);
    expect(Math.cos(back.pitch)).toBeLessThan(-0.9); // il y reste
    // Sans airmode, lâché sur le dos, il finit le tour et revient à plat.
    const normal = fly(back, 0, 4, { ...P, airmode: false });
    expect(Math.abs(Math.sin(normal.pitch))).toBeLessThan(0.1);
    expect(Math.cos(normal.pitch)).toBeGreaterThan(0.9);
  });
  it('sur le dos, « droite » tourne toujours vers la droite de l’écran', () => {
    const inv: FlightState = { ...s0, pitch: Math.PI };
    const a = step(inv, { turn: 1, climb: 0, flap: false }, 0.1, P);
    const b = step(s0, { turn: 1, climb: 0, flap: false }, 0.1, P);
    expect(Math.sign(a.yaw - inv.yaw)).toBe(-Math.sign(b.yaw - s0.yaw));
  });
});
