// Carte « montagne » en style standard (téléphone, PC sans graphismes réalistes) :
//   - relief coloré selon l'altitude et la pente (prairie fleurie, alpage, éboulis, rochers, névés et neige) ;
//   - forêt d'épicéas et de mélèzes jusqu'à la limite des arbres, pins rabougris au-dessus, blocs de rocher ;
//   - ciel en dégradé, crêtes lointaines bleutées, quelques nuages qui dérivent.
// Tout est en instances (InstancedMesh) : quelques appels de dessin seulement, adapté aux téléphones.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { montagneHeight, mulberry32, valueNoise, WORLD_RADIUS } from './terrain';
import { addDetail } from './detail';

/** Limite des arbres (m) et altitude des neiges (m). */
export const TREE_LINE = 48;
export const SNOW_LINE = 70;

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
const mix = (a: RGB, b: RGB, t: number): RGB => {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const C = {
  prairie: hex('#6f9b3f'),
  prairieClaire: hex('#97b24c'),
  alpage: hex('#8a9550'),
  alpageSec: hex('#a39a62'),
  eboulis: hex('#aaa293'),
  roche: hex('#9a948a'),
  rocheSombre: hex('#7a746c'),
  neige: hex('#f3f6fa'),
  neigeOmbre: hex('#d9e2ee'),
  chemin: hex('#b59f78'),
};

/**
 * Couleur du sol (fonction pure) selon l'altitude `y`, la pente (`ny` = composante verticale de la normale)
 * et la position (variations douces : taches de fleurs, herbe sèche, névés).
 */
export function montagneColor(x: number, y: number, z: number, ny: number): RGB {
  const n1 = valueNoise(x * 0.05, z * 0.05);
  const n2 = valueNoise(x * 0.17 + 9, z * 0.17 - 4);
  const steep = ny < 0.64;
  // Neige au-dessus de la limite (moins sur les pentes raides où elle ne tient pas).
  const snowY = SNOW_LINE + (n1 - 0.5) * 16 + (steep ? 8 : 0);
  if (y > snowY) return mix(C.neige, C.neigeOmbre, (1 - ny) * 1.6 + n2 * 0.2);
  if (steep) return mix(C.roche, C.rocheSombre, n2 * 0.8 + (0.64 - ny) * 1.5);
  if (ny < 0.74) return mix(C.eboulis, C.alpageSec, n2 * 0.6 + (ny - 0.64) * 4);
  if (y > TREE_LINE + 8) return mix(C.alpage, C.alpageSec, n1 * 1.2 + (y - TREE_LINE) / 60);
  // Prairie de la vallée : vert franc, taches plus claires (fleurs, herbe sèche).
  let c = mix(C.prairie, C.prairieClaire, n1 * 0.9 + n2 * 0.3 - 0.25);
  c = mix(c, C.alpage, (y - 18) / 40);
  return c;
}

/** Un arbre ou un rocher de la montagne. */
export interface MontagneProp {
  kind: 'epicea' | 'meleze' | 'pin' | 'rocher';
  x: number;
  y: number;
  z: number;
  s: number;
  rot: number;
}

/** Forêt et rochers (fonction pure, reproductible) : bosquets selon un bruit, pas sur les pentes raides. */
export function montagnePlacements(count: number): MontagneProp[] {
  const rnd = mulberry32(0x6d07a9e);
  const out: MontagneProp[] = [];
  const R = WORLD_RADIUS * 1.15;
  let tries = 0;
  let rocks = 0;
  while (out.length < count && tries < count * 40) {
    tries++;
    const x = (rnd() * 2 - 1) * R;
    const z = (rnd() * 2 - 1) * R;
    const r = Math.hypot(x, z);
    if (r > R || r < 14) continue; // dégagé autour du point de départ
    const y = montagneHeight(x, z);
    const slope = Math.max(Math.abs(montagneHeight(x + 2, z) - y), Math.abs(montagneHeight(x, z + 2) - y)) / 2;
    const forest = valueNoise(x * 0.018 + 40, z * 0.018 - 13);
    const rot = rnd() * Math.PI * 2;
    if (rnd() < 0.16) {
      // Rochers (un sur cinq environ) : partout sauf dans la neige, surtout sur les pentes et en altitude.
      if (rocks >= count * 0.2 || y > SNOW_LINE + 10 || (slope < 0.25 && y < 20 && rnd() < 0.6)) continue;
      rocks++;
      out.push({ kind: 'rocher', x, y, z, s: 0.6 + rnd() * 2.2, rot });
      continue;
    }
    if (slope > 0.75 || y > TREE_LINE + 10) continue;
    // Bosquets : plus denses là où le bruit « forêt » est haut ; clairsemés près de la limite des arbres.
    const lisiere = Math.min(1, Math.max(0, (TREE_LINE + 10 - y) / 16));
    if (rnd() > (forest - 0.26) * 3 * lisiere) continue;
    const s = 0.75 + rnd() * 0.65;
    const kind = y > TREE_LINE - 4 ? 'pin' : rnd() < 0.24 ? 'meleze' : 'epicea';
    out.push({ kind, x, y, z, s: kind === 'pin' ? s * 0.55 : s, rot });
  }
  return out;
}

/** Épicéa low-poly : tronc + 4 étages de branches (cônes), couleurs par sommet (plus clair au bout). */
function coniferGeometry(foliage: string, tip: string, tiers = 4): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c0: string, c1: string, y0: number, y1: number) => {
    const a = new THREE.Color(c0);
    const b = new THREE.Color(c1);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.copy(a).lerp(b, Math.min(1, Math.max(0, (pos.getY(i) - y0) / (y1 - y0))));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const trunk = new THREE.CylinderGeometry(0.16, 0.28, 3, 5);
  trunk.translate(0, 1.5, 0);
  parts.push(paint(trunk, '#4a3424', '#5c4330', 0, 3));
  for (let k = 0; k < tiers; k++) {
    const w = 2.6 * (1 - k / (tiers + 0.6));
    const h = 4.2 - k * 0.45;
    const cone = new THREE.ConeGeometry(w, h, 7, 1);
    cone.rotateY(k * 0.7);
    const yb = 2.2 + k * 2.3;
    cone.translate(0, yb + h / 2, 0);
    parts.push(paint(cone, foliage, tip, yb, yb + h));
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  g.computeVertexNormals();
  for (const p of parts) p.dispose();
  return g;
}

function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(1, 1).toNonIndexed();
  const pos = g.attributes.position;
  const rnd = mulberry32(77);
  const jit = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (!jit.has(key)) jit.set(key, 0.78 + rnd() * 0.4);
    const k = jit.get(key)!;
    pos.setXYZ(i, pos.getX(i) * k * 1.2, Math.max(-0.4, pos.getY(i) * k * 0.75), pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export interface MontagneExtras {
  update(dt: number, camera?: THREE.Camera): void;
}

/**
 * Construit la carte montagne (style standard) : couleurs du relief, arbres et rochers instanciés,
 * ciel, crêtes lointaines, nuages. `ground` est le maillage du relief déjà construit.
 */
export function buildMontagne(
  scene: THREE.Scene,
  ground: THREE.Mesh,
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { mobile: boolean },
): MontagneExtras {
  // --- Relief : couleurs par sommet (facettes nettes, l'ombrage suit le relief).
  const geo = ground.geometry as THREE.BufferGeometry;
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) {
    ground.geometry = track(flat);
    geo.dispose();
  }
  flat.computeVertexNormals();
  const pos = flat.attributes.position;
  const nor = flat.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    // Une couleur par facette (style low-poly), prise au centre du triangle.
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const c = montagneColor(x, y, z, nor.getY(i));
    for (let k = 0; k < 3; k++) col.set(c, (i + k) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const groundMat = ground.material as THREE.MeshLambertMaterial;
  groundMat.color.set('#ffffff');
  groundMat.vertexColors = true;
  groundMat.flatShading = true;
  groundMat.needsUpdate = true;

  // --- Lumière plus « altitude » : ciel bleu franc, soleil chaud et rasant qui dessine les crêtes.
  scene.traverse((o) => {
    const h = o as THREE.HemisphereLight;
    if (h.isHemisphereLight) {
      h.color.set('#cfe3ff');
      h.groundColor.set('#8a7a5c');
      h.intensity = 1.25;
    }
    const d = o as THREE.DirectionalLight;
    if (d.isDirectionalLight) {
      d.color.set('#fff1d6');
      d.intensity = 1.7;
      d.position.set(-120, 95, -70);
    }
  });
  const horizon = new THREE.Color('#cfe4f5');
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, 140, 880);

  // --- Ciel en dégradé (dôme, sans brouillard).
  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color('#3f86d8') }, bottom: { value: horizon.clone() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = normalize(vP).y; gl_FragColor = vec4(mix(bottom, top, pow(clamp(h*1.4+0.05,0.0,1.0),0.7)), 1.0); }',
    }),
  );
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(950, 24, 12)), skyMat);
  sky.name = 'ciel-degrade'; // l'heure et la météo (ciel.ts) font varier ses couleurs
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // --- Crêtes lointaines : deux couronnes de sommets bleutés, de plus en plus pâles (profondeur).
  for (const [R, h, color, seed] of [
    [760, 230, '#8fa7c2', 3],
    [900, 300, '#aec0d6', 9],
  ] as const) {
    const n = 96;
    const verts: number[] = [];
    const rnd = mulberry32(seed);
    const peaks: number[] = [];
    for (let i = 0; i <= n; i++) peaks.push(i === n ? peaks[0] : h * (0.35 + 0.65 * (valueNoise(i * 0.35 + seed, seed) * 0.7 + rnd() * 0.3)));
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const p = (a: number, y: number) => [Math.cos(a) * R, y, Math.sin(a) * R];
      verts.push(...p(a0, -40), ...p(a1, -40), ...p(a1, peaks[i + 1]), ...p(a0, -40), ...p(a1, peaks[i + 1]), ...p(a0, peaks[i]));
    }
    const g = track(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const m = new THREE.Mesh(g, track(new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide })));
    m.renderOrder = -9;
    scene.add(m);
  }

  // --- Arbres et rochers instanciés.
  const props = montagnePlacements(opts.mobile ? 1100 : 1800);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const kinds: [MontagneProp['kind'], THREE.BufferGeometry, string][] = [
    ['epicea', coniferGeometry('#1f4a2c', '#3f7146'), '#ffffff'],
    ['meleze', coniferGeometry('#4f7a35', '#9db45a', 5), '#ffffff'],
    ['pin', coniferGeometry('#2d5232', '#5b7f4a', 3), '#ffffff'],
    ['rocher', rockGeometry(), '#8b8884'],
  ];
  const rnd = mulberry32(4242);
  for (const [kind, g, base] of kinds) {
    track(g);
    const list = props.filter((p) => p.kind === kind);
    if (!list.length) continue;
    const mat = track(
      addDetail(new THREE.MeshLambertMaterial({ color: base, vertexColors: kind !== 'rocher', flatShading: true }), {
        kind: kind === 'rocher' ? 'roche' : 'feuillage',
      }),
    );
    const inst = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y - (kind === 'rocher' ? 0.15 * p.s : 0.2), p.z);
      dummy.rotation.set(0, p.rot, kind === 'rocher' ? (rnd() - 0.5) * 0.3 : (rnd() - 0.5) * 0.05);
      const sv = kind === 'rocher' ? p.s : p.s * (0.9 + rnd() * 0.25);
      dummy.scale.set(p.s, sv, p.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      // Nuances d'un arbre à l'autre ; rochers plus clairs en altitude.
      const v = 0.85 + rnd() * 0.3;
      tint.setRGB(v, v * (kind === 'rocher' ? 1 : 0.97 + rnd() * 0.06), v * (kind === 'rocher' ? 1.02 : 0.95));
      inst.setColorAt(i, tint);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  }

  // --- Nuages : petits amas blancs qui dérivent lentement autour des sommets.
  const cloudGeo = track(new THREE.IcosahedronGeometry(1, 1));
  const cloudMat = track(new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#7d8a99', flatShading: true }));
  const nPuffs = 5;
  const nClouds = opts.mobile ? 7 : 11;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, nClouds * nPuffs);
  const cloudState = Array.from({ length: nClouds }, (_, i) => {
    const r = mulberry32(900 + i);
    return {
      a: r() * Math.PI * 2,
      r: 170 + r() * 160,
      y: 95 + r() * 35,
      speed: 0.004 + r() * 0.006,
      puffs: Array.from({ length: nPuffs }, () => [(r() - 0.5) * 34, (r() - 0.3) * 6, (r() - 0.5) * 16, 7 + r() * 9]),
    };
  });
  const placeClouds = () => {
    let k = 0;
    for (const c of cloudState) {
      const cx = Math.cos(c.a) * c.r;
      const cz = Math.sin(c.a) * c.r;
      for (const [dx, dy, dz, s] of c.puffs) {
        dummy.position.set(cx + dx, c.y + dy, cz + dz);
        dummy.rotation.set(0, c.a, 0);
        dummy.scale.set(s * 1.4, s * 0.7, s);
        dummy.updateMatrix();
        clouds.setMatrixAt(k++, dummy.matrix);
      }
    }
    clouds.instanceMatrix.needsUpdate = true;
  };
  placeClouds();
  clouds.frustumCulled = false;
  scene.add(clouds);

  let cloudTimer = 0;
  return {
    update(dt, camera) {
      for (const c of cloudState) c.a += c.speed * dt;
      cloudTimer += dt;
      if (cloudTimer > 0.2) {
        cloudTimer = 0;
        placeClouds();
      }
      // Le ciel et les crêtes lointaines suivent la caméra (toujours à l'horizon).
      if (camera) sky.position.copy(camera.position);
    },
  };
}
