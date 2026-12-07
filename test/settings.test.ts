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
