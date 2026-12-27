import { describe, expect, it } from 'vitest';
import { DEFAULTS, loadSettings, parseSettings, saveSettings } from '../src/lib/settings';
import { BIRDS, DECORS, cycle } from '../src/lib/catalog';
import { heightAt } from '../src/game/terrain';

describe('réglages', () => {
  it('valeurs par défaut si rien ou n’importe quoi', () => {
    expect(parseSettings(null)).toEqual(DEFAULTS);
    expect(parseSettings({ bird: 'dragon', decor: 42, tilt: 'oui' })).toEqual(DEFAULTS);
  });
  it('garde les champs valides', () => {
    const s = parseSettings({ bird: 'buse', decor: 'mer', tilt: true, tiltNeutral: { beta: 20, gamma: -3 } });
    expect(s.bird).toBe('buse');
    expect(s.decor).toBe('mer');
    expect(s.tilt).toBe(true);
    expect(s.tiltNeutral).toEqual({ beta: 20, gamma: -3 });
  });
  it('aller-retour par le stockage, et JSON abîmé toléré', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveSettings({ ...DEFAULTS, bird: 'pie' }, st);
    expect(loadSettings(st).bird).toBe('pie');
    mem.set('envol:settings', '{oups');
    expect(loadSettings(st)).toEqual(DEFAULTS);
  });
});

describe('catalogue', () => {
  it('identifiants uniques', () => {
    expect(new Set(BIRDS.map((b) => b.id)).size).toBe(BIRDS.length);
    expect(new Set(DECORS.map((d) => d.id)).size).toBe(DECORS.length);
  });
  it('parcours en boucle', () => {
    expect(cycle(BIRDS, BIRDS[0].id, -1)).toBe(BIRDS[BIRDS.length - 1].id);
    expect(cycle(BIRDS, BIRDS[BIRDS.length - 1].id, 1)).toBe(BIRDS[0].id);
  });
  it('relief : fini partout, point de départ hors de l’eau et dégagé', () => {
    for (const d of DECORS) {
      for (const [x, z] of [[0, 0], [300, -200], [-150, 90]]) expect(Number.isFinite(heightAt(x, z, d))).toBe(true);
      if (!d.model) expect(heightAt(0, 0, d)).toBeLessThan(12);
    }
    const mer = DECORS.find((d) => d.id === 'mer')!;
    expect(heightAt(-200, 0, mer)).toBeLessThan(0); // la mer à l'ouest
    expect(heightAt(200, 0, mer)).toBeGreaterThan(0); // la plage à l'est
  });
});

import { useRealistic } from '../src/lib/settings';
import { decorPlacements } from '../src/game/world';
import { decorById } from '../src/lib/catalog';

describe('graphismes réalistes', () => {
  it('auto : réalistes sur PC, jamais sur téléphone', () => {
    expect(useRealistic({ graphics: 'auto' }, false)).toBe(true);
    expect(useRealistic({ graphics: 'auto' }, true)).toBe(true);
    expect(useRealistic({ graphics: 'max' }, true)).toBe(true);
    expect(useRealistic({ graphics: 'normal' }, false)).toBe(true);
    expect(useRealistic({ graphics: 'bas' }, true)).toBe(false);
    expect(useRealistic({ graphics: 'max' }, false)).toBe(true);
  });
  it('réglage lu de façon tolérante', () => {
    expect(parseSettings({ graphics: 'ultra' }).graphics).toBe('auto');
    expect(parseSettings({ graphics: 'standard' }).graphics).toBe('normal');
    expect(parseSettings({ graphics: 'realiste' }).graphics).toBe('max');
    expect(parseSettings({ graphics: 'bas' }).graphics).toBe('bas');
  });
  it('emplacements des arbres reproductibles, plus nombreux en mode réaliste', () => {
    const d = decorById('foret');
    expect(decorPlacements(d)).toEqual(decorPlacements(d));
    expect(decorPlacements(d, 3).length).toBeGreaterThan(decorPlacements(d).length * 2.5);
    expect(decorPlacements(decorById('mer')).every((p) => p.y >= 0.3)).toBe(true); // rien sous l'eau
  });
});

import { existsSync, statSync } from 'node:fs';

describe('oiseaux modélisés dans Blender', () => {
  it('la mésange et le colibri sont modélisés', () => {
    expect(BIRDS.find((b) => b.id === 'mesange')?.model).toBe('mesange');
    expect(BIRDS.find((b) => b.id === 'colibri')?.model).toBe('colibri');
    expect(BIRDS.find((b) => b.id === 'gypaete')?.model).toBe('gypaete');
  });
  it('chaque oiseau modélisé a ses deux niveaux de détail, légers', () => {
    for (const b of BIRDS.filter((x) => x.model)) {
      for (const [lod, max] of [['pc', 1.5e6], ['mobile', 0.5e6]] as const) {
        const f = `public/oiseaux/${b.model}-${lod}.glb`;
        expect(existsSync(f), f).toBe(true);
        expect(statSync(f).size).toBeLessThan(max);
      }
    }
  });
});

import { parseCamera } from '../src/lib/settings';
import { gridMove } from '../src/lib/gridNav';
import { XBOX } from '../src/lib/controls';

describe('caméra réglable', () => {
  it('valeurs par défaut, bornes et valeurs invalides', () => {
    expect(parseSettings(null).camera).toEqual({ fov: 0, distance: 1.6, height: 12 });
    expect(parseCamera({ fov: 99, distance: 0.1, height: 90 })).toEqual({ fov: 30, distance: 0.6, height: 60 });
    expect(parseCamera({ fov: 'x', distance: NaN })).toEqual({ fov: 0, distance: 1.6, height: 12 }); // anciens réglages sans hauteur
    expect(parseCamera({ fov: -10, distance: 2.5, height: 30 })).toEqual({ fov: -10, distance: 2.5, height: 30 });
  });
});

describe('menus en grille (manette)', () => {
  it('la croix déplace le curseur dans une grille de 2 colonnes sans en sortir', () => {
    expect(gridMove(0, XBOX.RIGHT, 6)).toBe(1);
    expect(gridMove(1, XBOX.DOWN, 6)).toBe(3);
    expect(gridMove(4, XBOX.DOWN, 6)).toBe(5);
    expect(gridMove(0, XBOX.UP, 6)).toBe(0);
    expect(gridMove(5, XBOX.RIGHT, 6)).toBe(5);
    expect(gridMove(2, XBOX.A, 6)).toBe(2);
  });
});

describe('images d’aperçu des menus', () => {
  it('chaque carte et chaque oiseau a son image, légère', () => {
    for (const [kind, list] of [['decor', DECORS], ['oiseau', BIRDS]] as const) {
      for (const x of list) {
        const f = `public/apercus/${kind}-${x.id}.webp`;
        expect(existsSync(f), f).toBe(true);
        expect(statSync(f).size).toBeLessThan(120e3);
      }
    }
  });
});

import { parseAudio } from '../src/lib/settings';
import { recipeFor, scaleFreq } from '../src/game/ambiance';

describe('ambiance sonore', () => {
  it('volumes par défaut, bornés', () => {
    expect(parseSettings(null).audio).toEqual({ music: 0.5, nature: 0.8, effects: 0.7, muted: false });
    expect(parseAudio({ music: 3, nature: -1, effects: 2 })).toEqual({ music: 1, nature: 0, effects: 1, muted: false });
    expect(parseAudio({ muted: true }).muted).toBe(true);
    expect(parseAudio({ music: 0.2 }).effects).toBe(0.7);
  });
  it('chaque carte a ses sons : vent et buses en montagne, vagues et mouettes à la mer, oiseaux et voitures à la maison', () => {
    expect(recipeFor('montagne').layers).toMatchObject({ vent: expect.any(Number), buse: expect.any(Number) });
    expect(recipeFor('mer').layers).toMatchObject({ vagues: expect.any(Number), mouettes: expect.any(Number) });
    expect(recipeFor('maison').layers).toMatchObject({ oiseaux: expect.any(Number), voiture: expect.any(Number) });
    for (const d of DECORS) expect(Object.keys(recipeFor(d.id).layers).length).toBeGreaterThan(1);
  });
  it('gamme pentatonique : octave juste', () => {
    expect(scaleFreq(220, 'majeur', 5)).toBeCloseTo(440);
    expect(scaleFreq(220, 'majeur', 0)).toBeCloseTo(220);
  });
});

import { parseSpeed } from '../src/lib/settings';
describe('vitesses réglables', () => {
  it('défauts et bornes', () => {
    expect(parseSettings(null).speed).toEqual({ cruise: 1, max: 2.2, airmode: false });
    expect(parseSettings({ speed: { airmode: true } }).speed.airmode).toBe(true);
    expect(parseSpeed({ cruise: 0.01, max: 9 })).toEqual({ cruise: 0.3, max: 3, airmode: false });
  });
  it('les oiseaux dessinés ont leur longueur réelle renseignée', () => {
    for (const b of BIRDS.filter((x) => !x.walker)) expect(b.length, b.id).toBeGreaterThan(0);
  });
});
