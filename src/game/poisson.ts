// Poisson rouge shubunkin : corps fuselé « calico » (fond bleuté, grandes taches rouge-orangé, blanc nacré,
// petites mouchetures noires, y compris sur les nageoires), longue queue fourchue souple. Construit en code.
// Animation : l'arrière du corps et la queue ondulent (plus vite quand il accélère), les pectorales rament
// doucement, la bouche s'ouvre et se ferme.
import * as THREE from 'three';
import type { FlightState } from './flight';
import type { BirdModel } from './bird';
import { valueNoise } from './terrain';

const RED = new THREE.Color('#e0442a');
const ORANGE = new THREE.Color('#ee7a2a');
const WHITE = new THREE.Color('#f4f1ea');
const BLUE = new THREE.Color('#8ea3c4');
const BLACK = new THREE.Color('#151515');

/** Couleur calico en un point (coordonnées du modèle, longueur 1). Pure. */
export function calico(x: number, y: number, z: number): THREE.Color {
  const n1 = valueNoise(z * 6 + 3.1, y * 5 + x * 4);
  const n2 = valueNoise(z * 9 - 1.7, x * 7 + y * 3 + 11);
  const n3 = valueNoise(z * 26 + 5, y * 24 + x * 22);
  let c: THREE.Color;
  if (n1 > 0.57) c = RED.clone().lerp(ORANGE, n2 * 0.6);
  else if (n2 > 0.58) c = WHITE.clone();
  else c = BLUE.clone().lerp(WHITE, 0.35 + n2 * 0.3);
  if (n3 > 0.68) c = BLACK.clone(); // mouchetures
  // Ventre plus clair.
  if (y < -0.05) c.lerp(WHITE, 0.45);
  return c;
}

function paintCalico(g: THREE.BufferGeometry, scale: number, tint = 0) {
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = calico(pos.getX(i) / scale, pos.getY(i) / scale, pos.getZ(i) / scale);
    if (tint) c.lerp(WHITE, tint);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Nageoire : éventail plat (triangles), bord frangé. */
function fin(len: number, width: number, rays = 6, fork = 0): THREE.BufferGeometry {
  const pts: number[] = [];
  for (let i = 0; i < rays; i++) {
    const a0 = -width / 2 + (i / rays) * width;
    const a1 = -width / 2 + ((i + 1) / rays) * width;
    const l0 = len * (1 - fork * Math.cos(((i + 0) / rays) * Math.PI * 2) * 0.5 - fork * 0.5 + (i % 2) * 0.04);
    const l1 = len * (1 - fork * Math.cos(((i + 1) / rays) * Math.PI * 2) * 0.5 - fork * 0.5);
    pts.push(0, 0, 0, a0, 0, l0, a1, 0, l1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  return g;
}

/** `length` : longueur totale (m), queue comprise. Le modèle regarde vers -Z. */
export function buildFish(length: number): BirdModel {
  const L = length;
  const disposables: { dispose(): void }[] = [];
  const T = <X extends { dispose(): void }>(x: X) => (disposables.push(x), x);
  const root = new THREE.Group();
  const bodyMat = T(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.15 }));
  const finMat = T(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }));

  // Corps en deux parties : l'avant (tête, ventre) et l'arrière (pédoncule) qui ondule avec la queue.
  const front = new THREE.Group();
  root.add(front);
  const fGeo = T(new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI));
  fGeo.scale(0.16 * L, 0.2 * L, 0.36 * L);
  // Museau un peu pointu, dos bombé.
  const fp = fGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const z = fp.getZ(i) / (0.36 * L);
    if (z < 0) {
      fp.setX(i, fp.getX(i) * (1 + z * 0.35));
      fp.setY(i, fp.getY(i) * (1 + z * 0.25) + (fp.getY(i) > 0 ? 0 : 0.01 * L));
    } else fp.setY(i, fp.getY(i) + Math.max(0, fp.getY(i)) * 0.15);
  }
  fGeo.computeVertexNormals();
  paintCalico(fGeo, L);
  const body = new THREE.Mesh(fGeo, bodyMat);
  front.add(body);
  // Yeux (noirs, cerclés d'or) et bouche.
  const eyeW = T(new THREE.SphereGeometry(0.028 * L, 10, 8));
  const eyeB = T(new THREE.SphereGeometry(0.018 * L, 8, 6));
  const gold = T(new THREE.MeshStandardMaterial({ color: '#d8b040', roughness: 0.3, metalness: 0.4 }));
  const pupil = T(new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.1 }));
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(eyeW, gold);
    e.position.set(s * 0.08 * L, 0.045 * L, -0.24 * L);
    front.add(e);
    const p = new THREE.Mesh(eyeB, pupil);
    p.position.set(s * 0.097 * L, 0.045 * L, -0.245 * L);
    front.add(p);
  }
  const mouth = new THREE.Mesh(T(new THREE.TorusGeometry(0.025 * L, 0.009 * L, 6, 12)), T(new THREE.MeshStandardMaterial({ color: '#c84a3a', roughness: 0.5 })));
  mouth.position.set(0, -0.01 * L, -0.355 * L);
  front.add(mouth);

  // Nageoires de l'avant : dorsale, pectorales, pelviennes.
  const dGeo = T(fin(0.18 * L, 0.2 * L, 7));
  dGeo.rotateZ(Math.PI / 2);
  dGeo.rotateX(-0.9);
  paintCalico(dGeo, L, 0.15);
  const dorsal = new THREE.Mesh(dGeo, finMat);
  dorsal.position.set(0, 0.17 * L, 0.02 * L);
  front.add(dorsal);
  const pecs: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const g = T(fin(0.12 * L, 0.08 * L, 5));
    g.rotateY(s * 0.6);
    g.rotateZ(s * -0.5);
    paintCalico(g, L, 0.3);
    const m = new THREE.Mesh(g, finMat);
    m.position.set(s * 0.13 * L, -0.07 * L, -0.12 * L);
    front.add(m);
    pecs.push(m);
    const pg = T(fin(0.1 * L, 0.06 * L, 4));
    pg.rotateZ(s * -0.9);
    paintCalico(pg, L, 0.3);
    const pel = new THREE.Mesh(pg, finMat);
    pel.position.set(s * 0.06 * L, -0.16 * L, 0.05 * L);
    front.add(pel);
  }

  // Arrière : pédoncule et queue sur deux articulations (ondulation en vague).
  const hip = new THREE.Group();
  hip.position.z = 0.1 * L;
  front.add(hip);
  const rGeo = T(new THREE.CylinderGeometry(0.11 * L, 0.035 * L, 0.26 * L, 14, 4));
  rGeo.rotateX(Math.PI / 2);
  rGeo.scale(0.8, 1.15, 1);
  rGeo.translate(0, 0.01 * L, 0.13 * L);
  paintCalico(rGeo, L);
  hip.add(new THREE.Mesh(rGeo, bodyMat));
  // Anale.
  const aGeo = T(fin(0.09 * L, 0.08 * L, 4));
  aGeo.rotateZ(Math.PI / 2);
  aGeo.rotateX(0.6 + Math.PI);
  paintCalico(aGeo, L, 0.2);
  const anal = new THREE.Mesh(aGeo, finMat);
  anal.position.set(0, -0.07 * L, 0.12 * L);
  hip.add(anal);
  const tailJoint = new THREE.Group();
  tailJoint.position.z = 0.26 * L;
  hip.add(tailJoint);
  // Queue : grande, fourchue, très souple (le shubunkin « comète » a une longue caudale).
  const tGeo = T(fin(0.42 * L, 0.42 * L, 12, 0.55));
  tGeo.rotateZ(Math.PI / 2);
  paintCalico(tGeo, L, 0.1);
  const tail = new THREE.Mesh(tGeo, finMat);
  tailJoint.add(tail);

  let t = 0;
  return {
    root,
    animate(s: FlightState) {
      const dt = 1 / 60;
      t += dt;
      // Fréquence de battement selon la vitesse (relative à la longueur du poisson).
      const v = Math.abs(s.speed ?? 0) || 0;
      const ph = s.flapPhase || 0;
      const amp = 0.18 + Math.min(0.5, v / (L * 12)) * 0.6;
      hip.rotation.y = Math.sin(ph) * amp * 0.6;
      tailJoint.rotation.y = Math.sin(ph - 1.1) * amp;
      front.rotation.y = -Math.sin(ph) * amp * 0.12; // la tête contrebalance un peu
      // Les longues nageoires suivent avec retard.
      tail.rotation.x = Math.sin(ph * 0.5 + 0.4) * 0.08;
      for (const [i, p] of pecs.entries()) p.rotation.x = Math.sin(t * 5 + i * Math.PI) * 0.35;
      dorsal.rotation.z = Math.sin(ph - 0.6) * amp * 0.3;
      mouth.scale.setScalar(0.85 + 0.25 * Math.max(0, Math.sin(t * 3.2)));
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
