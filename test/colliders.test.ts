import { describe, expect, it } from 'vitest';
import { buildColliders } from '../src/game/colliders';
import { initialState, step, type FlightParams } from '../src/game/flight';
import { cameraFor } from '../src/game/engine';
import { BIRDS, birdById, DECORS } from '../src/lib/catalog';
import { heightAt, maisonGround, quartierGround } from '../src/game/terrain';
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
    expect(maisonGround(5, -15)).toBeCloseTo(-1.25); // jardin du fond, plus bas que la terrasse
    expect(maisonGround(3, -1)).toBe(-0.25); // terrasse, une marche sous le RDC
    expect(maisonGround(5, -3.4)).toBeGreaterThan(-0.7); // talus au pied de la terrasse
    expect(maisonGround(1.45, -3.4)).toBeLessThan(-1.2); // dégagé devant l'escalier
    expect(maisonGround(-1, 4)).toBeCloseTo(-0.69 - (1.31 * 7.15) / 11.65); // côté ouest, en pente
    expect(maisonGround(9, 4)).toBeGreaterThan(maisonGround(-1, 4)); // côté est plus haut
    expect(maisonGround(3, 12)).toBe(-2); // jardin de devant, allée du garage
    expect(quartierGround(5, 18.5)).toBe(-2); // trottoir, derrière la clôture
    expect(maisonGround(3, 4)).toBe(-2.2); // sous la maison : sol du sous-sol
    expect(quartierGround(-10, 5)).toBe(0); // jardin voisin, devant
    expect(quartierGround(-10, -20)).toBeCloseTo(-1.25); // jardin voisin, au fond
    expect(quartierGround(5, 30)).toBe(-2); // de l'autre côté de la rue
    expect(quartierGround(5, -15)).toBe(maisonGround(5, -15)); // chez Robin : relief de la maquette
    expect(heightAt(5, -15, { id: 'maison', hills: 0 })).toBeCloseTo(-1.25);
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
  it('grenier : le passage entre les deux parties est ouvert, le pignon autour bloque', () => {
    // Passage de 0,80 × 1,20 m dans le pignon du mur porteur (x ≈ 3,2 ; z 4,63–5,43 ; y 5,13–6,33).
    for (let x = 2.9; x <= 3.6; x += 0.05) expect(house.blocked({ x, y: 5.6, z: 5.03 }, 0.05)).toBe(false);
    let wall = false;
    for (let x = 2.9; x <= 3.6; x += 0.05) if (house.blocked({ x, y: 5.6, z: 3.4 }, 0.05)) wall = true;
    expect(wall).toBe(true);
  });
  it('le plancher du RDC arrête l’oiseau (il ne tombe plus au sous-sol)', () => {
    expect(house.blocked({ x: 1.6, y: -0.02, z: 4 }, 0.02)).toBe(true); // séjour
    expect(house.blocked({ x: 5.5, y: -0.02, z: 1.5 }, 0.02)).toBe(true); // bureau
    expect(house.blocked({ x: 1.6, y: 0.05, z: 4 }, 0.02)).toBe(false); // juste au-dessus : libre
    expect(house.blocked({ x: 3.7, y: -0.02, z: 4.8 }, 0.02)).toBe(false); // trémie de l'escalier de la cave
  });
  it('la cage d’escalier vers l’étage reste ouverte, les chambres ont un plafond', () => {
    expect(house.blocked({ x: 3.6, y: 2.6, z: 4.8 }, 0.02)).toBe(false);
    let ceiling = false;
    for (let y = 5.0; y <= 5.4; y += 0.02) if (house.blocked({ x: 1.5, y, z: 1.5 }, 0.01)) ceiling = true;
    expect(ceiling).toBe(true);
  });
  it('se poser au RDC : l’oiseau atterrit sur le plancher du séjour', () => {
    const p = { cruise: 4.5, agility: 2.9, worldRadius: 60, ceiling: 30, radius: 0.04, collide: house.resolve, wingspan: 0.19 };
    let s = { ...initialState(0), x: 1.6, y: 1.2, z: 4, speed: 0.5 };
    for (let i = 0; i < 300; i++) s = step(s, { turn: 0, climb: 0, flap: false, land: i < 2 }, 1 / 60, p, (x, z) => maisonGround(x, z));
    expect(s.mode).toBe('perched');
    expect(s.y).toBeGreaterThan(0);
    expect(s.y).toBeLessThan(0.1);
  });
  it('la porte du garage est ouverte', () => {
    for (let z = 8.2; z <= 8.9; z += 0.05) expect(house.blocked({ x: 1.6, y: -1.2, z }, 0.05)).toBe(false);
  });
  it('on peut voler dans le séjour', () => {
    expect(house.blocked({ x: 1.6, y: 1.8, z: 4.2 }, 0.05)).toBe(false);
  });
  it('RDC recalé sur les vidéos : grande table, limon de l’escalier, passages du séjour ouverts', () => {
    expect(house.blocked({ x: 1.6, y: 0.74, z: 6.4 }, 0.02)).toBe(true); // plateau de la table
    expect(house.blocked({ x: 1.6, y: 1.3, z: 6.4 }, 0.05)).toBe(false); // au-dessus de la table
    for (let y = 0.4; y <= 1.8; y += 0.2) {
      expect(house.blocked({ x: 3.29, y, z: 7.15 }, 0.05)).toBe(false); // passage sud (vers le hall)
      expect(house.blocked({ x: 3.29, y, z: 2.45 }, 0.05)).toBe(false); // passage nord (vers le palier)
    }
    // Côté couloir, le limon et les balustres séparent le couloir de l'escalier.
    let rail = false;
    for (let x = 3.95; x <= 4.3; x += 0.01) if (house.blocked({ x, y: 1.5, z: 4.5 }, 0.02)) rail = true;
    expect(rail).toBe(true);
  });
});
