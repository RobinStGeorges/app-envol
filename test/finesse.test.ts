import { describe, expect, it } from 'vitest';
import { createFinesse, STEPS } from '../src/game/finesse';

/** Donne `n` mesures à `fps` (constante, ou selon le facteur courant). */
const run = (f: ReturnType<typeof createFinesse>, n: number, fps: number | ((k: number) => number)) => {
  for (let i = 0; i < n; i++) f.measure(typeof fps === 'number' ? fps : fps(f.factor));
};

describe('finesse automatique (téléphone)', () => {
  it('ne touche à rien quand le jeu est fluide', () => {
    const f = createFinesse();
    run(f, 60, 60);
    expect(f.factor).toBe(1);
  });
  it('un seul creux ne suffit pas à alléger', () => {
    const f = createFinesse();
    f.measure(35);
    run(f, 5, 60);
    expect(f.factor).toBe(1);
  });
  it('allège jusqu’à redevenir fluide, puis se stabilise sans yoyo', () => {
    const f = createFinesse();
    const phone = (k: number) => Math.min(60, 42 / (k * k)); // limité par le nombre de pixels
    const seen: number[] = [];
    for (let i = 0; i < 200; i++) {
      const r = f.measure(phone(f.factor));
      if (r !== null) seen.push(r);
    }
    expect(phone(f.factor)).toBeGreaterThanOrEqual(50);
    expect(seen.length).toBeLessThanOrEqual(4);
  });
  it('30 images/s imposées (économie d’énergie) : garde l’image nette', () => {
    const f = createFinesse();
    run(f, 40, 30);
    expect(f.factor).toBe(1);
  });
  it('ne descend jamais sous le dernier cran', () => {
    const f = createFinesse();
    run(f, 100, (k) => 10 / (k * k));
    expect(STEPS).toContain(f.factor);
  });
});
