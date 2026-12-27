// Herbe du mode réaliste : touffes de brins courbés autour de la caméra, en tuiles recyclées quand elle avance.
// Leur couleur est celle de la prairie dessous (HERBE_GLSL), leur hauteur varie par plaques, le vent passe en vagues.
import * as THREE from 'three';
import { mulberry32, valueNoise } from './terrain';
import { HERBE_GLSL } from './solRealiste';
import type { WorldInfo } from './world';

export interface GrassLook {
  base: string;
  tip: string;
  dry: number;
  /** Touffes au m². */
  density: number;
  /** Hauteur des brins (m), minimum et maximum. */
  height: [number, number];
  /** Fleurs des champs (part des touffes, 0..1). */
  flowers?: number;
}

const TILE = 6;
/** Part des touffes gardée au loin, et distances (m) où elles commencent et finissent de s'éclaircir. */
const KEEP = 0.16;
const NEAR = 6;
const FAR = 28;

/** Part des touffes dessinées à cette distance (m). Pure, testée. */
export function keep(dist: number): number {
  const t = Math.min(1, Math.max(0, (dist - NEAR) / (FAR - NEAR)));
  return 1 + (KEEP - 1) * t * t * (3 - 2 * t);
}

const FLOWERS = ['#f4f1e6', '#f2c738', '#d8d4f0', '#e8e2d0', '#c94f3d'];

export function buildGrass(
  scene: THREE.Scene,
  world: WorldInfo,
  look: GrassLook & { sandBelow?: number; snowAbove?: number },
  o: { uTime: { value: number }; noise: THREE.Texture; track: <T extends { dispose(): void }>(x: T) => T; lite?: boolean },
) {
  const { track } = o;
  // 72 m de côté ; qualité Normale (téléphone) : 36 m, touffes plus simples et moins serrées.
  const TILES = o.lite ? 6 : 12;
  const SPAN = (TILE * TILES) / 2;
  const BLADES = o.lite ? 3 : 5;
  // Une touffe : cinq brins de tailles et d'inclinaisons différentes (repère : hauteur 1).
  const rnd0 = mulberry32(5);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const SEG = o.lite ? 2 : 3;
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + rnd0() * 1.1;
    const cx = Math.cos(a), cz = Math.sin(a);
    const h = 0.6 + rnd0() * 0.4;
    const lean = 0.12 + rnd0() * 0.3;
    const off = 0.03 + rnd0() * 0.12;
    const w = (0.011 + rnd0() * 0.006) * (o.lite ? 1.6 : 1);
    const s = pos.length / 3;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG;
      const out = off + lean * t * t;
      const ww = w * (1 - t * 0.9);
      const y = h * t * (1 - 0.12 * t);
      pos.push(cx * out - cz * ww, y, cz * out + cx * ww, cx * out + cz * ww, y, cz * out - cx * ww);
      uv.push(0, t, 1, t);
      // Normale surtout vers le ciel : l'herbe s'éclaire comme le sol, avec un peu de volume.
      for (let k = 0; k < 2; k++) nor.push(cx * 0.35, 0.93, cz * 0.35);
      if (i < SEG) idx.push(s + i * 2, s + i * 2 + 1, s + i * 2 + 2, s + i * 2 + 1, s + i * 2 + 3, s + i * 2 + 2);
    }
  }
  const g = track(new THREE.BufferGeometry());
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);

  const density = Math.round(TILE * TILE * look.density * (o.lite ? 0.4 : 1));
  const uEye = { value: new THREE.Vector3() };
  const mat = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, side: THREE.DoubleSide }));
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: o.uTime,
      uEye,
      tBruit: { value: o.noise },
      uOmbre: { value: new THREE.Color(look.base) },
      uSoleil: { value: new THREE.Color(look.tip) },
      uSec: { value: look.dry },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uEye; uniform sampler2D tBruit; varying float vHaut; varying vec2 vPied; varying float vAlea;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float dist = distance(ip.xz, uEye.xz);
        // Vagues de vent : une rafale qui traverse la prairie, plus un frisson propre à chaque touffe.
        float rafale = textureLod(tBruit, ip.xz / 46.0 - vec2(uTime * 0.055, uTime * 0.024), 1.0).r;
        float plie = (rafale * rafale * 0.75 + 0.07 * sin(uTime * 4.0 + ip.x * 3.1 + ip.z * 2.3)) * uv.y * uv.y;
        transformed.xz += transpose(mat2(instanceMatrix[0].xz / max(length(instanceMatrix[0].xz), 1e-4), instanceMatrix[2].xz / max(length(instanceMatrix[2].xz), 1e-4))) * vec2(0.8, 0.36) * plie * 0.6;
        // Au loin les brins s'élargissent (ils se couvrent au lieu de scintiller), puis s'enfoncent dans le sol.
        transformed.xz *= 1.0 + smoothstep(6.0, ${SPAN.toFixed(1)}, dist) * 1.9;
        transformed.y *= 1.0 - smoothstep(${(SPAN * 0.62).toFixed(1)}, ${(SPAN - 2).toFixed(1)}, dist);
        // De moins en moins de touffes avec la distance (même règle que la fonction keep).
        float garde = mix(1.0, ${KEEP}, smoothstep(${NEAR}.0, ${FAR}.0, dist));
        transformed.y *= 1.0 - smoothstep(garde - 0.06, garde, float(gl_InstanceID) / ${density.toFixed(1)});
        vHaut = uv.y; vPied = ip.xz;
        vAlea = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D tBruit; uniform vec3 uOmbre; uniform vec3 uSoleil; uniform float uSec; varying float vHaut; varying vec2 vPied; varying float vAlea;\n${HERBE_GLSL}`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = herbeCouleur(tBruit, vPied, uOmbre, uSoleil, uSec) * mix(0.42, 1.5, vHaut) * mix(0.8, 1.22, vAlea);')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(1.1, 1.15, 0.5) * vHaut * (0.04 + 0.4 * pow(clamp(dot(-geometryViewDir, directLight.direction), 0.0, 1.0), 4.0));
        #endif`,
      );
  };

  // Fleurs : une petite corolle au bout d'une tige invisible, à la hauteur de l'herbe.
  const fg = track(new THREE.CircleGeometry(1, 6));
  fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position;
  for (let i = 1; i < fp.count; i++) fp.setY(i, 0.35);
  const fmat = track(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }));

  const nf = Math.round(density * (look.flowers ?? 0));
  interface Tile {
    grass: THREE.InstancedMesh;
    flowers: THREE.InstancedMesh | null;
    ti: number;
    tj: number;
    /** Touffes plantées dans la tuile. */
    n: number;
  }
  const tiles: Tile[] = [];
  for (let i = 0; i < TILES * TILES; i++) {
    const grass = new THREE.InstancedMesh(g, mat, density);
    grass.receiveShadow = true;
    grass.count = 0;
    const flowers = nf ? new THREE.InstancedMesh(fg, fmat, nf) : null;
    for (const m of [grass, flowers]) {
      if (!m) continue;
      m.count = 0;
      m.userData.noWeb = m.userData.pbr = true;
      m.raycast = () => {};
      scene.add(m);
    }
    tiles.push({ grass, flowers, ti: 1e9, tj: 1e9, n: 0 });
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  const color = new THREE.Color();
  const fill = (t: Tile, ti: number, tj: number) => {
    t.ti = ti;
    t.tj = tj;
    const rnd = mulberry32(((ti * 73856093) ^ (tj * 19349663)) >>> 0);
    // Relief de la tuile : une grille de 1,5 m interpolée (au lieu d'un calcul de relief par brin).
    const N = 5;
    const step = TILE / (N - 1);
    const hs = new Float32Array(N * N);
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) hs[b * N + a] = world.groundAt(ti * TILE + a * step, tj * TILE + b * step);
    let n = 0;
    let f = 0;
    for (let k = 0; k < density; k++) {
      const u = rnd(), v = rnd(), hh = rnd(), rot = rnd() * Math.PI * 2, kf = rnd(), kc = rnd();
      const x = (ti + u) * TILE;
      const z = (tj + v) * TILE;
      let y: number;
      if (world.grassAt) {
        const gy = world.grassAt(x, z);
        if (gy === null) continue;
        y = gy;
      } else {
        if (world.noGrass?.(x, z)) continue;
        const a = Math.min(N - 2, Math.floor(u * (N - 1))), b = Math.min(N - 2, Math.floor(v * (N - 1)));
        const fa = u * (N - 1) - a, fb = v * (N - 1) - b;
        const h00 = hs[b * N + a], h10 = hs[b * N + a + 1], h01 = hs[(b + 1) * N + a], h11 = hs[(b + 1) * N + a + 1];
        if (Math.hypot(h10 - h00, h01 - h00) > step * 0.62) continue; // pente raide : roche
        y = (h00 * (1 - fa) + h10 * fa) * (1 - fb) + (h01 * (1 - fa) + h11 * fa) * fb;
      }
      const patch = valueNoise(x * 0.11 + 50, z * 0.11) * 0.65 + valueNoise(x * 0.45, z * 0.45) * 0.35;
      if (look.snowAbove && y > look.snowAbove - 8 - patch * 12) continue;
      if (look.sandBelow && y < look.sandBelow + 0.6 - patch * 1.4 + hh * 0.6) continue;
      const h = (look.height[0] + (look.height[1] - look.height[0]) * patch * patch * 1.5) * (0.65 + hh * 0.7);
      q.setFromAxisAngle(up, rot);
      const w = 0.35 + h * 1.3;
      m4.compose(p.set(x, y - 0.015, z), q, sc.set(w, h, w));
      t.grass.setMatrixAt(n++, m4);
      if (t.flowers && kf < (look.flowers ?? 0) * 2 * patch && f < nf) {
        const s = 0.012 + kc * 0.014;
        m4.compose(p.set(x, y + h * 0.9, z), q, sc.set(s, s, s));
        t.flowers.setMatrixAt(f, m4);
        // Une même espèce par plaque.
        const sp = Math.floor(valueNoise(x * 0.09 + 7, z * 0.09 + 3) * 1.6 * FLOWERS.length + kc * 0.8) % FLOWERS.length;
        t.flowers.setColorAt(f++, color.set(FLOWERS[sp]));
      }
    }
    t.n = n;
    for (const [m, c] of [[t.grass, n], [t.flowers, f]] as const) {
      if (!m) continue;
      m.count = c;
      m.visible = c > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      if (c) m.computeBoundingSphere();
    }
  };

  let lastI = 1e9;
  let lastJ = 1e9;
  let todo: [number, number][] = [];
  let first = true;
  return {
    update(cam: THREE.Vector3) {
      uEye.value.copy(cam);
      const ci = Math.floor(cam.x / TILE);
      const cj = Math.floor(cam.z / TILE);
      const half = TILES / 2;
      const inside = (i: number, j: number) => i >= ci - half && i < ci + half && j >= cj - half && j < cj + half;
      if (ci !== lastI || cj !== lastJ) {
        // Tuiles à faire pousser, les plus proches d'abord.
        lastI = ci;
        lastJ = cj;
        const have = new Set(tiles.map((t) => `${t.ti},${t.tj}`));
        todo = [];
        for (let a = -half; a < half; a++) for (let b = -half; b < half; b++) if (!have.has(`${ci + a},${cj + b}`)) todo.push([ci + a, cj + b]);
        todo.sort((A, B) => Math.hypot(A[0] - ci, A[1] - cj) - Math.hypot(B[0] - ci, B[1] - cj));
      }
      // Quelques tuiles par image : pas d'à-coup en vol rapide.
      let budget = first ? 1e9 : o.lite ? 1 : 3;
      first = false;
      while (todo.length && budget-- > 0) {
        const [i, j] = todo.shift()!;
        const free = tiles.find((t) => !inside(t.ti, t.tj));
        if (free) fill(free, i, j);
      }
      // Tuiles lointaines : seulement les touffes qui restent visibles.
      for (const t of tiles) {
        const dx = Math.max(0, Math.abs(cam.x - (t.ti + 0.5) * TILE) - TILE / 2);
        const dz = Math.max(0, Math.abs(cam.z - (t.tj + 0.5) * TILE) - TILE / 2);
        t.grass.count = Math.min(t.n, Math.ceil(density * keep(Math.hypot(dx, dz))));
      }
    },
    dispose() {
      for (const t of tiles) {
        t.grass.dispose();
        t.flowers?.dispose();
      }
    },
  };
}
