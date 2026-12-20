// Charte graphique (tranche verticale, carte « La maison ») : fonctions pures du style.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ambianceDuCiel, AMBIANCES, harmonise, hsv, nouvelleAmbiance, vive } from '../src/style/palette';
import { skyAt } from '../src/game/ciel';
import { casesProches, CASE, graineCase } from '../src/style/herbe';
import { classify, dansMaison, interieurMaison, MATIERE } from '../src/style/jardin';
import { presetCharte } from '../src/game/maisonCharte';
import { isBloom } from '../src/game/vegetationMaison';
import { DECORS } from '../src/lib/catalog';

const proche = (a: THREE.Color, b: THREE.Color, tol = 0.04) => Math.abs(a.r - b.r) < tol && Math.abs(a.g - b.g) < tol && Math.abs(a.b - b.b) < tol;

describe('ambiance du jeu (heure et météo)', () => {
  it('midi par beau temps : l’ambiance « jour » de la charte', () => {
    const a = ambianceDuCiel(skyAt(0.5), nouvelleAmbiance());
    const j = vive(AMBIANCES.jour);
    expect(proche(a.hautCiel, j.hautCiel)).toBe(true);
    expect(a.nuit).toBeLessThan(0.02);
    expect(a.dir.y).toBeGreaterThan(0.5);
  });
  it('minuit : l’ambiance « nuit », lumière de la lune', () => {
    const a = ambianceDuCiel(skyAt(0.02), nouvelleAmbiance());
    expect(a.nuit).toBeGreaterThan(0.95);
    expect(proche(a.hautCiel, vive(AMBIANCES.nuit).hautCiel)).toBe(true);
    expect(a.dir.y).toBeGreaterThan(0.2); // jamais une lumière rasante sous l'horizon
  });
  it('soleil bas le soir : couleurs du couchant, pas de l’aube', () => {
    const soir = ambianceDuCiel(skyAt(0.73), nouvelleAmbiance());
    const c = vive(AMBIANCES.couchant).horizon, aube = vive(AMBIANCES.aube).horizon;
    const d = (x: THREE.Color, y: THREE.Color) => Math.abs(x.r - y.r) + Math.abs(x.g - y.g) + Math.abs(x.b - y.b);
    expect(d(soir.horizon, c)).toBeLessThan(d(soir.horizon, aube));
  });
  it('la lumière ne pivote pas brutalement au passage de l’horizon', () => {
    let prev = ambianceDuCiel(skyAt(0.7), nouvelleAmbiance()).dir.clone();
    for (let t = 0.7; t < 0.82; t += 0.002) {
      const d = ambianceDuCiel(skyAt(t), nouvelleAmbiance()).dir;
      expect(d.angleTo(prev)).toBeLessThan(0.3); // 0,002 jour ≈ 2,4 s de jeu
      prev = d.clone();
    }
  });
  it('temps couvert et pluie : moins de soleil direct, couleurs ternies, brume plus proche', () => {
    const clair = ambianceDuCiel(skyAt(0.5), nouvelleAmbiance());
    const pluie = ambianceDuCiel(skyAt(0.5, 'pluie', 'pluie', 1), nouvelleAmbiance());
    expect(pluie.forceSoleil).toBeLessThan(clair.forceSoleil * 0.6);
    expect(pluie.saturation).toBeLessThan(clair.saturation);
    expect(pluie.brumeFin).toBeLessThan(clair.brumeFin);
  });
});

describe('harmonisation des couleurs de la maquette', () => {
  it('jamais de noir pur, rouges vifs adoucis', () => {
    const [r, g, b] = harmonise(0, 0, 0);
    expect(Math.max(r, g, b)).toBeGreaterThan(20);
    const [, s] = hsv(...harmonise(255, 0, 0));
    expect(s).toBeLessThan(0.75);
  });
});

describe('matières peintes', () => {
  it('pelouse au sol, feuillage pour un bloc vert en hauteur, tuiles sur une pente brune haute', () => {
    expect(classify('', [110, 160, 90], 1, 0.02, 0)).toBe(MATIERE.pelouse);
    expect(classify('', [80, 130, 70], 0.1, 1.2, 0)).toBe(MATIERE.feuillage);
    expect(classify('', [140, 70, 50], 0.7, 4, 0)).toBe(MATIERE.tuiles);
    expect(classify('Tuiles brunes', [100, 100, 100], 0, 0, 0)).toBe(MATIERE.tuiles);
  });
  it('dans la maison : meubles verts peints à plat, seuls les sols sont carrelés', () => {
    expect(classify('', [92, 131, 121], 0.1, 0.6, 0, true)).toBe(MATIERE.unie); // chaise en velours vert
    expect(classify('', [92, 131, 121], 0.1, 0.6, 0)).toBe(MATIERE.feuillage); // le même bloc dehors : un massif
    expect(classify('', [229, 213, 185], 1, 0.76, 0, true)).toBe(MATIERE.unie); // dessus de table
    expect(classify('', [229, 213, 185], 1, 0.76, 0)).toBe(MATIERE.dalles); // table de jardin, dehors
    expect(classify('', [216, 212, 204], 1, 0.01, 0, true)).toBe(MATIERE.dalles); // sol clair
    expect(dansMaison(1.6, 0.8, 6.4)).toBe(true); // séjour
    expect(dansMaison(-0.33, 1, 3.6)).toBe(false); // grimpante contre le mur ouest
    expect(dansMaison(3, 1, -2)).toBe(false); // terrasse
  });
  it('intérieur de la maison : loin des murs, sous l’étage', () => {
    expect(interieurMaison(3, 1, 4)).toBe(true);
    expect(interieurMaison(3, 4, 4)).toBe(false); // étage et toit : portent leur ombre
    expect(interieurMaison(-0.1, 1, 4)).toBe(false); // mur extérieur
  });
  it('arbustes en fleurs reconnus (rose, mauve), pas les bruns', () => {
    expect(isBloom([230, 160, 200])).toBe(true);
    expect(isBloom([190, 150, 230])).toBe(true);
    expect(isBloom([160, 110, 70])).toBe(false);
  });
});

describe('herbe autour de la caméra', () => {
  it('cases du rayon, les plus proches d’abord', () => {
    const c = casesProches(10, -10, 9);
    expect(c[0]).toEqual([Math.floor(10 / CASE), Math.floor(-10 / CASE)]);
    for (const [i, j] of c) expect(Math.hypot((i + 0.5) * CASE - 10, (j + 0.5) * CASE + 10)).toBeLessThanOrEqual(9 + CASE * 0.71);
    const d = c.map(([i, j]) => Math.hypot((i + 0.5) * CASE - 10, (j + 0.5) * CASE + 10));
    for (let k = 1; k < d.length; k++) expect(d[k]).toBeGreaterThanOrEqual(d[k - 1] - 1e-9);
  });
  it('une case est toujours semée de la même façon', () => {
    expect(graineCase(3, -7)).toBe(graineCase(3, -7));
    expect(graineCase(3, -7)).not.toBe(graineCase(-7, 3));
  });
});

describe('qualités de la carte à la charte', () => {
  it('bas sans ombres, plus léger que normal, max le plus riche', () => {
    const bas = presetCharte('bas', true), normal = presetCharte('normal', true), max = presetCharte('max', false);
    expect(bas.ombres).toBe(false);
    expect(normal.ombres).toBe(true);
    expect(bas.maxHerbe).toBeLessThan(normal.maxHerbe);
    expect(normal.maxHerbe).toBeLessThan(max.maxHerbe);
    expect(bas.pr).toBeLessThanOrEqual(normal.pr);
  });
  it('la maison est la carte de la tranche verticale, les autres gardent leur style', () => {
    expect(DECORS.find((d) => d.id === 'maison')?.charte).toBe(true);
    expect(DECORS.filter((d) => d.charte).length).toBe(1);
    for (const d of DECORS) expect(d.desc?.length).toBeGreaterThan(5);
  });
});

describe('massifs fleuris et matériaux partagés', () => {
  it('une boule de la maquette posée au jardin devient une touffe fleurie', async () => {
    const { isFlowerClump, fleurDe } = await import('../src/game/vegetationMaison');
    expect(isFlowerClump([0.17, 0.45, 0.17], [1, 1, 1], 219)).toBe(true);
    expect(isFlowerClump([0.23, 0.23, 0.18], [1, 0.09, 0.97], 34)).toBe(false); // pas japonais (disque)
    expect(isFlowerClump([1.2, 1.4, 1.2], [1, 1, 1], 219)).toBe(false); // houppier d'arbre
    expect(fleurDe([150, 110, 200])).toBe('lavande');
    expect(fleurDe([220, 130, 170])).toBe('saponaire');
    expect(fleurDe([150, 40, 50])).toBe('dahlia');
    expect(fleurDe([170, 175, 165])).toBe('thym');
  });

  it('la charte copie un matériau partagé au lieu de le modifier (les autres cartes le gardent tel quel)', async () => {
    const { adoptToon } = await import('../src/style/adopte');
    const shared = new THREE.MeshLambertMaterial({ vertexColors: true });
    shared.userData.shared = true;
    const a = new THREE.Mesh(new THREE.BoxGeometry(), shared);
    const root = new THREE.Group().add(a);
    adoptToon(root);
    expect(a.material).not.toBe(shared);
    expect(shared.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
    expect((a.material as THREE.Material).userData.toon).toBeTruthy();
  });
});
