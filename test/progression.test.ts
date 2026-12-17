import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BIRDS } from '../src/lib/catalog';
import { MISSION_INFO, STARTERS, canPlay, unlockMission, unlockedBirds } from '../src/lib/missionList';
import { MISSIONS } from '../src/game/missions';
import { pixelRatioFor } from '../src/game/engine';
import { parseSettings } from '../src/lib/settings';
import { reefEntrance } from '../src/game/fondsMarins';
import { RockField } from '../src/game/recifs';
import { mergeStatic, rigRefs } from '../src/game/fusion';

describe('progression', () => {
  it('on commence avec la mésange, le chat, Robin et Justine', () => {
    expect([...unlockedBirds({})].sort()).toEqual(['chat', 'justine', 'mesange', 'robin']);
    expect(STARTERS).toEqual(['mesange', 'chat', 'robin', 'justine']);
  });

  it('chaque autre animal se débloque par une mission (une seule)', () => {
    for (const b of BIRDS) {
      if (STARTERS.includes(b.id)) expect(unlockMission(b.id)).toBeUndefined();
      else expect(unlockMission(b.id), b.id).toBeTruthy();
    }
    const targets = MISSION_INFO.filter((m) => m.unlocks).map((m) => m.unlocks);
    expect(new Set(targets).size).toBe(targets.length);
    expect(unlockMission('araignee')?.id).toBe('maison-grenier');
  });

  it('tous les animaux sont atteignables en partant de zéro', () => {
    const have = new Set(STARTERS);
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of MISSION_INFO) {
        if (!m.unlocks || have.has(m.unlocks)) continue;
        if ([...have].some((id) => canPlay(m, BIRDS.find((b) => b.id === id)!))) {
          have.add(m.unlocks);
          grew = true;
        }
      }
    }
    expect(have.size).toBe(BIRDS.length);
  });

  it('les missions réussies débloquent', () => {
    const u = unlockedBirds({ 'maison-grenier': { done: true }, 'mer-peche': { done: false } });
    expect(u.has('araignee')).toBe(true);
    expect(u.has('cincle')).toBe(false);
  });

  it('fiches et code des missions vont ensemble', () => {
    expect(MISSIONS.length).toBe(MISSION_INFO.length);
    for (const m of MISSIONS) expect(typeof m.create).toBe('function');
  });
});

describe('résolution', () => {
  it('haute = écran (plafonné à 2), moyenne 75 %, basse 50 %', () => {
    expect(pixelRatioFor('haute', 3)).toBe(2);
    expect(pixelRatioFor('moyenne', 3)).toBe(1.5);
    expect(pixelRatioFor('basse', 3)).toBe(1);
    expect(pixelRatioFor('basse', 1)).toBe(0.5);
    expect(pixelRatioFor('haute', 1)).toBe(1);
  });
  it('réglage lu avec une valeur par défaut', () => {
    expect(parseSettings({}).resolution).toBe('haute');
    expect(parseSettings({ resolution: 'basse' }).resolution).toBe('basse');
    expect(parseSettings({ resolution: 'ultra' }).resolution).toBe('haute');
  });
});

describe('entrée du récif', () => {
  it('en eau libre, hors des blocs, tournée vers le récif', () => {
    const w = { level: 0, seabed: (x: number) => Math.max(-10, x * 0.1), wet: (x: number) => x < 0, radius: 300 };
    const field = new RockField([{ x: -100, y: -9, z: 0, r: 8, tint: 0, top: true }]);
    const e = reefEntrance(w, { x: -100, z: 0 }, { x: 0, z: 0 }, field)!;
    expect(e).toBeTruthy();
    expect(w.wet(e.x)).toBe(true);
    expect(field.hit(e.x, e.y, e.z, 0.5)).toBe(false);
    expect(e.y).toBeLessThan(0);
    expect(e.y).toBeGreaterThan(w.seabed(e.x));
    // Du côté du départ (x plus grand que le centre du récif), et le regard vers lui.
    expect(e.x).toBeGreaterThan(-100);
    const fx = -Math.sin(e.yaw);
    expect(Math.sign(fx)).toBe(Math.sign(-100 - e.x));
  });
});

describe('fusion des pièces fixes', () => {
  it('fusionne les maillages d’un groupe, garde les pièces animées', () => {
    const mat = (c: string) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const box = new THREE.BoxGeometry(1, 1, 1);
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    for (const c of ['#ff0000', '#00ff00', '#0000ff']) body.add(new THREE.Mesh(box, mat(c)));
    const mirrored = new THREE.Mesh(box, mat('#ffffff'));
    mirrored.scale.set(-1, 1, 1);
    body.add(mirrored);
    const tail = new THREE.Mesh(box, mat('#333333'));
    body.add(tail);
    const leg = new THREE.Group();
    body.add(leg);
    leg.add(new THREE.Mesh(box, mat('#999999')));
    mergeStatic(root, (x) => x, rigRefs({ root, body, leg, tail }));
    const meshes = body.children.filter((c) => (c as THREE.Mesh).isMesh);
    expect(meshes.length).toBe(2); // la fusion + la queue
    expect(body.children.includes(tail)).toBe(true);
    expect(leg.children.length).toBe(1);
    const merged = meshes.find((m) => m !== tail) as THREE.Mesh;
    expect(merged.geometry.attributes.color).toBeTruthy();
    expect(merged.geometry.attributes.position.count).toBe(4 * 36);
  });
});
