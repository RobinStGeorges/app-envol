// Construction Three.js d'un décor : ciel, lumière, relief, eau, arbres/rochers, étoiles.
import * as THREE from 'three';
import type { DecorSpec } from '../lib/catalog';
import type { Colliders } from './colliders';
import { CEILING, heightAt, mulberry32, seedOf, WORLD_RADIUS } from './terrain';

/** Ce que le moteur doit savoir d'une carte, une fois construite. */
export interface WorldInfo {
  groundAt: (x: number, z: number) => number;
  spawn: { x: number; z: number; yaw: number; /** hauteur au-dessus du sol */ above: number };
  radius: number;
  centerX: number;
  centerZ: number;
  ceiling: number;
  colliders: Colliders | null;
  dispose: () => void;
}

export function buildWorld(scene: THREE.Scene, d: DecorSpec): WorldInfo {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  scene.background = new THREE.Color(d.sky);
  scene.fog = new THREE.Fog(d.fog, 60, WORLD_RADIUS * 1.1);

  const hemi = new THREE.HemisphereLight(d.night ? '#5a6aa8' : '#ffffff', d.ground, d.night ? 0.5 : 1.1);
  const sun = new THREE.DirectionalLight(d.night ? '#9fb3ff' : '#fff4e0', d.night ? 0.6 : 1.6);
  sun.position.set(80, 140, 40);
  scene.add(hemi, sun);

  // Relief : un disque de terrain, en facettes (flatShading) pour le style low-poly.
  const size = WORLD_RADIUS * 2.6;
  const geo = track(new THREE.PlaneGeometry(size, size, 96, 96));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i), d));
  geo.computeVertexNormals();
  const groundMat = track(new THREE.MeshLambertMaterial({ color: d.ground, flatShading: true }));
  scene.add(new THREE.Mesh(geo, groundMat));

  if (d.water) {
    const wGeo = track(new THREE.PlaneGeometry(size, size));
    wGeo.rotateX(-Math.PI / 2);
    const wMat = track(new THREE.MeshLambertMaterial({ color: d.water, transparent: true, opacity: 0.85 }));
    const water = new THREE.Mesh(wGeo, wMat);
    water.position.y = 0;
    scene.add(water);
  }

  // Éléments posés au sol, placés de façon reproductible.
  const rnd = mulberry32(seedOf(d.id));
  const trunkMat = track(new THREE.MeshLambertMaterial({ color: '#6b4a2e', flatShading: true }));
  const leafMats = d.props.map((c) => track(new THREE.MeshLambertMaterial({ color: c, flatShading: true })));
  const cone = track(new THREE.ConeGeometry(1, 1, 6));
  const ball = track(new THREE.IcosahedronGeometry(1, 0));
  const trunk = track(new THREE.CylinderGeometry(0.25, 0.35, 1, 5));
  const rock = track(new THREE.DodecahedronGeometry(1, 0));

  for (let i = 0; i < d.density; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 18 + Math.sqrt(rnd()) * WORLD_RADIUS * 1.05;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = heightAt(x, z, d);
    if (d.water && y < 0.3) continue; // rien sous l'eau
    const mat = leafMats[Math.floor(rnd() * leafMats.length)];
    const s = 0.7 + rnd() * 1.1;
    const kind = rnd();
    if (d.id === 'montagne' && kind < 0.55) {
      const m = new THREE.Mesh(rock, mat);
      m.position.set(x, y + s, z);
      m.scale.setScalar(s * 2.2);
      m.rotation.set(rnd() * 3, rnd() * 3, 0);
      scene.add(m);
    } else if (kind < 0.6) {
      // Sapin : tronc + deux cônes.
      const t = new THREE.Mesh(trunk, trunkMat);
      t.scale.set(s, s * 2, s);
      t.position.set(x, y + s, z);
      const c1 = new THREE.Mesh(cone, mat);
      c1.scale.set(s * 2.4, s * 4, s * 2.4);
      c1.position.set(x, y + s * 3.6, z);
      const c2 = new THREE.Mesh(cone, mat);
      c2.scale.set(s * 1.8, s * 3, s * 1.8);
      c2.position.set(x, y + s * 5.4, z);
      scene.add(t, c1, c2);
    } else {
      // Feuillu : tronc + boule à facettes.
      const t = new THREE.Mesh(trunk, trunkMat);
      t.scale.set(s, s * 2.6, s);
      t.position.set(x, y + s * 1.3, z);
      const b = new THREE.Mesh(ball, mat);
      b.scale.setScalar(s * 2.3);
      b.position.set(x, y + s * 3.8, z);
      scene.add(t, b);
    }
  }

  if (d.night) {
    const starGeo = track(new THREE.BufferGeometry());
    const pts: number[] = [];
    for (let i = 0; i < 600; i++) {
      const th = rnd() * Math.PI * 2;
      const ph = rnd() * Math.PI * 0.45;
      const R = 600;
      pts.push(Math.cos(th) * Math.sin(ph) * R, Math.cos(ph) * R * 0.6 + 80, Math.sin(th) * Math.sin(ph) * R);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const starMat = track(new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false }));
    scene.add(new THREE.Points(starGeo, starMat));
  }

  return {
    groundAt: (x, z) => Math.max(heightAt(x, z, d), d.water ? 0 : -Infinity),
    spawn: { x: 0, z: 0, yaw: 0, above: 0 },
    radius: WORLD_RADIUS,
    centerX: 0,
    centerZ: 0,
    ceiling: CEILING,
    colliders: null,
    dispose: () => {
      for (const x of disposables) x.dispose();
      scene.clear();
    },
  };
}
