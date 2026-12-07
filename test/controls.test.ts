import { describe, expect, it } from 'vitest';
import {
  deadzone,
  firstPad,
  mergeControls,
  NEUTRAL,
  pressedEdges,
  readGamepad,
  readKeyboard,
  readStick,
  readTilt,
  screenTilt,
  XBOX,
  type PadLike,
} from '../src/lib/controls';

function pad(axes: number[] = [0, 0, 0, 0], pressed: number[] = [], values: Record<number, number> = {}): PadLike {
  return {
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: values[i] ?? (pressed.includes(i) ? 1 : 0) })),
  };
}

describe('deadzone', () => {
  it('ignore les petites valeurs (dérive des sticks)', () => {
    expect(deadzone(0.1)).toBe(0);
    expect(deadzone(-0.15)).toBe(0);
  });
  it('garde une course complète jusqu’à ±1', () => {
    expect(deadzone(1)).toBe(1);
    expect(deadzone(-1)).toBe(-1);
    expect(deadzone(0.575)).toBeCloseTo(0.5);
  });
  it('résiste aux valeurs invalides', () => {
    expect(deadzone(NaN)).toBe(0);
    expect(deadzone(3)).toBe(1);
  });
});

describe('manette Xbox', () => {
  it('stick gauche : droite = virer à droite, haut = monter', () => {
    const c = readGamepad(pad([1, -1]));
    expect(c.turn).toBe(1);
    expect(c.climb).toBe(1);
  });
  it('inverser haut/bas', () => {
    expect(readGamepad(pad([0, -1]), true).climb).toBe(-1);
  });
  it('A ou gâchette droite (même à moitié enfoncée) = battre des ailes', () => {
    expect(readGamepad(pad([0, 0], [XBOX.A])).flap).toBe(true);
    expect(readGamepad(pad([0, 0], [], { [XBOX.RT]: 0.7 })).flap).toBe(true);
    expect(readGamepad(pad([0, 0], [], { [XBOX.RT]: 0.2 })).flap).toBe(false);
  });
  it('croix directionnelle en secours', () => {
    const c = readGamepad(pad([0, 0], [XBOX.LEFT, XBOX.DOWN]));
    expect(c).toMatchObject({ turn: -1, climb: -1, flap: false });
  });
  it('pas de manette = neutre', () => {
    expect(readGamepad(null)).toEqual(NEUTRAL);
    expect(firstPad([null, null])).toBeNull();
    const p = pad();
    expect(firstPad([null, p])).toBe(p);
  });
  it('détecte un appui une seule fois (menus)', () => {
    expect(pressedEdges([false, true, false], [true, true, false])).toEqual([0]);
    expect(pressedEdges([true], [true])).toEqual([]);
  });
});

describe('clavier', () => {
  it('flèches et ZQSD (codes physiques WASD)', () => {
    expect(readKeyboard(new Set(['ArrowLeft', 'ArrowUp']))).toMatchObject({ turn: -1, climb: 1, flap: false });
    expect(readKeyboard(new Set(['KeyD', 'KeyS', 'Space']))).toMatchObject({ turn: 1, climb: -1, flap: true });
    expect(readKeyboard(new Set(['ArrowLeft', 'ArrowRight'])).turn).toBe(0);
  });
});

describe('joystick tactile', () => {
  it('doigt vers le haut = monter, limité au rayon', () => {
    const c = readStick(0, -200, 60);
    expect(c.climb).toBe(1);
    expect(c.turn).toBe(0);
  });
  it('petit mouvement ignoré', () => {
    expect(readStick(3, 3, 60)).toEqual({ turn: 0, climb: -0, flap: false });
  });
});

describe('inclinaison', () => {
  const neutral = { beta: 30, gamma: 0 }; // téléphone tenu légèrement incliné vers soi, en portrait
  it('portrait : pencher à droite = virer à droite', () => {
    expect(readTilt({ beta: 30, gamma: 30 }, neutral, 0).turn).toBe(1);
  });
  it('portrait : relever le haut vers soi = monter, le pencher en avant = piquer', () => {
    expect(readTilt({ beta: 60, gamma: 0 }, neutral, 0).climb).toBe(1);
    expect(readTilt({ beta: 0, gamma: 0 }, neutral, 0).climb).toBe(-1);
  });
  it('position neutre = ne rien faire', () => {
    const c = readTilt({ beta: 31, gamma: 1 }, neutral, 0);
    expect(c.turn).toBe(0);
    expect(c.climb).toBe(0);
  });
  it('paysage (90°) : les axes sont échangés', () => {
    // Côté droit de l'écran qui descend = bas du téléphone qui descend = beta augmente.
    expect(screenTilt({ beta: 20, gamma: 0 }, 90).side).toBe(20);
    expect(screenTilt({ beta: 20, gamma: 0 }, 270).side).toBe(-20);
    // Haut de l'écran (bord droit du téléphone) relevé = gamma diminue.
    expect(screenTilt({ beta: 0, gamma: -15 }, 90).fwd).toBe(15);
    const n = { beta: 0, gamma: -40 };
    expect(readTilt({ beta: 30, gamma: -40 }, n, 90).turn).toBe(1);
  });
  it('sans capteur = neutre', () => {
    expect(readTilt(null, null, 0)).toEqual(NEUTRAL);
  });
});

describe('fusion', () => {
  it('la source la plus forte gagne sur chaque axe', () => {
    const c = mergeControls({ turn: 0.2, climb: -0.9, flap: false }, { turn: -0.6, climb: 0.1, flap: true }, NEUTRAL);
    expect(c).toMatchObject({ turn: -0.6, climb: -0.9, flap: true });
  });
});

import { assign, DEFAULT_BINDINGS, parseBindings, type Bindings } from '../src/lib/controls';
import { keyLabel, padLabel } from '../src/lib/keyLabels';

describe('association des touches', () => {
  it('changer une touche la retire des autres actions (pas de doublon)', () => {
    // Espace (battre des ailes) devient « Monter » : il n'est plus associé à « Battre des ailes ».
    const b = assign(DEFAULT_BINDINGS, 'keys', 'up', 0, 'Space');
    expect(b.keys.up).toEqual(['Space', 'KeyW']);
    expect(b.keys.flap).toEqual([]);
    expect(DEFAULT_BINDINGS.keys.flap).toEqual(['Space']); // l'original n'est pas modifié
  });
  it('emplacement secondaire, effacement, limite de 2', () => {
    let b = assign(DEFAULT_BINDINGS, 'keys', 'flap', 1, 'ShiftLeft');
    expect(b.keys.flap).toEqual(['Space', 'ShiftLeft']);
    b = assign(b, 'keys', 'flap', 0, null);
    expect(b.keys.flap).toEqual(['ShiftLeft']);
    b = assign(b, 'keys', 'flap', 5, 'KeyF');
    expect(b.keys.flap.length).toBeLessThanOrEqual(2);
  });
  it('les nouvelles touches pilotent l’oiseau', () => {
    const b = assign(DEFAULT_BINDINGS, 'keys', 'flap', 0, 'KeyF');
    expect(readKeyboard(new Set(['KeyF']), false, b).flap).toBe(true);
    expect(readKeyboard(new Set(['Space']), false, b).flap).toBe(false);
  });
  it('manette : bouton réassigné et stick droit', () => {
    let b: Bindings = assign(DEFAULT_BINDINGS, 'pad', 'flap', 0, XBOX.B);
    expect(readGamepad(pad([0, 0], [XBOX.B]), false, b).flap).toBe(true);
    expect(readGamepad(pad([0, 0], [XBOX.A]), false, b).flap).toBe(false); // A retiré (remplacé)
    b = { ...b, stick: 'right' };
    expect(readGamepad(pad([0, 0, 1, -1]), false, b)).toMatchObject({ turn: 1, climb: 1 });
    expect(readGamepad(pad([1, -1, 0, 0]), false, b)).toMatchObject({ turn: 0, climb: -0 });
  });
  it('lecture tolérante des associations enregistrées', () => {
    expect(parseBindings(null)).toEqual(DEFAULT_BINDINGS);
    const p = parseBindings({ keys: { up: ['KeyI', 42, ''], left: 'oups' }, pad: { flap: [3, -1, 1.5, 99] }, stick: 'right' });
    expect(p.keys.up).toEqual(['KeyI']);
    expect(p.keys.left).toEqual(DEFAULT_BINDINGS.keys.left);
    expect(p.pad.flap).toEqual([3]);
    expect(p.stick).toBe('right');
  });
  it('noms lisibles', () => {
    expect(keyLabel('Space')).toBe('Espace');
    expect(keyLabel('KeyW', 'z')).toBe('Z'); // AZERTY : la touche W physique affiche Z
    expect(keyLabel('Digit3')).toBe('3');
    expect(padLabel(XBOX.RT)).toBe('RT');
    expect(padLabel(XBOX.LEFT)).toBe('Croix ←');
  });
});
