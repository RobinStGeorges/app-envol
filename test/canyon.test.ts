import { describe, expect, it } from 'vitest';
import { CANYON, canyonColor, canyonDistance, canyonHeight, canyonMaze, canyonPlacements } from '../src/game/canyon';
import { presenceFor, WILD } from '../src/game/oiseauxSauvages';
import { CRITTERS, faunaFor } from '../src/game/faune';
import { thermalsFor } from '../src/game/thermiques';
import { DECORS } from '../src/lib/catalog';

const N = CANYON.n;
const at = (i: number) => (i - (N - 1) / 2) * CANYON.cell;

describe('grand canyon', () => {
  it('est une carte du jeu', () => {
    expect(DECORS.some((d) => d.id === 'canyon')).toBe(true);
  });
  it('labyrinthe : toutes les cases sont reliées à l’oasis', () => {
    const { open } = canyonMaze();
    const c = (N - 1) / 2;
    const seen = new Set<string>([`${c},${c}`]);
    const todo = [[c, c]];
    while (todo.length) {
      const [i, j] = todo.pop()!;
      const nb: [number, number, boolean][] = [
        [i + 1, j, (open[i][j] & 1) > 0],
        [i - 1, j, i > 0 && (open[i - 1][j] & 1) > 0],
        [i, j + 1, (open[i][j] & 2) > 0],
        [i, j - 1, j > 0 && (open[i][j - 1] & 2) > 0],
      ];
      for (const [a, b, ok] of nb) if (ok && a >= 0 && b >= 0 && a < N && b < N && !seen.has(`${a},${b}`)) (seen.add(`${a},${b}`), todo.push([a, b]));
    }
    expect(seen.size).toBe(N * N);
  });
  it('c’est bien un labyrinthe : des murs entre bien des cases voisines', () => {
    const { open } = canyonMaze();
    let walls = 0;
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) walls += (open[i][j] & 1 ? 0 : 1) + (open[i][j] & 2 ? 0 : 1);
    expect(walls).toBeGreaterThan((N - 1) * (N - 1) * 0.6);
  });
  it('couloirs assez larges pour voler, falaises hautes, plateau au-dessus', () => {
    // Au centre de chaque case : fond de gorge.
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        if (Math.hypot(at(i), at(j)) < CANYON.pond + 8) continue;
        expect(canyonHeight(at(i), at(j))).toBeLessThan(CANYON.floor + 3);
      }
    // Largeur libre : au moins 16 m de fond plat autour de l'axe (on cherche le bord dans les deux sens).
    let narrow = 0;
    let checked = 0;
    const { open } = canyonMaze();
    for (let i = 0; i < N - 1; i++)
      for (let j = 0; j < N; j++) {
        if (!(open[i][j] & 1)) continue;
        // Milieu du passage est-ouest : on mesure vers le nord et le sud.
        const x = at(i) + CANYON.cell / 2;
        let w = 0;
        for (let dz = -20; dz <= 20; dz += 0.5) if (canyonHeight(x, at(j) + dz) < CANYON.floor + 8) w += 0.5;
        checked++;
        if (w < 16) narrow++;
      }
    expect(checked).toBeGreaterThan(40);
    expect(narrow / checked).toBeLessThan(0.05);
    // Entre deux couloirs séparés par un mur : on monte haut.
    let max = 0;
    for (let x = -200; x < 200; x += 7) for (let z = -200; z < 200; z += 7) max = Math.max(max, canyonHeight(x, z));
    expect(max).toBeGreaterThan(CANYON.plateau - 5);
    expect(max).toBeLessThan(CANYON.ceiling - 15);
  });
  it('oasis au centre : grande place, mare sous l’eau, herbe autour', () => {
    expect(canyonHeight(0, 0)).toBeLessThan(-0.5);
    for (let a = 0; a < 6.28; a += 0.4) {
      expect(canyonHeight(Math.cos(a) * 35, Math.sin(a) * 35)).toBeLessThan(CANYON.floor + 1);
      expect(canyonDistance(Math.cos(a) * 40, Math.sin(a) * 40)).toBe(0);
    }
    const [r, g, b] = canyonColor(25, CANYON.floor, 0, 1);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
  });
  it('cactus dans les gorges et sur le plateau, palmiers à l’oasis, rien sur les falaises', () => {
    const props = canyonPlacements(800);
    expect(props.filter((p) => p.kind === 'saguaro').length).toBeGreaterThan(100);
    const palms = props.filter((p) => p.kind === 'palmier');
    expect(palms.length).toBeGreaterThan(8);
    expect(palms.every((p) => Math.hypot(p.x, p.z) < CANYON.grass)).toBe(true);
    expect(props.filter((p) => p.kind === 'saguaro').every((p) => Math.hypot(p.x, p.z) > CANYON.grass)).toBe(true);
  });
  it('lézards, urubus, thermiques', () => {
    expect(faunaFor('canyon').ground.some((g) => g.sp === CRITTERS.lezard)).toBe(true);
    expect(presenceFor('canyon').some((p) => p.sp === WILD.urubu)).toBe(true);
    expect(presenceFor('canyon').some((p) => p.sp === WILD.gypaete)).toBe(false);
    const th = thermalsFor('canyon', canyonHeight, CANYON.ceiling);
    expect(th.length).toBeGreaterThan(4);
    expect(th.every((t) => t.top <= CANYON.ceiling - 4)).toBe(true);
  });
});
