// Herbe et fleurs autour de la caméra. Les pelouses couvrent tout le quartier, mais seules les touffes
// proches comptent à l'écran : le sol est découpé en cases de 4 m, semées une fois (au hasard, toujours de
// la même façon pour une case) puis gardées en mémoire. Quand la caméra change de case, celles du rayon
// sont recopiées, les plus proches d'abord, dans un seul maillage instancié (un seul objet à dessiner).
// Au bord du rayon, les touffes rapetissent jusqu'à disparaître (shader, ENVOL_FADE) : pas de lisière.
import * as THREE from 'three';
import { mulberry32 } from '../game/terrain';
import { PALETTE } from './palette';
import { toonMat, U } from './toon';
import { flowerTexture, tuftGeometry } from './vegetation';

export const CASE = 4;

export interface ChampOptions {
  /** Hauteur de la pelouse en (x, z), ou null (pas de pelouse, ou un objet posé dessus). */
  lawnAt(x: number, z: number): number | null;
  /** Touffes et fleurs par m² de pelouse. */
  herbe: number;
  fleurs: number;
  /** Rayon dessiné autour de la caméra (m). */
  rayon: number;
  /** Nombre maximal d'instances (les cases les plus lointaines sont laissées de côté au-delà). */
  maxHerbe: number;
  maxFleurs: number;
}

interface Case {
  herbe: Float32Array;
  herbeCouleur: Float32Array;
  nh: number;
  fleurs: Float32Array;
  fleursCouleur: Float32Array;
  nf: number;
}

/** Graine d'une case (reproductible). Pure. */
export const graineCase = (i: number, j: number) => ((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995) >>> 0;

/** Cases (i, j) dont le centre est à moins de `r` (+ demi-diagonale) de (x, z), les plus proches d'abord. Pure. */
export function casesProches(x: number, z: number, r: number): [number, number][] {
  const ci = Math.floor(x / CASE), cj = Math.floor(z / CASE);
  const n = Math.ceil(r / CASE) + 1;
  const out: [number, number, number][] = [];
  const lim = r + CASE * 0.7072;
  for (let j = cj - n; j <= cj + n; j++)
    for (let i = ci - n; i <= ci + n; i++) {
      const d = Math.hypot((i + 0.5) * CASE - x, (j + 0.5) * CASE - z);
      if (d <= lim) out.push([i, j, d]);
    }
  out.sort((a, b) => a[2] - b[2]);
  return out.map(([i, j]) => [i, j]);
}

export interface ChampHerbe {
  group: THREE.Group;
  herbe: THREE.InstancedMesh;
  fleurs: THREE.InstancedMesh;
  /** À chaque image : centre (la caméra) et hauteur au-dessus du sol. */
  update(x: number, z: number, hauteur: number): void;
  dispose(): void;
}

export function buildChampHerbe(o: ChampOptions): ChampHerbe {
  const group = new THREE.Group();
  const tuft = tuftGeometry();
  const herbeMat = toonMat({ vertexColors: true, side: THREE.DoubleSide }, { rim: 0.2, wind: 0.07, grass: true, fade: true });
  const herbe = new THREE.InstancedMesh(tuft, herbeMat, o.maxHerbe);
  herbe.count = 0;
  herbe.frustumCulled = false;
  herbe.receiveShadow = true;
  herbe.userData.noShadow = true;
  herbe.name = 'charte-herbe';
  herbe.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  herbe.setColorAt(0, new THREE.Color(1, 1, 1));
  herbe.instanceColor!.setUsage(THREE.DynamicDrawUsage);

  const fleurGeo = new THREE.PlaneGeometry(0.11, 0.11);
  fleurGeo.rotateX(-Math.PI / 2);
  fleurGeo.translate(0, 0.13, 0);
  const fleurTex = flowerTexture();
  const fleurMat = toonMat({ map: fleurTex, alphaTest: 0.5, side: THREE.DoubleSide }, { rim: 0, wind: 0.02, fade: true });
  const fleurs = new THREE.InstancedMesh(fleurGeo, fleurMat, o.maxFleurs);
  fleurs.count = 0;
  fleurs.frustumCulled = false;
  fleurs.userData.noShadow = true;
  fleurs.name = 'charte-fleurs';
  fleurs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fleurs.setColorAt(0, new THREE.Color(1, 1, 1));
  fleurs.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  group.add(herbe, fleurs);

  const tints = ['#ffffff', '#fff2b8', '#ffc9d6', '#d9cdf7'].map((h) => new THREE.Color(h));
  void PALETTE;
  const cache = new Map<number, Case>();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), e = new THREE.Euler();

  /** Sème une case (une fois). */
  const semer = (i: number, j: number): Case => {
    const key = (i + 4096) * 8192 + (j + 4096);
    const known = cache.get(key);
    if (known) return known;
    const rnd = mulberry32(graineCase(i, j));
    const nTry = Math.round(o.herbe * CASE * CASE);
    const hm: number[] = [], hc: number[] = [];
    for (let k = 0; k < nTry; k++) {
      const x = (i + rnd()) * CASE, z = (j + rnd()) * CASE;
      // Gazon : touffes de 8 à 18 cm (une mésange de 12 cm voit encore par-dessus).
      const rot = rnd() * Math.PI * 2, kk = 0.6 + rnd() * 0.5, ky = (0.7 + rnd() * 0.4) * 0.58, shade = 0.88 + rnd() * 0.2;
      const y = o.lawnAt(x, z);
      if (y === null) continue;
      q.setFromAxisAngle(up, rot);
      m.compose(p.set(x, y, z), q, s.set(kk, kk * ky, kk));
      hm.push(...m.elements);
      hc.push(shade, shade, shade);
    }
    const nfTry = Math.round(o.fleurs * CASE * CASE);
    const fm: number[] = [], fc: number[] = [];
    for (let k = 0; k < nfTry; k++) {
      const x = (i + rnd()) * CASE, z = (j + rnd()) * CASE;
      e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.5);
      const kk = 0.8 + rnd() * 0.6;
      const t = tints[Math.floor(rnd() * tints.length)];
      const y = o.lawnAt(x, z);
      if (y === null) continue;
      q.setFromEuler(e);
      m.compose(p.set(x, y, z), q, s.set(kk, kk, kk));
      fm.push(...m.elements);
      fc.push(t.r, t.g, t.b);
    }
    const c: Case = {
      herbe: new Float32Array(hm),
      herbeCouleur: new Float32Array(hc),
      nh: hm.length / 16,
      fleurs: new Float32Array(fm),
      fleursCouleur: new Float32Array(fc),
      nf: fm.length / 16,
    };
    cache.set(key, c);
    return c;
  };

  let lastI = NaN, lastJ = NaN;
  const remplir = (x: number, z: number) => {
    const hM = herbe.instanceMatrix.array as Float32Array, hC = herbe.instanceColor!.array as Float32Array;
    const fM = fleurs.instanceMatrix.array as Float32Array, fC = fleurs.instanceColor!.array as Float32Array;
    let nh = 0, nf = 0;
    for (const [i, j] of casesProches(x, z, o.rayon)) {
      const c = semer(i, j);
      if (c.nh && nh + c.nh <= o.maxHerbe) {
        hM.set(c.herbe, nh * 16);
        hC.set(c.herbeCouleur, nh * 3);
        nh += c.nh;
      }
      if (c.nf && nf + c.nf <= o.maxFleurs) {
        fM.set(c.fleurs, nf * 16);
        fC.set(c.fleursCouleur, nf * 3);
        nf += c.nf;
      }
    }
    herbe.count = nh;
    fleurs.count = nf;
    for (const im of [herbe, fleurs]) {
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, im.count * 16);
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor!.clearUpdateRanges();
      im.instanceColor!.addUpdateRange(0, im.count * 3);
      im.instanceColor!.needsUpdate = true;
    }
  };

  return {
    group,
    herbe,
    fleurs,
    update(x, z, hauteur) {
      // Vu de haut, les touffes ne se voient plus : on ne les dessine pas.
      group.visible = hauteur < 28;
      U.uFadeC.value.set(x, 0, z);
      U.uFadeR.value = o.rayon;
      const i = Math.floor(x / CASE), j = Math.floor(z / CASE);
      if (i === lastI && j === lastJ) return;
      lastI = i;
      lastJ = j;
      remplir(x, z);
    },
    dispose() {
      tuft.dispose();
      herbeMat.dispose();
      fleurGeo.dispose();
      fleurTex.dispose();
      fleurMat.dispose();
      herbe.dispose();
      fleurs.dispose();
      cache.clear();
    },
  };
}
