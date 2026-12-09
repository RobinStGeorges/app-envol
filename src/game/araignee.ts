// Araignée (tégénaire) : marche sur toutes les surfaces — sol, murs, plafonds, meubles — et tire un fil de soie
// pour se balancer comme Spider-Man.
//   - posée (mode « walk ») : elle avance dans le plan de la surface ; en arrivant contre un mur elle passe
//     dessus (son « haut » devient la normale du mur), elle contourne les arêtes ;
//   - en l'air (mode « fly ») : chute libre avec un peu de contrôle, ou balancier au bout de son fil ;
//   - fil : un appui le tire vers le point visé (portée WEB.range), un autre appui le lâche (il reste accroché
//     même quand elle se pose, comme le fil de sécurité des vraies araignées). Au bout du fil,
//     saut (maintenu) ou haut remonte le long du fil, bas le redescend, gauche / droite donne de l'élan sur le côté. Si elle
//     marche avec un fil accroché, elle « déroule » de la soie : en sautant d'une table, elle reste pendue.
// Fonctions pures (testées) ; le modèle 3D est en bas du fichier.
import * as THREE from 'three';
import type { Controls } from '../lib/controls';
import type { FlightParams, FlightState } from './flight';

export type V3 = [number, number, number];

export const WEB = {
  /** Portée du fil (m). */
  range: 15,
  /** Vitesse pour remonter / dérouler le fil (m/s). */
  reel: 1.6,
  /** Remontée du fil avec la touche de saut maintenue (m/s). */
  reelJump: 2.4,
  /** Longueur minimale du fil (m). */
  minRope: 0.04,
  /** Hauteur d'un saut (m). */
  jump: 0.18,
  /** Course : × la marche. */
  run: 3,
  /** Contrôle en l'air et élan sur le fil (m/s²). */
  air: 1.6,
  swing: 2.4,
};

const G = 9.81;
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: V3, fallback: V3 = [0, 1, 0]): V3 => {
  const l = len(a);
  return l > 1e-9 ? scale(a, 1 / l) : fallback;
};

/** Rotation de `v` autour de l'axe unitaire `k` (Rodrigues). */
export function rotateAround(v: V3, k: V3, a: number): V3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return add(add(scale(v, c), scale(cross(k, v), s)), k, dot(k, v) * (1 - c));
}

/** Applique à `v` la rotation qui amène `from` sur `to` (vecteurs unitaires). */
export function rotateFromTo(v: V3, from: V3, to: V3): V3 {
  const c = dot(from, to);
  if (c > 0.99999) return v;
  let axis = cross(from, to);
  if (len(axis) < 1e-6) axis = Math.abs(from[0]) < 0.9 ? norm(cross(from, [1, 0, 0])) : norm(cross(from, [0, 1, 0]));
  return rotateAround(v, norm(axis), Math.acos(Math.max(-1, Math.min(1, c))));
}

/** Avant tangent à la surface, recalé perpendiculairement à la normale. */
const tangent = (f: V3, n: V3): V3 => {
  const t = sub(f, scale(n, dot(f, n)));
  return len(t) > 1e-6 ? norm(t) : norm(cross(n, [1, 0, 0]), [0, 0, -1]);
};

export interface SpiderParams {
  /** Surface la plus proche (sol, murs, meubles) à moins de `maxDist`. */
  surface: (p: V3, maxDist: number) => { point: V3; normal: V3; dist: number } | null;
  /** Point touché par le fil tiré de `from` vers `dir` (unitaire), ou null. */
  webcast: (from: V3, dir: V3, maxDist: number) => V3 | null;
}

/** Un pas de simulation de l'araignée. */
export function stepSpider(s: FlightState, c: Controls, dt: number, p: FlightParams, sp: SpiderParams): FlightState {
  const R = p.radius ?? 0.01;
  let pos: V3 = [s.x, s.y, s.z];
  let n: V3 = s.sn ?? [0, 1, 0];
  let f: V3 = s.sf ?? [-Math.sin(s.yaw), 0, -Math.cos(s.yaw)];
  let v: V3 = s.sv ?? [0, 0, 0];
  let anchor = s.anchor ?? null;
  let rope = s.rope ?? 0;
  let mode = s.mode === 'walk' ? 'walk' : 'fly';
  let speed = s.speed;
  const walk = p.cruise;
  const run = p.cruise * WEB.run * ((p.maxFactor ?? 2.2) / 2.2);

  // --- Fil : un appui tire, un autre lâche.
  const webPressed = !!c.land && !s.landHeld;
  if (webPressed) {
    if (anchor) anchor = null;
    else {
      const dir = norm(c.aim ?? add(f, n, 0.8));
      const from = add(pos, n, R * 0.5);
      const hit = sp.webcast(from, dir, WEB.range);
      if (hit) {
        anchor = hit;
        rope = Math.max(WEB.minRope, len(sub(hit, pos)));
      }
    }
  }
  const jumpPressed = c.flap && !s.jumpHeld;

  if (mode === 'walk') {
    // Virage autour de la normale (droite = sens horaire vu de dessus de la surface).
    f = tangent(rotateAround(f, n, -(c.turn || 0) * p.agility * dt), n);
    const target = (c.climb || 0) * ((c.climb || 0) < 0 ? walk * 0.6 : c.hover ? run : walk);
    speed += (target - speed) * Math.min(1, dt * 10);
    const moved = add(pos, f, speed * dt);
    const surf = sp.surface(moved, R * 2.5);
    if (!surf || jumpPressed) {
      // Plus de surface sous les pattes (ou saut) : en l'air.
      mode = 'fly';
      v = add(scale(f, speed), jumpPressed ? scale(n, Math.sqrt(2 * G * WEB.jump)) : [0, 0, 0]);
      pos = add(moved, n, jumpPressed ? R * 0.3 : 0);
    } else {
      const nn = norm([surf.normal[0], surf.normal[1], surf.normal[2]]);
      f = tangent(rotateFromTo(f, n, nn), nn);
      n = nn;
      pos = add(surf.point, n, R);
      v = scale(f, speed);
    }
    // Fil accroché en marchant : la soie se déroule (le fil ne tire pas, il ne fait que suivre).
    if (anchor) rope = Math.max(rope, len(sub(pos, anchor)));
  } else {
    // --- En l'air : gravité, un peu de traînée ; le cap tourne autour de la verticale.
    f = tangent(rotateAround(f, [0, 1, 0], -(c.turn || 0) * p.agility * dt), [0, 1, 0]);
    v = add(v, [0, -G, 0], dt);
    if (anchor) {
      // Au bout du fil : saut (maintenu) ou haut remonte le fil, bas le déroule, gauche/droite donne de l'élan.
      const reel = c.flap ? Math.max(WEB.reelJump, (c.climb || 0) * WEB.reel) : (c.climb || 0) * WEB.reel;
      rope = Math.max(WEB.minRope, Math.min(WEB.range * 1.5, rope - reel * dt));
      const right = norm(cross(f, [0, 1, 0]));
      v = add(v, right, (c.turn || 0) * WEB.swing * dt);
      v = add(v, f, (c.hover ? 1 : 0) * WEB.swing * dt);
    } else v = add(v, f, (c.climb || 0) * WEB.air * dt);
    v = scale(v, Math.max(0, 1 - 0.12 * dt));
    pos = add(pos, v, dt);
    if (anchor) {
      const d = sub(pos, anchor);
      const L = len(d);
      if (L > rope) {
        const u = scale(d, 1 / L);
        pos = add(anchor, u, rope);
        const radial = dot(v, u);
        if (radial > 0) v = sub(v, scale(u, radial)); // le fil retient : on garde la vitesse tangente
      }
    }
    // Le corps se redresse doucement en l'air (au bout du fil : tête vers le point d'accroche).
    const upWanted: V3 = anchor ? norm(sub(anchor, pos)) : [0, 1, 0];
    n = norm(add(n, sub(upWanted, n), Math.min(1, dt * 4)));
    speed = len(v);
    // Contact : elle s'accroche à la surface touchée. Le fil reste accroché (soie de sécurité) jusqu'à ce qu'on le lâche.
    const surf = sp.surface(pos, R * 1.1);
    const falling = dot(v, surf ? surf.normal : [0, 1, 0]) <= 0.3;
    if (surf && falling && (s.airTime ?? 1) > 0.08) {
      const nn = norm(surf.normal);
      mode = 'walk';
      // Cap conservé (la caméra ne fait pas volte-face) ; sur un mur ou un plafond, on le recale dans la surface.
      f = tangent(rotateFromTo(f, n, nn), nn);
      n = nn;
      pos = add(surf.point, n, R);
      speed = 0;
      v = [0, 0, 0];
    }
  }
  if (pos[1] > p.ceiling) pos[1] = p.ceiling;
  if (!pos.every(Number.isFinite)) {
    pos = [0, 5, 0];
    v = [0, 0, 0];
    n = [0, 1, 0];
  }
  const airborne = mode !== 'walk';
  // Tangage / cap pour le reste du jeu (sons, HUD) ; le rendu et la caméra utilisent n et f.
  const yaw = Math.atan2(-f[0], -f[2]);
  const pitch = Math.asin(Math.max(-1, Math.min(1, f[1])));
  const stride = 0.06;
  const flapPhase = airborne ? s.flapPhase : (((s.flapPhase + (speed / stride) * Math.PI * 2 * dt) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return {
    ...s,
    x: pos[0],
    y: pos[1],
    z: pos[2],
    yaw,
    pitch,
    roll: 0,
    speed,
    vy: v[1],
    mode: mode as FlightState['mode'],
    grounded: !airborne,
    flapPhase,
    sn: n,
    sf: f,
    sv: v,
    anchor,
    rope,
    landHeld: !!c.land,
    jumpHeld: !!c.flap,
    airTime: airborne ? (s.airTime ?? 0) + dt : 0,
  };
}

// ---------------------------------------------------------------------------------------------
// Modèle : tégénaire brune, céphalothorax + abdomen à chevrons, 8 pattes articulées et annelées.

export interface SpiderModel {
  root: THREE.Group;
  web: THREE.Line;
  animate(s: FlightState, dt: number): void;
  dispose(): void;
}

/** `span` : envergure des pattes (m). */
export function buildSpider(span: number): SpiderModel {
  const disposables: { dispose(): void }[] = [];
  const T = <X extends { dispose(): void }>(x: X) => (disposables.push(x), x);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const k = span / 0.07; // proportions dessinées pour 7 cm de pattes
  // Abdomen : dégradé brun avec chevrons plus clairs (couleurs par sommet).
  const abdGeo = T(new THREE.SphereGeometry(0.0055 * k, 14, 10));
  abdGeo.scale(1, 0.8, 1.35);
  const col: number[] = [];
  const P = abdGeo.attributes.position;
  const dark = new THREE.Color('#3b2a1e');
  const light = new THREE.Color('#9c7c58');
  const mid = new THREE.Color('#5e4430');
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) / (0.0055 * k);
    const y = P.getY(i) / (0.0055 * k);
    const z = P.getZ(i) / (0.0055 * k * 1.35);
    // Chevrons sur le dos : bandes en V le long de l'abdomen.
    const chevron = y > 0.2 && Math.abs(Math.sin((z * 3.2 + Math.abs(x) * 1.6) * Math.PI)) > 0.75 && Math.abs(x) < 0.6;
    const c = y < -0.3 ? mid : chevron ? light : dark;
    col.push(c.r, c.g, c.b);
  }
  abdGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const furMat = T(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  const abd = new THREE.Mesh(abdGeo, furMat);
  abd.position.set(0, 0.0045 * k, 0.0075 * k);
  body.add(abd);
  const ceph = new THREE.Mesh(T(new THREE.SphereGeometry(0.0038 * k, 12, 8)), T(new THREE.MeshStandardMaterial({ color: '#6a4c34', roughness: 0.7 })));
  ceph.scale.set(1, 0.7, 1.2);
  ceph.position.set(0, 0.0035 * k, -0.002 * k);
  body.add(ceph);
  // Yeux (petits points brillants) et chélicères.
  const eyeMat = T(new THREE.MeshStandardMaterial({ color: '#080808', roughness: 0.15, metalness: 0.2 }));
  const eyeGeo = T(new THREE.SphereGeometry(0.0005 * k, 6, 4));
  for (const [x, y] of [[-0.0012, 0.0062], [0.0012, 0.0062], [-0.002, 0.0058], [0.002, 0.0058]]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.position.set(x * k, y * k, -0.0058 * k);
    body.add(e);
  }
  const chel = T(new THREE.ConeGeometry(0.0008 * k, 0.0025 * k, 5));
  chel.rotateX(Math.PI);
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(chel, ceph.material);
    m.position.set(sx * 0.0009 * k, 0.0022 * k, -0.0062 * k);
    body.add(m);
  }
  // Pattes : 4 paires, 3 segments (fémur qui monte, tibia qui redescend, tarse au sol), annelées.
  const legMat = T(new THREE.MeshStandardMaterial({ color: '#5a412d', roughness: 0.8 }));
  const ringMat = T(new THREE.MeshStandardMaterial({ color: '#2e2117', roughness: 0.8 }));
  const segGeo = T(new THREE.CylinderGeometry(0.00065 * k, 0.0005 * k, 1, 6));
  segGeo.translate(0, 0.5, 0);
  const jointGeo = T(new THREE.SphereGeometry(0.0006 * k, 6, 4));
  type Leg = { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group; side: number; idx: number; base: number };
  const legs: Leg[] = [];
  const lengths = [1.15, 1.0, 0.92, 1.1]; // paires I à IV (la première et la dernière plus longues)
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.002 * k, 0.003 * k, (-0.0035 + i * 0.0018) * k);
      const a = 0.95 - i * 0.6; // pattes en éventail : la première paire vers l'avant, la dernière vers l'arrière
      const base = side > 0 ? a : Math.PI - a;
      hip.rotation.y = base;
      body.add(hip);
      const L = lengths[i] * 0.011 * k;
      const fem = new THREE.Mesh(segGeo, i % 2 ? legMat : ringMat);
      fem.scale.set(1, L, 1);
      const knee = new THREE.Group();
      knee.position.y = L;
      hip.add(fem, knee);
      knee.add(new THREE.Mesh(jointGeo, ringMat));
      const tib = new THREE.Mesh(segGeo, legMat);
      tib.scale.set(0.85, L * 1.05, 0.85);
      const ankle = new THREE.Group();
      ankle.position.y = L * 1.05;
      knee.add(tib, ankle);
      ankle.add(new THREE.Mesh(jointGeo, ringMat));
      const tar = new THREE.Mesh(segGeo, ringMat);
      tar.scale.set(0.7, L * 0.55, 0.7);
      ankle.add(tar);
      legs.push({ hip, knee, ankle, side, idx: i, base });
    }
  }
  // Fil de soie : de la filière (bout de l'abdomen) au point d'accroche, en coordonnées monde.
  const webGeo = T(new THREE.BufferGeometry());
  webGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const web = new THREE.Line(webGeo, T(new THREE.LineBasicMaterial({ color: '#f4f4f4', transparent: true, opacity: 0.85 })));
  web.frustumCulled = false;
  web.visible = false;
  web.userData.noWeb = true;
  root.userData.noWeb = true;

  const tmpV = new THREE.Vector3();
  const legEuler = new THREE.Euler();
  let t = 0;
  return {
    root,
    web,
    animate(s, dt) {
      t += dt;
      const airborne = s.mode !== 'walk';
      const ph = s.flapPhase;
      const moving = !airborne && Math.abs(s.speed) > 0.01;
      for (const l of legs) {
        // Démarche en tétrapode alterné : pattes I et III d'un côté avec II et IV de l'autre.
        const group = (l.idx + (l.side > 0 ? 1 : 0)) % 2;
        const p = ph + group * Math.PI;
        const swing = moving ? Math.sin(p) * 0.35 : 0;
        const lift = moving ? Math.max(0, Math.cos(p)) * 0.35 : 0;
        // Fémur levé vers l'extérieur (~30°), tibia qui redescend vers le sol, tarse posé ; en l'air les pattes
        // se replient un peu. Repère du groupe : +Y le long du segment, +X vers l'extérieur après la rotation Y.
        const fold = airborne ? 0.35 + Math.sin(t * 6 + l.idx) * 0.08 : 0;
        legEuler.set(0, l.base + swing * l.side, -(Math.PI / 2 - 0.55 - lift + fold), 'YXZ');
        l.hip.quaternion.setFromEuler(legEuler);
        l.knee.rotation.z = -(1.77 - lift * 0.6 - fold * 0.5);
        l.ankle.rotation.z = 0.2 - fold * 0.3;
      }
      // Respiration et petit balancement de l'abdomen.
      abd.rotation.x = Math.sin(t * 2) * 0.03 + (airborne ? -0.25 : 0);
      // Fil.
      web.visible = !!s.anchor;
      if (s.anchor) {
        abd.getWorldPosition(tmpV);
        const a = webGeo.attributes.position as THREE.BufferAttribute;
        a.setXYZ(0, tmpV.x, tmpV.y, tmpV.z);
        a.setXYZ(1, s.anchor[0], s.anchor[1], s.anchor[2]);
        a.needsUpdate = true;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
