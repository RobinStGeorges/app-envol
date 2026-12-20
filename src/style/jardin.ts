// Le jardin de la maison dans le style de la charte : la maquette (maison.glb) sans ses textures,
// ses couleurs rapprochées de la palette et peintes sur les sommets, fusionnée en quelques maillages
// (très peu d'objets à dessiner : c'est ce qui compte sur le téléphone). La végétation de la maquette
// est repérée puis redessinée en touffes (vegetation.ts).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LawnGrid, replaceVegetation } from '../game/maison';
import { quartierGround } from '../game/terrain';
import { isFlowerClump, type Plant } from '../game/vegetationMaison';
import { PALETTE, harmonise, hsv } from './palette';
import { toonMat } from './toon';

export interface Jardin {
  group: THREE.Group;
  plants: Plant[];
  lawn: LawnGrid;
  groundAt(x: number, z: number): number;
  stats: { merged: number; kept: number; triangles: number };
  dispose(): void;
}

/** La maquette dans le style de la charte (sans le champ autour). */
export interface MaquetteStylisee {
  /** La maquette (objets transparents gardés) et les maillages fusionnés. */
  group: THREE.Group;
  plants: Plant[];
  lawn: LawnGrid;
  /** Hauteur de la plus haute surface à plat (toutes matières) par case de 50 cm : terrasse, marches, allées. */
  top: LawnGrid;
  /** Dalles de l'intérieur de la maison (à cacher quand la caméra est loin). */
  interieur: THREE.Mesh[];
  stats: { merged: number; kept: number; triangles: number };
  dispose(): void;
}

type RGB = [number, number, number];

/** Couleur moyenne d'une texture (sRGB 0..255), ou null. */
function averageColor(tex: THREE.Texture | null | undefined): RGB | null {
  const img = tex?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img || !img.width) return null;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    r += d[i];
    gg += d[i + 1];
    b += d[i + 2];
    n++;
  }
  return n ? [r / n, gg / n, b / n] : null;
}

/** Pixels d'une texture palette (une ligne), ou null. */
function paletteRow(tex: THREE.Texture | null | undefined): Uint8ClampedArray | null {
  const img = tex?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img || !img.width || img.height > 4) return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, img.width, 1);
  return g.getImageData(0, 0, img.width, 1).data;
}

const toLin = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const toSrgb = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

/** Couleur d'une matière (facteur × texture), en sRGB 0..255. */
function materialColor(m: THREE.MeshStandardMaterial, tex: RGB | null): RGB {
  const f = m.color; // linéaire
  const t = tex ?? [255, 255, 255];
  return [0, 1, 2].map((i) => Math.round(toSrgb(toLin(t[i] / 255) * [f.r, f.g, f.b][i]) * 255)) as RGB;
}

const cache = new Map<number, RGB>();
function harm(c: RGB): RGB {
  const k = (c[0] << 16) | (c[1] << 8) | c[2];
  let v = cache.get(k);
  if (!v) cache.set(k, (v = harmonise(c[0], c[1], c[2])));
  return v;
}

interface Part {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  /** Matière (voir MATIERE) et hauteur du sol sous le sommet (pied des murs plus sombre). */
  mat: Float32Array;
  gnd: Float32Array;
  idx: number[];
}

/** Matières dessinées par le shader (toon.ts, ENVOL_MAT). */
export const MATIERE = { unie: 0, tuiles: 1, crepi: 2, bois: 3, dalles: 4, pelouse: 5, volets: 6, pierres: 7, feuillage: 8 } as const;

/**
 * Matière d'un sommet de la maquette, d'après le nom de sa matière, sa couleur d'origine (sRGB 0..255),
 * l'inclinaison de la face et sa hauteur. `inside` : sommet dans la maison (voir `dansMaison`) ; les meubles
 * verts n'y deviennent ni pelouse ni feuillage, et seuls les sols y sont carrelés (pas un dessus de table). Pur.
 */
export function classify(name: string, c: RGB, ny: number, y: number, ground = 0, inside = false): number {
  const n = name.toLowerCase();
  if (n.includes('tuile')) return MATIERE.tuiles;
  if (n.includes('crepi')) return MATIERE.crepi;
  if (n.includes('volet')) return MATIERE.volets;
  if (n.includes('soubassement')) return MATIERE.pierres;
  const [h, s, v] = hsv(c[0], c[1], c[2]);
  const flatUp = ny > 0.9, sloped = ny > 0.3 && ny <= 0.97, upright = Math.abs(ny) < 0.3;
  const green = h >= 55 && h <= 165 && s > 0.12;
  // Vert à plat près du sol : pelouse ; vert ailleurs (massif, haie modelée en bloc) : feuillage peint.
  if (!inside && green && flatUp && y - ground < 0.45) return MATIERE.pelouse;
  if (!inside && green && s > 0.2 && v < 0.8) return MATIERE.feuillage;
  if (sloped && !flatUp && y > 1.2 && (h < 40 || h > 330 || (s < 0.18 && v < 0.55))) return MATIERE.tuiles;
  if (h >= 15 && h < 50 && s > 0.28 && v < 0.75) return MATIERE.bois;
  if (upright && v > 0.55 && s < 0.3) return MATIERE.crepi;
  if (flatUp && s < 0.22 && (inside ? y - ground < 0.15 : y < 1.2)) return MATIERE.dalles;
  return MATIERE.unie;
}

function bake(mesh: THREE.Mesh, m: THREE.MeshStandardMaterial, groundAt: (x: number, z: number) => number, top?: LawnGrid): Part {
  const g = mesh.geometry;
  const p = g.attributes.position, uv = g.attributes.uv;
  if (!g.attributes.normal) g.computeVertexNormals();
  const nAttr = g.attributes.normal;
  const n = p.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n), gnd = new Float32Array(n);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const pal = paletteRow(m.map);
  const flatSrc = pal ? null : materialColor(m, averageColor(m.map));
  const flat = flatSrc ? harm(flatSrc) : null;
  const w = pal ? pal.length / 4 : 0;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
    pos[i * 3] = v.x;
    pos[i * 3 + 1] = v.y;
    pos[i * 3 + 2] = v.z;
    v.fromBufferAttribute(nAttr, i).applyMatrix3(nm).normalize();
    nor[i * 3] = v.x;
    nor[i * 3 + 1] = v.y;
    nor[i * 3 + 2] = v.z;
    let c: RGB, src: RGB;
    if (pal && uv) {
      const px = Math.min(w - 1, Math.max(0, Math.floor(uv.getX(i) * w)));
      src = materialColor(m, [pal[px * 4], pal[px * 4 + 1], pal[px * 4 + 2]]);
      c = harm(src);
    } else {
      src = flatSrc ?? [200, 200, 200];
      c = flat ?? [200, 200, 200];
    }
    gnd[i] = groundAt(pos[i * 3], pos[i * 3 + 2]);
    mat[i] = classify(m.name, src, nor[i * 3 + 1], pos[i * 3 + 1], gnd[i], dansMaison(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    col[i * 3] = toLin(c[0] / 255);
    col[i * 3 + 1] = toLin(c[1] / 255);
    col[i * 3 + 2] = toLin(c[2] / 255);
  }
  const idx: number[] = [];
  if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i));
  else for (let i = 0; i < n; i++) idx.push(i);
  if (top) {
    // Surfaces à plat tournées vers le haut : l'herbe ne pousse pas sous une terrasse, une marche, une allée.
    const A: [number, number, number] = [0, 0, 0], B: [number, number, number] = [0, 0, 0], Cc: [number, number, number] = [0, 0, 0];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-9 || Math.abs(ny) / nl < 0.6) continue;
      A[0] = pos[a]; A[1] = pos[a + 1]; A[2] = pos[a + 2];
      B[0] = pos[b]; B[1] = pos[b + 1]; B[2] = pos[b + 2];
      Cc[0] = pos[c]; Cc[1] = pos[c + 1]; Cc[2] = pos[c + 2];
      top.add(A, B, Cc);
    }
  }
  return { pos, nor, col, mat, gnd, idx };
}

function merge(parts: Part[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of parts) {
    nv += p.pos.length / 3;
    ni += p.idx.length;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), mat = new Float32Array(nv), gnd = new Float32Array(nv);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let ov = 0, oi = 0;
  for (const p of parts) {
    pos.set(p.pos, ov * 3);
    nor.set(p.nor, ov * 3);
    col.set(p.col, ov * 3);
    mat.set(p.mat, ov);
    gnd.set(p.gnd, ov);
    for (const k of p.idx) idx[oi++] = k + ov;
    ov += p.pos.length / 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 1));
  g.setAttribute('aGround', new THREE.BufferAttribute(gnd, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * Fusion par dalles de `tile` mètres (centre des triangles) : chaque dalle est un objet, que la caméra et la
 * caméra d'ombre écartent quand il est hors champ. Les faces doubles sont doublées (envers retourné) pour
 * n'avoir qu'un seul matériau. Rend une géométrie par dalle non vide.
 */
export function mergeTiles(
  single: Part[],
  double: Part[],
  tile: number,
  interior?: (x: number, y: number, z: number) => boolean,
): { geo: THREE.BufferGeometry; interior: boolean }[] {
  interface T { pos: number[]; nor: number[]; col: number[]; mat: number[]; gnd: number[]; idx: number[]; nv: number }
  const tiles = new Map<number, T>();
  const get = (k: number) => {
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { pos: [], nor: [], col: [], mat: [], gnd: [], idx: [], nv: 0 }));
    return t;
  };
  for (const [parts, two] of [[single, false], [double, true]] as const)
    for (const p of parts) {
      const nv = p.pos.length / 3;
      const maps = new Map<number, Int32Array>();
      const mapFor = (k: number, flip: boolean) => {
        const key = k * 2 + (flip ? 1 : 0);
        let m = maps.get(key);
        if (!m) maps.set(key, (m = new Int32Array(nv).fill(-1)));
        return m;
      };
      const put = (t: T, map: Int32Array, v: number, flip: boolean) => {
        if (map[v] >= 0) return map[v];
        map[v] = t.nv++;
        t.pos.push(p.pos[v * 3], p.pos[v * 3 + 1], p.pos[v * 3 + 2]);
        const sg = flip ? -1 : 1;
        t.nor.push(p.nor[v * 3] * sg, p.nor[v * 3 + 1] * sg, p.nor[v * 3 + 2] * sg);
        t.col.push(p.col[v * 3], p.col[v * 3 + 1], p.col[v * 3 + 2]);
        t.mat.push(p.mat[v]);
        t.gnd.push(p.gnd[v]);
        return map[v];
      };
      for (let i = 0; i + 2 < p.idx.length; i += 3) {
        const a = p.idx[i], b = p.idx[i + 1], c = p.idx[i + 2];
        const cx = (p.pos[a * 3] + p.pos[b * 3] + p.pos[c * 3]) / 3, cz = (p.pos[a * 3 + 2] + p.pos[b * 3 + 2] + p.pos[c * 3 + 2]) / 3;
        const cy = (p.pos[a * 3 + 1] + p.pos[b * 3 + 1] + p.pos[c * 3 + 1]) / 3;
        const inside = interior ? interior(cx, cy, cz) : false;
        const k = ((Math.floor(cx / tile) + 512) * 1024 + (Math.floor(cz / tile) + 512)) * 2 + (inside ? 1 : 0);
        const t = get(k);
        const m = mapFor(k, false);
        t.idx.push(put(t, m, a, false), put(t, m, b, false), put(t, m, c, false));
        if (two) {
          const f = mapFor(k, true);
          t.idx.push(put(t, f, a, true), put(t, f, c, true), put(t, f, b, true));
        }
      }
    }
  const out: { geo: THREE.BufferGeometry; interior: boolean }[] = [];
  for (const [k, t] of tiles) {
    if (!t.idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(t.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(t.col, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(t.mat, 1));
    g.setAttribute('aGround', new THREE.Float32BufferAttribute(t.gnd, 1));
    g.setIndex(t.nv > 65535 ? new THREE.Uint32BufferAttribute(t.idx, 1) : new THREE.Uint16BufferAttribute(t.idx, 1));
    g.computeBoundingSphere();
    out.push({ geo: g, interior: k % 2 === 1 });
  }
  return out;
}

/**
 * Intérieur du rez-de-chaussée et du sous-sol (meubles, cloisons) : loin des murs extérieurs et sous l'étage.
 * Il ne porte pas d'ombre (les murs et le toit la portent) et n'est dessiné que près de la maison. Pur.
 */
export const interieurMaison = (x: number, y: number, z: number) =>
  y < 2.6 && x > MAISON.x0 + 0.75 && x < MAISON.x1 - 0.75 && z > MAISON.z0 + 0.75 && z < MAISON.z1 - 0.75;

/** Emprise de la maison (sol percé : sous-sol de la maquette visible). */
export const MAISON = { x0: -0.3, x1: 7.5, z0: -0.3, z1: 9.7 };

/** Dans la maison (murs, meubles, du sous-sol au grenier), hors façades et plantes grimpantes collées aux murs. Pur. */
export const dansMaison = (x: number, y: number, z: number) =>
  y > -2.4 && y < 5.4 && x > MAISON.x0 + 0.1 && x < MAISON.x1 - 0.1 && z > MAISON.z0 + 0.1 && z < MAISON.z1 - 0.1;

/** Sol « visuel » de la maquette : 0 dans la maison (pied des murs), le relief du quartier autour. */
export const solVisuel = (x: number, z: number) => (x > MAISON.x0 && x < MAISON.x1 && z > MAISON.z0 && z < MAISON.z1 ? 0 : quartierGround(x, z));

export async function buildJardin(data: ArrayBuffer): Promise<Jardin> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(data, '');
  const m = styliseMaquette(gltf.scene);
  // Champ autour du quartier, au niveau du champ : il se fond dans la brume.
  const far = champ();
  m.group.add(far.mesh);
  return {
    group: m.group,
    plants: m.plants,
    lawn: m.lawn,
    groundAt: solVisuel,
    stats: m.stats,
    dispose() {
      m.dispose();
      far.dispose();
    },
  };
}

/** Grand champ autour du quartier (900 × 900 m), à la hauteur du champ ; il se fond dans la brume. */
export function champ(): { mesh: THREE.Mesh; dispose(): void } {
  const far = new THREE.PlaneGeometry(900, 900);
  far.rotateX(-Math.PI / 2);
  const farMat = toonMat({ color: new THREE.Color(PALETTE.feuillage).lerp(new THREE.Color(PALETTE.herbeSoleil), 0.35) }, { rim: 0 });
  const mesh = new THREE.Mesh(far, farMat);
  mesh.position.set(5, -2.14, -7);
  mesh.receiveShadow = true;
  mesh.userData.noShadow = true;
  return {
    mesh,
    dispose() {
      far.dispose();
      farMat.dispose();
    },
  };
}

/**
 * La maquette (maison.glb chargée) dans le style de la charte : végétation repérée et retirée, couleurs
 * rapprochées de la palette et peintes sur les sommets, tout ce qui est opaque fusionné en deux maillages
 * (faces simples et doubles), matières dessinées par le shader. Modifie `house` (qui est rendu dans `group`).
 */
export function styliseMaquette(house: THREE.Object3D, o: { tile?: number } = {}): MaquetteStylisee {
  const lawn = new LawnGrid();
  const top = new LawnGrid();
  const plants = replaceVegetation(house, lawn);
  house.updateMatrixWorld(true);
  const groundAt = solVisuel;

  const single: Part[] = [], double: Part[] = [];
  const keep: THREE.Mesh[] = [];
  const drop: THREE.Mesh[] = [];
  const disposables: { dispose(): void }[] = [];
  house.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const inst = (mesh as THREE.InstancedMesh).isInstancedMesh;
    const transparent = m.transparent || m.opacity < 1;
    if (inst && !transparent) {
      // Objets répétés de la maquette (instances) : déroulés dans le maillage fusionné.
      const im = mesh as THREE.InstancedMesh;
      const world = new THREE.Matrix4(), one = new THREE.Matrix4();
      // Touffes des massifs fleuris (boules de la maquette) : redessinées en vraies plantes (vegetation.ts).
      im.geometry.computeBoundingBox();
      const bb = im.geometry.boundingBox!;
      const pal = paletteRow(m.map);
      const uv0 = im.geometry.attributes.uv;
      const src: RGB = pal && uv0 ? (() => {
        const w = pal.length / 4;
        const px = Math.min(w - 1, Math.max(0, Math.floor(uv0.getX(0) * w)));
        return materialColor(m, [pal[px * 4], pal[px * 4 + 1], pal[px * 4 + 2]]);
      })() : materialColor(m, averageColor(m.map));
      const pp = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3();
      let flowers = 0;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, one);
        world.multiplyMatrices(im.matrixWorld, one).decompose(pp, qq, ss);
        if (!(pp.x > MAISON.x0 && pp.x < MAISON.x1 && pp.z > MAISON.z0 && pp.z < MAISON.z1) && isFlowerClump([ss.x, ss.y, ss.z], [bb.max.x, bb.max.y, bb.max.z], im.geometry.attributes.position.count)) {
          plants.push({ kind: 'fleurs', c: [pp.x, pp.y, pp.z], r: [ss.x, ss.y, ss.z], color: src });
          flowers++;
        }
      }
      if (flowers === im.count) {
        drop.push(mesh);
        return;
      }
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, one);
        const proxy = new THREE.Mesh(im.geometry);
        proxy.matrixWorld.copy(world.multiplyMatrices(im.matrixWorld, one));
        (m.side === THREE.DoubleSide ? double : single).push(bake(proxy, m, groundAt, top));
      }
      drop.push(mesh);
      return;
    }
    if (inst || transparent) {
      const pal = paletteRow(m.map);
      const rgb = harm(materialColor(m, pal ? [pal[0], pal[1], pal[2]] : averageColor(m.map)));
      const c = new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
      const glass = transparent && !/store/i.test(m.name);
      const nm = toonMat(
        { name: m.name, color: c, transparent, opacity: transparent ? (glass ? 0.92 : Math.min(0.85, m.opacity)) : 1, side: m.side, depthWrite: !transparent },
        { rim: 0.2, glass, nightGlow: glass ? new THREE.Color(PALETTE.accent).multiplyScalar(0.9) : undefined },
      );
      mesh.material = nm;
      mesh.castShadow = !transparent;
      mesh.receiveShadow = true;
      disposables.push(nm, mesh.geometry);
      keep.push(mesh);
      return;
    }
    (m.side === THREE.DoubleSide ? double : single).push(bake(mesh, m, groundAt, top));
    drop.push(mesh);
  });
  for (const mesh of drop) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  const group = new THREE.Group();
  group.add(house);
  let triangles = 0;
  const interieur: THREE.Mesh[] = [];
  if (o.tile) {
    // Jeu : dalles de `tile` m, un seul matériau (les faces doubles sont doublées).
    const mat = toonMat({ vertexColors: true }, { rim: 0.32, matieres: true });
    disposables.push(mat);
    for (const { geo: g, interior } of mergeTiles(single, double, o.tile, interieurMaison)) {
      triangles += (g.index?.count ?? 0) / 3;
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = !interior;
      if (interior) {
        mesh.userData.noShadow = true;
        interieur.push(mesh);
      }
      mesh.name = interior ? 'maquette-interieur' : 'maquette-dalle';
      group.add(mesh);
      disposables.push(g);
    }
  } else
    for (const [parts, side] of [[single, THREE.FrontSide], [double, THREE.DoubleSide]] as const) {
      if (!parts.length) continue;
      const g = merge(parts);
      triangles += (g.index?.count ?? 0) / 3;
      const mat = toonMat({ vertexColors: true, side }, { rim: 0.32, matieres: true });
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = 'maquette-fusion';
      group.add(mesh);
      disposables.push(g, mat);
    }

  return {
    group,
    plants,
    lawn,
    top,
    interieur,
    stats: { merged: single.length + double.length, kept: keep.length, triangles },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
