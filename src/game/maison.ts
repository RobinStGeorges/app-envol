// Carte « La maison » : la maquette 3D de la maison (exportée en .glb depuis l'artifact
// « Maison de Robin – maquette 3D ») posée dans son quartier, avec ses boîtes de collision.
// Pour mettre à jour la carte après une modification de la maquette : voir README (scripts/export-maison).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { DecorSpec } from '../lib/catalog';
import { buildColliders, type RawBox } from './colliders';
import { maisonGround, mulberry32, seedOf } from './terrain';
import { buildLowPolyProps, type BuildOptions, type Placement, type WorldInfo } from './world';

const CENTER = { x: 5, z: -7 };
const RADIUS = 60;

/** Emprise de la maison : le sol de la carte y est percé (on voit le sous-sol de la maquette). */
const inHouse = (x: number, z: number) => x > -0.3 && x < 7.5 && z > -0.3 && z < 9.7;
/** Terrain de la maquette (jardin clôturé) : les arbres du quartier restent dehors. */
const inPlot = (x: number, z: number) => x > -3 && x < 13 && z > -31 && z < 23;

export async function buildMaison(scene: THREE.Scene, d: DecorSpec, base: string, opts: BuildOptions = { props: true }): Promise<WorldInfo> {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const [gltf, raw] = await Promise.all([
    loader.loadAsync(`${base}cartes/maison.glb`),
    fetch(`${base}cartes/maison-collisions.json`).then((r) => {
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

  // Quartier autour du terrain : sol au même profil que le jardin, percé sous la maison.
  const ground: THREE.Mesh[] = [];
  const grass = track(new THREE.MeshLambertMaterial({ color: d.ground, flatShading: true }));
  const strip = (x0: number, x1: number, z0: number, z1: number) => {
    const sx = Math.max(1, Math.round((x1 - x0) / 2));
    const sz = Math.max(1, Math.round((z1 - z0) / 2));
    const g = track(new THREE.PlaneGeometry(x1 - x0, z1 - z0, sx, sz));
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, maisonGround(pos.getX(i), pos.getZ(i) ) - 0.03);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, grass);
    scene.add(m);
    ground.push(m);
  };
  const X0 = CENTER.x - RADIUS * 1.6, X1 = CENTER.x + RADIUS * 1.6;
  const Z0 = CENTER.z - RADIUS * 1.6, Z1 = CENTER.z + RADIUS * 1.6;
  strip(X0, X1, Z0, -0.3); // nord (jardin)
  strip(X0, X1, 9.7, Z1); // sud (rue)
  strip(X0, -0.3, -0.3, 9.7); // ouest
  strip(7.5, X1, -0.3, 9.7); // est

  // Rue devant la maison.
  const roadGeo = track(new THREE.PlaneGeometry(X1 - X0, 7));
  roadGeo.rotateX(-Math.PI / 2);
  const road = new THREE.Mesh(roadGeo, track(new THREE.MeshLambertMaterial({ color: '#7b7d80' })));
  road.position.set(CENTER.x, -2 + 0.01, 18);
  scene.add(road);

  // Arbres des voisins, hors du terrain.
  const rnd = mulberry32(seedOf('maison'));
  const placements: Placement[] = [];
  for (let tries = 0; placements.length < d.density && tries < 2000; tries++) {
    const x = X0 + rnd() * (X1 - X0);
    const z = Z0 + rnd() * (Z1 - Z0);
    const s = 1 + rnd() * 0.8;
    const color = d.props[Math.floor(rnd() * d.props.length)];
    const rot = rnd() * Math.PI * 2;
    if (inPlot(x, z) || (z > 14 && z < 22)) continue;
    placements.push({ kind: rnd() < 0.3 ? 'conifer' : 'leafy', x, y: maisonGround(x, z), z, s, rot, color });
  }
  if (opts.props) buildLowPolyProps(scene, placements, track);

  return {
    groundAt: (x, z) => (inHouse(x, z) ? -2.2 : maisonGround(x, z)),
    // Départ au fond du jardin, face à la maison (vers le sud).
    spawn: { x: 4.5, z: -12, yaw: Math.PI, above: 1.8 },
    radius: RADIUS,
    centerX: CENTER.x,
    centerZ: CENTER.z,
    ceiling: 30,
    colliders: buildColliders(raw),
    placements,
    ground,
    water: null,
    // Pas d'herbe sous la maison, sur la rue, ni dans le terrain (la maquette a ses propres pelouses et allées).
    noGrass: (x, z) => inPlot(x, z) || (z > 14.5 && z < 21.5),
    dispose: () => {
      for (const x of disposables) x.dispose();
      scene.clear();
    },
  };
}
