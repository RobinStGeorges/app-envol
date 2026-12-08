import { describe, expect, it } from 'vitest';
import { HOVER_PITCH, hopFor, initialState, step, type FlightParams, type FlightState } from '../src/game/flight';
import { buildColliders } from '../src/game/colliders';
import { birdById } from '../src/lib/catalog';
import { DEFAULT_BINDINGS, readKeyboard, type Controls } from '../src/lib/controls';

const colibri = birdById('colibri');
const P = (extra: Partial<FlightParams> = {}): FlightParams => ({
  cruise: colibri.speed,
  agility: colibri.agility,
  worldRadius: 300,
  ceiling: 100,
  radius: 0.03,
  canHover: true,
  wingspan: colibri.wingspan,
  flapRate: 4,
  ...extra,
});
const C = (c: Partial<Controls> = {}): Controls => ({ turn: 0, climb: 0, flap: false, ...c });
const run = (s: FlightState, c: Controls | ((t: number) => Controls), sec: number, p: FlightParams, ground = () => 0) => {
  for (let t = 0; t < sec; t += 1 / 60) s = step(s, typeof c === 'function' ? c(t) : c, 1 / 60, p, ground);
  return s;
};
const flying = (): FlightState => ({ ...initialState(0), y: 3, speed: colibri.speed });

describe('colibri : sur place', () => {
  it('le colibri existe, minuscule, et sait faire du sur place', () => {
    expect(colibri.name).toBe('Colibri');
    expect(colibri.canHover).toBe(true);
    expect(colibri.wingspan).toBeLessThan(0.15);
  });
  it('Maj maintenue : il s’arrête net et reste en place, corps redressé', () => {
    const s = run(flying(), C({ hover: true }), 1.5, P());
    expect(s.mode).toBe('hover');
    expect(Math.abs(s.speed)).toBeLessThan(0.05);
    const later = run(s, C({ hover: true }), 2, P());
    expect(Math.hypot(later.x - s.x, later.z - s.z)).toBeLessThan(0.05);
    expect(Math.abs(later.y - s.y)).toBeLessThan(0.01); // ne tombe pas
    expect(later.pitch).toBeCloseTo(HOVER_PITCH, 1);
  });
  it('en sur place : haut = monter à la verticale, gauche/droite = pivoter', () => {
    const s = run(flying(), C({ hover: true }), 1, P());
    const up = run(s, C({ hover: true, climb: 1 }), 1, P());
    expect(up.y).toBeGreaterThan(s.y + 1);
    expect(Math.hypot(up.x - s.x, up.z - s.z)).toBeLessThan(0.05);
    const spun = run(s, C({ hover: true, turn: 1 }), 0.5, P());
    expect(spun.yaw).not.toBeCloseTo(s.yaw, 1);
  });
  it('relâcher Maj : il repart', () => {
    const s = run(flying(), C({ hover: true }), 1, P());
    const after = run(s, C(), 1, P());
    expect(after.mode).toBe('fly');
    expect(after.speed).toBeGreaterThan(colibri.speed * 0.35);
  });
  it('les autres oiseaux ignorent Maj', () => {
    const s = run(flying(), C({ hover: true }), 1, P({ canHover: false }));
    expect(s.mode).toBe('fly');
    expect(s.speed).toBeGreaterThan(1);
  });
  it('Maj et Ctrl sont associés par défaut', () => {
    expect(readKeyboard(new Set(['ShiftLeft']), false, DEFAULT_BINDINGS).hover).toBe(true);
    expect(readKeyboard(new Set(['ControlRight']), false, DEFAULT_BINDINGS).land).toBe(true);
  });
});

describe('se poser et sautiller', () => {
  const pressLand = (t: number) => C({ land: t < 0.05 }); // appui bref sur Ctrl
  it('Ctrl : l’oiseau se pose au sol et s’arrête', () => {
    const s = run(flying(), pressLand, 6, P());
    expect(s.mode).toBe('perched');
    expect(s.y).toBeCloseTo(0.03, 2); // sol + rayon
    expect(s.speed).toBe(0);
  });
  it('maintenir Ctrl ne fait pas basculer en boucle', () => {
    const s = run(flying(), C({ land: true }), 6, P());
    expect(s.mode).toBe('perched');
  });
  it('se pose sur une table (surface de collision)', () => {
    const table = buildColliders([[0, 0.375, -1, 1, 0.375, 3]]); // plateau à 0,75 m, sous la trajectoire
    const p = P({ collide: table.resolve });
    const s = run({ ...flying(), y: 1.5 }, pressLand, 6, p);
    expect(s.mode).toBe('perched');
    expect(s.y).toBeGreaterThan(0.75);
    expect(s.y).toBeLessThan(0.8);
  });
  it('posé : haut = avance en sautillant, sans s’envoler', () => {
    const perched = run(flying(), pressLand, 6, P());
    const hop = hopFor(colibri.wingspan);
    let maxY = 0;
    const s = run(perched, C({ climb: 1 }), 2, P());
    for (let t = 0, st = perched; t < 2; t += 1 / 60) {
      st = step(st, C({ climb: 1 }), 1 / 60, P());
      maxY = Math.max(maxY, st.y);
    }
    const moved = Math.hypot(s.x - perched.x, s.z - perched.z);
    expect(moved).toBeGreaterThan(hop.distance * 2); // plusieurs sauts
    expect(s.mode).toBe('perched');
    expect(maxY).toBeLessThan(0.03 + hop.height + 0.01);
    expect(maxY).toBeGreaterThan(0.03 + hop.height * 0.5); // il saute vraiment
  });
  it('posé : bas = recule, gauche/droite = tourne sur place', () => {
    const perched = run(flying(), pressLand, 6, P());
    const back = run(perched, C({ climb: -1 }), 1.5, P());
    // Recule : déplacement opposé au cap (cap 0 = vers -z, donc z augmente).
    expect(back.z).toBeGreaterThan(perched.z + 0.02);
    const turned = run(perched, C({ turn: 1 }), 0.5, P());
    expect(turned.yaw).toBeLessThan(perched.yaw - 0.3);
    expect(Math.hypot(turned.x - perched.x, turned.z - perched.z)).toBeLessThan(0.001);
  });
  it('battre des ailes ou Ctrl : il repart en vol', () => {
    const perched = run(flying(), pressLand, 6, P());
    const a = run(perched, C({ flap: true }), 0.5, P());
    expect(a.mode).toBe('fly');
    expect(a.y).toBeGreaterThan(perched.y);
    const b = run(perched, pressLand, 0.5, P());
    expect(b.mode).toBe('fly');
  });
  it('en sautillant au bord d’une table, il tombe puis repart en vol', () => {
    const table = buildColliders([[0, 0.5, 0, 0.3, 0.5, 0.3]]); // petite table de 60 cm, plateau à 1 m
    const p = P({ collide: table.resolve });
    let s: FlightState = { ...initialState(0), y: 1.03, mode: 'perched', speed: 0 };
    s = run(s, C(), 0.3, p); // se stabilise sur la table
    expect(s.y).toBeGreaterThan(1);
    let minY = s.y;
    let flewAgain = false;
    for (let t = 0; t < 4; t += 1 / 60) {
      s = step(s, C({ climb: 1 }), 1 / 60, p);
      minY = Math.min(minY, s.y);
      if (s.mode === 'fly') flewAgain = true;
    }
    expect(minY).toBeLessThan(0.7); // est tombé de la table
    expect(flewAgain).toBe(true); // a rouvert les ailes
  });
  it('taille des sauts selon l’oiseau', () => {
    expect(hopFor(0.11).distance).toBeLessThan(0.1);
    expect(hopFor(2.7).distance).toBeGreaterThan(1);
  });
});

describe('freiner et virer serré (intérieur de la maison)', () => {
  const mesange = birdById('mesange');
  const PM: FlightParams = { cruise: mesange.speed, agility: mesange.agility, worldRadius: 300, ceiling: 100, radius: 0.04, canHover: false, wingspan: mesange.wingspan };
  const start = (): FlightState => ({ ...initialState(0), y: 3, speed: mesange.speed });
  it('Maj (oiseau sans sur place) : ralentit fortement sans tomber', () => {
    const s = run(start(), C({ hover: true }), 2, PM);
    expect(s.mode).toBe('fly');
    expect(s.speed).toBeLessThan(mesange.speed * 0.3);
    expect(s.y).toBeGreaterThan(2.9);
  });
  it('lent, l’oiseau fait demi-tour dans un couloir de moins d’un mètre', () => {
    let s = run(start(), C({ hover: true }), 2, PM); // freine
    const x0 = s.x;
    let maxDx = 0;
    let turned = 0;
    for (let t = 0; t < 1.2; t += 1 / 60) {
      const before = s.yaw;
      s = step(s, C({ hover: true, turn: 1 }), 1 / 60, PM);
      turned += Math.abs(Math.atan2(Math.sin(s.yaw - before), Math.cos(s.yaw - before)));
      maxDx = Math.max(maxDx, Math.abs(s.x - x0));
    }
    expect(turned).toBeGreaterThan(Math.PI); // demi-tour complet
    expect(maxDx).toBeLessThan(0.45); // dans moins d'un mètre de large
  });
  it('à pleine vitesse, le virage reste ample (pas de changement en extérieur)', () => {
    const a = run(start(), C({ turn: 1 }), 0.5, PM);
    expect(Math.abs(a.yaw)).toBeLessThan(mesange.agility * 0.5 * 1.15);
  });
});

import { WALK } from '../src/game/flight';

describe('oiseau posé : sautille sur les marches', () => {
  it('une mésange posée monte une marche de 19 cm en sautillant', () => {
    const m = birdById('mesange');
    const p: FlightParams = { cruise: m.speed, agility: m.agility, worldRadius: 300, ceiling: 100, radius: 0.05, wingspan: m.wingspan, flapRate: 1, collide: buildColliders([[0, 0.095, -2.5, 1, 0.095, 2]]).resolve };
    let s: FlightState = { ...initialState(0), y: 0.05, z: 0, speed: 0, vy: 0, mode: 'perched', grounded: true };
    s = run(s, C({ climb: 1 }), 6, p);
    expect(s.y).toBeGreaterThan(0.19 + 0.05 - 0.01);
    expect(s.z).toBeLessThan(-0.6);
  });
});

describe('chat : marche, course, saut', () => {
  const chat = birdById('chat');
  const PC = (extra: Partial<FlightParams> = {}): FlightParams => ({
    cruise: chat.speed,
    agility: chat.agility,
    worldRadius: 300,
    ceiling: 100,
    radius: 0.11,
    wingspan: chat.wingspan,
    walker: true,
    ...extra,
  });
  const sol = (): FlightState => ({ ...initialState(0), y: 0.11, speed: 0, mode: 'walk', grounded: true });

  it('le chat existe et marche (pas de vol)', () => {
    expect(chat.walker).toBe(true);
    expect(chat.model).toBe('chat');
    const s = run(sol(), C({ climb: 1, flap: false }), 2, PC());
    expect(s.mode).toBe('walk');
    expect(s.y).toBeCloseTo(0.11, 3); // reste au sol
    expect(s.speed).toBeCloseTo(chat.speed, 1);
    expect(-s.z).toBeGreaterThan(1.2); // avance (vers -z)
  });
  it('Maj : il court bien plus vite', () => {
    const s = run(sol(), C({ climb: 1, hover: true }), 2, PC());
    expect(s.speed).toBeGreaterThan(chat.speed * WALK.run * 0.9);
  });
  it('à l’arrêt sans commande, il ne bouge pas ; bas = recule lentement', () => {
    const s = run(sol(), C(), 1, PC());
    expect(Math.hypot(s.x, s.z)).toBeLessThan(1e-6);
    const b = run(sol(), C({ climb: -1 }), 1.5, PC());
    expect(b.speed).toBeLessThan(0);
    expect(b.z).toBeGreaterThan(0);
  });
  it('saute (≈ 1 m) et retombe, une seule fois par appui', () => {
    let s = sol();
    let maxY = 0;
    for (let i = 0; i < 120; i++) {
      s = step(s, C({ flap: true }), 1 / 60, PC());
      maxY = Math.max(maxY, s.y);
    }
    expect(maxY - 0.11).toBeGreaterThan(0.9);
    expect(maxY - 0.11).toBeLessThan(1.1);
    expect(s.grounded).toBe(true); // touche tenue : pas de deuxième saut
    expect(s.y).toBeCloseTo(0.11, 3);
  });
  it('saute sur une table et y reste ; monte seul une marche de 12 cm', () => {
    const table = buildColliders([[0, 0.36, -1, 0.5, 0.36, 0.4]]); // table de 72 cm, de z = -1,4 à -0,6
    const p = PC({ collide: table.resolve });
    // Course d'élan, saut devant la table, puis on lâche tout.
    let s = run(sol(), C({ climb: 1 }), 0.25, p);
    s = run(s, (t) => C({ climb: 1, flap: t < 0.05 }), 0.9, p);
    s = run(s, C(), 1, p);
    expect(s.y).toBeCloseTo(0.72 + 0.11, 2);
    const marche = buildColliders([[0, 0.06, -1.75, 1, 0.06, 1.25]]); // marche de 12 cm à partir de z = -0,5
    const m = run(sol(), C({ climb: 1 }), 1.5, PC({ collide: marche.resolve }));
    expect(m.y).toBeCloseTo(0.12 + 0.11, 2);
    expect(m.z).toBeLessThan(-0.6);
  });
  it('monte un escalier de maison (marches de 19 cm) sans sauter', () => {
    // 6 marches de 19 cm × 28 cm, à partir de z = -0,5, en montant vers -z.
    const boxes: number[][] = [];
    for (let i = 0; i < 6; i++) boxes.push([0, ((i + 1) * 0.19) / 2, -0.5 - 0.14 - i * 0.28 - 2, 1, ((i + 1) * 0.19) / 2, 0.14 + 2]);
    const esc = buildColliders(boxes);
    const s = run(sol(), C({ climb: 1 }), 4, PC({ collide: esc.resolve }));
    expect(s.y).toBeGreaterThan(6 * 0.19 + 0.11 - 0.02);
  });
  it('s’arrête au bord de l’eau', () => {
    const s = run(sol(), C({ climb: 1 }), 3, PC({ wet: (_x, z) => z < -1 }));
    expect(s.z).toBeGreaterThan(-1.05);
  });
});
