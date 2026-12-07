import { describe, expect, it } from 'vitest';
import { buildColliders } from '../src/game/colliders';
import { initialState, step, type FlightParams } from '../src/game/flight';
import { cameraFor } from '../src/game/engine';
import { BIRDS, birdById, DECORS } from '../src/lib/catalog';
import { heightAt, maisonGround } from '../src/game/terrain';
import raw from '../public/cartes/maison-collisions.json';

describe('collisions', () => {
  // Un mur de 4 m de long (x), 0,2 m d'épaisseur (z), 2,5 m de haut, centré en (0, 1.25, 0).
  const wall = buildColliders([[0, 1.25, 0, 2, 1.25, 0.1]]);

  it('repousse une sphère qui touche le mur, sans bouger les autres axes', () => {
    const r = wall.resolve({ x: 0.5, y: 1, z: 0.15 }, 0.1);
    expect(r.hit).toBe(true);
    expect(r.pos.z).toBeCloseTo(0.2);
    expect(r.pos.x).toBe(0.5);
  });
  it('ne fait rien loin du mur', () => {
    expect(wall.resolve({ x: 0, y: 1, z: 1 }, 0.1).hit).toBe(false);
    expect(wall.blocked({ x: 0, y: 1, z: 1 }, 0.1)).toBe(false);
  });
  it('sort par la face la plus proche si le centre est dedans', () => {
    const r = wall.resolve({ x: 0, y: 2.45, z: 0 }, 0.1);
    expect(r.pos.y).toBeCloseTo(2.6);
    expect(r.onTop).toBe(true);
  });
  it('gère les boîtes tournées (pan de toit à 45°)', () => {
    const q = Math.sin(Math.PI / 8); // 45° autour de x
    const roof = buildColliders([[0, 0, 0, 3, 0.05, 3, q, 0, 0, Math.cos(Math.PI / 8)]]);
    // Le long de la normale du pan (0, cos45, sin45), à 0,12 m : demi-épaisseur 0,05 + rayon 0,15 → repoussé à 0,2 m.
    const r = roof.resolve({ x: 0, y: 0.12 * Math.SQRT1_2, z: 0.12 * Math.SQRT1_2 }, 0.15);
    expect(r.hit).toBe(true);
    const dist = Math.hypot(r.pos.y, r.pos.z);
    expect(dist).toBeCloseTo(0.2, 2);
  });
  it('l’oiseau ne traverse pas un mur en volant dessus', () => {
    const P: FlightParams = { cruise: 5, agility: 2, worldRadius: 100, ceiling: 50, radius: 0.05, collide: wall.resolve };
    let s = { ...initialState(0), y: 1.2, z: 3, speed: 5 }; // vole vers -z, droit sur le mur
    for (let i = 0; i < 120; i++) s = step(s, { turn: 0, climb: 0, flap: false }, 1 / 60, P);
    expect(s.y).toBeLessThan(2.5); // toujours plus bas que le haut du mur
    expect(s.z).toBeGreaterThan(0.1);
  });
});

describe('échelle des oiseaux', () => {
  it('le gypaète est là, et c’est le plus grand', () => {
    const g = birdById('gypaete');
    expect(g.name).toBe('Gypaète barbu');
    expect(Math.max(...BIRDS.map((b) => b.wingspan))).toBe(g.wingspan);
  });
  it('petit oiseau : caméra plus proche, plus grand angle, plus petit rayon', () => {
    const m = cameraFor(birdById('mesange').wingspan);
    const g = cameraFor(birdById('gypaete').wingspan);
    expect(m.back).toBeLessThan(0.7);
    expect(g.back).toBeGreaterThan(5);
    expect(m.fov).toBeGreaterThan(g.fov);
    expect(m.radius).toBeLessThan(0.05);
    expect(m.near).toBeLessThan(m.back / 5);
  });
  it('une mésange tient dans une porte de 80 cm, pas un gypaète', () => {
    expect(cameraFor(birdById('mesange').wingspan).radius * 2).toBeLessThan(0.8);
    expect(birdById('gypaete').wingspan).toBeGreaterThan(0.8);
  });
});

describe('carte de la maison', () => {
  it('est proposée parmi les décors', () => {
    expect(DECORS.find((d) => d.id === 'maison')?.model).toBe('maison');
  });
  it('profil du terrain repris de la maquette', () => {
    expect(maisonGround(5, -15)).toBeCloseTo(0.8); // jardin du fond
    expect(maisonGround(-1, 1)).toBe(0); // terrasse au niveau du RDC
    expect(maisonGround(3, 12)).toBe(-2); // jardin de devant / rue
    expect(maisonGround(3, 4)).toBe(-2.2); // sous la maison : sol du sous-sol
    expect(heightAt(5, -15, { id: 'maison', hills: 0 })).toBeCloseTo(0.8);
  });
  const house = buildColliders(raw as number[][]);
  it('le fichier de collisions exporté est complet', () => {
    expect(house.count).toBeGreaterThan(1000);
  });
  it('le point de départ (fond du jardin) est dégagé', () => {
    expect(house.blocked({ x: 4.5, y: 0.8 + 1.8, z: -12 }, 0.1)).toBe(false);
  });
  it('les murs du séjour bloquent (traversée du mur ouest vert impossible)', () => {
    // Séjour : X 0 à 3,25 ; mur ouest vers x = 0, à mi-hauteur.
    let blocked = false;
    for (let x = -0.4; x <= 0.2; x += 0.02) if (house.blocked({ x, y: 1.2, z: 6 }, 0.03)) blocked = true;
    expect(blocked).toBe(true);
  });
  it('on peut voler dans le séjour', () => {
    expect(house.blocked({ x: 1.6, y: 1.8, z: 4.2 }, 0.05)).toBe(false);
  });
});
