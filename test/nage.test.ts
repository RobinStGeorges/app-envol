import { describe, expect, it } from 'vitest';
import { initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { shouldDive, SWIM, type SwimWorld } from '../src/game/nage';
import { CRAB, reefCenters, seabedPlacements, stepCrab, type CrabState, type SeaWorld } from '../src/game/fondsMarins';
import { NEUTRAL, type Controls } from '../src/lib/controls';
import { BIRDS } from '../src/lib/catalog';
import { canPlay, oysterOpen, pickOysterSpots } from '../src/game/missions';
import { reefLayout, REEF, RockField } from '../src/game/recifs';

// Une mer simple : plage à l'est (x > 0), le fond descend vers l'ouest jusqu'à -12 m.
const seabed = (x: number) => Math.max(-12, x * 0.1);
const world: SwimWorld = { level: 0, wet: (x) => seabed(x) < -0.03, seabed: (x) => seabed(x) };
const sea: SeaWorld = { level: 0, wet: (x, z) => seabed(x) < -0.03 && Math.hypot(x, z) < 290, seabed: (x) => seabed(x), radius: 300 };

const fishP: FlightParams = { cruise: 0.8, agility: 3, worldRadius: 300, ceiling: 140, radius: 0.05, swim: { kind: 'poisson', world } };
const dipperP: FlightParams = { cruise: 6.5, agility: 2.6, worldRadius: 300, ceiling: 140, radius: 0.08, swim: { kind: 'plongeur', world } };

function run(s: FlightState, c: Controls, p: FlightParams, seconds: number, each?: (s: FlightState) => void) {
  for (let i = 0; i < seconds * 60; i++) {
    s = step(s, c, 1 / 60, p);
    each?.(s);
  }
  return s;
}

describe('nage du poisson', () => {
  const start: FlightState = { ...initialState(), x: -60, y: -3, z: 0, yaw: 0, pitch: 0, speed: 0.8, mode: 'swim' };

  it('reste dans l’eau (petits bonds au plus) et au-dessus du fond, même en piquant ou en remontant', () => {
    for (const climb of [-1, 1]) {
      run(start, { ...NEUTRAL, climb, flap: true }, fishP, 20, (s) => {
        expect(s.mode).toBe('swim');
        expect(s.y).toBeLessThan(world.level + 1);
        expect(s.y).toBeGreaterThanOrEqual(world.seabed(s.x, s.z) + 0.05 - 1e-9);
      });
    }
  });

  it("ne s'échoue pas sur la plage", () => {
    // Cap vers l'est (yaw = -π/2 → +x) : il longe la plage sans jamais en sortir.
    const end = run({ ...start, x: -8, yaw: -Math.PI / 2 }, { ...NEUTRAL, flap: true }, fishP, 30, (s) => expect(world.wet(s.x, s.z)).toBe(true));
    expect(end.mode).toBe('swim');
  });

  it('sprinte en battant de la queue, et fait du sur-place au frein', () => {
    const fast = run(start, { ...NEUTRAL, flap: true }, fishP, 3);
    expect(fast.speed).toBeGreaterThan(fishP.cruise * 1.8);
    const still = run(fast, { ...NEUTRAL, hover: true }, fishP, 3);
    expect(still.speed).toBeLessThan(0.05);
  });

  it('hors de l’eau, il retombe dedans', () => {
    const end = run({ ...start, y: 0.6, mode: 'fly' }, NEUTRAL, fishP, 2);
    expect(end.y).toBeLessThan(0);
    expect(end.mode).toBe('swim');
  });
});

describe('plongée du cincle', () => {
  it("plonge seulement en piquant au ras de l'eau, au-dessus de l'eau", () => {
    const s: FlightState = { ...initialState(), x: -60, y: 0.05, z: 0, pitch: -0.4, speed: 6, mode: 'fly' };
    expect(shouldDive(s, world, 0.08)).toBe(true);
    expect(shouldDive({ ...s, pitch: 0.1 }, world, 0.08)).toBe(false); // pas en rase-mottes
    expect(shouldDive({ ...s, y: 3 }, world, 0.08)).toBe(false); // trop haut
    expect(shouldDive({ ...s, x: 20 }, world, 0.08)).toBe(false); // sur la plage
    expect(step(s, NEUTRAL, 1 / 60, dipperP).mode).toBe('swim');
  });

  it('descend en battant des ailes, remonte tout seul sinon, puis ressort en vol', () => {
    let s: FlightState = { ...initialState(), x: -80, y: -0.2, z: 0, pitch: -0.6, speed: 5, mode: 'swim' };
    s = run(s, { ...NEUTRAL, climb: -1, flap: true }, dipperP, 3);
    expect(s.mode).toBe('swim');
    expect(s.y).toBeLessThan(-2);
    // Il lâche tout : la flottaison le ramène et il crève la surface.
    let out: FlightState | null = null;
    run(s, NEUTRAL, dipperP, 15, (st) => {
      if (!out && st.mode === 'fly') out = st;
    });
    expect(out).not.toBeNull();
    expect(out!.y).toBeGreaterThan(world.level);
  });

  it('cabrer sous la surface le fait sortir de l’eau', () => {
    const s: FlightState = { ...initialState(), x: -80, y: -0.4, z: 0, pitch: 0, speed: 4, mode: 'swim' };
    const end = run(s, { ...NEUTRAL, climb: 1, flap: true }, dipperP, 2);
    expect(end.mode).toBe('fly');
  });

  it('les réglages de nage restent raisonnables', () => {
    expect(SWIM.sprint).toBeGreaterThan(1);
    expect(SWIM.maxPitch).toBeLessThan(Math.PI / 2);
  });
});

describe('fonds marins', () => {
  it('récifs et algues sont sous l’eau, à la bonne profondeur', () => {
    const reefs = reefCenters(sea);
    expect(reefs.length).toBeGreaterThan(3);
    for (const r of reefs) expect(sea.wet(r.x, r.z)).toBe(true);
    const props = seabedPlacements(sea);
    expect(props.some((p) => p.kind === 'algue')).toBe(true);
    expect(props.some((p) => p.kind !== 'algue')).toBe(true);
    for (const p of props) {
      expect(sea.wet(p.x, p.z)).toBe(true);
      expect(p.y).toBeLessThan(-1);
      if (p.kind === 'algue') expect(p.s).toBeLessThanOrEqual(-p.y * 0.7 + 1e-9); // l'algue ne dépasse pas la surface
    }
  });

  it('le crabe court vers l’animal proche, sans quitter l’eau, puis se calme après avoir pincé', () => {
    const rnd = () => 0.5;
    let crab: CrabState = { x: -40, z: 0, yaw: 0, mode: 'balade', timer: 2, dir: 1, hx: -40, hz: 0, phase: 0, calm: 0 };
    const player = { x: -37, y: seabed(-37) + 0.3, z: 2 };
    const d0 = Math.hypot(player.x - crab.x, player.z - crab.z);
    for (let i = 0; i < 60; i++) {
      crab = stepCrab(crab, 1 / 60, rnd, (x, z) => sea.wet(x, z), player, seabed(crab.x));
      expect(sea.wet(crab.x, crab.z)).toBe(true);
    }
    expect(crab.mode).toBe('chasse');
    expect(Math.hypot(player.x - crab.x, player.z - crab.z)).toBeLessThan(d0 - CRAB.chase * 0.8);
    // Animal trop haut (en surface) : il ne le voit pas.
    const calmCrab = stepCrab({ ...crab, mode: 'balade' }, 1 / 60, rnd, () => true, { ...player, y: 0 }, -10);
    expect(calmCrab.mode).not.toBe('chasse');
    // Après un pincement (calm > 0), pas de chasse.
    expect(stepCrab({ ...crab, calm: 3, mode: 'balade' }, 1 / 60, rnd, () => true, player, seabed(crab.x)).mode).not.toBe('chasse');
  });
});

describe('catalogue', () => {
  it('a le poisson rouge shubunkin et le cincle plongeur', () => {
    const fish = BIRDS.find((b) => b.id === 'shubunkin');
    const dipper = BIRDS.find((b) => b.id === 'cincle');
    expect(fish?.swimmer).toBe('poisson');
    expect(dipper?.swimmer).toBe('plongeur');
    expect(dipper?.walker).toBeFalsy();
  });

  it('le poisson ne fait pas les missions d’oiseau, le cincle si', () => {
    const fish = BIRDS.find((b) => b.id === 'shubunkin')!;
    const dipper = BIRDS.find((b) => b.id === 'cincle')!;
    expect(canPlay({ need: 'oiseau' }, fish)).toBe(false);
    expect(canPlay({ need: 'oiseau' }, dipper)).toBe(true);
  });
});

describe('récifs : crevasses et tunnels', () => {
  // Un fond plat à 7 m : place pour une crevasse couverte d'un tunnel.
  const flat = { level: 0, seabed: () => -7, wet: () => true };

  it('les blocs laissent la crevasse libre, restent sous l’eau, et le tunnel a un toit', () => {
    const lay = reefLayout(flat, 0, 0, 42);
    expect(lay.rocks.length).toBeGreaterThan(80);
    for (const k of lay.rocks) expect(k.y + k.r).toBeLessThanOrEqual(-REEF.margin + 1e-9);
    const field = new RockField(lay.rocks);
    // Au fond de la crevasse, à hauteur de nage, on passe partout.
    for (const p of lay.path) expect(field.hit(p.x, -6.2, p.z, 0.1)).toBe(false);
    const tunnel = lay.spots.find((s) => s.kind === 'tunnel')!;
    expect(tunnel).toBeTruthy();
    // Au-dessus du tunnel, c'est fermé ; à côté de la crevasse, c'est le mur.
    expect(field.hit(tunnel.x, -7 + 4.9, tunnel.z, 0.1)).toBe(true);
    expect(lay.spots.some((s) => s.kind === 'impasse')).toBe(true);
  });

  it('pas de tunnel quand le fond est trop court', () => {
    const lay = reefLayout({ ...flat, seabed: () => -3.5 }, 0, 0, 42);
    expect(lay.spots.some((s) => s.kind === 'tunnel')).toBe(false);
  });

  it('le poisson ne traverse pas un mur', () => {
    const lay = reefLayout(flat, 0, 0, 7);
    const field = new RockField(lay.rocks);
    const w: SwimWorld = { level: 0, wet: () => true, seabed: () => -7, push: (x, y, z, r) => field.push(x, y, z, r) };
    const p: FlightParams = { ...fishP, swim: { kind: 'poisson', world: w } };
    const k = lay.rocks.find((r) => r.y < -5)!;
    // On fonce droit sur un bloc du bas du mur.
    const yaw = Math.atan2(-(k.x - (k.x + 4)), 0); // vers -x
    let s: FlightState = { ...initialState(), x: k.x + 4, y: k.y, z: k.z, yaw, pitch: 0, speed: 2, mode: 'swim' };
    s = run(s, { ...NEUTRAL, flap: true }, p, 6, (st) => expect(Math.hypot(st.x - k.x, st.y - k.y, st.z - k.z)).toBeGreaterThan(k.r * 0.95));
  });

  it('les huîtres : 3 récifs différents, les plus proches ; elles s’ouvrent et se ferment', () => {
    const spots = [
      { x: 10, z: 0, kind: 'impasse' },
      { x: 14, z: 0, kind: 'tunnel' },
      { x: 60, z: 0, kind: 'tunnel' },
      { x: 200, z: 0, kind: 'tunnel' },
      { x: 100, z: 0, kind: 'impasse' },
    ];
    const got = pickOysterSpots(spots, { x: 0, z: 0 }, 3);
    expect(got.map((s) => s.x)).toEqual([14, 60, 100]);
    expect(oysterOpen(1)).toBe(0);
    expect(oysterOpen(5)).toBe(1);
    expect(oysterOpen(7.5 + 1)).toBe(0);
  });

  it('la mission des perles est pour les nageurs', () => {
    const m = { need: 'nageur' as const };
    expect(canPlay(m, BIRDS.find((b) => b.id === 'shubunkin')!)).toBe(true);
    expect(canPlay(m, BIRDS.find((b) => b.id === 'cincle')!)).toBe(true);
    expect(canPlay(m, BIRDS.find((b) => b.id === 'buse')!)).toBe(false);
  });
});

describe('poisson : bond et airmode', () => {
  const start: FlightState = { ...initialState(), x: -60, y: -2, z: 0, yaw: 0, pitch: 1.1, speed: 3, mode: 'swim' };
  const maxY = (s0: FlightState, c: Controls, p: FlightParams, sec: number) => {
    let top = -Infinity;
    let back = false;
    run(s0, c, p, sec, (st) => {
      top = Math.max(top, st.y);
      if (top > 0 && st.y < 0) back = true;
      expect(st.y).toBeGreaterThanOrEqual(world.seabed(st.x, st.z) + 0.05 - 1e-9);
    });
    return { top, back };
  };

  it('fonce vers la surface : petit bond, plus haut s’il va plus vite, puis il replonge', () => {
    const fast = maxY(start, { ...NEUTRAL, flap: true, climb: 1 }, fishP, 4);
    const slow = maxY({ ...start, speed: 0.9 }, { ...NEUTRAL, climb: 1 }, { ...fishP, cruise: 0.9 }, 4);
    expect(fast.top).toBeGreaterThan(0.1);
    expect(fast.back).toBe(true);
    expect(fast.top).toBeGreaterThan(slow.top);
  });

  it('nage tranquille à plat : pas de bond', () => {
    const r = maxY({ ...start, y: -0.3, pitch: 0, speed: 0.8 }, NEUTRAL, fishP, 3);
    expect(r.top).toBeLessThan(0);
  });

  it('airmode : l’assiette reste où on la laisse et peut faire un tour complet', () => {
    const p: FlightParams = { ...fishP, airmode: true };
    const deep: FlightState = { ...start, y: -8, x: -150, pitch: 0, speed: 0.5 };
    let s = run(deep, { ...NEUTRAL, climb: 1 }, p, 0.5);
    const held = s.pitch;
    expect(held).toBeGreaterThan(0.5);
    s = run(s, NEUTRAL, p, 0.5);
    expect(s.pitch).toBeCloseTo(held, 5); // sans appui, pas de retour à plat
    // Sans airmode, il revient à plat.
    expect(Math.abs(run({ ...deep, pitch: held }, NEUTRAL, fishP, 2).pitch)).toBeLessThan(0.1);
    // Appui prolongé : l'assiette dépasse la verticale (looping possible).
    let loop = false;
    run(deep, { ...NEUTRAL, climb: 1 }, p, 3, (st) => {
      if (Math.cos(st.pitch) < 0) loop = true;
    });
    expect(loop).toBe(true);
  });
});
