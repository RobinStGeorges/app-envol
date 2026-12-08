// Chat tigré gris modélisé dans Blender (blender/build_chat.py), chargé depuis un .glb :
//   - fourrure en coques (« shell fur ») : la peau est redessinée N fois, gonflée le long des normales ;
//     sur chaque coque, un motif de poils (cellules 3D) est découpé, plus fin vers la pointe. Le canal alpha
//     des couleurs de sommets porte la longueur du poil (0 sur les yeux et la truffe, ras sur le museau) ;
//   - animation procédurale pilotée par l'état de la marche : pas (allure latérale), galop, saut, attente
//     (queue qui ondule, tête qui regarde autour).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BirdSpec } from '../lib/catalog';
import type { BirdModel } from './bird';
import { skinnedBounds } from './gltfBird';

/** Repère du modèle (glTF) : avant = -Z, haut = +Y, droite = +X. */
const AXE_X = new THREE.Vector3(1, 0, 0); // bascule avant/arrière (pattes, queue, colonne)
const AXE_Y = new THREE.Vector3(0, 1, 0); // rotation gauche/droite (tête, queue)
const AXE_Z = new THREE.Vector3(0, 0, 1);
const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const fract = (v: number) => v - Math.floor(v);
const smooth = (t: number) => t * t * (3 - 2 * t);

interface Os {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  parentRest: THREE.Quaternion;
  parentRestInv: THREE.Quaternion;
}

const _q = new THREE.Quaternion();
const _t = new THREE.Quaternion();
/** Rotation d'un os autour d'axes du modèle, exprimée dans le repère de repos de son parent. */
function rotate(o: Os | null, rots: [THREE.Vector3, number][]) {
  if (!o) return;
  _q.identity();
  for (const [axis, angle] of rots) _q.multiply(_t.setFromAxisAngle(axis, angle));
  o.bone.quaternion.copy(o.parentRestInv).multiply(_q).multiply(o.parentRest).multiply(o.rest);
}

/** Réglages de la fourrure selon l'appareil. */
const FUR = {
  pc: { shells: 16, length: 0.012, density: 560 },
  mobile: { shells: 7, length: 0.011, density: 420 },
};

/** Matériau d'une coque de fourrure (t = 0 : peau sous le poil, 1 : pointe). */
function furMaterial(t: number, cfg: (typeof FUR)['pc']): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  m.name = t === 0 ? 'Fourrure (peau)' : 'Fourrure (coque)';
  m.customProgramCacheKey = () => 'envol-fourrure';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uShell = { value: t };
    sh.uniforms.uLen = { value: cfg.length };
    sh.uniforms.uDensity = { value: cfg.density };
    // Poil couché vers l'arrière et un peu vers le bas (repère du modèle : arrière = +Z).
    sh.uniforms.uComb = { value: new THREE.Vector3(0, -0.35, 0.9) };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uShell;\nuniform float uLen;\nuniform vec3 uComb;\nattribute float fur;\nvarying vec3 vRest;\nvarying float vFur;',
      )
      .replace(
        '#include <begin_vertex>',
        // Gonflement avant le squelette : la coque suit les os comme la peau.
        '#include <begin_vertex>\nvRest = position;\nvFur = fur;\nfloat furH = uShell * uLen * fur;\ntransformed += normal * furH + uComb * furH * uShell * 0.6;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uShell;
uniform float uDensity;
varying vec3 vRest;
varying float vFur;
float furHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uShell > 0.0) {
  if (vFur < 0.02) discard;
  vec3 q = vRest * uDensity;
  vec3 cell = floor(q);
  float rnd = furHash(cell);
  float len = mix(0.45, 1.0, rnd);              // poils de longueurs différentes
  if (uShell > len) discard;
  float rad = 0.62 * (1.0 - uShell / len) + 0.06; // poil effilé vers la pointe
  vec3 f = fract(q) - 0.5;
  if (length(f) > rad) discard;
  diffuseColor.rgb *= mix(0.95, 1.08, furHash(cell + 7.0)); // chaque poil a sa nuance
}
// Racine sombre, pointe plus claire (poils « agouti » du tigré) ; la peau sous le poil est sombre.
diffuseColor.rgb *= mix(0.42, 1.18, uShell);`,
      );
  };
  return m;
}

export async function loadGltfChat(
  spec: BirdSpec,
  url: string,
  opts: { radius: number; detail: 'pc' | 'mobile' },
): Promise<BirdModel> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;
  const cfg = FUR[opts.detail];
  const disposables: { dispose(): void }[] = [];

  const furMeshes: THREE.SkinnedMesh[] = [];
  model.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.frustumCulled = false;
    const g = m.geometry;
    disposables.push(g);
    // Couleurs RGBA : l'alpha est la longueur du poil, pas une transparence.
    const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (col && col.itemSize === 4) {
      const n = col.count;
      const rgb = new Float32Array(n * 3);
      const fur = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        rgb[i * 3] = col.getX(i);
        rgb[i * 3 + 1] = col.getY(i);
        rgb[i * 3 + 2] = col.getZ(i);
        fur[i] = col.getW(i);
      }
      g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      g.setAttribute('fur', new THREE.BufferAttribute(fur, 1));
    }
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const sm = mat as THREE.MeshStandardMaterial;
      sm.metalness = 0;
      sm.metalnessMap = null;
      disposables.push(mat);
      if (sm.map) disposables.push(sm.map);
    }
    if (norm((m.material as THREE.Material).name) === 'fourrure' && (m as THREE.SkinnedMesh).isSkinnedMesh) furMeshes.push(m as THREE.SkinnedMesh);
  });

  // Fourrure : la peau prend le matériau t = 0, puis N coques partagent la géométrie et le squelette.
  for (const mesh of furMeshes) {
    if (!mesh.geometry.getAttribute('fur')) continue;
    const skin = furMaterial(0, cfg);
    disposables.push(skin);
    mesh.material = skin;
    mesh.castShadow = true;
    for (let i = 1; i <= cfg.shells; i++) {
      const mat = furMaterial(i / cfg.shells, cfg);
      disposables.push(mat);
      const shell = new THREE.SkinnedMesh(mesh.geometry, mat);
      shell.name = `${mesh.name} · coque ${i}`;
      shell.bind(mesh.skeleton, mesh.bindMatrix);
      shell.bindMode = mesh.bindMode;
      shell.position.copy(mesh.position);
      shell.quaternion.copy(mesh.quaternion);
      shell.scale.copy(mesh.scale);
      shell.frustumCulled = false;
      shell.castShadow = false;
      mesh.parent!.add(shell);
    }
  }

  // Os par nom.
  const bones = new Map<string, THREE.Bone>();
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(norm(o.name), o as THREE.Bone);
  });
  model.updateMatrixWorld(true);
  const modelInv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const os = (name: string): Os | null => {
    const bone = bones.get(norm(name));
    if (!bone) return null;
    const parentWorld = new THREE.Matrix4().multiplyMatrices(modelInv, bone.parent ? bone.parent.matrixWorld : new THREE.Matrix4());
    const parentRest = new THREE.Quaternion().setFromRotationMatrix(parentWorld);
    return { bone, rest: bone.quaternion.clone(), parentRest, parentRestInv: parentRest.clone().invert() };
  };
  // Allure latérale au pas (arrière gauche, avant gauche, arrière droit, avant droit),
  // galop rotatif à la course (les pattes d'une paire presque ensemble).
  const legs = (['L', 'R'] as const).flatMap((side) => [
    { front: true, upper: os(`bras.${side}`), mid: os(`avantbras.${side}`), low: os(`main.${side}`), walk: side === 'L' ? 0.25 : 0.75, run: side === 'L' ? 0.5 : 0.62 },
    { front: false, upper: os(`cuisse.${side}`), mid: os(`jambe.${side}`), low: os(`tarse.${side}`), walk: side === 'L' ? 0 : 0.5, run: side === 'L' ? 0 : 0.1 },
  ]);
  const colonne = os('colonne');
  const bassin = os('bassin');
  const cou = os('cou');
  const tete = os('tete');
  const queue = [os('queue.1'), os('queue.2'), os('queue.3'), os('queue.4')];

  // Les pattes touchent le sol : le bas du modèle est placé à `radius` sous le centre de collision.
  const box = skinnedBounds(model);
  const baseY = -box.min.y - opts.radius;
  model.position.y = baseY;
  const root = new THREE.Group();
  root.add(model);
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).name.includes('coque')) (o as THREE.Mesh).castShadow = true;
  });

  const walkSpeed = spec.speed;
  let air = 0; // 0 = au sol, 1 = en l'air (posture de saut)
  let tailRaise = 0.2;
  let last = performance.now();
  let t = 0;

  return {
    root,
    animate(s) {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      const sp = Math.abs(s.speed ?? 0);
      const walkK = clamp01(sp / (walkSpeed * 0.35));
      const runK = clamp01((sp - walkSpeed * 1.2) / (walkSpeed * 1.8));
      air = lerp(air, s.grounded ? 0 : 1, 1 - Math.exp(-dt * (s.grounded ? 14 : 8)));
      const vy = s.vy ?? 0;
      const amp = lerp(0.3, 0.72, runK) * walkK;
      const duty = lerp(0.62, 0.4, runK);
      const cycle = s.flapPhase / (Math.PI * 2);

      for (const leg of legs) {
        const u = fract(cycle + lerp(leg.walk, leg.run, runK));
        let swing: number;
        let lift = 0;
        if (u < duty) swing = lerp(1, -1, u / duty); // appui : la patte recule sous le corps
        else {
          const v = (u - duty) / (1 - duty);
          swing = lerp(-1, 1, smooth(v)); // suspension : elle revient vers l'avant en se pliant
          lift = Math.sin(Math.PI * v);
        }
        let a = swing * amp;
        let flex = lift * walkK * lerp(0.75, 1.25, runK);
        // Saut : pattes avant tendues vers l'avant, arrière en extension à la montée, toutes vers le bas à la descente.
        const rising = vy > 0 ? 1 : 0;
        const jumpA = leg.front ? lerp(0.35, 0.95, rising) : lerp(0.3, -0.75, rising);
        const jumpF = leg.front ? lerp(0.1, 0.25, rising) : lerp(0.15, -0.1, rising);
        a = lerp(a, jumpA, air);
        flex = lerp(flex, jumpF, air);
        if (leg.front) {
          rotate(leg.upper, [[AXE_X, a]]);
          rotate(leg.mid, [[AXE_X, -flex * 0.95]]);
          rotate(leg.low, [[AXE_X, flex * 0.7]]);
        } else {
          rotate(leg.upper, [[AXE_X, a]]);
          rotate(leg.mid, [[AXE_X, flex * 0.85]]);
          rotate(leg.low, [[AXE_X, -flex * 1.1]]);
        }
      }
      // Colonne qui ondule au galop ; léger balancement au pas.
      const ph = s.flapPhase;
      const flexSpine = Math.sin(ph) * 0.14 * runK;
      rotate(colonne, [[AXE_X, flexSpine], [AXE_Y, Math.sin(ph) * 0.04 * walkK * (1 - runK)]]);
      rotate(bassin, [[AXE_X, -flexSpine * 0.6 + air * 0.08]]);
      // Tête : stable pendant la marche (compense la colonne), regarde autour à l'arrêt.
      const idle = 1 - walkK;
      rotate(cou, [[AXE_X, -flexSpine * 0.7 - air * 0.1]]);
      rotate(tete, [
        [AXE_Y, (Math.sin(t * 0.45) * 0.35 + Math.sin(t * 1.3) * 0.08) * idle],
        [AXE_X, Math.sin(t * 0.7) * 0.06 * idle],
        [AXE_Z, Math.sin(t * 0.33) * 0.05 * idle],
      ]);
      // Queue : relevée en marchant, à l'horizontale au galop (balancier), haute en l'air, basse et souple à l'arrêt.
      const targetRaise = lerp(lerp(0.15, 0.7, walkK), 0.25, runK) + air * 0.15;
      tailRaise = lerp(tailRaise, targetRaise, 1 - Math.exp(-dt * 3));
      queue.forEach((q, i) => {
        const sway = Math.sin(t * (idle > 0.5 ? 1.1 : 2.2) - i * 0.7) * (0.12 + 0.08 * i) * (1 - runK * 0.7);
        const curl = i === 0 ? -tailRaise : (0.12 + 0.14 * i) * tailRaise * (1 - runK);
        rotate(q, [[AXE_X, curl], [AXE_Y, sway]]);
      });
      // Petit rebond du corps à chaque foulée.
      model.position.y = baseY + Math.abs(Math.sin(ph)) * 0.008 * walkK * (1 - runK) + Math.sin(ph) * 0.018 * runK * (1 - air);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
