// Bouquetins des Alpes sur la carte montagne : petites hardes qui marchent sur les pentes, s'arrêtent
// au hasard pour brouter ou regarder autour, puis repartent. Modèles low-poly légers (téléphone).
//   - comportement : fonction pure `stepIbex` (testée) ;
//   - dessin : un groupe par animal (corps, cou, tête, cornes annelées, barbiche, pattes articulées).
import * as THREE from 'three';
import { mergeStatic, rigRefs } from './fusion';
import { mulberry32 } from './terrain';
import { addDetail } from './detail';

export type IbexMode = 'marche' | 'pause' | 'broute';

export interface IbexState {
  x: number;
  z: number;
  yaw: number;
  mode: IbexMode;
  /** Temps restant dans la pause / le broutage (s). */
  timer: number;
  /** Destination de la marche. */
  tx: number;
  tz: number;
  /** Centre du territoire de la harde. */
  hx: number;
  hz: number;
  speed: number;
  /** Phase du pas (rad). */
  phase: number;
}

export const IBEX = { range: 26, walk: 0.75, maxSlope: 1.1, turn: 1.6 };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Choisit une nouvelle destination dans le territoire, en évitant les pentes trop raides. */
function pickTarget(s: IbexState, rnd: () => number, groundAt: (x: number, z: number) => number) {
  for (let i = 0; i < 6; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * IBEX.range;
    const tx = s.hx + Math.cos(a) * r;
    const tz = s.hz + Math.sin(a) * r;
    const d = Math.hypot(tx - s.x, tz - s.z);
    if (d < 3) continue;
    const slope = Math.abs(groundAt(tx, tz) - groundAt(s.x, s.z)) / d;
    if (slope < IBEX.maxSlope || i === 5) return { tx, tz };
  }
  return { tx: s.hx, tz: s.hz };
}

/** Un pas de simulation d'un bouquetin (fonction pure). */
export function stepIbex(s: IbexState, dt: number, rnd: () => number, groundAt: (x: number, z: number) => number): IbexState {
  if (s.mode !== 'marche') {
    const timer = s.timer - dt;
    if (timer > 0) return { ...s, timer, speed: Math.max(0, s.speed - dt * 2) };
    // Fin de la pause : on repart vers un nouveau point.
    return { ...s, ...pickTarget(s, rnd, groundAt), mode: 'marche', timer: 0 };
  }
  const dx = s.tx - s.x;
  const dz = s.tz - s.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.6) {
    // Arrivé : pause ou broutage, de 2 à 9 secondes.
    const mode: IbexMode = rnd() < 0.6 ? 'broute' : 'pause';
    return { ...s, mode, timer: 2 + rnd() * 7 };
  }
  // Tourne progressivement vers la destination (avant du modèle = -Z, comme les oiseaux).
  const want = Math.atan2(-dx, -dz);
  const diff = wrap(want - s.yaw);
  const yaw = wrap(s.yaw + Math.max(-IBEX.turn * dt, Math.min(IBEX.turn * dt, diff)));
  // Ralentit dans les virages serrés et en montée raide.
  const ahead = groundAt(s.x - Math.sin(yaw), s.z - Math.cos(yaw)) - groundAt(s.x, s.z);
  const target = IBEX.walk * (Math.abs(diff) > 1 ? 0.35 : 1) * (ahead > 0.6 ? 0.6 : 1);
  const speed = s.speed + (target - s.speed) * Math.min(1, dt * 3);
  const step = speed * dt;
  return {
    ...s,
    yaw,
    speed,
    x: s.x - Math.sin(yaw) * step,
    z: s.z - Math.cos(yaw) * step,
    phase: (s.phase + (step / 0.9) * Math.PI * 2) % (Math.PI * 2),
  };
}

/** Centres des hardes : sur les premières pentes autour de la vallée (visibles depuis le départ). */
export function ibexHerds(groundAt: (x: number, z: number) => number, count = 3): { x: number; z: number }[] {
  const rnd = mulberry32(0x1b3c);
  const out: { x: number; z: number }[] = [];
  let tries = 0;
  while (out.length < count && tries < 400) {
    tries++;
    const a = (out.length / count) * Math.PI * 2 + rnd() * 1.2;
    const r = 70 + rnd() * 45;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = groundAt(x, z);
    const slope = Math.abs(groundAt(x + 4, z) - groundAt(x - 4, z)) / 8 + Math.abs(groundAt(x, z + 4) - groundAt(x, z - 4)) / 8;
    if (y > 6 && y < 45 && slope < 0.7) out.push({ x, z });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Modèle low-poly d'un bouquetin (≈ 1,4 m de long, 0,9 m au garrot). Avant = -Z.

interface IbexRig {
  root: THREE.Group;
  body: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  legs: { hip: THREE.Group; knee: THREE.Group; front: boolean; left: boolean }[];
  tail: THREE.Mesh;
}

function makeRig(shared: ReturnType<typeof sharedParts>, male: boolean, scale: number): IbexRig {
  const { g, m } = shared;
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.78;
  root.add(body);
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], s: [number, number, number], r: [number, number, number] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...p);
    mesh.scale.set(...s);
    mesh.rotation.set(...r);
    parent.add(mesh);
    return mesh;
  };
  // Tronc (épaules un peu plus hautes et massives que la croupe), ventre clair.
  add(body, g.capsule, m.coat, [0, 0.02, 0], [0.27, 0.42, 0.25], [Math.PI / 2, 0, 0]);
  add(body, g.ball, m.coat, [0, 0.07, -0.36], [0.27, 0.3, 0.3]);
  add(body, g.ball, m.belly, [0, -0.14, -0.05], [0.2, 0.12, 0.45]);
  add(body, g.ball, m.coatDark, [0, 0.2, -0.12], [0.08, 0.05, 0.4]); // raie dorsale
  // Cou + tête (groupe articulé : se baisse pour brouter).
  const neck = new THREE.Group();
  neck.position.set(0, 0.12, -0.55);
  body.add(neck);
  add(neck, g.capsule, m.coat, [0, 0.17, -0.1], [0.13, 0.27, 0.13], [-0.5, 0, 0]);
  const head = new THREE.Group();
  head.position.set(0, 0.42, -0.26);
  neck.add(head);
  add(head, g.ball, m.coat, [0, 0, 0], [0.11, 0.12, 0.15]);
  add(head, g.ball, m.coat, [0, -0.05, -0.15], [0.075, 0.08, 0.14]); // museau
  add(head, g.ball, m.dark, [0, -0.06, -0.27], [0.045, 0.04, 0.03]); // truffe
  add(head, g.cone, m.coatDark, [0, -0.16, -0.12], [0.035, 0.12, 0.035], [Math.PI, 0, 0]); // barbiche
  for (const sx of [-1, 1]) {
    add(head, g.ball, m.eye, [sx * 0.085, 0.03, -0.07], [0.02, 0.02, 0.02]);
    add(head, g.cone, m.coat, [sx * 0.1, 0.07, 0.05], [0.035, 0.09, 0.02], [0.3, 0, sx * -1.2]); // oreilles
    // Cornes annelées, recourbées vers l'arrière (longues chez le mâle).
    const horn = new THREE.Mesh(male ? g.hornM : g.hornF, m.horn);
    horn.position.set(sx * 0.05, 0.09, -0.02);
    horn.scale.set(sx, 1, 1);
    head.add(horn);
  }
  // Pattes : hanche (cuisse) + genou (canon) + sabot.
  const legs: IbexRig['legs'] = [];
  for (const [front, z] of [[true, -0.4], [false, 0.36]] as const) {
    for (const left of [true, false]) {
      const hip = new THREE.Group();
      hip.position.set(left ? 0.15 : -0.15, -0.05, z);
      body.add(hip);
      add(hip, g.capsule, m.coat, [0, -0.17, 0], [0.075, 0.17, 0.08]);
      const knee = new THREE.Group();
      knee.position.set(0, -0.36, 0);
      hip.add(knee);
      add(knee, g.capsule, m.legs, [0, -0.15, 0], [0.04, 0.15, 0.045]);
      add(knee, g.box, m.dark, [0, -0.33, -0.015], [0.06, 0.05, 0.08]);
      legs.push({ hip, knee, front, left });
    }
  }
  const tail = add(body, g.cone, m.coatDark, [0, 0.12, 0.5], [0.05, 0.12, 0.05], [-2.2, 0, 0]);
  root.scale.setScalar(scale);
  return { root, body, neck, head, legs, tail };
}

function sharedParts(track: <T extends { dispose(): void }>(x: T) => T) {
  const hornCurve = (len: number, curl: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const a = t * curl;
      pts.push(new THREE.Vector3(t * 0.06, Math.sin(a) * len * 0.62, (1 - Math.cos(a)) * len * 0.55));
    }
    return new THREE.CatmullRomCurve3(pts);
  };
  const horn = (len: number, curl: number, r: number) => {
    const geo = new THREE.TubeGeometry(hornCurve(len, curl), 14, r, 6, false);
    // Anneaux (bourrelets) et pointe effilée.
    const pos = geo.attributes.position;
    const tmp = new THREE.Vector3();
    const curve = hornCurve(len, curl);
    for (let i = 0; i < pos.count; i++) {
      const ring = Math.floor(i / 7);
      const t = ring / 14;
      const c = curve.getPoint(Math.min(1, t));
      tmp.fromBufferAttribute(pos, i).sub(c);
      const k = (1 - 0.8 * t) * (1 + (ring % 2 === 0 && t < 0.8 ? 0.18 : 0));
      tmp.multiplyScalar(k).add(c);
      pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
    }
    geo.computeVertexNormals();
    return track(geo);
  };
  // Pelage et cornes : léger grain (détail de surface partagé).
  const lam = (c: string) => track(addDetail(new THREE.MeshLambertMaterial({ color: c, flatShading: true }), { kind: 'feuillage', strength: 0.6 }));
  return {
    g: {
      capsule: track(new THREE.CapsuleGeometry(1, 1, 3, 7)),
      ball: track(new THREE.IcosahedronGeometry(1, 1)),
      cone: track(new THREE.ConeGeometry(1, 1, 5)),
      box: track(new THREE.BoxGeometry(1, 1, 1)),
      hornM: horn(0.75, 2.1, 0.045),
      hornF: horn(0.26, 1.5, 0.022),
    },
    m: {
      coat: lam('#8a7458'),
      coatDark: lam('#5e4a36'),
      belly: lam('#cdbb9a'),
      legs: lam('#4f3f30'),
      dark: lam('#221d18'),
      horn: lam('#77695a'),
      eye: track(new THREE.MeshLambertMaterial({ color: '#1a1208', emissive: '#2a1a08' })),
    },
  };
}

export interface Herds {
  update(dt: number, camera?: THREE.Camera): void;
  /** État courant (inspection, tests). */
  readonly animals: IbexState[];
}

/** Crée les hardes et les ajoute à la scène ; `update` les fait vivre. */
export function buildIbex(
  scene: THREE.Scene,
  groundAt: (x: number, z: number) => number,
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { perHerd?: number; herds?: number } = {},
): Herds {
  const shared = sharedParts(track);
  const rnd = mulberry32(0xb0c);
  const animals: IbexState[] = [];
  const rigs: IbexRig[] = [];
  for (const h of ibexHerds(groundAt, opts.herds ?? 3)) {
    const n = opts.perHerd ?? 5;
    for (let i = 0; i < n; i++) {
      const x = h.x + (rnd() - 0.5) * 12;
      const z = h.z + (rnd() - 0.5) * 12;
      animals.push({ x, z, yaw: rnd() * Math.PI * 2, mode: 'broute', timer: rnd() * 6, tx: x, tz: z, hx: h.x, hz: h.z, speed: 0, phase: rnd() * 6 });
      // Un ou deux mâles aux grandes cornes par harde, des femelles et un éterlou plus petit.
      const male = i < 2;
      const rig = makeRig(shared, male, i === n - 1 ? 0.7 : male ? 1.05 : 0.9);
      mergeStatic(rig.root, track, rigRefs(rig)); // 28 dessins → 13
      scene.add(rig.root);
      rigs.push(rig);
    }
  }
  const look = new THREE.Vector3();
  let t = 0;
  const update = (dt: number, camera?: THREE.Camera) => {
    t += dt;
    for (let i = 0; i < animals.length; i++) {
      const s = (animals[i] = stepIbex(animals[i], dt, rnd, groundAt));
      const rig = rigs[i];
      // Loin de la caméra : on ne calcule que la position (pas l'animation des pattes).
      const d = camera ? camera.position.distanceTo(look.set(s.x, rig.root.position.y, s.z)) : 0;
      const far = d > 220;
      // Au-delà de ~260 m, un bouquetin fait moins de deux pixels : on ne le dessine plus.
      rig.root.visible = d < 260;
      const y = groundAt(s.x, s.z);
      rig.root.position.set(s.x, y, s.z);
      // Le corps suit la pente dans le sens de la marche.
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const pitch = Math.atan2(groundAt(s.x + fx * 0.6, s.z + fz * 0.6) - groundAt(s.x - fx * 0.6, s.z - fz * 0.6), 1.2);
      rig.root.rotation.set(0, s.yaw, 0);
      // Corps : suit la pente (limité, pour ne pas le mettre à la verticale) et plonge un peu en broutant.
      rig.body.rotation.x = Math.max(-0.35, Math.min(0.35, pitch * 0.8)) - (s.mode === 'broute' ? 0.12 : 0);
      if (far) continue;
      const walk = Math.min(1, s.speed / IBEX.walk);
      // Pattes : allure en diagonale (antérieur gauche avec postérieur droit).
      for (const leg of rig.legs) {
        const ph = s.phase + (leg.front === leg.left ? 0 : Math.PI);
        leg.hip.rotation.x = Math.sin(ph) * 0.45 * walk;
        leg.knee.rotation.x = (leg.front ? -1 : 1) * Math.max(0, Math.cos(ph)) * 0.6 * walk;
      }
      // Tête : baissée pour brouter (avec de petits coups de tête), haute et mobile en pause.
      const graze = s.mode === 'broute' ? 1 : 0;
      const target = graze ? -1.75 + Math.sin(t * 3 + i) * 0.06 : 0.12 + Math.sin(t * 0.7 + i * 2) * 0.08;
      rig.neck.rotation.x += (target - rig.neck.rotation.x) * Math.min(1, dt * 3);
      rig.head.rotation.x += ((graze ? -0.75 : 0) - rig.head.rotation.x) * Math.min(1, dt * 3);
      rig.neck.rotation.y = s.mode === 'pause' ? Math.sin(t * 0.5 + i) * 0.5 : 0;
      rig.tail.rotation.z = Math.sin(t * 9 + i) * 0.15 * (Math.sin(t * 0.8 + i) > 0.7 ? 1 : 0);
      rig.body.position.y = 0.78 + Math.abs(Math.sin(s.phase)) * 0.025 * walk;
    }
  };
  update(0);
  return { update, animals };
}
