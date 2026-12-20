// Robin et Justine : modèles Meshy (image → 3D) squelettés dans Blender (blender/build_meshy.py, 22-23 os),
// chargés depuis un .glb et animés par poseHumaine.ts (marche, course, attente, sauts, saut chargé).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BirdSpec } from '../lib/catalog';
import type { HumanModel } from './humain';
import { HumanAnimator, type Pose } from './poseHumaine';

/** Pose de repos par défaut (anciens modèles) : bras écartés de 28°, avant-bras fléchi d'environ 9° vers l'avant.
 *  Chaque modèle chargé mesure la sienne sur ses os (`restPoseOf`), les modèles Meshy étant en « A » plus ouvert. */
export const REST_POSE = { armOut: THREE.MathUtils.degToRad(28), elbow: 0.16 };

/** Pose de repos mesurée : écart du bras (angle avec la verticale, de face) et flexion du coude. Pur, testé. */
export function restPoseOf(shoulder: THREE.Vector3, elbow: THREE.Vector3, wrist: THREE.Vector3) {
  const a = new THREE.Vector3().subVectors(elbow, shoulder);
  const f = new THREE.Vector3().subVectors(wrist, elbow);
  if (a.lengthSq() < 1e-8 || f.lengthSq() < 1e-8) return { ...REST_POSE };
  return { armOut: Math.atan2(Math.abs(a.x), -a.y), elbow: a.angleTo(f) };
}

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');

interface Os {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  restPos: THREE.Vector3;
  parentRest: THREE.Quaternion;
  parentRestInv: THREE.Quaternion;
}
const _q = new THREE.Quaternion();
const _t = new THREE.Quaternion();
/** Rotation d'un os autour d'axes du modèle, exprimée dans le repère de repos de son parent. */
function rotate(o: Os | null, rots: [THREE.Vector3, number][]) {
  if (!o) return;
  _q.identity();
  for (const [axis, angle] of rots) if (angle) _q.multiply(_t.setFromAxisAngle(axis, angle));
  o.bone.quaternion.copy(o.parentRestInv).multiply(_q).multiply(o.parentRest).multiply(o.rest);
}

let loader: GLTFLoader | null = null;

export async function loadGltfHuman(spec: Pick<BirdSpec, 'speed' | 'height' | 'human'>, url: string, opts: { radius: number }): Promise<HumanModel> {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;
  const disposables: { dispose(): void }[] = [];
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    // Le personnage est toujours à l'écran ; un modèle squeletté animé sort de sa boîte de repos.
    m.frustumCulled = false;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.isMeshStandardMaterial) {
      mat.roughness = 0.85;
      mat.metalness = 0;
    }
    disposables.push(m.geometry, mat);
    if (mat.map) disposables.push(mat.map);
  });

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
    return { bone, rest: bone.quaternion.clone(), restPos: bone.position.clone(), parentRest, parentRestInv: parentRest.clone().invert() };
  };
  const worldPos = (o: Os | null) => (o ? o.bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(modelInv) : new THREE.Vector3());
  const bassin = os('bassin');
  const colonne = os('colonne');
  const poitrine = os('poitrine');
  const cou = os('cou');
  const tete = os('tete');
  const cheveux = os('cheveux');
  const rest = (() => {
    const b = os('bras.R'), f = os('avantbras.R'), m = os('main.R');
    return b && f && m ? restPoseOf(worldPos(b), worldPos(f), worldPos(m)) : { ...REST_POSE };
  })();
  const sides = (['R', 'L'] as const).map((s) => {
    const side = s === 'R' ? 1 : -1;
    const bras = os(`bras.${s}`), avbras = os(`avantbras.${s}`), main = os(`main.${s}`);
    // Axe du coude : perpendiculaire au bras (au repos) et à l'avant, pour que l'avant-bras plie vers l'avant.
    const dir = worldPos(avbras).sub(worldPos(bras)).normalize();
    const elbowAxis = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, -1)).normalize();
    return {
      side,
      epaule: os(`epaule.${s}`),
      bras,
      avbras,
      main,
      elbowAxis,
      cuisse: os(`cuisse.${s}`),
      jambe: os(`jambe.${s}`),
      pied: os(`pied.${s}`),
      orteils: os(`orteils.${s}`),
    };
  });

  // Les pieds touchent le sol : le bas du modèle (y = 0 dans Blender) est à `radius` sous le centre de collision.
  model.position.y = -opts.radius;
  const root = new THREE.Group();
  root.add(model);
  const H = spec.height ?? 1.8;
  const anim = new HumanAnimator(H, spec.speed);
  const bodyOff = new THREE.Vector3();

  const apply = (p: Pose) => {
    if (bassin) {
      // Décalage du bassin (rebond, accroupi), dans le repère du parent.
      bodyOff.set(0, p.bodyY, -p.bodyF).applyQuaternion(bassin.parentRestInv);
      bassin.bone.position.copy(bassin.restPos).add(bodyOff);
    }
    rotate(bassin, [
      [AX, p.flip + p.pelvis[0]],
      [AY, p.pelvis[1]],
      [AZ, p.pelvis[2]],
    ]);
    rotate(colonne, [
      [AX, p.spine[0]],
      [AY, p.spine[1]],
      [AZ, p.spine[2]],
    ]);
    rotate(poitrine, [
      [AX, p.chest[0]],
      [AY, p.chest[1]],
      [AZ, p.chest[2]],
    ]);
    rotate(cou, [
      [AX, p.neck[0]],
      [AY, p.neck[1]],
      [AZ, p.neck[2]],
    ]);
    rotate(tete, [
      [AX, p.head[0]],
      [AY, p.head[1]],
      [AZ, p.head[2]],
    ]);
    // Cheveux longs : restent pendants quand la tête se penche, se balancent.
    rotate(cheveux, [
      [AX, -(p.neck[0] + p.head[0]) * 0.6 + p.hair[0] - Math.min(0, p.chest[0] + p.spine[0]) * 0.3],
      [AZ, p.hair[2] - (p.neck[2] + p.head[2]) * 0.5],
    ]);
    sides.forEach((s, i) => {
      const a = p.arms[i];
      const l = p.legs[i];
      rotate(s.epaule, [
        [AY, s.side * a.clav[1]],
        [AZ, s.side * a.clav[2]],
      ]);
      rotate(s.bras, [
        [AX, a.upper[0]],
        [AZ, s.side * (a.upper[2] - rest.armOut)],
        [AY, s.side * a.upper[1]],
      ]);
      rotate(s.avbras, [[s.elbowAxis, a.elbow - rest.elbow]]);
      rotate(s.main, [
        [AX, a.hand[0]],
        [AZ, s.side * a.hand[2]],
      ]);
      rotate(s.cuisse, [
        [AX, l.hip[0]],
        [AY, s.side * l.hip[1]],
        [AZ, s.side * l.hip[2]],
      ]);
      rotate(s.jambe, [[AX, -l.knee]]);
      rotate(s.pied, [[AX, l.ankle]]);
      rotate(s.orteils, [[AX, l.toes]]);
    });
  };
  apply(anim.update({ mode: 'walk', flapPhase: 0, grounded: true, speed: 0, vy: 0 }, 0.016));

  let last = performance.now();
  return {
    root,
    eyes: H * 0.93,
    animate(s) {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      apply(anim.update(s, dt));
    },
    step(s, dt) {
      apply(anim.update(s, dt));
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
