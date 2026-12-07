// Oiseau low-poly construit en code à partir des couleurs du catalogue.
// Remplaçable plus tard par un modèle .glb (GLTFLoader) sans toucher au reste.
import * as THREE from 'three';
import type { BirdSpec } from '../lib/catalog';

/** Envergure du modèle construit ici, avant mise à l'échelle (ailes de longueur 1). */
export const modelWingspan = (wing = 1) => 2 * (0.32 + 1.15 * wing);

export interface BirdModel {
  root: THREE.Group;
  /** Anime les ailes : phase 0..2π. */
  setFlap(phase: number, gliding: boolean): void;
  dispose(): void;
}

export function buildBird(b: BirdSpec): BirdModel {
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mat = (c: string) => {
    const m = new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    mats.push(m);
    return m;
  };
  const geo = <T extends THREE.BufferGeometry>(g: T) => (geos.push(g), g);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Corps : ventre clair + dos coloré (deux demi-ellipsoïdes à facettes).
  const bodyGeo = geo(new THREE.IcosahedronGeometry(0.5, 1));
  const belly = new THREE.Mesh(bodyGeo, mat(b.colors.belly));
  belly.scale.set(0.8, 0.7, 1.3);
  const back = new THREE.Mesh(bodyGeo, mat(b.colors.back));
  back.scale.set(0.82, 0.55, 1.32);
  back.position.y = 0.12;
  body.add(belly, back);

  // Tête.
  const head = new THREE.Mesh(geo(new THREE.IcosahedronGeometry(0.32, 1)), mat(b.colors.head ?? b.colors.back));
  head.position.set(0, 0.28, -0.62);
  body.add(head);

  // Bec.
  const beakGeo = geo(new THREE.ConeGeometry(0.09, 0.28, 4));
  beakGeo.rotateX(-Math.PI / 2);
  const beak = new THREE.Mesh(beakGeo, mat(b.colors.beak));
  beak.position.set(0, 0.24, -0.98);
  body.add(beak);

  // Yeux.
  const eyeMat = mat('#111111');
  const eyeGeo = geo(new THREE.SphereGeometry(0.05, 6, 4));
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(s * 0.2, 0.36, -0.82);
    body.add(e);
  }

  // Queue.
  const wingK = b.shape?.wing ?? 1;
  const tailK = b.shape?.tail ?? 1;
  const tailGeo = geo(new THREE.BoxGeometry(0.42, 0.05, 0.55 * tailK));
  const tail = new THREE.Mesh(tailGeo, mat(b.colors.wings));
  tail.position.set(0, 0.08, 0.6 + 0.275 * tailK);
  body.add(tail);

  // Ailes : pivot à l'épaule pour pouvoir les faire battre.
  // Ailes plus longues et plus étroites pour les grands planeurs (buse, gypaète).
  const wingGeo = geo(new THREE.BoxGeometry(1.15 * wingK, 0.05, 0.55 / Math.sqrt(wingK)));
  wingGeo.translate(0.575 * wingK, 0, 0); // l'aile part de l'épaule vers l'extérieur
  const wingMat = mat(b.colors.wings);
  const wings: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.32, 0.18, -0.05);
    const w = new THREE.Mesh(wingGeo, wingMat);
    if (s < 0) w.scale.x = -1;
    pivot.add(w);
    body.add(pivot);
    wings.push(pivot);
  }

  // Taille réelle : l'envergure du modèle devient celle de l'oiseau (19 cm pour une mésange, 2,7 m pour un gypaète).
  root.scale.setScalar(b.wingspan / modelWingspan(wingK));

  return {
    root,
    setFlap(phase, gliding) {
      const amp = gliding ? 0.12 : 0.85;
      const a = Math.sin(phase) * amp + (gliding ? 0.05 : 0.1);
      wings[0].rotation.z = -a;
      wings[1].rotation.z = a;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
