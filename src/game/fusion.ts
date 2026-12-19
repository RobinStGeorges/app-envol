// Fusion des pièces fixes d'un modèle articulé (animaux construits en code) : dans chaque groupe, les
// morceaux qui ne bougent pas les uns par rapport aux autres (tronc + ventre + raie dorsale, tête + museau +
// yeux + cornes…) deviennent un seul objet aux couleurs par sommet. Les articulations (groupes) restent,
// donc l'animation ne change pas, mais un bouquetin passe de 28 dessins à 13.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addDetail } from './detail';

type Track = <T extends { dispose(): void }>(x: T) => T;

/** Objets référencés par un « rig » (pièces animées) : on n'y touche pas. */
export function rigRefs(rig: object): Set<THREE.Object3D> {
  const out = new Set<THREE.Object3D>();
  const visit = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 3) return;
    if (v instanceof THREE.Object3D) {
      out.add(v);
      return;
    }
    for (const x of Array.isArray(v) ? v : Object.values(v)) visit(x, depth + 1);
  };
  visit(rig, 0);
  return out;
}

const cache = new Map<string, THREE.Material>();

/**
 * Fusionne, groupe par groupe, les maillages enfants de `root` dont le matériau est un Lambert opaque sans
 * émission (les autres, et ceux de `keep`, restent tels quels). Les géométries fusionnées sont neuves ;
 * les anciennes (souvent partagées) ne sont pas libérées ici.
 */
export function mergeStatic(root: THREE.Object3D, track: Track, keep: Set<THREE.Object3D> = new Set()): void {
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) groups.push(o);
  });
  for (const g of groups) {
    const byKind = new Map<string, THREE.Mesh[]>();
    for (const c of g.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || keep.has(m) || m.children.length || (m as THREE.InstancedMesh).isInstancedMesh) continue;
      const mat = m.material as THREE.MeshLambertMaterial;
      if (Array.isArray(m.material) || mat.type !== 'MeshLambertMaterial' || mat.transparent || mat.map) continue;
      // Shader modifié : seulement le grain de détail (detail.ts), qu'on sait refaire à l'identique.
      if (mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile && (!mat.userData.detail || mat.userData.shaderExtra)) continue;
      if (mat.emissive && (mat.emissive.r || mat.emissive.g || mat.emissive.b)) continue;
      const kind = `${mat.flatShading ? 'f' : 's'}${mat.side}|${JSON.stringify(mat.userData.detail ?? null)}`;
      const l = byKind.get(kind);
      if (l) l.push(m);
      else byKind.set(kind, [m]);
    }
    for (const [kind, list] of byKind) {
      if (list.length < 2) continue;
      const parts: THREE.BufferGeometry[] = [];
      for (const m of list) {
        m.updateMatrix();
        let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        // Couleurs de sommets (animaux et personnages peints) : gardées, multipliées par la couleur du matériau.
        const vcol = (m.material as THREE.MeshLambertMaterial).vertexColors && geo.attributes.color?.itemSize === 3;
        for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal' && !(vcol && name === 'color')) geo.deleteAttribute(name);
        geo.applyMatrix4(m.matrix);
        // Échelle négative (pièce en miroir) : on remet les triangles à l'endroit.
        if (m.matrix.determinant() < 0) {
          const flipped = geo.clone();
          const pos = flipped.attributes.position;
          const nor = flipped.attributes.normal;
          const vc = flipped.attributes.color;
          for (let i = 0; i < pos.count; i += 3) {
            for (const a of [pos, nor, vc]) {
              if (!a) continue;
              const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1);
              a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
              a.setXYZ(i + 2, x, y, z);
            }
          }
          geo.dispose();
          geo = flipped;
        }
        if (!geo.attributes.normal) geo.computeVertexNormals();
        const col = (m.material as THREE.MeshLambertMaterial).color;
        const c = new Float32Array(geo.attributes.position.count * 3);
        const src = vcol ? geo.attributes.color : null;
        for (let i = 0, k = 0; i < c.length; i += 3, k++) {
          if (src) c.set([src.getX(k) * col.r, src.getY(k) * col.g, src.getZ(k) * col.b], i);
          else c.set([col.r, col.g, col.b], i);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
        parts.push(geo);
      }
      const merged = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      if (!merged) continue;
      track(merged);
      const proto = list[0].material as THREE.MeshLambertMaterial;
      let mat = cache.get(kind);
      if (!mat) {
        mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: proto.flatShading, side: proto.side });
        if (proto.userData.detail) addDetail(mat, proto.userData.detail);
        mat.userData.shared = true; // la charte en fait une copie au lieu de le modifier (adopte.ts)
        cache.set(kind, mat); // partagé par tous les animaux (jamais libéré : quelques octets)
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = list.some((m) => m.castShadow);
      mesh.receiveShadow = list.some((m) => m.receiveShadow);
      for (const m of list) g.remove(m);
      g.add(mesh);
    }
  }
}

