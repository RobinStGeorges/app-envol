// Oiseau construit en code à partir de la description du catalogue (couleurs, motifs, silhouette).
// Corps et tête lisses avec motifs de plumage en couleurs de sommets (calotte, joues, bandeau, gorge,
// poitrine), ailes articulées (bras + main) faites de plumes dessinées sur canevas, queue en éventail,
// yeux avec reflet, pattes avec doigts. Remplaçable plus tard par un modèle .glb sans toucher au reste.
import * as THREE from 'three';
import type { BirdSpec } from '../lib/catalog';
import type { FlightState } from './flight';

/** Envergure du modèle construit ici, avant mise à l'échelle (ailes de longueur 1). */
export const modelWingspan = (wing = 1) => 2 * (0.32 + 1.15 * wing);

export interface BirdModel {
  root: THREE.Group;
  /** Anime l'oiseau selon son état : ailes, pattes, posture. */
  animate(s: Pick<FlightState, 'mode' | 'flapPhase' | 'grounded'> & Partial<Pick<FlightState, 'speed' | 'vy' | 'roll' | 'charge' | 'jumpKind' | 'jumpT'>>, flapping: boolean): void;
  dispose(): void;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------------------------
// Textures de plumes, dessinées sur un canevas (aucun fichier à télécharger).

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  let g: Ctx | null = null;
  try {
    g = c.getContext('2d');
  } catch {
    g = null; // environnement sans canevas (tests)
  }
  return g ? [c, g] : null;
}

const shade = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

/** Une plume : forme allongée avec rachis (tige centrale) et dégradé vers la pointe. */
function feather(g: Ctx, x: number, y: number, len: number, wid: number, angle: number, base: string, tip: string) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  const grad = g.createLinearGradient(0, 0, len, 0);
  grad.addColorStop(0, base);
  grad.addColorStop(0.65, base);
  grad.addColorStop(1, tip);
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0, -wid * 0.45);
  g.quadraticCurveTo(len * 0.6, -wid * 0.6, len, -wid * 0.08);
  g.quadraticCurveTo(len * 1.02, 0, len, wid * 0.1);
  g.quadraticCurveTo(len * 0.6, wid * 0.6, 0, wid * 0.45);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 1;
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.beginPath();
  g.moveTo(2, 0);
  g.lineTo(len * 0.92, 0);
  g.stroke();
  g.restore();
}

/**
 * Texture d'un segment d'aile vu de dessus. u : de l'épaule (0) vers le bout (1) ; v : bord d'attaque (0) → bord de fuite (1).
 * Le bras porte les couvertures et les rémiges secondaires, la main les primaires.
 */
function wingTexture(b: BirdSpec, part: 'arm' | 'hand'): THREE.CanvasTexture | null {
  const cv = canvas(256, 128);
  if (!cv) return null;
  const [c, g] = cv;
  const wing = b.colors.wings;
  const prim = b.colors.primaries ?? shade(wing, 0.7);
  const fingers = !!b.shape?.fingers;
  if (part === 'arm') {
    // Rémiges secondaires (rangée arrière), puis couvertures (devant).
    for (let i = 0; i < 10; i++) feather(g, 4 + i * 27, 30, 94, 34, Math.PI / 2 - 0.08, shade(wing, 0.92), shade(wing, 0.6));
    g.fillStyle = shade(wing, 1.05);
    g.beginPath();
    g.ellipse(128, 22, 132, 30, 0, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 12; i++) feather(g, 4 + i * 22, 14, 40, 22, Math.PI / 2 - 0.15, shade(wing, 1.12), shade(wing, 0.95));
    if (b.colors.wingBar) {
      g.fillStyle = b.colors.wingBar;
      g.fillRect(0, 50, 256, 9);
    }
    g.fillStyle = shade(wing, 0.8); // bord d'attaque plus sombre
    g.fillRect(0, 0, 256, 6);
  } else {
    // Primaires en éventail vers le bout ; « doigts » séparés pour les grands planeurs.
    const n = fingers ? 6 : 9;
    for (let i = n - 1; i >= 0; i--) {
      const t = i / (n - 1);
      const len = fingers ? 150 - t * 10 : 128 + t * 30;
      const ang = Math.PI / 2 - 0.35 - t * (fingers ? 0.9 : 0.75);
      feather(g, 10 + t * 150, 18, len, fingers ? 22 : 28, ang, prim, shade(prim, 0.5));
    }
    g.fillStyle = shade(wing, 1.02);
    g.beginPath();
    g.ellipse(70, 16, 90, 22, 0, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 7; i++) feather(g, 4 + i * 20, 10, 34, 18, Math.PI / 2 - 0.4, shade(wing, 1.1), shade(wing, 0.9));
    g.fillStyle = shade(wing, 0.8);
    g.fillRect(0, 0, 200, 5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function tailTexture(b: BirdSpec): THREE.CanvasTexture | null {
  const cv = canvas(128, 256);
  if (!cv) return null;
  const [c, g] = cv;
  const col = b.colors.tail ?? b.colors.wings;
  const fork = b.shape?.fork ?? 0;
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5; // -0,5 … 0,5
    // Fourche : les plumes extérieures sont plus longues.
    const len = 220 * (1 - fork * 0.45 + fork * Math.abs(t) * 1.6);
    feather(g, 64 + t * 30, 8, Math.min(248, len), 30, Math.PI / 2 + t * 0.55, col, shade(col, 0.55));
  }
  if (b.shape?.fingers) {
    // Queue barrée des rapaces.
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 40; y < 256; y += 34) g.fillRect(0, y, 128, 8);
    g.globalCompositeOperation = 'source-over';
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------------------------

export function buildBird(b: BirdSpec): BirdModel {
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const texs: THREE.Texture[] = [];
  const lambert = (p: THREE.MeshLambertMaterialParameters) => {
    const m = new THREE.MeshLambertMaterial(p);
    mats.push(m);
    return m;
  };
  const geo = <T extends THREE.BufferGeometry>(g: T) => (geos.push(g), g);
  const C = (hex: string | undefined, fallback: string) => new THREE.Color(hex ?? fallback);

  const col = {
    back: C(b.colors.back, '#777777'),
    belly: C(b.colors.belly, '#dddddd'),
    head: C(b.colors.head, b.colors.back),
    cap: C(b.colors.cap, b.colors.head ?? b.colors.back),
    face: C(b.colors.face, b.colors.head ?? b.colors.back),
    throat: C(b.colors.throat, b.colors.belly),
    chest: C(b.colors.chest, b.colors.belly),
    mask: b.colors.mask ? C(b.colors.mask, '#000000') : null,
  };
  const headK = b.shape?.head ?? 1;
  const owl = !!b.shape?.disc;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const vcMat = lambert({ vertexColors: true });

  // ---------- Corps : goutte lisse, poitrine bombée, arrière effilé ----------
  {
    const g = geo(new THREE.SphereGeometry(0.5, 28, 18));
    const pos = g.attributes.position;
    const colors: number[] = [];
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      // z < 0 = avant (tête). Arrière effilé, avant arrondi.
      const rear = smooth(-0.1, 0.5, z);
      x *= 0.78 * (1 - rear * 0.45);
      y *= 0.72 * (1 - rear * 0.35);
      z *= 1.35;
      y += rear * 0.06;
      pos.setXYZ(i, x, y, z);
      // Motif : dos en haut, ventre en bas (transition douce), poitrine à l'avant.
      const up = smooth(-0.08, 0.16, y + Math.abs(x) * 0.15);
      c.copy(col.belly).lerp(col.back, up);
      c.lerp(col.chest, smooth(-0.2, -0.55, z) * (1 - up));
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    body.add(new THREE.Mesh(g, vcMat));
  }

  // ---------- Tête : calotte, joues, bandeau, gorge (disque facial pour la chouette) ----------
  const headR = 0.3 * headK;
  const headPos = new THREE.Vector3(0, 0.2 + (headK - 1) * 0.12, owl ? -0.5 : -0.66);
  const eyeY = 0.04 * headK;
  {
    const g = geo(new THREE.SphereGeometry(headR, 24, 16));
    const pos = g.attributes.position;
    const colors: number[] = [];
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / headR;
      const y = pos.getY(i) / headR;
      const z = pos.getZ(i) / headR; // -1 = face avant
      const side = Math.abs(x);
      c.copy(col.head);
      // Joues / face sur les côtés.
      c.lerp(col.face, Math.min(1, smooth(0.25, 0.6, side) * smooth(0.5, -0.2, y) + (owl ? smooth(-0.2, -0.75, z) : 0)));
      // Calotte sur le dessus.
      c.lerp(col.cap, smooth(0.35, 0.65, y) * (owl ? 0.3 : 1));
      // Gorge sous le bec.
      c.lerp(col.throat, smooth(-0.15, -0.6, y) * smooth(0.2, -0.6, z));
      // Bandeau à hauteur des yeux (gypaète : bandeau noir qui descend en « barbe »).
      if (col.mask) {
        const band = (1 - smooth(0.06, 0.22, Math.abs(y - 0.1))) * smooth(0.2, 0.55, side);
        c.lerp(col.mask, band * 0.95);
      }
      if (owl) {
        // Disque facial pâle cerné de sombre.
        const r = Math.hypot(x, y - 0.05);
        if (z < -0.2) {
          c.lerp(col.face, 1 - smooth(0.65, 0.8, r));
          if (r > 0.66 && r < 0.82) c.multiplyScalar(0.6);
        }
      }
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    if (owl) g.scale(1.05, 0.95, 0.9);
    const head = new THREE.Mesh(g, vcMat);
    head.position.copy(headPos);
    body.add(head);
  }

  // ---------- Yeux avec reflet ----------
  {
    const eyeR = (owl ? 0.075 : 0.055) * headK;
    const eyeGeo = geo(new THREE.SphereGeometry(eyeR, 12, 8));
    const glintGeo = geo(new THREE.SphereGeometry(eyeR * 0.32, 6, 4));
    const eyeMat = lambert({ color: '#0a0a0a' });
    const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    mats.push(glintMat);
    const ex = owl ? 0.11 * headK : 0.6 * headR;
    const ez = owl ? -0.88 * headR : -0.62 * headR;
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(eyeGeo, eyeMat);
      e.position.set(headPos.x + s * ex, headPos.y + eyeY + 0.02, headPos.z + ez);
      body.add(e);
      const gl = new THREE.Mesh(glintGeo, glintMat);
      gl.position.copy(e.position).add(new THREE.Vector3(s * eyeR * 0.25, eyeR * 0.45, -eyeR * 0.6));
      body.add(gl);
    }
  }

  // ---------- Bec : deux mandibules (crochu pour les rapaces, très long pour le colibri) ----------
  {
    const beakK = b.shape?.beak ?? 1;
    const len = 0.26 * beakK * (owl ? 0.6 : 1);
    const w = 0.085 / Math.sqrt(beakK);
    const beakMat = lambert({ color: b.colors.beak });
    const upper = geo(new THREE.ConeGeometry(w, len, 6));
    upper.rotateX(-Math.PI / 2);
    upper.translate(0, 0, -len / 2);
    const lower = geo(new THREE.ConeGeometry(w * 0.8, len * 0.9, 6));
    lower.rotateX(-Math.PI / 2);
    lower.translate(0, 0, -len * 0.45);
    const beakRoot = new THREE.Group();
    beakRoot.position.set(headPos.x, headPos.y - 0.02 * headK, headPos.z - headR * 0.85);
    const up = new THREE.Mesh(upper, beakMat);
    up.position.y = w * 0.25;
    const lo = new THREE.Mesh(lower, beakMat);
    lo.position.y = -w * 0.35;
    beakRoot.add(up, lo);
    if (b.shape?.hooked) {
      // Pointe recourbée vers le bas.
      up.rotation.x = 0.35;
      const hook = new THREE.Mesh(geo(new THREE.ConeGeometry(w * 0.45, len * 0.4, 5)), beakMat);
      hook.rotation.x = Math.PI;
      hook.position.set(0, -len * 0.2, -len * 0.82);
      beakRoot.add(hook);
    } else beakRoot.rotation.x = 0.06;
    body.add(beakRoot);
  }

  // ---------- Queue en éventail ----------
  {
    const tailK = b.shape?.tail ?? 1;
    const tt = tailTexture(b);
    if (tt) texs.push(tt);
    const tm = lambert({ map: tt, color: tt ? '#ffffff' : (b.colors.tail ?? b.colors.wings), side: THREE.DoubleSide, alphaTest: 0.4 });
    const L = 0.62 * tailK;
    const g = geo(new THREE.PlaneGeometry(0.62, L));
    g.rotateX(-Math.PI / 2); // à plat ; le haut de la texture (base des plumes) vers le corps
    g.translate(0, 0, L / 2);
    const tail = new THREE.Mesh(g, tm);
    tail.position.set(0, 0.07, 0.48);
    tail.rotation.x = -0.08;
    body.add(tail);
  }

  // ---------- Ailes articulées : bras (couvertures, secondaires) + main (primaires) ----------
  const wingK = b.shape?.wing ?? 1;
  const armLen = 0.5 * wingK;
  const handLen = 0.65 * wingK;
  const chord = 0.56 / Math.sqrt(wingK);
  const armTex = wingTexture(b, 'arm');
  const handTex = wingTexture(b, 'hand');
  if (armTex) texs.push(armTex);
  if (handTex) texs.push(handTex);
  const armMat = lambert({ map: armTex, color: armTex ? '#ffffff' : b.colors.wings, side: THREE.DoubleSide, alphaTest: 0.4 });
  const handMat = lambert({ map: handTex, color: handTex ? '#ffffff' : b.colors.wings, side: THREE.DoubleSide, alphaTest: 0.4 });
  const wingPlane = (len: number, ch: number, taper: number) => {
    // Plan en trapèze qui part de l'épaule (x = 0) ; la main s'affine vers le bout.
    const g = geo(new THREE.PlaneGeometry(len, ch, 6, 2));
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) + len / 2) / len;
      const v = pos.getY(i); // +ch/2 = bord d'attaque
      pos.setXY(i, pos.getX(i) + len / 2, v * (1 - u * taper) - ch * 0.12 * u * u);
    }
    g.rotateX(-Math.PI / 2); // à plat ; bord d'attaque vers l'avant (-z)
    return g;
  };
  const armGeo = wingPlane(armLen, chord, 0.08);
  const handGeo = wingPlane(handLen + 0.02, chord * 1.02, b.shape?.fingers ? 0.12 : 0.5);
  // Bord d'attaque charnu (bras) pour donner du volume.
  const boneGeo = geo(new THREE.CylinderGeometry(0.045, 0.06, armLen, 6));
  boneGeo.rotateZ(Math.PI / 2);
  boneGeo.translate(armLen / 2, 0, -chord * 0.42);
  const boneMat = lambert({ color: b.colors.wings });

  interface Wing {
    shoulder: THREE.Group;
    wrist: THREE.Group;
  }
  const wings: Wing[] = [];
  const mirrors: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const mirror = new THREE.Group();
    mirror.scale.x = side; // aile gauche = miroir de la droite
    mirror.position.set(side * 0.3, 0.16, -0.12);
    const shoulder = new THREE.Group();
    const wrist = new THREE.Group();
    wrist.position.x = armLen;
    wrist.add(new THREE.Mesh(handGeo, handMat));
    shoulder.add(new THREE.Mesh(armGeo, armMat), new THREE.Mesh(boneGeo, boneMat), wrist);
    mirror.add(shoulder);
    body.add(mirror);
    mirrors.push(mirror);
    wings.push({ shoulder, wrist });
  }

  // ---------- Pattes et doigts : rentrées en vol, sorties pour se poser ----------
  const legMat = lambert({ color: b.colors.legs ?? b.colors.beak });
  const legGeo = geo(new THREE.CylinderGeometry(0.022, 0.026, 0.3, 5));
  legGeo.translate(0, -0.15, 0);
  const toeGeo = geo(new THREE.CylinderGeometry(0.012, 0.016, 0.13, 4));
  toeGeo.rotateX(Math.PI / 2);
  toeGeo.translate(0, 0, -0.065);
  const legs = new THREE.Group();
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.14, -0.22, 0.06);
    leg.add(new THREE.Mesh(legGeo, legMat));
    for (const a of [-0.45, 0, 0.45, Math.PI]) {
      const toe = new THREE.Mesh(toeGeo, legMat);
      toe.position.y = -0.3;
      toe.rotation.y = a;
      if (a === Math.PI) toe.scale.z = 0.6; // doigt arrière plus court
      leg.add(toe);
    }
    legs.add(leg);
  }
  legs.visible = false;
  body.add(legs);

  // Taille réelle : l'envergure du modèle devient celle de l'oiseau (11 cm pour un colibri, 2,7 m pour un gypaète).
  const s = b.wingspan / modelWingspan(wingK);
  root.scale.setScalar(s);
  // Longueur réelle (bec → queue) : le corps est mis à l'échelle à part, les ailes gardent l'envergure.
  // Sans ça, une chouette ou une buse avait le corps d'une oie (proportions d'un passereau).
  if (b.length) {
    // Quelques passes : raccourcir le corps rapproche les épaules, on recale alors l'envergure, etc.
    const box = new THREE.Box3();
    for (let pass = 0; pass < 4; pass++) {
      root.updateMatrixWorld(true);
      box.makeEmpty();
      for (const c of body.children) if (!mirrors.includes(c as THREE.Group)) box.expandByObject(c);
      const k = b.length / Math.max(1e-4, box.max.z - box.min.z);
      for (const c of body.children) {
        c.position.multiplyScalar(k);
        if (!mirrors.includes(c as THREE.Group)) c.scale.multiplyScalar(k);
      }
      root.updateMatrixWorld(true);
      const span = new THREE.Box3().setFromObject(root);
      root.scale.multiplyScalar(b.wingspan / Math.max(1e-4, span.max.x - span.min.x));
    }
  }

  /** Pose d'une aile : élévation de l'épaule, flexion du poignet, balayage avant/arrière, torsion. */
  // Aile repliée : envergure vers l'arrière, bord d'attaque vers le haut, à plat contre le flanc.
  const FOLDED = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -0.12, 1).normalize(), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, -0.12).normalize()),
  );
  const pose = (w: Wing, lift: number, fold: number, sweep: number, twist = 0) => {
    w.shoulder.scale.set(1, 1, 1);
    w.shoulder.rotation.set(twist, -sweep, lift);
    w.wrist.rotation.set(0, -fold * 1.1, -fold * 0.35);
  };

  return {
    root,
    animate(s, flapping) {
      legs.visible = s.mode === 'perched' || s.mode === 'landing';
      const ph = s.flapPhase;
      for (const w of wings) {
        if (s.mode === 'perched') {
          // Ailes repliées le long des flancs (raccourcies, comme une aile pliée en trois).
          w.shoulder.quaternion.copy(FOLDED);
          w.shoulder.scale.set(0.58, 1, 0.7);
          w.wrist.rotation.set(0, 0, 0);
        } else if (s.mode === 'hover') {
          // Sur place (colibri) : ailes presque tendues, balayage en « 8 » d'avant en arrière.
          pose(w, Math.sin(ph * 2) * 0.25 + 0.15, 0.1, Math.cos(ph) * 0.9, Math.sin(ph) * 0.5);
        } else if (s.mode === 'landing') {
          // Arrondi : ailes hautes, battements amples et lents.
          pose(w, 0.45 + Math.sin(ph) * 0.45, 0.25 + Math.max(0, Math.cos(ph)) * 0.3, -0.1);
        } else if (!flapping) {
          // Plané : ailes tendues, léger dièdre qui respire.
          pose(w, 0.08 + Math.sin(ph) * 0.04, 0.05, 0);
        } else {
          // Battement : la main suit le bras avec un retard (onde) et se replie à la remontée.
          pose(w, Math.sin(ph) * 0.85 + 0.1, Math.max(0, Math.cos(ph)) * 0.55, 0.05 * Math.cos(ph));
          w.wrist.rotation.z += Math.sin(ph - 0.7) * 0.35;
        }
      }
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}
