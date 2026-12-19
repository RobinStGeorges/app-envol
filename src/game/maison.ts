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
import type { BuildOptions, Placement, WorldInfo } from './world';
import { buildVegetation, findVegetation, isBush, isTree, type Plant, type V3 } from './vegetationMaison';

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
      m.userData.maquette = true; // matières réalistes (qualité Max, matieres.ts)
      track(m.geometry);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((x) => track(x));
    }
  });
  scene.add(house);

  // Végétation de la maquette (boules, cylindres, boîtes) redessinée : feuillage touffu, troncs, haies.
  const quality = opts.quality ?? (opts.props ? 'normal' : 'max');
  const lawn = new LawnGrid();
  const plants = replaceVegetation(house, lawn);
  scene.add(buildVegetation(plants, { quality, mobile: opts.mobile, track, skipTrees: !opts.props }));
  // Mode réaliste : les arbres à tronc deviennent de vrais arbres (ez-tree), à leur place et à leur taille.
  const placements: Placement[] = opts.props
    ? []
    : [
        ...plants.filter(isTree).map((p, i) => ({
          kind: 'leafy' as const,
          x: p.trunk!.x,
          y: p.trunk!.y0,
          z: p.trunk!.z,
          s: 1,
          rot: i * 2.39,
          color: '#4a7a3a',
          h: p.c[1] + p.r[1] - p.trunk!.y0,
        })),
        // Gros arbustes : buissons, du sol au sommet de la forme d'origine.
        ...plants.filter(isBush).map((p, i) => ({
          kind: 'bush' as const,
          x: p.c[0],
          y: p.c[1] - p.r[1],
          z: p.c[2],
          s: 1,
          rot: i * 1.7,
          color: '#4a7a3a',
          h: 2 * p.r[1],
        })),
      ];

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

  const colliders = buildColliders(raw);
  return {
    groundAt: (x, z) => (inHouse(x, z) ? -2.2 : quartierGround(x, z)),
    // Herbe du mode réaliste : seulement sur les pelouses de la maquette, à leur hauteur, pas sous un objet.
    grassAt: (x, z) => lawn.at(x, z, (q) => colliders.blocked(q, 0.06)),
    // Départ au fond du jardin, face à la maison (vers le sud).
    spawn: { x: 4.5, z: -12, yaw: Math.PI, above: 1.8 },
    radius: RADIUS,
    centerX: CENTER.x,
    centerZ: CENTER.z,
    ceiling: 30,
    colliders,
    placements,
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

/**
 * Gazons de la maquette ravivés : les verts pâles (couleurs de plan) deviennent plus saturés et plus sombres,
 * comme une vraie pelouse. Pur, testé.
 */
export function reviveGreen(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const d = mx - mn;
  if (mx === 0 || d / mx < 0.07) return [r, g, b];
  let h = 0;
  if (mx === r) h = (((g - b) / d) % 6) * 60;
  else if (mx === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  if (h < 0) h += 360;
  if (h < 60 || h > 150 || d / mx > 0.4) return [r, g, b];
  const s = Math.max(d / mx, 0.36);
  const v = (mx / 255) * 0.8;
  // HSV → RGB
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r1, g1, b1] = h < 120 ? [x, c, 0] : [0, c, x];
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
}

/** Couleurs d'une texture « palette » (une ligne de pixels) de la maquette. */
function paletteColors(tex: THREE.Texture | null | undefined): Uint8ClampedArray | null {
  const img = tex?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img || !img.width || img.height > 4 || typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, img.width, 1);
  const data = g.getImageData(0, 0, img.width, 1);
  const out = new Uint8ClampedArray(data.data);
  // Pelouses ravivées dans la texture elle-même (la couleur d'origine sert à la détection de la végétation).
  if (!tex!.userData.revived) {
    for (let i = 0; i < data.data.length; i += 4) {
      const [r, gg, b] = reviveGreen(data.data[i], data.data[i + 1], data.data[i + 2]);
      data.data[i] = r;
      data.data[i + 1] = gg;
      data.data[i + 2] = b;
    }
    g.putImageData(data, 0, 0);
    tex!.image = c;
    tex!.userData.revived = true;
    tex!.needsUpdate = true;
  }
  return out;
}

/**
 * Pelouses de la maquette, en grille de 50 cm : hauteur de la pelouse dans chaque case (ou rien). Remplie à
 * partir des triangles verts à plat ; la première demande d'une case vérifie qu'aucun objet n'est posé dessus.
 */
export class LawnGrid {
  static readonly CELL = 0.5;
  static readonly X0 = -62;
  static readonly Z0 = -64;
  static readonly N = 264;
  private h = new Float32Array(LawnGrid.N * LawnGrid.N).fill(NaN);
  private ok = new Int8Array(LawnGrid.N * LawnGrid.N); // 0 : pas vérifié, 1 : libre, -1 : occupé
  /** Ajoute un triangle de pelouse (sommets dans le repère du monde). */
  add(a: V3, b: V3, c: V3) {
    const C = LawnGrid.CELL;
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - LawnGrid.X0) / C));
    const i1 = Math.min(LawnGrid.N - 1, Math.floor((Math.max(a[0], b[0], c[0]) - LawnGrid.X0) / C));
    const j0 = Math.max(0, Math.floor((Math.min(a[2], b[2], c[2]) - LawnGrid.Z0) / C));
    const j1 = Math.min(LawnGrid.N - 1, Math.floor((Math.max(a[2], b[2], c[2]) - LawnGrid.Z0) / C));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = LawnGrid.X0 + (i + 0.5) * C, z = LawnGrid.Z0 + (j + 0.5) * C;
        // Coordonnées barycentriques dans le plan xz.
        const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(d) < 1e-9) continue;
        const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
        const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
        const k = j * LawnGrid.N + i;
        if (!(this.h[k] >= y)) this.h[k] = y;
      }
  }
  /** Hauteur de la pelouse en (x, z), ou null (pas de pelouse, ou un objet posé dessus). */
  at(x: number, z: number, blocked?: (q: { x: number; y: number; z: number }) => boolean): number | null {
    const i = Math.floor((x - LawnGrid.X0) / LawnGrid.CELL), j = Math.floor((z - LawnGrid.Z0) / LawnGrid.CELL);
    if (i < 0 || j < 0 || i >= LawnGrid.N || j >= LawnGrid.N) return null;
    const k = j * LawnGrid.N + i;
    const y = this.h[k];
    if (Number.isNaN(y)) return null;
    if (blocked) {
      if (!this.ok[k]) this.ok[k] = blocked({ x: LawnGrid.X0 + (i + 0.5) * LawnGrid.CELL, y: y + 0.15, z: LawnGrid.Z0 + (j + 0.5) * LawnGrid.CELL }) ? -1 : 1;
      if (this.ok[k] < 0) return null;
    }
    return y;
  }
}

/** Pelouse : vert pâle de la maquette (même pâle), triangle à plat. Pur. */
export function isLawn(c: V3, ny: number): boolean {
  const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
  const d = mx - mn;
  if (ny < 0.97 || mx === 0 || d / mx < 0.06) return false;
  let h = 0;
  if (mx === c[0]) h = (((c[1] - c[2]) / d) % 6) * 60;
  else if (mx === c[1]) h = ((c[2] - c[0]) / d + 2) * 60;
  else h = ((c[0] - c[1]) / d + 4) * 60;
  if (h < 0) h += 360;
  return h >= 60 && h <= 150;
}

/** Repère et retire la végétation de la maquette (maillages à palette), rend la liste des plantes. */
export function replaceVegetation(house: THREE.Object3D, lawn: LawnGrid): Plant[] {
  house.updateMatrixWorld(true);
  const all: Plant[] = [];
  const meshes: THREE.Mesh[] = [];
  house.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && m.geometry.index && !Array.isArray(m.material)) meshes.push(m);
  });
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const pal = paletteColors((mesh.material as THREE.MeshStandardMaterial).map);
    if (!pal) continue;
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    const idx = g.index!;
    if (!uv) continue;
    const w = pal.length / 4;
    const { plants, drop } = findVegetation({
      vertices: pos.count,
      triangles: idx.count / 3,
      vertex(i, out) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        out[0] = v.x;
        out[1] = v.y;
        out[2] = v.z;
        return out;
      },
      triangle(t, out) {
        out[0] = idx.getX(t * 3);
        out[1] = idx.getX(t * 3 + 1);
        out[2] = idx.getX(t * 3 + 2);
        return out;
      },
      color(t, out) {
        const px = Math.min(w - 1, Math.max(0, Math.floor(uv.getX(idx.getX(t * 3)) * w)));
        out[0] = pal[px * 4];
        out[1] = pal[px * 4 + 1];
        out[2] = pal[px * 4 + 2];
        return out as V3;
      },
      inside: inHouse,
    });
    // Pelouses (pour l'herbe du mode réaliste).
    const A: V3 = [0, 0, 0], B: V3 = [0, 0, 0], Cc: V3 = [0, 0, 0], col: V3 = [0, 0, 0];
    const getV = (i: number, out: V3) => {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      out[0] = v.x;
      out[1] = v.y;
      out[2] = v.z;
    };
    for (let t = 0; t < idx.count / 3; t++) {
      if (drop[t]) continue;
      getV(idx.getX(t * 3), A);
      getV(idx.getX(t * 3 + 1), B);
      getV(idx.getX(t * 3 + 2), Cc);
      if (inHouse((A[0] + B[0] + Cc[0]) / 3, (A[2] + B[2] + Cc[2]) / 3)) continue;
      const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], wx = Cc[0] - A[0], wy = Cc[1] - A[1], wz = Cc[2] - A[2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-9) continue;
      const px = Math.min(w - 1, Math.max(0, Math.floor(uv.getX(idx.getX(t * 3)) * w)));
      col[0] = pal[px * 4];
      col[1] = pal[px * 4 + 1];
      col[2] = pal[px * 4 + 2];
      if (isLawn(col, Math.abs(ny / nl))) lawn.add(A, B, Cc);
    }
    if (!plants.length) continue;
    all.push(...plants);
    // Triangles retirés : nouvel index sans eux.
    const keep: number[] = [];
    for (let t = 0; t < idx.count / 3; t++) if (!drop[t]) keep.push(idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2));
    g.setIndex(pos.count > 65535 ? new THREE.Uint32BufferAttribute(keep, 1) : new THREE.Uint16BufferAttribute(keep, 1));
  }
  return all;
}
