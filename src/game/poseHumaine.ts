// Animation des personnages humains (Robin, Justine), sans Three.js : à partir de l'état de la marche, calcule
// une pose (angles des articulations dans les axes du modèle, décalage du bassin). Le modèle 3D l'applique à ses
// os (gltfHumain.ts, ou humain.ts pour la version construite en code). Testée (humain.test.ts).
//
// Axes du modèle : X = droite du personnage, Y = haut, Z = arrière (il regarde vers -Z).
// Signes : rotation +X d'une cuisse ou d'un bras = vers l'avant ; flexion du genou et du coude en positif
// (le modèle les applique dans le bon sens) ; pied : + = pointe relevée ; tronc et tête : + = vers l'arrière.
//
// Cycle de marche (phase 0..2π pour deux pas, jambe droite qui pose le talon à 0) : flexion de hanche, genou
// fléchi au chargement puis pendant le pas suivant, cheville (talon, pied à plat, poussée), orteils qui plient
// à la poussée, bassin qui tourne et s'abaisse du côté de la jambe libre, épaules en contre-rotation, bras
// opposés aux jambes, corps plus haut au milieu de l'appui. Course : buste penché, genoux montés, bras pliés.
// Attente : respiration, poids qui passe d'une jambe à l'autre, regard qui se promène.
// Sauts : simple (jambes repliées puis tendues), double (salto avant groupé), saut chargé (accroupi qui tremble,
// envol « fusée », salto au sommet, chute bras écartés, réception un genou à terre).
import type { FlightState } from './flight';

export type V3 = [number, number, number];

export interface LegPose {
  hip: V3;
  knee: number;
  ankle: number;
  toes: number;
}
export interface ArmPose {
  /** Clavicule (épaule qui monte, avance). */
  clav: V3;
  /** Bras : x = vers l'avant, z = écarté du corps (0 = le long du corps), y = rotation. */
  upper: V3;
  elbow: number;
  hand: V3;
}
export interface Pose {
  /** Décalage du bassin (m) : vers le haut, vers l'avant (-Z). */
  bodyY: number;
  bodyF: number;
  /** Salto : rotation de tout le corps autour du bassin (rad, négatif = vers l'avant). */
  flip: number;
  pelvis: V3;
  spine: V3;
  chest: V3;
  neck: V3;
  head: V3;
  /** Droite, puis gauche. */
  legs: [LegPose, LegPose];
  arms: [ArmPose, ArmPose];
  /** Cheveux longs (Justine) : balancement. */
  hair: V3;
}

export type PoseInput = Pick<FlightState, 'mode' | 'flapPhase' | 'grounded'> &
  Partial<Pick<FlightState, 'speed' | 'vy' | 'charge' | 'jumpKind' | 'jumpT'>>;

const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sm = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Bosse gaussienne sur un cycle (u et c en fractions de cycle). */
const bump = (u: number, c: number, w: number) => {
  let d = u - c;
  d -= Math.round(d);
  return Math.exp(-(d * d) / (2 * w * w));
};
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Durées et amplitudes (secondes, radians). */
export const POSE = {
  /** Salto du double saut. */
  flipTime: 0.62,
  /** Saut chargé : durée totale d'appui, réception « un genou à terre », puis relevé. */
  charge: 3,
  kneel: 0.75,
  rise: 0.45,
};

function legRest(): LegPose {
  return { hip: [0, 0, 0], knee: 0.04, ankle: 0, toes: 0 };
}
function armRest(): ArmPose {
  return { clav: [0, 0, 0], upper: [0, 0, 0.1], elbow: 0.18, hand: [0, 0, 0] };
}
export function restPose(): Pose {
  return {
    bodyY: 0,
    bodyF: 0,
    flip: 0,
    pelvis: [0, 0, 0],
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    neck: [0, 0, 0],
    head: [0, 0, 0],
    legs: [legRest(), legRest()],
    arms: [armRest(), armRest()],
    hair: [0, 0, 0],
  };
}

/** Mélange deux poses (t = 0 : a, 1 : b). */
export function mixPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const v = (p: V3, q: V3): V3 => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
  return {
    bodyY: lerp(a.bodyY, b.bodyY, t),
    bodyF: lerp(a.bodyF, b.bodyF, t),
    flip: lerp(a.flip, b.flip, t),
    pelvis: v(a.pelvis, b.pelvis),
    spine: v(a.spine, b.spine),
    chest: v(a.chest, b.chest),
    neck: v(a.neck, b.neck),
    head: v(a.head, b.head),
    legs: [0, 1].map((i) => ({
      hip: v(a.legs[i].hip, b.legs[i].hip),
      knee: lerp(a.legs[i].knee, b.legs[i].knee, t),
      ankle: lerp(a.legs[i].ankle, b.legs[i].ankle, t),
      toes: lerp(a.legs[i].toes, b.legs[i].toes, t),
    })) as [LegPose, LegPose],
    arms: [0, 1].map((i) => ({
      clav: v(a.arms[i].clav, b.arms[i].clav),
      upper: v(a.arms[i].upper, b.arms[i].upper),
      elbow: lerp(a.arms[i].elbow, b.arms[i].elbow, t),
      hand: v(a.arms[i].hand, b.arms[i].hand),
    })) as [ArmPose, ArmPose],
    hair: v(a.hair, b.hair),
  };
}

/**
 * Animateur : garde les valeurs lissées (passage marche → course → saut, réception, regard).
 * `height` = taille du personnage (m) ; `walkSpeed` = vitesse de marche (m/s).
 */
export class HumanAnimator {
  private air = 0;
  private t = 0;
  private gaze = 0;
  private landing = 0; // temps restant de la réception (s)
  private landHard = 0; // 0..1 : force de la réception
  private kneel = 0; // > 0 : réception du saut chargé en cours (s écoulées)
  private lastVy = 0;
  private wasGrounded = true;
  private lastKind: PoseInput['jumpKind'];
  private hairV = 0;
  private hairA = 0;
  constructor(
    private height: number,
    private walkSpeed: number,
  ) {}

  update(s: PoseInput, dt: number): Pose {
    this.t += dt;
    const t = this.t;
    const sp = s.speed ?? 0;
    const asp = Math.abs(sp);
    const vy = s.vy ?? 0;
    const walkK = clamp01(asp / (this.walkSpeed * 0.45));
    const runK = sm(this.walkSpeed * 1.35, this.walkSpeed * 2.6, asp);
    const back = sp < -0.05 ? -1 : 1;
    const kind = s.jumpKind;
    const jt = s.jumpT ?? 0;

    // Réception : force selon la vitesse de chute juste avant de toucher le sol.
    if (s.grounded && !this.wasGrounded) {
      const impact = clamp01((-this.lastVy - 2) / 14);
      if (this.lastKind === 'super' && -this.lastVy > 12) this.kneel = 1e-6;
      else if (impact > 0.05) {
        this.landing = 0.18 + 0.45 * impact;
        this.landHard = impact;
      }
    }
    if (!s.grounded) {
      this.lastVy = vy;
      this.lastKind = kind;
    }
    this.wasGrounded = s.grounded;
    this.landing = Math.max(0, this.landing - dt);
    if (this.kneel > 0) {
      this.kneel += dt;
      if (this.kneel > POSE.kneel + POSE.rise || (asp > this.walkSpeed * 0.6 && this.kneel > 0.35)) this.kneel = 0;
    }
    this.air = lerp(this.air, s.grounded ? 0 : 1, 1 - Math.exp(-dt * (s.grounded ? 16 : 9)));

    // ---------------- Marche, course, attente ----------------
    const p = this.gait(s.flapPhase, walkK, runK, back, t);

    // Saut chargé, au sol : accroupi de plus en plus, bras en arrière, qui tremble.
    const ch = (s.charge ?? 0) > 0 ? clamp01((s.charge ?? 0) / POSE.charge) : 0;
    let pose = p;
    if (ch > 0 && s.grounded) pose = mixPose(p, this.charging(ch, t), sm(0.08, 0.22, ch));

    // Réception (petite flexion) ou réception « un genou à terre » après le saut chargé.
    if (this.landing > 0 && s.grounded) {
      const k = Math.sin(clamp01(this.landing / (0.18 + 0.45 * this.landHard)) * Math.PI) * (0.35 + 0.65 * this.landHard);
      pose = mixPose(pose, this.crouch(0.35 + 0.6 * this.landHard), k);
    }
    if (this.kneel > 0) {
      const u = this.kneel;
      const k = u < POSE.kneel ? sm(0, 0.08, u) : 1 - sm(POSE.kneel, POSE.kneel + POSE.rise, u);
      pose = mixPose(pose, this.superLanding(u), k);
    }

    // ---------------- En l'air ----------------
    if (this.air > 0.01) {
      let a: Pose;
      if (kind === 'super') a = this.superAir(vy, jt, t);
      else if (kind === 'double') a = this.doubleAir(vy, jt);
      else a = this.jumpAir(vy, runK);
      pose = mixPose(pose, a, this.air);
    }

    // Cheveux longs : ressort amorti qui suit les mouvements verticaux et la course.
    const target = clamp01(-vy / 12) * 0.5 - clamp01(vy / 12) * 0.25 + runK * 0.35;
    this.hairV += ((target - this.hairA) * 60 - this.hairV * 9) * dt;
    this.hairA += this.hairV * dt;
    pose.hair = [this.hairA + Math.sin(t * 1.3) * 0.02, Math.sin(t * 0.9) * 0.03 * (1 - walkK), 0];
    return pose;
  }

  /** Allure au sol : attente, marche, course (et marche à reculons). */
  private gait(ph: number, walkK: number, runK: number, back: number, t: number): Pose {
    const P = restPose();
    const idle = 1 - walkK;
    const H = this.height;
    const legs: [LegPose, LegPose] = [legRest(), legRest()];
    for (let i = 0; i < 2; i++) {
      // u : fraction du cycle de cette jambe (0 = talon posé) ; à reculons, le cycle se déroule à l'envers.
      let u = (ph / TAU + (i === 0 ? 0 : 0.5)) % 1;
      if (back < 0) u = (1 - u) % 1;
      const c = Math.cos(u * TAU);
      // Marche : flexion de hanche de +22° (talon posé) à -12° (poussée), genou, cheville, orteils.
      const hipW = 0.085 + 0.3 * c + 0.06 * Math.sin(u * TAU);
      const kneeW = 0.25 * bump(u, 0.12, 0.06) + 1.05 * bump(u, 0.72, 0.12) + 0.05;
      const ankW = 0.06 * bump(u, 0.0, 0.04) - 0.12 * bump(u, 0.09, 0.04) + 0.16 * bump(u, 0.42, 0.1) - 0.36 * bump(u, 0.62, 0.05) + 0.07 * bump(u, 0.84, 0.08);
      const toeW = 0.55 * bump(u, 0.58, 0.06);
      // Course : appui plus court, genou très fléchi pendant la phase aérienne, pied à plat.
      const hipR = 0.25 + 0.55 * Math.cos(u * TAU - 0.25);
      const kneeR = 0.55 * bump(u, 0.1, 0.07) + 1.9 * bump(u, 0.62, 0.15) + 0.15;
      const ankR = 0.12 * bump(u, 0.0, 0.05) - 0.45 * bump(u, 0.38, 0.06) + 0.1 * bump(u, 0.75, 0.1);
      const toeR = 0.45 * bump(u, 0.35, 0.05);
      const hip = lerp(hipW, hipR, runK) * walkK * (back < 0 ? 0.7 : 1);
      // Attente : une jambe porte le poids, l'autre est un peu fléchie (bascule lente).
      const shift = Math.sin(t * 0.42 + 0.6) * 0.5 + 0.5;
      const relax = (i === 0 ? shift : 1 - shift) * 0.16 * idle;
      legs[i] = {
        hip: [hip + relax * 0.4, 0, (i === 0 ? 1 : -1) * 0.02 * idle],
        knee: lerp(kneeW, kneeR, runK) * walkK + relax + 0.04 * idle,
        ankle: lerp(ankW, ankR, runK) * walkK - relax * 0.35,
        toes: lerp(toeW, toeR, runK) * walkK,
      };
    }
    P.legs = legs;
    const phR = back < 0 ? -ph : ph;
    const s1 = Math.sin(phR), c1 = Math.cos(phR);
    // Haut du corps à mi-appui, plus bas au double appui (deux fois par cycle) ; course : rebond plus fort.
    const bobW = (-0.011 * Math.cos(2 * phR) - 0.004) * H;
    const bobR = (0.022 * Math.abs(Math.sin(phR + 0.3)) - 0.03) * H;
    const shiftIdle = (Math.sin(t * 0.42 + 0.6) * 0.5 + 0.5 - 0.5) * 2;
    P.bodyY = lerp(bobW, bobR, runK) * walkK - 0.004 * H * idle * (1 + 0.3 * Math.sin(t * 1.4));
    P.bodyF = 0.04 * runK * walkK;
    P.pelvis = [-0.06 * runK * walkK, 0.09 * c1 * walkK * (1 - 0.4 * runK), 0.05 * s1 * walkK * (1 - 0.5 * runK) + 0.045 * shiftIdle * idle];
    // Buste : penché en course, contre-rotation des épaules, respiration à l'arrêt.
    const breath = Math.sin(t * 1.35) * 0.5 + 0.5;
    P.spine = [-0.03 - 0.16 * runK * walkK + 0.012 * breath * idle, -0.04 * c1 * walkK, -0.025 * s1 * walkK - 0.03 * shiftIdle * idle];
    P.chest = [-0.05 * runK * walkK + 0.018 * breath * idle, -0.1 * c1 * walkK * (1 + 0.3 * runK), 0.012 * shiftIdle * idle];
    // Tête : stable, regard qui se promène à l'arrêt.
    this.gaze = lerp(this.gaze, idle * (Math.sin(t * 0.31) * 0.45 + Math.sin(t * 0.83 + 1) * 0.12), 1 - Math.exp(-0.035));
    P.neck = [0.06 * runK * walkK + 0.02, 0.1 * c1 * walkK + this.gaze * 0.45, 0];
    P.head = [0.02 * runK * walkK + Math.sin(t * 0.52) * 0.03 * idle, this.gaze * 0.55, Math.sin(t * 0.27) * 0.03 * idle];
    // Bras opposés aux jambes, coude plié en courant ; à l'arrêt, ils pendent, à peine décollés du corps.
    const armA = lerp(0.32, 0.85, runK) * walkK;
    for (let i = 0; i < 2; i++) {
      const sw = (i === 0 ? -c1 : c1) * armA + 0.05 * runK;
      P.arms[i] = {
        clav: [0, 0, 0.02 * breath * idle + 0.03 * runK * Math.max(0, sw)],
        upper: [sw + 0.02 * Math.sin(t * 1.1 + i) * idle, 0, 0.1 + 0.04 * runK + 0.015 * breath * idle],
        elbow: lerp(0.2 + 0.25 * Math.max(0, sw), 1.45 + 0.25 * Math.max(0, sw), runK) * Math.max(walkK, 0.5) + 0.12 * idle,
        hand: [0.15 * runK, 0, 0],
      };
    }
    return P;
  }

  /** Accroupi (réception d'un saut) : profondeur 0..1. */
  private crouch(k: number): Pose {
    const P = restPose();
    const H = this.height;
    P.bodyY = -0.2 * H * k;
    P.bodyF = 0.03 * k;
    P.spine = [-0.35 * k, 0, 0];
    P.chest = [-0.1 * k, 0, 0];
    P.neck = [0.25 * k, 0, 0];
    for (let i = 0; i < 2; i++) {
      P.legs[i] = { hip: [1.0 * k, 0, (i === 0 ? 1 : -1) * 0.06 * k], knee: 1.9 * k, ankle: 0.85 * k, toes: 0 };
      P.arms[i] = { clav: [0, 0, 0], upper: [0.55 * k, 0, 0.22 * k], elbow: 0.5 * k, hand: [0, 0, 0] };
    }
    return P;
  }

  /** Saut chargé en cours (c = 0..1) : de plus en plus bas, bras ramenés en arrière, tremblement. */
  private charging(c: number, t: number): Pose {
    const k = 0.35 + 0.65 * sm(0.05, 0.6, c);
    const P = this.crouch(k * 0.95);
    const tr = c * c * 0.035;
    const j = (f: number, ph: number) => Math.sin(t * f + ph) * tr;
    P.spine = [-0.5 * k + j(41, 0), j(37, 1), j(43, 2)];
    P.chest = [-0.12 * k, 0, 0];
    P.neck = [0.4 * k, 0, 0];
    P.head = [0.1 * k + j(39, 3), 0, 0];
    for (let i = 0; i < 2; i++) {
      P.arms[i] = { clav: [0, 0, -0.04 * k], upper: [-0.75 * k + j(45, i), 0, 0.28 * k], elbow: 0.25, hand: [0.4 * k, 0, 0] };
      P.legs[i].hip[0] += j(47, i + 4);
    }
    P.bodyY += j(53, 7) * 0.05 * this.height;
    return P;
  }

  /** Saut simple : jambes repliées en montant, tendues vers le sol en descendant, bras qui équilibrent. */
  private jumpAir(vy: number, runK: number): Pose {
    const P = restPose();
    const up = sm(-1, 2, vy);
    P.spine = [-0.08, 0, 0];
    for (let i = 0; i < 2; i++) {
      const lead = i === 0 ? 1 : 0;
      P.legs[i] = {
        hip: [lerp(0.25, 0.75, up) * (lead ? 1 : 0.55) + 0.25 * runK * lead, 0, 0],
        knee: lerp(0.35, 1.25, up) * (lead ? 1 : 0.8),
        ankle: lerp(0.15, -0.25, up),
        toes: 0,
      };
      P.arms[i] = { clav: [0, 0, 0.05], upper: [lerp(0.35, 0.9, up), 0, lerp(0.55, 0.3, up)], elbow: lerp(0.35, 0.75, up), hand: [0, 0, 0] };
    }
    return P;
  }

  /** Double saut : salto avant groupé, puis jambes tendues pour retomber. */
  private doubleAir(vy: number, jt: number): Pose {
    const u = clamp01(jt / POSE.flipTime);
    const tuck = Math.sin(Math.min(1, u * 1.15) * Math.PI);
    const P = mixPose(this.jumpAir(vy, 0), this.tuck(), tuck);
    P.flip = -TAU * easeInOut(u);
    return P;
  }

  /** Position groupée (salto) : genoux contre la poitrine, bras autour des tibias. */
  private tuck(): Pose {
    const P = restPose();
    P.bodyY = -0.06 * this.height;
    P.spine = [-0.45, 0, 0];
    P.chest = [-0.2, 0, 0];
    P.neck = [-0.25, 0, 0];
    for (let i = 0; i < 2; i++) {
      P.legs[i] = { hip: [1.75, 0, (i === 0 ? 1 : -1) * 0.08], knee: 2.15, ankle: -0.3, toes: 0 };
      P.arms[i] = { clav: [0, 0, 0], upper: [0.95, 0, 0.2], elbow: 1.35, hand: [0.3, 0, 0] };
    }
    return P;
  }

  /** Saut chargé en l'air : envol « fusée », salto groupé au sommet, chute bras écartés, jambes prêtes. */
  private superAir(vy: number, jt: number, t: number): Pose {
    const V0 = Math.sqrt(2 * 9.8 * 30);
    const apexT = V0 / 9.8; // ~2,47 s
    const rocket = restPose();
    rocket.neck = [0.2, 0, 0];
    rocket.head = [0.15, 0, 0];
    rocket.spine = [0.05, 0, 0];
    for (let i = 0; i < 2; i++) {
      rocket.legs[i] = { hip: [i === 0 ? 0.05 : -0.05, 0, 0], knee: i === 0 ? 0.05 : 0.25, ankle: -0.6, toes: -0.2 };
      rocket.arms[i] = { clav: [0, 0, -0.03], upper: [-0.25, 0, 0.12], elbow: 0.08, hand: [-0.2, 0, 0] };
    }
    // Chute : bras écartés (planeur), jambes un peu fléchies, regard vers le bas.
    const glide = restPose();
    glide.spine = [0.08, 0, 0];
    glide.neck = [-0.25, 0, 0];
    for (let i = 0; i < 2; i++) {
      const w = Math.sin(t * 2.1 + i * 2) * 0.05;
      glide.legs[i] = { hip: [0.35 + (i === 0 ? 0.15 : -0.05), 0, (i === 0 ? 1 : -1) * 0.12], knee: 0.6 + (i === 0 ? 0.2 : 0), ankle: 0.1, toes: 0 };
      glide.arms[i] = { clav: [0, 0, 0.06], upper: [0.15 + w, 0, 1.15 + w], elbow: 0.3, hand: [0, 0, 0.2] };
    }
    // Au sommet : salto groupé lent (de 0,4 s avant à 0,55 s après le sommet).
    const f0 = apexT - 0.4, f1 = apexT + 0.55;
    const u = clamp01((jt - f0) / (f1 - f0));
    const tuck = Math.sin(u * Math.PI);
    let pose = mixPose(rocket, glide, sm(apexT - 0.9, apexT + 0.7, jt));
    pose = mixPose(pose, this.tuck(), tuck);
    pose.flip = -TAU * easeInOut(u);
    // Juste avant le sol : jambes sous le corps.
    const ready = sm(-10, -20, vy);
    if (ready > 0) {
      const land = restPose();
      for (let i = 0; i < 2; i++) {
        land.legs[i] = { hip: [i === 0 ? 0.55 : 0.2, 0, (i === 0 ? 1 : -1) * 0.1], knee: i === 0 ? 0.7 : 0.4, ankle: 0.2, toes: 0 };
        land.arms[i] = { clav: [0, 0, 0.05], upper: [0.3, 0, 0.9], elbow: 0.4, hand: [0, 0, 0] };
      }
      pose = mixPose(pose, land, ready * 0.6);
    }
    return pose;
  }

  /** Réception du saut chargé : un genou à terre, un poing au sol, puis on se relève. */
  private superLanding(u: number): Pose {
    const P = restPose();
    const H = this.height;
    const look = sm(0.25, 0.6, u);
    P.bodyY = -0.27 * H;
    P.bodyF = -0.02;
    P.spine = [-0.55, 0.12, 0];
    P.chest = [-0.15, 0.08, 0];
    P.neck = [0.35 + 0.35 * look, 0, 0];
    P.head = [0.1 + 0.25 * look, -0.1, 0];
    // Droite : genou au sol ; gauche : pied devant.
    P.legs[0] = { hip: [0.15, 0, 0.12], knee: 2.25, ankle: -0.4, toes: 0.6 };
    P.legs[1] = { hip: [1.45, 0, -0.1], knee: 1.6, ankle: 0.45, toes: 0 };
    P.arms[0] = { clav: [0, 0, -0.05], upper: [0.85, 0, 0.15], elbow: 0.15, hand: [0, 0, 0] };
    P.arms[1] = { clav: [0, 0, 0.05], upper: [-0.2, 0, 0.75], elbow: 0.5, hand: [0, 0, 0] };
    return P;
  }
}
