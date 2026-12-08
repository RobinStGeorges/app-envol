// Oiseau détaillé modélisé dans Blender (dossier blender/ du projet), chargé depuis un .glb :
// plumes individuelles, squelette de 18 os, clé de forme « aile_repliee ».
// L'animation est pilotée ici, image par image, à partir de l'état du vol :
//   - battement : l'humérus lève et abaisse l'aile, la main suit avec un retard (onde) et se replie à la remontée ;
//   - plané : ailes tendues, léger dièdre qui respire ;
//   - atterrissage : grands battements lents, ailes hautes ;
//   - posé : ailes repliées (clé de forme), pattes dépliées ; en vol, pattes rentrées sous le corps.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BirdSpec } from '../lib/catalog';
import type { BirdModel } from './bird';

/** Repère du modèle (glTF) : avant = -Z, haut = +Y, droite = +X. */
const AXE_AVANT = new THREE.Vector3(0, 0, 1); // rotation autour de l'axe longitudinal : lever / baisser l'aile
const AXE_HAUT = new THREE.Vector3(0, 1, 0); // balayage avant / arrière (repli du poignet)
const AXE_DROITE = new THREE.Vector3(1, 0, 0); // bascule avant / arrière (pattes)

const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');

interface Os {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** Rotation de repos du parent dans le repère du modèle (pour exprimer les axes du modèle en local). */
  parentRest: THREE.Quaternion;
  parentRestInv: THREE.Quaternion;
}

/** Rotation à appliquer à un os : produit de rotations autour d'axes du modèle, exprimé dans le repère du parent. */
function rotate(o: Os, rots: [THREE.Vector3, number][]) {
  const q = new THREE.Quaternion();
  const t = new THREE.Quaternion();
  for (const [axis, angle] of rots) q.multiply(t.setFromAxisAngle(axis, angle));
  // local = P⁻¹ · R(modèle) · P · repos
  o.bone.quaternion.copy(o.parentRestInv).multiply(q).multiply(o.parentRest).multiply(o.rest);
}

/**
 * Plumes à couleur structurelle (gorgerin et dos du colibri) : le matériau « Plumes irisées » exporté par Blender
 * devient un matériau physique avec iridescence (film mince) : la teinte et l'éclat changent avec l'angle de vue.
 */
function irise(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color,
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale,
    roughnessMap: src.roughnessMap,
    roughness: src.roughness,
    metalness: 0,
    vertexColors: src.vertexColors,
    alphaTest: src.alphaTest,
    side: src.side,
    iridescence: 1,
    iridescenceIOR: 1.45,
    iridescenceThicknessMinimum: 280,
    iridescenceThicknessMaximum: 520,
    specularIntensity: 0.9,
  });
  src.dispose();
  return m;
}

/**
 * Boîte englobante réelle d'un modèle à squelette, os appliqués, comme au rendu.
 * Box3.setFromObject (même « précis ») se trompe ici : les positions compressées (meshopt) sont ramenées
 * entre -1 et 1 et leur échelle est rangée dans le squelette ; on obtenait des oiseaux 5 à 7 fois trop grands.
 */
export function skinnedBounds(model: THREE.Object3D): THREE.Box3 {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  model.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    if (m.isSkinnedMesh) m.skeleton.update();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (m.isSkinnedMesh) m.applyBoneTransform(i, v);
      box.expandByPoint(v.applyMatrix4(m.matrixWorld));
    }
  });
  return box;
}

export async function loadGltfBird(b: BirdSpec, url: string): Promise<BirdModel> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;

  const disposables: { dispose(): void }[] = [];
  const morphMeshes: { mesh: THREE.Mesh; index: number }[] = [];
  model.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    disposables.push(m.geometry);
    if (!Array.isArray(m.material) && norm(m.material.name).includes('iris')) m.material = irise(m.material as THREE.MeshStandardMaterial);
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      disposables.push(mat);
      const sm = mat as THREE.MeshStandardMaterial;
      for (const k of ['map', 'normalMap', 'roughnessMap'] as const) if (sm[k]) disposables.push(sm[k]!);
      // L'export Blender range la rugosité dans la texture « rugosité + métal » : son canal bleu serait lu
      // comme du métal (plumes grises et ternes). Les plumes ne sont pas métalliques.
      sm.metalness = 0;
      sm.metalnessMap = null;
      // Lustre (sheen) : Blender exporte une couleur de lustre blanche pleine au lieu de son poids de 6 % ;
      // sous un éclairage d'ambiance (mode réaliste), les plumes paraîtraient blanchies.
      const pm = mat as THREE.MeshPhysicalMaterial;
      if (pm.isMeshPhysicalMaterial && pm.sheen > 0) pm.sheenColor.multiplyScalar(0.06);
    }
    // Les maillages déformés par le squelette sortent souvent de leur boîte de calcul : pas d'élimination.
    m.frustumCulled = false;
    const idx = m.morphTargetDictionary?.['aile_repliee'];
    if (idx !== undefined) morphMeshes.push({ mesh: m, index: idx });
  });

  // Os par nom (les points du nom Blender « humerus.R » sont retirés par le chargeur).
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
  const wing = (side: 'R' | 'L') => ({
    s: side === 'R' ? 1 : -1,
    humerus: os(`humerus.${side}`),
    avantbras: os(`avantbras.${side}`),
    main: os(`main.${side}`),
    cuisse: os(`cuisse.${side}`),
    tarse: os(`tarse.${side}`),
  });
  const ailes = [wing('R'), wing('L')];
  const tete = os('tete');

  // Mise à l'échelle : l'envergure du modèle (ailes déployées au repos) devient l'envergure réelle.
  const box = skinnedBounds(model);
  const span = Math.max(1e-3, box.max.x - box.min.x);
  const root = new THREE.Group();
  root.add(model);
  root.scale.setScalar(b.wingspan / span);

  let fold = 0; // 0 = ailes déployées, 1 = repliées (clé de forme)
  let legs = 0; // 0 = pattes rentrées, 1 = posées
  let last = performance.now();

  return {
    root,
    animate(s, flapping) {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const perched = s.mode === 'perched';
      const k = 1 - Math.exp(-dt * 10);
      fold += ((perched ? 1 : 0) - fold) * k;
      legs += ((perched || s.mode === 'landing' ? 1 : 0) - legs) * k;
      for (const { mesh, index } of morphMeshes) if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[index] = fold;

      const ph = s.flapPhase;
      let lift = 0;
      let wrist = 0;
      let elbow = 0;
      let lag = 0;
      let sweep = 0;
      if (perched) {
        // Os au repos : c'est la clé de forme qui replie l'aile.
      } else if (s.mode === 'landing') {
        lift = 0.5 + Math.sin(ph) * 0.55;
        wrist = 0.15 + Math.max(0, Math.cos(ph)) * 0.35;
      } else if (s.mode === 'hover' && b.canHover) {
        // Vol stationnaire du colibri : l'aile balaie d'avant en arrière à l'horizontale (en « 8 »),
        // pas de haut en bas ; le corps est redressé par la physique du vol.
        sweep = Math.sin(ph) * 0.95;
        lift = 0.25 + Math.cos(ph * 2) * 0.12;
      } else if (s.mode === 'hover') {
        lift = Math.sin(ph * 2) * 0.3 + 0.2;
        wrist = 0.1;
      } else if (flapping) {
        lift = Math.sin(ph) * 0.95 + 0.1; // abaissée puis levée
        wrist = Math.max(0, Math.cos(ph)) * 0.7; // remontée : poignet replié vers l'arrière
        elbow = wrist * 0.35;
        lag = Math.sin(ph - 0.8) * 0.4; // la main suit le bras avec un retard
      } else {
        lift = 0.06 + Math.sin(ph) * 0.04; // plané
      }
      const open = 1 - fold; // pendant le repli, le mouvement des os s'efface
      for (const a of ailes) {
        if (a.humerus) rotate(a.humerus, [[AXE_HAUT, -a.s * sweep * open], [AXE_AVANT, a.s * lift * open]]);
        if (a.avantbras) rotate(a.avantbras, [[AXE_HAUT, -a.s * elbow * open]]);
        if (a.main) rotate(a.main, [[AXE_HAUT, -a.s * wrist * open], [AXE_AVANT, a.s * lag * open]]);
        // Pattes : rentrées vers l'arrière en vol.
        if (a.cuisse) rotate(a.cuisse, [[AXE_DROITE, -1.3 * (1 - legs)]]);
        if (a.tarse) rotate(a.tarse, [[AXE_DROITE, -1.05 * (1 - legs)]]);
      }
      // Petit mouvement de tête quand l'oiseau sautille.
      if (tete) rotate(tete, [[AXE_DROITE, perched ? Math.sin(now / 900) * 0.06 : 0]]);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
