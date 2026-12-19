// Mise au style de la charte d'objets construits ailleurs dans le jeu (animaux, personnages, repères des
// missions) : leurs matériaux Lambert reçoivent l'ombrage de la charte, les matériaux PBR des modèles
// Blender deviennent des Lambert équivalents (même couleur, textures, transparence). Les matériaux
// « techniques » (Basic, Shader, points, traits, sprites) restent tels quels.
import * as THREE from 'three';
import { toon } from './toon';

export interface AdoptOptions {
  /** Force du liseré (contre-jour). */
  rim?: number;
  /** Reçoit chaque matériau créé (à libérer avec la partie). */
  track?: (m: THREE.Material) => void;
}

const skip = (m: THREE.Material) =>
  !m ||
  m.userData.toon ||
  m.userData.noToon ||
  (m as THREE.MeshBasicMaterial).isMeshBasicMaterial ||
  (m as THREE.ShaderMaterial).isShaderMaterial ||
  (m as THREE.PointsMaterial).isPointsMaterial ||
  (m as THREE.LineBasicMaterial).isLineBasicMaterial ||
  (m as THREE.SpriteMaterial).isSpriteMaterial ||
  (m as THREE.MeshDepthMaterial).isMeshDepthMaterial;

/** Lambert équivalent d'un matériau PBR ou Phong (le source est libéré). Pur côté three.js. */
export function lambertFrom(src: THREE.Material): THREE.MeshLambertMaterial {
  const s = src as THREE.MeshStandardMaterial;
  const m = new THREE.MeshLambertMaterial({
    name: s.name,
    color: s.color?.clone() ?? new THREE.Color(1, 1, 1),
    map: s.map ?? null,
    normalMap: s.normalMap ?? null,
    normalScale: s.normalScale?.clone(),
    emissive: s.emissive?.clone(),
    emissiveIntensity: s.emissiveIntensity ?? 1,
    emissiveMap: s.emissiveMap ?? null,
    alphaMap: s.alphaMap ?? null,
    vertexColors: s.vertexColors,
    transparent: s.transparent,
    opacity: s.opacity,
    alphaTest: s.alphaTest,
    side: s.side,
    flatShading: s.flatShading,
    depthWrite: s.depthWrite,
  });
  // Les textures passent au nouveau matériau : on ne libère que l'ancien programme.
  src.dispose();
  return m;
}

/** Applique la charte à tous les maillages sous `root` (une fois par matériau). */
export function adoptToon(root: THREE.Object3D, o: AdoptOptions = {}): number {
  let n = 0;
  const done = new Map<THREE.Material, THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.noToon) return;
    const one = (m: THREE.Material): THREE.Material => {
      if (skip(m)) return m;
      const known = done.get(m);
      if (known) return known;
      let out: THREE.MeshLambertMaterial;
      // Matériau partagé entre parties (fusion.ts) : on travaille sur une copie, sinon les cartes jouées ensuite
      // (sans la charte) hériteraient de l'ombrage de la charte.
      if ((m as THREE.MeshLambertMaterial).isMeshLambertMaterial && m.userData.shared) {
        out = (m as THREE.MeshLambertMaterial).clone();
        out.userData = { ...m.userData, shared: false };
        o.track?.(out);
      } else if ((m as THREE.MeshLambertMaterial).isMeshLambertMaterial) out = m as THREE.MeshLambertMaterial;
      // Un matériau PBR à shader maison (fourrure en coques du chat…) garderait mal son effet : on le laisse.
      else if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return m;
      else if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial) {
        out = lambertFrom(m);
        o.track?.(out);
      } else return m;
      toon(out, { rim: o.rim ?? 0.55 });
      out.needsUpdate = true;
      done.set(m, out);
      n++;
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
  });
  return n;
}
