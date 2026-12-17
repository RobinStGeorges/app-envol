// Modèles des animaux du décor (faune.ts) : corps, cou et tête en « lofts » lisses (formes.ts), pattes en
// deux segments (cuisse et canon, genou qui plie), pelage peint en couleurs de sommets : dessous plus clair,
// miroir blanc du chevreuil, chaussettes noires du renard, selle du beagle, piquants du hérisson…
// Repère : avant = -Z, haut = +Y, pieds au sol (y = 0).
import * as THREE from 'three';
import { blob, countershade, limb, loft, solid, type Paint, type Painter, type Section } from './formes';
import type { Critter } from './faune';
import { mulberry32 } from './terrain';

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  /** Pattes : articulation haute (`g`), genou (`knee`), et leurs angles de repos. */
  legs: { g: THREE.Group; knee?: THREE.Group; front: boolean; left: boolean; rest: [number, number] }[];
  tail: THREE.Object3D | null;
  ears: THREE.Object3D[];
  sp: Critter;
}

type Track = <T extends { dispose(): void }>(x: T) => T;

const C = (h: string) => new THREE.Color(h);
const mix = (a: THREE.Color, b: THREE.Color, t: number, out: THREE.Color) => out.copy(a).lerp(b, Math.min(1, Math.max(0, t)));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Matériau unique (blanc, couleurs de sommets), partagé par tous les animaux. */
function vcMat(mats: Map<string, THREE.Material>, track: Track) {
  let m = mats.get('vc');
  if (!m) {
    m = track(new THREE.MeshLambertMaterial({ vertexColors: true }));
    mats.set('vc', m);
  }
  return m;
}

/** Pelage du corps selon l'espèce : `q.u` 0 à l'avant (poitrail) → 1 à l'arrière, `q.up` 1 = dos. */
function bodyPainter(sp: Critter): Painter {
  const top = C(sp.colors.body), bel = C(sp.colors.belly), acc = C(sp.colors.accent ?? sp.colors.belly);
  const dark = top.clone().multiplyScalar(0.62);
  const base = countershade(sp.colors.body, sp.colors.belly, -0.35, 0.45);
  const t = new THREE.Color();
  switch (sp.id) {
    case 'chevreuil':
    case 'cerf':
      // Miroir blanc autour de la queue, ligne du dos plus sombre.
      return (q, out) => {
        base(q, out);
        mix(out, dark, smooth(0.75, 0.98, q.up) * 0.5, out);
        const rump = smooth(0.84, 0.97, q.u) * (1 - smooth(0.2, 0.75, q.up));
        return mix(out, acc, rump, out);
      };
    case 'renard':
      // Poitrail et ventre blancs (bien marqués), dos roux un peu plus sombre.
      return (q, out) => {
        out.copy(top);
        mix(out, dark, smooth(0.6, 1, q.up) * 0.3, out);
        const white = smooth(-0.15, -0.45, q.up) * (q.u < 0.6 ? 1 : 1 - smooth(0.6, 0.9, q.u)) + smooth(0.0, 0.12, 0.12 - q.u) * smooth(-0.2, 0.4, -q.up + 0.3);
        return mix(out, bel, white, out);
      };
    case 'beagle':
      // Tricolore : selle noire sur le dos, flancs fauves, ventre blanc.
      return (q, out) => {
        base(q, out);
        const saddle = smooth(0.25, 0.6, q.up) * smooth(0.25, 0.4, q.u) * (1 - smooth(0.85, 0.95, q.u));
        return mix(out, t.set('#1d1a18'), saddle, out);
      };
    case 'border':
      // Noir, collier blanc et poitrail blanc.
      return (q, out) => {
        out.copy(top);
        const collar = 1 - smooth(0.1, 0.22, q.u);
        const chest = smooth(-0.1, -0.5, q.up) * (1 - smooth(0.35, 0.6, q.u));
        return mix(out, bel, Math.max(collar, chest), out);
      };
    case 'chat':
      // Chat noir et blanc : plastron et ventre blancs.
      return (q, out) => {
        out.copy(top);
        return mix(out, bel, smooth(-0.1, -0.5, q.up) * (1 - smooth(0.55, 0.8, q.u)) + (1 - smooth(0.05, 0.18, q.u)) * smooth(0.2, -0.2, q.up), out);
      };
    case 'sanglier':
      // Crinière plus sombre sur l'échine, soies grisonnantes sur les flancs.
      return (q, out) => {
        out.copy(top);
        mix(out, t.set('#5a4c42'), smooth(-0.2, 0.3, q.up) * (1 - smooth(0.5, 0.9, q.up)) * 0.35, out);
        return mix(out, t.set('#15100c'), smooth(0.7, 0.95, q.up), out);
      };
    case 'lezard':
      // Lézard des murailles : dos brun moucheté, bande sombre sur les flancs, ventre crème.
      return (q, out) => {
        base(q, out);
        const fleck = Math.sin(q.z * 160) * Math.sin(q.x * 220 + q.z * 40) > 0.55 ? 1 : 0;
        mix(out, t.set('#3a2a18'), smooth(0.1, 0.35, q.up) * (1 - smooth(0.5, 0.75, q.up)) * 0.7, out);
        return mix(out, t.set('#e8d8a8'), fleck * 0.5 * smooth(0.4, 0.8, q.up), out);
      };
    case 'ecureuil':
      return (q, out) => mix(top, bel, smooth(-0.1, -0.5, q.up) * (1 - smooth(0.6, 0.9, q.u)), out);
    default:
      return base;
  }
}

/** Profil du corps (fraction de la longueur → largeur et hauteur relatives, décalage vertical). */
function bodyProfile(sp: Critter): [number, number, number, number][] {
  if (sp.id === 'sanglier')
    // Avant massif (garrot haut), arrière plus étroit.
    return [[0, 0.5, 0.6, 0.05], [0.08, 0.9, 1.05, 0.06], [0.3, 1.05, 1.15, 0.08], [0.6, 0.92, 0.95, 0.02], [0.88, 0.8, 0.8, 0], [1, 0.4, 0.45, 0]];
  if (sp.neck)
    // Cervidés : poitrail profond, ventre rentré, croupe ronde.
    return [[0, 0.45, 0.55, 0.08], [0.1, 0.8, 0.95, 0.05], [0.3, 0.92, 1, 0], [0.6, 0.8, 0.82, 0.08], [0.85, 0.88, 0.9, 0.05], [1, 0.4, 0.5, 0.05]];
  if (sp.gait === 'bond')
    // Lapin, écureuil : arrière rond et plus gros.
    return [[0, 0.45, 0.5, 0], [0.15, 0.75, 0.8, 0], [0.45, 0.85, 0.9, 0.02], [0.75, 1.05, 1.05, 0.05], [0.95, 0.75, 0.8, 0.05], [1, 0.4, 0.45, 0.05]];
  if (sp.reptile) return [[0, 0.4, 0.5, 0], [0.15, 0.85, 0.85, 0], [0.5, 1, 0.9, 0], [0.85, 0.8, 0.75, 0], [1, 0.5, 0.5, 0]];
  return [[0, 0.5, 0.55, 0.05], [0.12, 0.85, 0.9, 0.03], [0.35, 0.95, 1, 0], [0.65, 0.85, 0.85, 0.04], [0.88, 0.9, 0.9, 0.05], [1, 0.45, 0.5, 0.05]];
}

export function makeCritter(sp: Critter, track: Track, mats: Map<string, THREE.Material>): Rig {
  const mat = vcMat(mats, track);
  const mk = (geo: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(track(geo), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const L = sp.len;
  const nk = sp.neck ?? 0;
  const legH = sp.height * (sp.legs ?? (sp.spiky ? 0.3 : sp.gait === 'bond' ? 0.3 : 0.55));
  const depth = sp.height - legH; // épaisseur du corps
  const hh = depth * 0.5 * (nk ? 0.95 : sp.reptile ? 0.85 : 1);
  const hw = depth * 0.5 * (nk ? 0.7 : sp.reptile ? 1.7 : sp.spiky ? 1.25 : 0.82);
  // Reptile : ventre presque au sol, pattes écartées sur les côtés.
  const cy = sp.reptile ? hh * 1.25 : legH + hh;
  body.position.y = 0;
  const big = L > 0.5;
  const radial = big ? 14 : 10;

  // ---------- Corps ----------
  const prof = bodyProfile(sp);
  const bodyLen = L * (sp.reptile ? 0.42 : 0.92);
  const sec: Section[] = prof.map(([u, w, h, y]) => ({ t: -bodyLen / 2 + u * bodyLen, w: hw * w, h: hh * h, y: cy + hh * y }));
  if (sp.spiky) {
    // Hérisson : dôme bas, plat dessous.
    const dome: Section[] = [0, 0.12, 0.35, 0.65, 0.9, 1].map((u, i) => ({ t: -bodyLen / 2 + u * bodyLen, w: hw * [0.5, 0.85, 1, 1, 0.85, 0.45][i], h: hh * [0.55, 0.9, 1.05, 1.05, 0.9, 0.5][i], y: cy + hh * 0.1, p: 2.4 }));
    mk(loft(dome, countershade(sp.colors.belly, sp.colors.belly), { radial }), body);
    // Piquants : petits cônes serrés sur le dessus, brun foncé à pointe claire.
    const spines: THREE.BufferGeometry[] = [];
    const r = mulberry32(7);
    const cone = new THREE.ConeGeometry(L * 0.016, L * 0.11, 4, 1);
    cone.translate(0, L * 0.05, 0);
    const nSp = 320;
    const dark = C('#3a2c22'), tip = C('#e6d6b8'), c = new THREE.Color();
    for (let i = 0; i < nSp; i++) {
      const u = r(), a = (r() - 0.5) * Math.PI * 1.1;
      const z = -bodyLen * 0.48 + u * bodyLen * 0.96;
      const prof2 = Math.sin(Math.PI * (0.08 + u * 0.88));
      const g = cone.clone();
      const n = new THREE.Vector3(Math.sin(a) * 1.1, Math.cos(a), (u - 0.45) * 0.9).normalize();
      // Couchés vers l'arrière.
      n.z += 0.9;
      n.normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
      g.translate(Math.sin(a) * hw * 0.9 * prof2, cy + hh * 0.1 + Math.cos(a) * hh * 0.95 * prof2, z);
      const p = g.attributes.position;
      const cols = new Float32Array(p.count * 3);
      for (let k = 0; k < p.count; k++) {
        // Pointe (sommet du cône) claire.
        const isTip = k === 0 || g.attributes.normal.getY(k) > 0.9;
        mix(dark, tip, isTip ? 1 : 0, c).multiplyScalar(0.85 + r() * 0.3);
        cols.set([c.r, c.g, c.b], k * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      g.deleteAttribute('uv');
      spines.push(g);
    }
    cone.dispose();
    for (const g of spines) mk(g, body);
  } else {
    mk(loft(sec, bodyPainter(sp), { radial }), body);
  }
  if (sp.gait === 'bond') {
    // Lapin, écureuil : grosses cuisses arrière sur les flancs.
    for (const s of [-1, 1]) mk(blob(hw * 0.45, hh * 0.75, bodyLen * 0.26, bodyPainter(sp), 1), body, s * hw * 0.62, cy - hh * 0.15, bodyLen * 0.28);
  }
  if (nk) {
    // Cou : de l'avant du dos vers la tête, penché vers l'avant.
    const nl = depth * 0.95 * nk;
    const neckSec: Section[] = [
      { t: 0, w: hw * 0.62, h: hh * 0.7, y: 0 },
      { t: nl * 0.4, w: hw * 0.45, h: hh * 0.5, y: -nl * 0.18 },
      { t: nl, w: hw * 0.36, h: hh * 0.42, y: -nl * 0.42 },
    ];
    const neckPaint = sp.id === 'cerf' ? solid('#5e3e24') : countershade(sp.colors.body, sp.colors.accent ?? sp.colors.belly, -0.75, 0.3);
    mk(loft(neckSec, neckPaint, { radial, axis: 'y' }), body, 0, cy + hh * 0.35, -bodyLen * 0.38);
  }

  // ---------- Tête ----------
  const head = new THREE.Group();
  const hr = sp.reptile ? L * 0.065 : Math.max(depth * (nk ? 0.36 : sp.spiky ? 0.4 : 0.5), L * 0.1);
  const sn = sp.snout ?? 1;
  if (nk) head.position.set(0, cy + hh * 0.35 + depth * 0.95 * nk, -bodyLen * 0.38 - depth * 0.95 * nk * 0.42);
  else head.position.set(0, cy + hh * (sp.reptile ? 0 : 0.3), -bodyLen / 2 - hr * (sp.reptile ? 0.2 : 0.35));
  body.add(head);
  if (sp.reptile) head.scale.set(1, 0.6, 1); // tête plate et pointue
  const headLen = hr * (1.3 + Math.min(1.1, sn) * 0.9);
  const muzzle = sp.colors.accent && (sp.id === 'renard' || sp.id === 'border' || sp.id === 'chevreuil' || sp.id === 'cerf') ? C(sp.colors.accent) : C(sp.colors.head);
  const headCol = C(sp.colors.head);
  const t = new THREE.Color();
  const headPaint: Painter = (q: Paint, out) => {
    out.copy(headCol);
    // Museau (u petit = bout du nez) : plus clair dessous chez le renard, le chevreuil ; blanc chez le border.
    const snoutK = 1 - smooth(0.25, 0.5, q.u);
    if (sp.id === 'renard') mix(out, muzzle, smooth(0.1, -0.4, q.up) * (1 - smooth(0.6, 0.85, q.u)), out);
    else if (sp.id === 'border') mix(out, muzzle, smooth(0.3, 0.05, Math.abs(q.x) / hr) * (1 - smooth(0.7, 0.9, q.u)) + snoutK * 0.8, out);
    else if (sp.neck) mix(out, muzzle, smooth(0.1, -0.5, q.up) * snoutK, out);
    else if (sp.id === 'beagle') mix(out, t.set('#f2ece0'), snoutK * smooth(0.6, -0.2, q.up) + smooth(0.25, 0.05, Math.abs(q.x) / hr) * (1 - smooth(0.45, 0.7, q.u)), out);
    else if (sp.id === 'chat') mix(out, t.set('#f2f2f2'), snoutK * smooth(0.5, -0.3, q.up), out);
    else if (sp.id === 'herisson') mix(out, t.set('#6a5444'), 1 - smooth(0.5, 0.9, q.u), out);
    else if (sp.id === 'sanglier') mix(out, t.set('#241c16'), smooth(0.4, 0.9, q.u) * smooth(-0.2, 0.6, q.up), out);
    return out;
  };
  const hs: Section[] = [
    { t: -headLen, w: hr * 0.22 * (0.7 + 0.3 * sn), h: hr * 0.24, y: -hr * 0.25 },
    { t: -headLen * 0.82, w: hr * 0.36, h: hr * 0.36, y: -hr * 0.2 },
    { t: -headLen * 0.55, w: hr * 0.55, h: hr * 0.55, y: -hr * 0.08 },
    { t: -headLen * 0.3, w: hr * 0.82, h: hr * 0.78, y: 0.02 * hr },
    { t: -headLen * 0.08, w: hr * 0.86, h: hr * 0.85, y: 0.05 * hr },
    { t: hr * 0.12, w: hr * 0.55, h: hr * 0.6, y: 0 },
    { t: hr * 0.25, w: hr * 0.2, h: hr * 0.25, y: 0 },
  ];
  if (sp.spiky) for (const s of hs) s.y = (s.y ?? 0) - hr * 0.1;
  const headGeo = loft(hs, headPaint, { radial: big ? 12 : 10 });
  mk(headGeo, head, 0, 0, hr * 0.2);
  // Truffe, yeux.
  const noseCol = sp.id === 'sanglier' ? '#4a3a34' : sp.id === 'lapin' ? '#5a4038' : '#121212';
  mk(blob(hr * (sp.id === 'sanglier' ? 0.26 : 0.15), hr * (sp.id === 'sanglier' ? 0.22 : 0.12), hr * 0.08, solid(noseCol), 1), head, 0, -hr * 0.25, -headLen + hr * 0.24);
  const eyeR = hr * (sp.gait === 'bond' ? 0.16 : sp.reptile ? 0.12 : 0.11);
  for (const s of [-1, 1]) {
    const ex = s * hr * 0.62;
    mk(blob(eyeR * 0.6, eyeR, eyeR, solid('#0b0907'), 1), head, ex, hr * 0.28, -headLen * 0.35 + hr * 0.2);
    mk(blob(eyeR * 0.25, eyeR * 0.3, eyeR * 0.3, solid('#f4f4f4'), 0), head, ex + s * eyeR * 0.4, hr * 0.28 + eyeR * 0.4, -headLen * 0.35 + hr * 0.2 - eyeR * 0.45);
  }
  // Oreilles.
  const ears: THREE.Object3D[] = [];
  if (sp.ears) {
    const earBack = sp.id === 'renard' ? '#1a1410' : sp.id === 'lapin' ? '#4a3a2c' : sp.colors.head;
    for (const s of [-1, 1]) {
      const eg = new THREE.Group();
      const long = sp.ears === 'long';
      const round = sp.ears === 'rond';
      const floppy = round && (sp.id === 'labrador' || sp.id === 'beagle');
      const el = hr * (long ? 1.6 : round ? (floppy ? 0.95 : 0.4) : sp.neck ? 0.95 : 0.7);
      const ew = hr * (long ? 0.26 : round ? (floppy ? 0.32 : 0.3) : sp.neck ? 0.32 : 0.3);
      const inner = C(sp.id === 'chevreuil' || sp.id === 'cerf' || sp.id === 'lapin' ? '#e6c8b8' : '#d8b0a0');
      const back = C(earBack);
      const eSec: Section[] = [
        { t: 0, w: ew * 0.7, h: ew * 0.35 },
        { t: el * 0.35, w: ew, h: ew * 0.32 },
        { t: el * 0.8, w: ew * (round ? 0.85 : 0.5), h: ew * 0.22 },
        { t: el, w: ew * (round ? 0.5 : 0.12), h: ew * 0.12 },
      ];
      // Intérieur de l'oreille (face avant, -Z) plus clair, dos de la couleur de la tête ou plus sombre.
      const earPaint: Painter = (q, out) => mix(back, inner, smooth(0.1, 0.6, -q.z / ew) * (1 - smooth(0.7, 0.95, q.u)) * (floppy ? 0 : 1), out);
      mk(loft(eSec, earPaint, { radial: 8, axis: 'y' }), eg);
      // Oreilles tombantes (labrador, beagle) : accrochées en haut des côtés de la tête, pendantes.
      eg.position.set(s * hr * (floppy ? 0.62 : 0.5), hr * (floppy ? 0.5 : 0.6), hr * 0.05);
      eg.rotation.set(floppy ? 0.1 : -0.15, s * 0.2, floppy ? -s * (Math.PI - 0.35) : -s * (long ? 0.12 : sp.neck ? 0.65 : 0.3));
      head.add(eg);
      ears.push(eg);
    }
  }
  if (sp.antlers) {
    // Bois : merrain courbé et quatre andouillers de chaque côté.
    const bone = C('#d8c8a8'), base2 = C('#6a5038');
    const ap: Painter = (q, out) => mix(base2, bone, q.u, out);
    for (const s of [-1, 1]) {
      const beam = new THREE.Group();
      beam.position.set(s * hr * 0.28, hr * 0.72, hr * 0.1);
      beam.rotation.set(-0.35, 0, -s * 0.42);
      mk(limb(hr * 3.2, hr * 0.1, hr * 0.06, ap, 6), beam).rotation.x = Math.PI;
      for (let k = 0; k < 4; k++) {
        const tine = mk(limb(hr * (1.2 - k * 0.18), hr * 0.07, hr * 0.03, (q, out) => out.copy(bone), 5), beam);
        tine.position.y = hr * (0.6 + k * 0.75);
        tine.rotation.set(Math.PI - 0.95, 0, s * 0.15);
      }
      head.add(beam);
    }
  }
  if (sp.id === 'sanglier') {
    // Défenses.
    for (const s of [-1, 1]) mk(blob(hr * 0.05, hr * 0.14, hr * 0.05, solid('#efe6d4'), 0), head, s * hr * 0.25, -hr * 0.25, -headLen * 0.7).rotation.x = -0.6;
  }

  // ---------- Queue ----------
  let tail: THREE.Object3D | null = null;
  if (sp.tail) {
    const tg = new THREE.Group();
    tg.position.set(0, cy + hh * (sp.reptile ? 0 : 0.45), bodyLen / 2 - hh * 0.1);
    const tcol = C(sp.colors.body);
    const tip = C(sp.colors.accent ?? sp.colors.body);
    let geo: THREE.BufferGeometry;
    if (sp.tail === 'touffe') {
      const tl = L * (sp.id === 'ecureuil' ? 0.85 : 0.5);
      const tw = hh * (sp.id === 'ecureuil' ? 0.75 : 0.55);
      geo = loft(
        [0, 0.15, 0.45, 0.75, 0.92, 1].map((u, i) => ({ t: u * tl, w: tw * [0.25, 0.7, 1, 0.95, 0.6, 0.15][i], h: tw * [0.25, 0.7, 1, 0.9, 0.55, 0.15][i] })),
        (q, out) => mix(tcol, tip, sp.colors.accent ? smooth(0.68, 0.82, q.u) : 0, out),
        { radial: 10 },
      );
      tg.rotation.x = sp.id === 'ecureuil' ? -1.05 : 0.35;
    } else if (sp.tail === 'long') {
      const tl = L * (sp.reptile ? 0.6 : sp.id === 'chat' ? 0.6 : 0.42);
      const tw = hh * (sp.reptile ? 0.55 : 0.18);
      geo = loft(
        [0, 0.3, 0.7, 1].map((u, i) => ({ t: u * tl, w: tw * [1, 0.8, 0.45, 0.08][i], h: tw * [1, 0.75, 0.42, 0.08][i] * (sp.reptile ? 0.7 : 1) })),
        sp.reptile ? bodyPainter(sp) : (q, out) => mix(tcol, tip, sp.id === 'beagle' || sp.id === 'border' ? smooth(0.75, 0.85, q.u) : 0, out),
        { radial: 8 },
      );
      tg.rotation.x = sp.reptile ? 0.05 : sp.id === 'chat' ? -0.3 : 0.6;
    } else {
      geo = blob(hh * 0.22, hh * 0.25, hh * 0.18, solid(sp.colors.accent ?? sp.colors.body), 1);
      tg.rotation.x = 0.3;
    }
    mk(geo, tg);
    body.add(tg);
    tail = tg;
  }

  // ---------- Pattes ----------
  const legs: Rig['legs'] = [];
  const knees = big && !sp.reptile;
  const lw = Math.max(0.003, L * (nk ? 0.028 : sp.spiky ? 0.03 : sp.reptile ? 0.018 : sp.gait === 'bond' ? 0.04 : 0.045));
  const hoof = sp.neck || sp.id === 'sanglier';
  const legCol = C(sp.colors.legs);
  const sock = sp.id === 'renard' ? C('#1a1410') : sp.id === 'border' || sp.id === 'beagle' || sp.id === 'chat' ? C('#f2f2f2') : legCol;
  const hoofCol = C('#1c1612');
  for (const front of [true, false]) {
    for (const left of [true, false]) {
      const g = new THREE.Group();
      const sx = left ? -1 : 1;
      const embed = hh * 0.55;
      const up = sp.reptile ? cy / Math.cos(1.1) : legH * (knees ? 0.52 : 1) + embed;
      const lo = legH * 0.48;
      const thick = (front ? 1 : sp.gait === 'bond' ? 2.2 : 1.35) * lw;
      g.position.set(sx * hw * (sp.reptile ? 0.95 : 0.55), legH + embed - (knees ? 0 : 0), (front ? -1 : 1) * bodyLen * (sp.reptile ? 0.3 : 0.34));
      const bodyCol = C(sp.colors.body);
      const paintUpper: Painter = knees
        ? (q, out) => mix(bodyCol, legCol, smooth(-up * 0.6, -up, q.y) * (sp.id === 'renard' ? 0.5 : 1), out)
        : (q, out) => mix(sp.spiky || sp.gait === 'bond' ? bodyCol : legCol, sock, smooth(-up * 0.6, -up * 0.85, q.y), out);
      mk(limb(up, thick * (sp.reptile ? 1 : 1.7), thick * (knees ? 0.85 : sp.reptile ? 0.6 : 0.75), paintUpper, 8), g);
      let knee: THREE.Group | undefined;
      let rest: [number, number] = [0, 0];
      if (knees) {
        knee = new THREE.Group();
        knee.position.y = -up;
        g.add(knee);
        const paintLower: Painter = (q, out) => mix(legCol, sock, smooth(-lo * 0.1, -lo * 0.5, q.y), out);
        mk(limb(lo, thick * 0.8, thick * 0.6, paintLower, 7), knee);
        // Sabot ou patte.
        if (hoof) mk(blob(thick * 0.75, thick * 0.9, thick * 1.1, (q, out) => out.copy(hoofCol), 1), knee, 0, -lo + thick * 0.6, -thick * 0.3);
        else mk(blob(thick * 0.95, thick * 0.6, thick * 1.5, (q, out) => out.copy(sock), 1), knee, 0, -lo + thick * 0.45, -thick * 0.5);
        // Pattes arrière : jarret (cuisse vers l'arrière, canon vers l'avant).
        rest = front ? [0.02, -0.04] : [-0.28, 0.42];
      } else if (sp.reptile) {
        mk(blob(thick * 1.4, thick * 0.5, thick * 1.6, (q, out) => out.copy(legCol), 0), g, 0, -up, -thick * 0.4);
      } else {
        mk(blob(thick * 0.9, thick * 0.55, thick * (sp.gait === 'bond' && !front ? 2.4 : 1.4), (q, out) => out.copy(sock), 1), g, 0, -up + thick * 0.4, -thick * 0.5);
      }
      if (sp.reptile) {
        // Pattes écartées sur les côtés (coude vers l'extérieur).
        g.position.y = cy;
        g.rotation.z = sx * 1.1;
      }
      g.rotation.x = rest[0];
      if (knee) knee.rotation.x = rest[1];
      root.add(g);
      legs.push({ g, knee, front, left, rest });
    }
  }
  return { root, body, head, legs, tail, ears, sp };
}
