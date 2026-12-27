import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { hazeDensity, horizonColor, noiseTexture, palette, slopeTexture } from '../src/game/atmosphere';
import { patchLights, snapCenter } from '../src/game/ombres';
import { AZIMUTHS, ELEVATIONS, frameFor } from '../src/game/arbresLoin';
import { farHeight, fillTrees } from '../src/game/plantation';
import { keep } from '../src/game/herbeRealiste';
import { horizonGeometry } from '../src/game/solRealiste';
import { heightAt } from '../src/game/terrain';
import { lakeEdge, pathDistance } from '../src/game/parc';
import { DECORS, decorById } from '../src/lib/catalog';

const sum = (c: number[]) => c[0] + c[1] + c[2];

describe('ciel du mode réaliste', () => {
  it('jour clair et bleu, couchant chaud, nuit sombre', () => {
    const noon = palette(0.8), dusk = palette(0.03), night = palette(-0.5);
    expect(noon.zenith[2]).toBeGreaterThan(noon.zenith[0] * 3);
    expect(dusk.horizon[0]).toBeGreaterThan(dusk.horizon[2]);
    expect(sum(night.horizon)).toBeLessThan(sum(noon.horizon) / 8);
    expect(noon.sunIntensity).toBeGreaterThan(dusk.sunIntensity);
  });
  it('sans saut quand le soleil descend, et la lumière est presque nulle quand la lune prend le relais (-0,1)', () => {
    for (let y = -0.4; y < 0.9; y += 0.01) expect(Math.abs(sum(palette(y).horizon) - sum(palette(y + 0.01).horizon))).toBeLessThan(0.12);
    expect(palette(-0.1).sunIntensity).toBeLessThan(0.1);
  });
  it('couvert : soleil voilé, ciel gris ; la brume épaissit avec la météo', () => {
    const p = palette(0.6, 1);
    expect(p.sunIntensity).toBeLessThan(palette(0.6).sunIntensity * 0.3);
    expect(p.zenith[2] / p.zenith[0]).toBeLessThan(2);
    expect(hazeDensity(0.001, 1)).toBeCloseTo(0.001);
    expect(hazeDensity(0.001, 0.38)).toBeGreaterThan(0.008);
  });
  it('bruit bien réparti, pentes centrées sur le plat', () => {
    const n = noiseTexture(64);
    const d = n.image.data as Uint8Array;
    const s = slopeTexture(n).image.data as Uint8Array;
    const mean = (a: Uint8Array, k: number) => { let t = 0; for (let i = k; i < a.length; i += 4) t += a[i]; return t / (a.length / 4); };
    expect(mean(d, 0)).toBeGreaterThan(90);
    expect(mean(d, 0)).toBeLessThan(165);
    for (let k = 0; k < 4; k++) expect(Math.abs(mean(s, k) - 127.5)).toBeLessThan(4);
  });
});

describe('ombres en trois cartes', () => {
  it('le shader des lumières est remplacé puis remis', () => {
    const c = THREE.ShaderChunk as unknown as Record<string, string>;
    const before = c.lights_fragment_begin;
    const restore = patchLights();
    expect(c.lights_fragment_begin).toContain('csOmbre');
    restore();
    expect(c.lights_fragment_begin).toBe(before);
  });
  it('le centre recalé reste à moins d’un pas, et ne bouge pas pour un petit déplacement', () => {
    const dir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
    const c = new THREE.Vector3(12.34, 5, -7.89);
    const a = snapCenter(c, dir, 0.5);
    expect(a.distanceTo(c)).toBeLessThan(0.5);
    const b = snapCenter(a.clone().addScaledVector(new THREE.Vector3(-dir.z, 0, dir.x).normalize(), 0.1), dir, 0.5);
    expect(b.distanceTo(a)).toBeLessThan(1e-6);
  });
});

describe('arbres et relief lointains', () => {
  it('choisit la vue photographiée la plus proche', () => {
    expect(frameFor(1, 0, 0)).toEqual([0, 0]);
    expect(frameFor(0, 0, 1)).toEqual([AZIMUTHS / 4, 0]);
    expect(frameFor(0, 0, -1)).toEqual([(AZIMUTHS * 3) / 4, 0]);
    expect(frameFor(0.01, 1, 0)[1]).toBe(ELEVATIONS.length - 1);
  });
  it('forêt dense et reproductible ; parc : rien sur les allées ni dans le lac ; pas de bois dans le canyon', () => {
    const f = fillTrees(decorById('foret'));
    expect(f.length).toBeGreaterThan(3000);
    expect(f.length).toBeLessThan(30000);
    expect(fillTrees(decorById('foret'))[100]).toEqual(f[100]);
    for (const t of fillTrees(decorById('parc'), 330, 330)) {
      expect(pathDistance(t.x, t.z)).toBeGreaterThan(2.2);
      expect(lakeEdge(t.x, t.z)).toBeGreaterThan(0);
    }
    expect(fillTrees(decorById('canyon'))).toEqual([]);
  });
  it('le relief lointain prolonge la carte sans marche', () => {
    for (const d of DECORS.filter((x) => x.id !== 'maison')) {
      const half = d.id === 'canyon' ? 360 : 416;
      expect(farHeight(100, 50, d, half)).toBe(heightAt(100, 50, d));
      for (let z = -half; z <= half; z += 37) {
        expect(farHeight(half, z, d, half)).toBeCloseTo(heightAt(half, z, d), 6);
        expect(Math.abs(farHeight(half + 0.1, z, d, half) - heightAt(half, z, d))).toBeLessThan(0.6);
      }
      const g = horizonGeometry(d, half);
      const n = g.attributes.normal;
      let up = 0;
      for (let i = 0; i < n.count; i++) if (n.getY(i) > 0) up++;
      expect(up / n.count).toBeGreaterThan(0.98);
    }
  });
  it('herbe : de moins en moins de touffes avec la distance', () => {
    expect(keep(0)).toBe(1);
    expect(keep(15)).toBeLessThan(1);
    expect(keep(40)).toBeCloseTo(0.16);
  });
});

describe('réaliste allégé (téléphone)', () => {
  it('la brume prend la couleur du couchant du côté du soleil', () => {
    const dusk = palette(0.03);
    const sun = { x: 1, y: 0.03, z: 0 };
    const west = horizonColor(dusk, sun, 1, 0), east = horizonColor(dusk, sun, -1, 0);
    expect(west[0]).toBeGreaterThan(east[0]);
    expect([...west, ...east].every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  });
  it('moins d’arbres au loin que sur PC', () => {
    const d = decorById('foret');
    expect(fillTrees(d, 430, 1000, 1.3).length).toBeLessThan(fillTrees(d).length * 0.7);
  });
  it('choisit entre 2 ou 3 cartes d’ombre', () => {
    const restore = patchLights();
    const code = THREE.ShaderChunk.lights_fragment_begin;
    restore();
    expect(code).toContain('NUM_DIR_LIGHT_SHADOWS == 3');
    expect(code).toContain('NUM_DIR_LIGHT_SHADOWS == 2');
  });
});
