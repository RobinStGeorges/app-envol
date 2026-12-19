// La mésange de la scène test : le modèle Blender du jeu, éclairé par l'ombrage de la charte (liseré
// marqué), qui suit un trajet en boucle dans le jardin en vol « à bonds » comme une vraie mésange :
// quelques battements, une courte glissade ailes serrées, et des battements continus en montée.
import * as THREE from 'three';
import { birdById } from '../lib/catalog';
import { loadGltfBird } from '../game/gltfBird';
import type { BirdModel } from '../game/bird';
import { toon } from './toon';

export interface Oiseau {
  model: BirdModel;
  /** Position, direction et vitesse de l'oiseau sur son trajet. */
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  update(dt: number): void;
  dispose(): void;
}

/** Trajet en boucle (repère de la maquette : jardin du fond à z < -3, sol à -0,8 m). */
export function trajet(points: [number, number, number][]): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal', 0.5);
}

export async function buildOiseau(data: ArrayBuffer, path: THREE.CatmullRomCurve3): Promise<Oiseau> {
  const spec = birdById('mesange');
  const model = await loadGltfBird(spec, '', data);
  const mats: THREE.Material[] = [];
  model.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    const nm = toon(
      new THREE.MeshLambertMaterial({
        name: src.name,
        map: src.map,
        color: src.color,
        vertexColors: src.vertexColors,
        alphaTest: src.alphaTest,
        transparent: src.transparent,
        side: src.side,
      }),
      { rim: 1.0 },
    );
    m.material = nm;
    m.castShadow = true;
    m.receiveShadow = true;
    mats.push(nm);
  });

  const length = path.getLength();
  const speed = 4.2;
  let u = 0;
  let phase = 0;
  let cycle = 0;
  let roll = 0;
  const pos = new THREE.Vector3(), dir = new THREE.Vector3(), ahead = new THREE.Vector3(), prev = new THREE.Vector3(), cross = new THREE.Vector3();
  path.getPointAt(0, pos);
  path.getTangentAt(0, dir);

  return {
    model,
    pos,
    dir,
    update(dt) {
      u = (u + (speed * dt) / length) % 1;
      prev.copy(dir);
      path.getPointAt(u, pos);
      path.getTangentAt(u, dir);
      // Roulis : l'oiseau penche dans les virages (variation de direction dans le plan horizontal).
      cross.crossVectors(prev, dir);
      const turn = cross.y / Math.max(1e-4, dt);
      roll += (Math.max(-0.75, Math.min(0.75, turn * 0.55)) - roll) * Math.min(1, dt * 4);
      // Vol à bonds : battements 0,5 s, glissade 0,3 s ; en montée, battements continus.
      cycle = (cycle + dt) % 0.8;
      const climbing = dir.y > 0.08;
      const flapping = climbing || cycle < 0.5;
      if (flapping) phase = (phase + dt * Math.PI * 2 * 13) % (Math.PI * 2);
      model.root.position.copy(pos);
      ahead.copy(pos).sub(dir);
      model.root.lookAt(ahead);
      model.root.rotateZ(-roll);
      model.animate({ mode: 'fly', flapPhase: phase, grounded: false, speed, vy: dir.y * speed }, flapping);
    },
    dispose() {
      model.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
