// Carte « La maison » : la maquette 3D de la maison (exportée en .glb depuis l'artifact
// « Maison de Robin – maquette 3D ») posée dans son quartier, avec ses boîtes de collision.
// Pour mettre à jour la carte après une modification de la maquette : voir README (scripts/export-maison).
import { assetUrl } from '../lib/assets';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { DecorSpec } from '../lib/catalog';
import { buildColliders, type RawBox } from './colliders';
import { quartierGround } from './terrain';
import type { BuildOptions, WorldInfo } from './world';

const CENTER = { x: 5, z: -7 };
const RADIUS = 60;

/** Emprise de la maison : le sol de la carte y est percé (on voit le sous-sol de la maquette). */
const inHouse = (x: number, z: number) => x > -0.3 && x < 7.5 && z > -0.3 && z < 9.7;

export async function buildMaison(scene: THREE.Scene, d: DecorSpec, base: string, opts: BuildOptions = { props: true }): Promise<WorldInfo> {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const [gltf, raw] = await Promise.all([
    loader.loadAsync(assetUrl('cartes/maison.glb')),
    fetch(assetUrl('cartes/maison-collisions.json')).then((r) => {
      if (!r.ok) throw new Error(`collisions ${r.status}`);
      return r.json() as Promise<RawBox[]>;
    }),
  ]);

  scene.background = new THREE.Color(d.sky);
  scene.fog = new THREE.Fog(d.fog, 35, RADIUS * 2.2);
  const hemi = new THREE.HemisphereLight('#ffffff', '#7a8f60', 1.6);
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
  sun.position.set(30, 60, 20);
  const amb = new THREE.AmbientLight('#ffffff', 0.5);
  scene.add(hemi, sun, amb);

  const house = gltf.scene;
  house.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      track(m.geometry);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((x) => track(x));
    }
  });
  scene.add(house);

  // Le quartier (maisons voisines, jardins, rues, arbres) vient de la maquette elle-même.
  // Autour, un grand sol au niveau du champ pour l'horizon.
  const ground: THREE.Mesh[] = [];
  const grass = track(new THREE.MeshLambertMaterial({ color: d.ground, flatShading: true }));
  const far = track(new THREE.PlaneGeometry(600, 600));
  far.rotateX(-Math.PI / 2);
  const farMesh = new THREE.Mesh(far, grass);
  farMesh.position.set(CENTER.x, -2.14, CENTER.z);
  scene.add(farMesh);
  ground.push(farMesh);
  void opts;

  return {
    groundAt: (x, z) => (inHouse(x, z) ? -2.2 : quartierGround(x, z)),
    // Départ au fond du jardin, face à la maison (vers le sud).
    spawn: { x: 4.5, z: -12, yaw: Math.PI, above: 1.8 },
    radius: RADIUS,
    centerX: CENTER.x,
    centerZ: CENTER.z,
    ceiling: 30,
    colliders: buildColliders(raw),
    placements: [],
    ground,
    water: null,
    // Pas d'herbe générée dans le quartier : la maquette a ses pelouses, rues et maisons (herbe seulement au-delà).
    noGrass: (x, z) => x > -60 && x < 60 && z > -62 && z < 66,
    dispose: () => {
      for (const x of disposables) x.dispose();
      scene.clear();
    },
  };
}
