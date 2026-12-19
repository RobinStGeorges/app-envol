// Végétation de la charte : houppiers en touffes arrondies (façon Ghibli) faites de petits panneaux de
// feuilles tournés vers la caméra, troncs effilés, haies touffues, herbe en touffes qui ondule, fleurs,
// et ombres de contact peintes au sol (la « lumière précalculée » du téléphone).
import * as THREE from 'three';
import { mulberry32 } from '../game/terrain';
import { fleurDe, type Plant } from '../game/vegetationMaison';
import { PALETTE, harmonise } from './palette';
import { toonMat } from './toon';

const C = (h: string) => new THREE.Color(h);

/** Grappe de feuilles (alpha) : feuilles ovales qui se chevauchent, plus claires en haut à gauche. */
export function leafTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const rnd = mulberry32(42);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 40;
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d * 0.9;
    g.save();
    g.translate(x, y);
    g.rotate(rnd() * Math.PI);
    const w = 10 + rnd() * 6, h = 6 + rnd() * 3;
    const gr = g.createLinearGradient(-w, -h, w, h);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(1, '#c9d2c2');
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}

/** Tache d'ombre douce (alpha radial) pour les ombres de contact. */
function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

interface Quads {
  pos: number[];
  nor: number[];
  col: number[];
  corner: number[];
  size: number[];
  level: number[];
  uv: number[];
  idx: number[];
}
const quads = (): Quads => ({ pos: [], nor: [], col: [], corner: [], size: [], level: [], uv: [], idx: [] });

function addQuad(q: Quads, p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, size: number, level: number, rot: number) {
  const base = q.pos.length / 3;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    q.pos.push(p.x, p.y, p.z);
    q.nor.push(n.x, n.y, n.z);
    q.col.push(c.r, c.g, c.b);
    q.corner.push(cx * cs - cy * sn, cx * sn + cy * cs);
    q.size.push(size);
    q.level.push(level);
    q.uv.push((cx + 1) / 2, (cy + 1) / 2);
  }
  q.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * Touffe d'un massif fleuri, à la place de la boule de la maquette : feuillage en panneaux sur un dôme posé au
 * sol, et fleurs selon l'espèce (d'après la couleur) — dahlia : quelques grosses fleurs sur tiges hautes ;
 * saponaire : coussin couvert de petites fleurs roses ; lavande : épis violets au-dessus d'un feuillage gris-vert ;
 * thym : coussin bas semé de toutes petites fleurs lilas.
 */
function addFlowerClump(p: Plant, leaves: Quads, blooms: Quads, rnd: () => number, proxies: THREE.BufferGeometry[], decals: THREE.Matrix4[]) {
  const [cx, cy, cz] = p.c;
  const [rx, ry, rz] = p.r;
  const kind = fleurDe(p.color);
  const y0 = cy - ry; // pied de la touffe
  const H = ry * 2 * (kind === 'dahlia' ? 0.62 : kind === 'thym' ? 0.5 : 0.72); // hauteur du feuillage
  const R = Math.max(rx, rz) * (kind === 'thym' ? 1.25 : 1.1);
  const v = new THREE.Vector3(), n = new THREE.Vector3(), col = new THREE.Color(), pos = new THREE.Vector3();
  const green = kind === 'lavande' || kind === 'thym' ? C('#8FA27A') : kind === 'dahlia' ? C(PALETTE.feuillageProfond).lerp(C(PALETTE.feuillage), 0.4) : C(PALETTE.feuillage);
  const light = C(PALETTE.herbeSoleil);
  const nLeaf = Math.round((kind === 'thym' ? 26 : 20) + R * 40);
  const unit = kind === 'lavande' || kind === 'thym' ? 0.085 : kind === 'dahlia' ? 0.14 : 0.11;
  for (let i = 0; i < nLeaf; i++) {
    const a = rnd() * Math.PI * 2;
    const u = Math.sqrt(rnd());
    const h = Math.pow(rnd(), 0.8);
    const r = R * u * (1 - 0.55 * h * h);
    pos.set(cx + Math.cos(a) * r, y0 + 0.03 + H * h * (0.55 + 0.45 * (1 - u)), cz + Math.sin(a) * r);
    n.set(Math.cos(a) * u, 0.6 + h, Math.sin(a) * u).normalize();
    col.copy(green).lerp(light, 0.35 * h).offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    addQuad(leaves, pos, n, col, unit * (0.7 + rnd() * 0.5), rnd(), rnd() * Math.PI * 2);
  }
  // Fleurs.
  const base = C('#ffffff').setRGB(p.color[0] / 255, p.color[1] / 255, p.color[2] / 255, THREE.SRGBColorSpace);
  const tint =
    kind === 'dahlia' ? C('#c8354a').lerp(base, 0.25) : kind === 'lavande' ? C('#8a68c8').lerp(base, 0.3) : kind === 'saponaire' ? C('#f0a6c4').lerp(base, 0.3) : C('#d7b8e6').lerp(base, 0.2);
  const up = new THREE.Vector3(0, 1, 0);
  if (kind === 'lavande') {
    const spikes = Math.round(10 + R * 30);
    for (let i = 0; i < spikes; i++) {
      const a = rnd() * Math.PI * 2, r = R * 0.8 * Math.sqrt(rnd());
      const top = y0 + H * (1.05 + rnd() * 0.45);
      for (let k = 0; k < 5; k++) {
        v.set(cx + Math.cos(a) * r, top - k * 0.032, cz + Math.sin(a) * r);
        col.copy(tint).offsetHSL((rnd() - 0.5) * 0.02, 0, -k * 0.03);
        addQuad(blooms, v, up, col, 0.034 - k * 0.002, rnd(), rnd() * Math.PI * 2);
      }
    }
  } else {
    const count = kind === 'dahlia' ? 3 + Math.round(R * 6) : kind === 'saponaire' ? 14 + Math.round(R * 40) : 22 + Math.round(R * 50);
    const size = kind === 'dahlia' ? 0.13 : kind === 'saponaire' ? 0.06 : 0.034;
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, u = Math.sqrt(rnd());
      const r = R * u * (kind === 'dahlia' ? 0.7 : 0.9);
      const h = kind === 'dahlia' ? 1.05 + rnd() * 0.5 : 0.55 + 0.5 * (1 - u * u) + rnd() * 0.08;
      v.set(cx + Math.cos(a) * r, y0 + H * h, cz + Math.sin(a) * r);
      n.set(Math.cos(a) * u * 0.5, 1, Math.sin(a) * u * 0.5).normalize();
      col.copy(tint).offsetHSL((rnd() - 0.5) * 0.03, 0, (rnd() - 0.5) * 0.08);
      addQuad(blooms, v, n, col, size * (0.8 + rnd() * 0.4), rnd(), rnd() * Math.PI * 2);
    }
  }
  const ico = new THREE.IcosahedronGeometry(1, 1);
  ico.scale(R * 0.8, H * 0.55, R * 0.8);
  ico.translate(cx, y0 + H * 0.5, cz);
  proxies.push(ico);
  decals.push(new THREE.Matrix4().compose(new THREE.Vector3(cx, y0 + 0.025, cz), new THREE.Quaternion(), new THREE.Vector3(R * 2.4, 1, R * 2.4)));
}

function quadGeometry(q: Quads): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(q.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(q.col, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(q.corner, 2));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(q.size, 1));
  g.setAttribute('aLevel', new THREE.Float32BufferAttribute(q.level, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
  g.setIndex(q.idx);
  g.computeBoundingSphere();
  // Les panneaux débordent de leurs centres : sphère élargie pour l'élimination hors champ.
  if (g.boundingSphere) g.boundingSphere.radius += 2;
  return g;
}

/** Couleur de feuillage d'une plante : sa couleur d'origine rapprochée de la palette. */
function leafBase(p: Plant): THREE.Color {
  // Arbuste en fleurs : feuillage vert de la palette (les fleurs sont des touffes à part, à sa couleur).
  if (p.bloom) return C(PALETTE.feuillage).lerp(C(PALETTE.feuillageProfond), 0.2);
  const [r, g, b] = harmonise(p.color[0], p.color[1], p.color[2]);
  const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  return c.lerp(C(PALETTE.feuillage), 0.45);
}

/** Couleur des fleurs d'un arbuste en fleurs : sa couleur d'origine, un peu éclaircie. */
function bloomColor(p: Plant): THREE.Color {
  return new THREE.Color().setRGB(p.color[0] / 255, p.color[1] / 255, p.color[2] / 255, THREE.SRGBColorSpace).lerp(C('#ffffff'), 0.12);
}

export interface Vegetation {
  group: THREE.Group;
  /** Ombres de contact : leur teinte suit l'heure. */
  decals: THREE.InstancedMesh;
  /** Formes simples qui projettent l'ombre des feuillages (PC). */
  shadowProxies: THREE.Mesh;
  /** Herbe et fleurs semées une fois pour toutes (null si leur nombre est 0 : voir herbe.ts). */
  grass: THREE.InstancedMesh | null;
  flowers: THREE.InstancedMesh | null;
  grassMax: number;
  flowersMax: number;
  dispose(): void;
}

export interface VegetationOptions {
  plants: Plant[];
  /** Pelouse en (x, z) : hauteur, ou null. */
  lawnAt(x: number, z: number): number | null;
  /** Zone où semer l'herbe et les fleurs. */
  area: { x0: number; x1: number; z0: number; z1: number };
  /** Emprise de la maison (ombre de contact au pied des murs). */
  house: { x0: number; x1: number; z0: number; z1: number; groundAt(x: number, z: number): number };
  grassCount: number;
  flowerCount: number;
}

export function buildVegetation(o: VegetationOptions): Vegetation {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const rnd = mulberry32(7);
  const leaves = quads();
  const blooms = quads(); // fleurs des massifs (texture de fleur, teinte par sommet)
  const trunks: THREE.BufferGeometry[] = [];
  const proxies: THREE.BufferGeometry[] = [];
  const decalM: THREE.Matrix4[] = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), col = new THREE.Color();
  const light = C(PALETTE.herbeSoleil), deep = C(PALETTE.feuillageProfond);

  for (const p of o.plants) {
    const [cx, cy, cz] = p.c;
    const [rx, ry, rz] = p.r;
    const base = leafBase(p);
    const bloom = p.bloom ? bloomColor(p) : null;
    if (p.kind === 'fleurs') {
      addFlowerClump(p, leaves, blooms, rnd, proxies, decalM);
      continue;
    }
    if (p.kind === 'houppier') {
      const area = rx * rz + ry * (rx + rz);
      const count = Math.round(Math.min(360, Math.max(30, area * 24)));
      const unit = 0.32 * Math.cbrt(rx * ry * rz) + 0.26;
      for (let i = 0; i < count; i++) {
        // Direction au hasard, plus de touffes sur le dessus.
        const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2;
        let y = u * 0.9 + 0.25;
        y = Math.max(-1, Math.min(1, y));
        const s = Math.sqrt(1 - y * y);
        v.set(Math.cos(a) * s, y, Math.sin(a) * s);
        const k = 0.6 + rnd() * 0.36;
        const pos = new THREE.Vector3(cx + v.x * rx * k, cy + v.y * ry * k, cz + v.z * rz * k);
        n.set(v.x / Math.max(rx, 0.1), v.y / Math.max(ry, 0.1) + 0.25, v.z / Math.max(rz, 0.1)).normalize();
        const t = (v.y + 1) / 2;
        col.copy(base).lerp(t > 0.5 ? light : deep, Math.abs(t - 0.5) * 0.8);
        // Arbuste en fleurs : une touffe sur trois (plutôt dessus et dehors) porte les fleurs.
        if (bloom && rnd() < 0.3 + 0.25 * t) col.copy(bloom).offsetHSL(0, 0, (t - 0.5) * 0.08);
        col.offsetHSL(0, 0, (rnd() - 0.5) * 0.05);
        addQuad(leaves, pos, n, col, unit * (0.65 + rnd() * 0.45), rnd(), rnd() * Math.PI * 2);
      }
      if (p.trunk) {
        const top = cy - ry * 0.35;
        const h = Math.max(0.3, top - p.trunk.y0);
        const g = new THREE.CylinderGeometry(p.trunk.r * 0.75, p.trunk.r * 1.25, h, 7, 2);
        g.translate(p.trunk.x, p.trunk.y0 + h / 2, p.trunk.z);
        trunks.push(g);
      }
      const ico = new THREE.IcosahedronGeometry(1, 1);
      ico.scale(rx * 0.85, ry * 0.85, rz * 0.85);
      ico.translate(cx, cy, cz);
      proxies.push(ico);
      const gy = p.trunk ? p.trunk.y0 : cy - ry;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, gy + 0.03, cz), new THREE.Quaternion(), new THREE.Vector3(Math.max(rx, rz) * 2.6, 1, Math.max(rx, rz) * 2.6));
      decalM.push(m);
    } else {
      // Haies et plantes grimpantes : touffes réparties sur les faces de la boîte.
      const faces: [THREE.Vector3, number][] = [
        [new THREE.Vector3(1, 0, 0), ry * rz],
        [new THREE.Vector3(-1, 0, 0), ry * rz],
        [new THREE.Vector3(0, 0, 1), ry * rx],
        [new THREE.Vector3(0, 0, -1), ry * rx],
        [new THREE.Vector3(0, 1, 0), rx * rz],
      ];
      const total = faces.reduce((s, f) => s + f[1], 0);
      const count = Math.round(Math.min(420, Math.max(16, total * 4 * (p.kind === 'haie' ? 9 : 14))));
      const unit = p.kind === 'haie' ? 0.34 : 0.22;
      for (let i = 0; i < count; i++) {
        let r = rnd() * total, f = faces[0];
        for (const ff of faces) {
          if ((r -= ff[1]) <= 0) {
            f = ff;
            break;
          }
        }
        const fn = f[0];
        const lx = fn.x !== 0 ? fn.x : rnd() * 2 - 1, ly = fn.y !== 0 ? fn.y : rnd() * 2 - 1, lz = fn.z !== 0 ? fn.z : rnd() * 2 - 1;
        const pos = new THREE.Vector3(cx + lx * rx * 0.96, cy + ly * ry * 0.96, cz + lz * rz * 0.96);
        n.set(lx / Math.max(rx, 0.1), ly / Math.max(ry, 0.1), lz / Math.max(rz, 0.1)).normalize().lerp(fn, 0.5).normalize();
        const t = (ly + 1) / 2;
        col.copy(base).lerp(t > 0.5 ? light : deep, Math.abs(t - 0.5) * 0.7);
        col.offsetHSL(0, 0, (rnd() - 0.5) * 0.05);
        addQuad(leaves, pos, n, col, unit * (0.7 + rnd() * 0.5), rnd(), rnd() * Math.PI * 2);
      }
      const box = new THREE.BoxGeometry(rx * 1.8, ry * 1.8, rz * 1.8);
      box.translate(cx, cy, cz);
      proxies.push(box.toNonIndexed());
      box.dispose();
      if (p.kind === 'haie') {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy - ry + 0.03, cz), new THREE.Quaternion(), new THREE.Vector3(rx * 2 + 1.2, 1, rz * 2 + 1.2));
        decalM.push(m);
      }
    }
  }

  // Pied des murs de la maison : une ombre douce tout autour.
  const hz = o.house;
  const edges: [number, number, number, number][] = [
    [hz.x0, hz.z0, hz.x1, hz.z0],
    [hz.x1, hz.z0, hz.x1, hz.z1],
    [hz.x1, hz.z1, hz.x0, hz.z1],
    [hz.x0, hz.z1, hz.x0, hz.z0],
  ];
  for (const [ax, az, bx, bz] of edges) {
    const len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len);
    const nx = (bz - az) / len, nz = -(bx - ax) / len;
    const inside = (x: number, z: number) => x > hz.x0 && x < hz.x1 && z > hz.z0 && z < hz.z1;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const mx = ax + (bx - ax) * t, mz = az + (bz - az) * t;
      // Décalée vers l'extérieur de la maison (le signe de la normale dépend du sens du contour).
      const sgn = inside(mx + nx * 0.35, mz + nz * 0.35) ? -1 : 1;
      const x = mx + nx * 0.35 * sgn, z = mz + nz * 0.35 * sgn;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(bx - ax, bz - az));
      decalM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, hz.groundAt(x, z) + 0.025, z), q, new THREE.Vector3(1.6, 1, 1.35)));
    }
  }

  const leafTex = leafTexture();
  disposables.push(leafTex);
  const leafGeo = quadGeometry(leaves);
  const leafMat = toonMat({ vertexColors: true, map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide }, { rim: 0.65, wind: 0.035, billboard: true });
  const canopy = new THREE.Mesh(leafGeo, leafMat);
  canopy.receiveShadow = true;
  // Les panneaux tournés vers la caméra ne portent pas d'ombre : ce sont les formes simples ci-dessous.
  canopy.userData.noShadow = true;
  canopy.name = 'charte-feuillage';
  group.add(canopy);
  disposables.push(leafGeo, leafMat);

  if (blooms.idx.length) {
    // Fleurs des massifs : même panneau tourné vers la caméra que les feuilles, texture de fleur à cinq pétales.
    const flowerTex = flowerTexture();
    const bg = quadGeometry(blooms);
    const bm = toonMat({ vertexColors: true, map: flowerTex, alphaTest: 0.45, side: THREE.DoubleSide }, { rim: 0.4, wind: 0.05, billboard: true });
    const bmesh = new THREE.Mesh(bg, bm);
    bmesh.receiveShadow = true;
    bmesh.userData.noShadow = true;
    bmesh.name = 'charte-massifs';
    group.add(bmesh);
    disposables.push(flowerTex, bg, bm);
  }

  if (trunks.length) {
    const tg = mergeAll(trunks);
    const tm = toonMat({ color: C(PALETTE.ecorce) }, { rim: 0.3 });
    const tmesh = new THREE.Mesh(tg, tm);
    tmesh.castShadow = tmesh.receiveShadow = true;
    group.add(tmesh);
    disposables.push(tg, tm);
  }

  const pg = mergeAll(proxies.map((g) => (g.index ? g.toNonIndexed() : g)));
  const pm = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const shadowProxies = new THREE.Mesh(pg, pm);
  shadowProxies.castShadow = true;
  // Calque 1 : invisibles pour la caméra (aucun dessin), vus par la caméra d'ombre du soleil
  // (`sun.shadow.camera.layers.enable(1)`).
  shadowProxies.layers.set(1);
  shadowProxies.userData.keepShadow = true;
  group.add(shadowProxies);
  disposables.push(pg, pm);

  // Ombres de contact.
  const blob = blobTexture();
  const dg = new THREE.PlaneGeometry(1, 1);
  dg.rotateX(-Math.PI / 2);
  const dm = new THREE.MeshBasicMaterial({ color: C(PALETTE.ombre), alphaMap: blob, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decals = new THREE.InstancedMesh(dg, dm, decalM.length);
  decalM.forEach((m, i) => decals.setMatrixAt(i, m));
  decals.renderOrder = 1;
  group.add(decals);
  disposables.push(blob, dg, dm);

  // Herbe : touffes de 3 brins, plus claires à la pointe.
  const grass = o.grassCount > 0 ? buildGrass(o, rnd) : null;
  if (grass) {
    group.add(grass);
    disposables.push(grass.geometry, grass.material as THREE.Material);
  }
  const flowers = o.flowerCount > 0 ? buildFlowers(o, rnd) : null;
  if (flowers) {
    group.add(flowers);
    disposables.push(flowers.geometry, flowers.material as THREE.Material);
  }

  return {
    group,
    decals,
    shadowProxies,
    grass,
    flowers,
    grassMax: grass?.count ?? 0,
    flowersMax: flowers?.count ?? 0,
    dispose() {
      for (const d of disposables) d.dispose();
      for (const g of trunks) g.dispose();
    },
  };
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Fusion simple de géométries non indexées ou indexées (position + normale).
  let count = 0;
  const parts = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    count += ng.attributes.position.count;
    return ng;
  });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

/** Touffe d'herbe : trois brins effilés, plus clairs à la pointe (attribut aBend : 0 au pied, 1 en haut). */
export function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], bend: number[] = [], idx: number[] = [];
  const root = C(PALETTE.herbeSoleil).lerp(C(PALETTE.feuillage), 0.45), tip = C(PALETTE.herbeSoleil).lerp(C('#E4EBA0'), 0.3);
  const blades = [
    [0, 1, 0.28],
    [2.1, 0.8, 0.22],
    [4.2, 0.9, 0.25],
  ];
  for (const [ang, lean, h] of blades) {
    const base = pos.length / 3;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const w = 0.028;
    const px = -dz * w, pz = dx * w;
    const tipX = dx * 0.06 * lean, tipZ = dz * 0.06 * lean;
    const verts: [number, number, number, number][] = [
      [-px, 0, -pz, 0],
      [px, 0, pz, 0],
      [-px * 0.6 + tipX * 0.4, h * 0.55, -pz * 0.6 + tipZ * 0.4, 0.55],
      [px * 0.6 + tipX * 0.4, h * 0.55, pz * 0.6 + tipZ * 0.4, 0.55],
      [tipX, h, tipZ, 1],
    ];
    for (const [x, y, z, b] of verts) {
      pos.push(x, y, z);
      nor.push(dx * 0.25, 1, dz * 0.25);
      const c = root.clone().lerp(tip, b);
      col.push(c.r, c.g, c.b);
      bend.push(b);
    }
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aBend', new THREE.Float32BufferAttribute(bend, 1));
  g.setIndex(idx);
  g.normalizeNormals();
  return g;
}

function scatter(o: VegetationOptions, rnd: () => number, n: number, place: (x: number, y: number, z: number, i: number) => void): number {
  let made = 0;
  for (let tries = 0; tries < n * 6 && made < n; tries++) {
    const x = o.area.x0 + rnd() * (o.area.x1 - o.area.x0), z = o.area.z0 + rnd() * (o.area.z1 - o.area.z0);
    const y = o.lawnAt(x, z);
    if (y === null) continue;
    place(x, y, z, made++);
  }
  return made;
}

function buildGrass(o: VegetationOptions, rnd: () => number): THREE.InstancedMesh {
  const geo = tuftGeometry();
  const mat = toonMat({ vertexColors: true, side: THREE.DoubleSide }, { rim: 0.2, wind: 0.07, grass: true });
  const mesh = new THREE.InstancedMesh(geo, mat, o.grassCount);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const made = scatter(o, rnd, o.grassCount, (x, y, z, i) => {
    q.setFromAxisAngle(up, rnd() * Math.PI * 2);
    const k = 0.6 + rnd() * 0.5;
    s.set(k, k * (0.7 + rnd() * 0.4), k);
    mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s));
    mesh.setColorAt(i, c.setScalar(0.88 + rnd() * 0.2));
  });
  mesh.count = made;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Fleur vue de dessus : cinq pétales blancs (teintés par instance) et un cœur jaune. */
export function flowerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.beginPath();
    g.ellipse(32 + Math.cos(a) * 13, 32 + Math.sin(a) * 13, 11, 7, a, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ffd25a';
  g.beginPath();
  g.arc(32, 32, 8, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildFlowers(o: VegetationOptions, rnd: () => number): THREE.InstancedMesh {
  const geo = new THREE.PlaneGeometry(0.11, 0.11);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.13, 0);
  const tex = flowerTexture();
  const mat = toonMat({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide }, { rim: 0, wind: 0.02 });
  const mesh = new THREE.InstancedMesh(geo, mat, o.flowerCount);
  const tints = ['#ffffff', '#fff2b8', '#ffc9d6', '#d9cdf7'].map((h) => C(h));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  const made = scatter(o, rnd, o.flowerCount, (x, y, z, i) => {
    e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.5);
    q.setFromEuler(e);
    const k = 0.8 + rnd() * 0.6;
    mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q, s.set(k, k, k)));
    mesh.setColorAt(i, tints[Math.floor(rnd() * tints.length)]);
  });
  mesh.count = made;
  mesh.frustumCulled = false;
  return mesh;
}
