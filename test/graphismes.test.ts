import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { parseGraphics, parseSettings, qualityFor } from '../src/lib/settings';
import { findVegetation, hsv, isTree, leafColor, buildVegetation, type V3, type VegetationInput } from '../src/game/vegetationMaison';
import { reviveGreen } from '../src/game/maison';
import { blob, loft, solid } from '../src/game/formes';
import { makeCritter } from '../src/game/animaux';
import { CRITTERS } from '../src/game/faune';
import { mergeStatic } from '../src/game/fusion';
import { mulberry32 } from '../src/game/terrain';

describe('qualité des graphismes (3 niveaux)', () => {
  it('auto : max sur PC, normal sur téléphone ; max jamais sur téléphone', () => {
    expect(qualityFor({ graphics: 'auto' }, false)).toBe('max');
    expect(qualityFor({ graphics: 'auto' }, true)).toBe('normal');
    expect(qualityFor({ graphics: 'max' }, true)).toBe('normal');
    expect(qualityFor({ graphics: 'bas' }, false)).toBe('bas');
    expect(qualityFor({ graphics: 'normal' }, false)).toBe('normal');
  });
  it('anciens réglages convertis', () => {
    expect(parseGraphics('standard')).toBe('normal');
    expect(parseGraphics('realiste')).toBe('max');
    expect(parseGraphics('n’importe quoi')).toBe('auto');
    expect(parseSettings({ graphics: 'bas' }).graphics).toBe('bas');
  });
});

/** Maillage de test : liste de pièces (géométries Three.js déjà placées) avec leur couleur. */
function scene(parts: { geo: THREE.BufferGeometry; color: V3 }[]): VegetationInput {
  const pos: number[] = [];
  const idx: number[] = [];
  const triColor: V3[] = [];
  for (const { geo, color } of parts) {
    const g = geo.index ? geo : geo;
    const o = pos.length / 3;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i));
    const ix = g.index;
    const n = ix ? ix.count : p.count;
    for (let i = 0; i < n; i++) idx.push(o + (ix ? ix.getX(i) : i));
    for (let t = 0; t < n / 3; t++) triColor.push(color);
  }
  return {
    vertices: pos.length / 3,
    triangles: idx.length / 3,
    vertex: (i, out) => ((out[0] = pos[i * 3]), (out[1] = pos[i * 3 + 1]), (out[2] = pos[i * 3 + 2]), out),
    triangle: (t, out) => ((out[0] = idx[t * 3]), (out[1] = idx[t * 3 + 1]), (out[2] = idx[t * 3 + 2]), out),
    color: (t, out) => ((out[0] = triColor[t][0]), (out[1] = triColor[t][1]), (out[2] = triColor[t][2]), out),
    inside: (x, z) => x > 50 && z > 50,
  };
}

describe('végétation de la maison', () => {
  const crown = () => new THREE.SphereGeometry(1.5, 16, 12).translate(3, 3.2, -10);
  const trunk = () => new THREE.CylinderGeometry(0.15, 0.18, 2.2, 7).translate(3, 1.1, -10);
  const hedge = () => new THREE.BoxGeometry(0.4, 1.4, 12).translate(-8, 0.7, -5);
  const lawn = () => new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2);
  const house = () => new THREE.SphereGeometry(0.4, 16, 12).translate(55, 1, 55);
  const green: V3 = [0x8f, 0xba, 0x77];
  const bark: V3 = [0x99, 0x9c, 0x7b];
  const grey: V3 = [0xcc, 0xcc, 0xcc];

  it('repère houppier, tronc et haie ; laisse la pelouse, les murs et l’intérieur', () => {
    const parts = [
      { geo: crown(), color: green },
      { geo: trunk(), color: bark },
      { geo: hedge(), color: [0x95, 0xa9, 0x7e] as V3 },
      { geo: lawn(), color: [0xd7, 0xe3, 0xcf] as V3 },
      { geo: new THREE.BoxGeometry(6, 3, 0.2).translate(10, 1.5, 0), color: grey },
      { geo: house(), color: green },
    ];
    const input = scene(parts);
    const { plants, drop } = findVegetation(input);
    const kinds = plants.map((p) => p.kind).sort();
    expect(kinds).toEqual(['haie', 'houppier']);
    const tree = plants.find((p) => p.kind === 'houppier')!;
    expect(tree.c[0]).toBeCloseTo(3, 1);
    expect(tree.r[1]).toBeCloseTo(1.5, 1);
    expect(tree.trunk).toBeDefined();
    expect(tree.trunk!.y0).toBeCloseTo(0, 1);
    expect(isTree(tree)).toBe(true);
    // Triangles retirés : houppier (16×12×2 − 2×16 = 352), tronc (7×2 + 2×7 = 28), haie (12).
    const removed = drop.reduce((a, b) => a + b, 0);
    expect(removed).toBe(352 + 28 + 12);
  });

  it('cône vert (thuya) : houppiers empilés ; boule brun orangé : érable en couleur', () => {
    const cone = new THREE.ConeGeometry(1.1, 2.2, 16).translate(4, 3, 17);
    const maple = new THREE.SphereGeometry(1.5, 16, 12).translate(-3, 3.2, -10);
    const { plants } = findVegetation(scene([{ geo: cone, color: green }, { geo: maple, color: [0x9a, 0x5a, 0x3a] }]));
    expect(plants).toHaveLength(4);
    expect(plants.filter((p) => p.bloom)).toHaveLength(1);
    expect(Math.max(...plants.filter((p) => !p.bloom).map((p) => p.c[1] + p.r[1]))).toBeCloseTo(4.17, 1);
  });

  it('dessin : feuillage et troncs en 2 dessins, au vent', () => {
    const { plants } = findVegetation(scene([{ geo: crown(), color: green }, { geo: trunk(), color: bark }, { geo: hedge(), color: green }]));
    const g = buildVegetation(plants, { quality: 'normal', track: (x) => x });
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => ((o as THREE.Mesh).isMesh ? meshes.push(o as THREE.Mesh) : 0));
    expect(meshes.map((m) => m.name).sort()).toEqual(['feuillage', 'troncs']);
    const leaves = meshes.find((m) => m.name === 'feuillage')!;
    expect(leaves.geometry.attributes.aSway).toBeDefined();
    expect(leaves.geometry.attributes.color).toBeDefined();
    // Le feuillage reste dans le volume d'origine (à peu près).
    leaves.geometry.computeBoundingBox();
    expect(leaves.geometry.boundingBox!.max.y).toBeLessThan(3.2 + 1.5 * 1.4);
    // Qualité basse : moins de triangles.
    const low = buildVegetation(plants, { quality: 'bas', track: (x) => x });
    const count = (grp: THREE.Group) => {
      let n = 0;
      grp.traverse((o) => ((o as THREE.Mesh).isMesh ? (n += (o as THREE.Mesh).geometry.index!.count / 3) : 0));
      return n;
    };
    expect(count(low)).toBeLessThan(count(g) * 0.6);
  });

  it('mode réaliste : les arbres à tronc sont laissés aux vrais arbres', () => {
    const { plants } = findVegetation(scene([{ geo: crown(), color: green }, { geo: trunk(), color: bark }]));
    const g = buildVegetation(plants, { quality: 'max', track: (x) => x, skipTrees: true });
    expect(g.children.length).toBe(0);
  });

  it('couleur de feuillage : verte et plus saturée que la maquette', () => {
    const c = leafColor([0xa4, 0xba, 0x87], mulberry32(1));
    const [h, s] = hsv([c.clone().convertLinearToSRGB().r * 255, c.clone().convertLinearToSRGB().g * 255, c.clone().convertLinearToSRGB().b * 255]);
    expect(h).toBeGreaterThan(65);
    expect(h).toBeLessThan(130);
    expect(s).toBeGreaterThan(0.3);
  });

  it('pelouses ravivées, rien d’autre ne change', () => {
    const [r, g, b] = reviveGreen(0xd7, 0xe3, 0xcf);
    expect(hsv([r, g, b])[1]).toBeGreaterThan(0.3);
    expect(g).toBeLessThan(0xe3);
    expect(reviveGreen(0xcb, 0xb3, 0x8c)).toEqual([0xcb, 0xb3, 0x8c]); // crépi beige
    expect(reviveGreen(0xf1, 0xf1, 0xf1)).toEqual([0xf1, 0xf1, 0xf1]); // blanc
    expect(reviveGreen(0x22, 0x40, 0x7e)).toEqual([0x22, 0x40, 0x7e]); // bleu
  });
});

describe('formes lisses', () => {
  it('loft : normales tournées vers l’extérieur, couleurs par sommet', () => {
    const g = loft(
      [
        { t: 0, w: 1, h: 1 },
        { t: 1, w: 1, h: 1 },
        { t: 2, w: 1, h: 1 },
      ],
      solid('#ff0000'),
      { radial: 16 },
    );
    const p = g.attributes.position, n = g.attributes.normal;
    let ok = 0, total = 0;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getZ(i) - 1) > 1e-6) continue; // section du milieu
      total++;
      if (p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) > 0) ok++;
    }
    expect(total).toBe(16);
    expect(ok).toBe(16);
    expect(g.attributes.color.getX(0)).toBeGreaterThan(0.9);
    const gy = loft([{ t: 0, w: 1, h: 1 }, { t: 1, w: 1, h: 1 }, { t: 2, w: 1, h: 1 }], solid('#fff'), { radial: 12, axis: 'y' });
    const py = gy.attributes.position, ny = gy.attributes.normal;
    for (let i = 0; i < py.count; i++) if (Math.abs(py.getY(i) - 1) < 1e-6) expect(py.getX(i) * ny.getX(i) + py.getZ(i) * ny.getZ(i)).toBeGreaterThan(0);
  });
  it('la fusion garde les couleurs de sommets', () => {
    const root = new THREE.Group();
    const m = new THREE.MeshLambertMaterial({ vertexColors: true });
    root.add(new THREE.Mesh(blob(1, 1, 1, solid('#ff0000'), 1), m), new THREE.Mesh(blob(1, 1, 1, solid('#0000ff'), 1).translate(3, 0, 0), m));
    mergeStatic(root, (x) => x);
    expect(root.children.length).toBe(1);
    const c = (root.children[0] as THREE.Mesh).geometry.attributes.color;
    let red = 0, blue = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.getX(i) > 0.9 && c.getZ(i) < 0.1) red++;
      if (c.getZ(i) > 0.9 && c.getX(i) < 0.1) blue++;
    }
    expect(red).toBeGreaterThan(0);
    expect(blue).toBeGreaterThan(0);
  });
});

describe('animaux du décor', () => {
  it('chaque espèce : 4 pattes, une tête, à la bonne taille', () => {
    for (const sp of Object.values(CRITTERS)) {
      const rig = makeCritter(sp, (x) => x, new Map());
      expect(rig.legs.length).toBe(4);
      rig.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(rig.root);
      expect(box.min.y, sp.id).toBeGreaterThan(-0.05 * sp.height - 0.01);
      expect(box.min.y, sp.id).toBeLessThan(0.2 * sp.height);
      // Hauteur totale : du sol au garrot, plus la tête, les oreilles ou les bois.
      expect(box.max.y, sp.id).toBeGreaterThan(sp.height * (sp.reptile ? 0.4 : 0.8)); // le lézard est plaqué au sol
      expect(box.max.y, sp.id).toBeLessThan(sp.height * (sp.antlers ? 2.3 : sp.ears === 'long' ? 2.2 : sp.id === 'ecureuil' ? 2.5 : 1.9)); // queue de l'écureuil dressée
    }
  });
  it('grands animaux : genoux articulés ; petits : patte d’un seul tenant', () => {
    expect(makeCritter(CRITTERS.chevreuil, (x) => x, new Map()).legs.every((l) => l.knee)).toBe(true);
    expect(makeCritter(CRITTERS.herisson, (x) => x, new Map()).legs.some((l) => l.knee)).toBe(false);
  });
});

import { classify, weights } from '../src/game/matieres';
import { LawnGrid, isLawn } from '../src/game/maison';
import { isBush } from '../src/game/vegetationMaison';

describe('matières réalistes (qualité Max)', () => {
  const srgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
  it('choix selon la couleur de la maquette et l’orientation', () => {
    expect(classify(srgb('#cbb38c'), 0)).toBe('crepi'); // façade beige
    expect(classify(srgb('#a49f9f'), 0.8)).toBe('tuiles'); // pan de toit gris
    expect(classify(srgb('#8a5634'), 0.05)).toBe('bois'); // clôture brune
    expect(classify(srgb('#87b06d'), 1)).toBe('herbe'); // pelouse
    expect(classify(srgb('#5a5a5e'), 1)).toBe('bitume'); // rue
    expect(classify(srgb('#d8d4cc'), 1)).toBe('dalles'); // terrasse claire
    expect(classify(srgb('#87b06d'), 0)).not.toBe('herbe'); // haie verticale : pas du gazon
  });
  it('les poids font 1', () => {
    for (const [c, ny] of [[srgb('#cbb38c'), 0.3], [srgb('#87b06d'), 0.7], [srgb('#222222'), 0.9]] as const) {
      const w = weights(c as [number, number, number], ny);
      expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    }
  });
});

describe('pelouses de la maison (herbe du mode Max)', () => {
  it('grille : hauteur de la pelouse, rien ailleurs, rien sous un objet', () => {
    const g = new LawnGrid();
    g.add([0, 0.8, 0], [10, 0.8, 0], [0, 0.8, 10]);
    expect(g.at(2, 2)).toBeCloseTo(0.8, 5);
    expect(g.at(9, 9)).toBeNull(); // hors du triangle
    expect(g.at(500, 0)).toBeNull();
    expect(g.at(1, 1, (q) => q.x < 2)).toBeNull(); // objet posé
    expect(g.at(4, 1, (q) => q.x < 2)).toBeCloseTo(0.8, 5);
  });
  it('vert pâle à plat = pelouse ; mur vert ou gris = non', () => {
    expect(isLawn([0xd7, 0xe3, 0xcf], 1)).toBe(true);
    expect(isLawn([0xd7, 0xe3, 0xcf], 0.2)).toBe(false);
    expect(isLawn([0xcc, 0xcc, 0xcc], 1)).toBe(false);
  });
  it('gros arbuste sans tronc → buisson ; boule taillée → reste dessinée', () => {
    expect(isBush({ kind: 'houppier', c: [0, 1, 0], r: [1, 1, 1], color: [0, 0, 0] })).toBe(true);
    expect(isBush({ kind: 'houppier', c: [0, 1, 0], r: [0.4, 0.4, 0.4], color: [0, 0, 0] })).toBe(false);
    expect(isBush({ kind: 'houppier', c: [0, 3, 0], r: [1, 1, 1], color: [0, 0, 0], trunk: { x: 0, z: 0, y0: 0, r: 0.1 } })).toBe(false);
  });
});

import { aoScale, shareDepth } from '../src/game/occlusion';

describe('occlusion ambiante (Max)', () => {
  it('pleine résolution en 1080p, moitié sur les très grands écrans', () => {
    expect(aoScale(1920, 1080)).toBe(1);
    expect(aoScale(2560, 1440)).toBe(0.5);
    expect(aoScale(3840, 2160)).toBe(0.5);
  });

  it('suit la profondeur du tampon lu à chaque image', () => {
    const mk = () => ({ uniforms: { tDepth: { value: null as unknown } } });
    const seen: unknown[] = [];
    const fake = {
      gtaoMaterial: mk(),
      pdMaterial: mk(),
      depthRenderMaterial: mk(),
      depthTexture: null as unknown,
      render(this: { gtaoMaterial: { uniforms: { tDepth: { value: unknown } } } }) {
        seen.push(this.gtaoMaterial.uniforms.tDepth.value);
      },
    };
    shareDepth(fake as never);
    const a = { depthTexture: { id: 'a' } };
    const b = { depthTexture: { id: 'b' } };
    const r = fake.render as unknown as (...x: unknown[]) => void;
    r(null, b, a, 0, false);
    r(null, a, b, 0, false);
    expect(seen).toEqual([a.depthTexture, b.depthTexture]);
    expect(fake.pdMaterial.uniforms.tDepth.value).toBe(b.depthTexture);
    expect(fake.depthTexture).toBe(b.depthTexture);
  });
});
