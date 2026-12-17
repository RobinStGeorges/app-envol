// Personnages humains jouables (Robin et Justine), construits en code à l'échelle réelle (Robin 1,85 m).
// Corps en « lofts » lisses (formes.ts) peints en couleurs de sommets : veste à revers et chemise dans le V,
// robe à corsage de dentelle sous un gilet matelassé, visage (yeux, sourcils, bouche, barbe peinte sur la
// peau), mains avec pouce, chaussures à semelle. Un seul matériau ; les pièces fixes de chaque articulation
// sont fusionnées (fusion.ts). Squelette en groupes imbriqués, animé par l'état de la marche : pas, course,
// saut, attente (respiration, regard qui se promène).
//
// Repère du modèle : avant = -Z, haut = +Y. Les pieds touchent le sol à `radius` sous le centre de collision.
import * as THREE from 'three';
import type { BirdSpec } from '../lib/catalog';
import type { BirdModel } from './bird';
import { mergeStatic, rigRefs } from './fusion';
import { blob, limb, loft, solid, type Painter, type Section } from './formes';

export type Look = 'robin' | 'justine';

/** Proportions (fractions de la taille) : hanche, genou, cheville, épaule, longueurs des membres. */
export const BODY = {
  hip: 0.53,
  thigh: 0.245,
  shin: 0.245,
  ankle: 0.04,
  shoulder: 0.815,
  upperArm: 0.18,
  forearm: 0.15,
  hand: 0.085,
  neck: 0.865,
  head: 0.135,
};

/** Couleurs des tenues (d'après la photo : costume bleu marine et nœud papillon en bois, robe rose et gilet blanc). */
const LOOKS = {
  robin: {
    skin: '#e9bfa2',
    hair: '#3b2a1f',
    beard: '#4a3426',
    iris: '#5a4028',
    jacket: '#22407e',
    lapel: '#1b3468',
    trousers: '#22407e',
    shirt: '#a9c8ee',
    tie: '#8a5634',
    tieKnot: '#2a5aa8',
    shoe: '#a06a42',
    sole: '#f0ebe2',
    shoulders: 0.125,
    hips: 0.05,
  },
  justine: {
    skin: '#f0c9b0',
    hair: '#4a2f22',
    iris: '#4a3420',
    lips: '#c46a72',
    dress: '#e79aa9',
    lace: '#f1aab8',
    cardigan: '#f4f2ee',
    shoe: '#16161a',
    earring: '#f6f6f6',
    shoulders: 0.11,
    hips: 0.055,
  },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const sm = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface HumanModel extends BirdModel {
  /** Hauteur des yeux au-dessus des pieds (m), pour cadrer la caméra. */
  eyes: number;
}

export function buildHuman(spec: Pick<BirdSpec, 'speed'> & { height?: number; human?: Look }, radius: number): HumanModel {
  const H = spec.height ?? 1.8;
  const look: Look = spec.human ?? 'robin';
  const disposables: { dispose(): void }[] = [];
  const T = <X extends { dispose(): void }>(x: X) => (disposables.push(x), x);
  const mat = T(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const matD = T(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const put = (geo: THREE.BufferGeometry, parent: THREE.Object3D, x = 0, y = 0, z = 0, double = false) => {
    const m = new THREE.Mesh(T(geo), double ? matD : mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const joint = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const col = (h: string) => new THREE.Color(h);

  const root = new THREE.Group();
  const body = joint(root, 0, BODY.hip * H - radius); // bassin, au-dessus des pieds
  const pelvis = joint(body, 0, 0);
  const spine = joint(body, 0, 0.01 * H);
  const neck = joint(spine, 0, (BODY.neck - BODY.hip) * H);
  const head = joint(neck, 0, 0.02 * H);

  const robin = look === 'robin';
  const R = LOOKS.robin;
  const J = LOOKS.justine;
  const skin = robin ? R.skin : J.skin;
  const skinC = col(skin);
  const sh = (robin ? R.shoulders : J.shoulders) * H;
  const hw = (robin ? R.hips : J.hips) * H;
  const torsoTop = (BODY.shoulder - BODY.hip) * H;
  // Sections le long de Y (t = hauteur au-dessus de l'articulation, fractions de la taille).
  const prof = (rows: [number, number, number, number?][]): Section[] => rows.map(([t, w, h, z]) => ({ t: t * H, w: w * H, h: h * H, y: (z ?? 0) * H, p: 2.3 }));

  // ---------- Tronc ----------
  let skirt: THREE.Group | null = null;
  if (robin) {
    const jacket = col(R.jacket), lapel = col(R.lapel), shirt = col(R.shirt), trou = col(R.trousers);
    // Veste : V de la chemise devant (z < 0), revers plus sombres autour.
    const vTop = 0.27 * H, vBot = 0.15 * H;
    const torsoPaint: Painter = (q, out) => {
      const front = q.z < 0;
      const halfV = q.y > vBot ? ((q.y - vBot) / (vTop - vBot)) * 0.042 * H : -1;
      const ax = Math.abs(q.x);
      if (front && ax < halfV) return out.copy(shirt);
      if (front && ax < halfV + 0.02 * H && q.y > vBot - 0.025 * H) return out.copy(lapel);
      out.copy(jacket);
      if (Math.abs(q.y - 0.1 * H) < 0.004 * H) out.multiplyScalar(0.85); // couture de taille
      return out;
    };
    put(loft(prof([[-0.005, 0.098, 0.062], [0.04, 0.094, 0.058], [0.1, 0.1, 0.06], [0.18, 0.112, 0.066], [0.245, 0.12, 0.064], [0.28, 0.105, 0.056], [0.3, 0.06, 0.042], [0.315, 0.034, 0.032]]), torsoPaint, { radial: 72, axis: 'y', sub: 10 }), spine);
    // Bassin (pantalon) avec la basque de la veste par-dessus.
    put(loft(prof([[-0.075, 0.07, 0.05], [-0.04, 0.095, 0.06], [0.0, 0.1, 0.062], [0.03, 0.098, 0.06]]), (q, out) => (q.y > -0.035 * H ? out.copy(jacket) : out.copy(trou)), { radial: 18, axis: 'y' }), pelvis);
    // Boutons, pochette, nœud papillon en bois avec son nœud bleu, col de chemise.
    for (const y of [0.13, 0.075]) put(blob(0.005 * H, 0.005 * H, 0.003 * H, solid('#0f1830'), 0), spine, 0, y * H, -0.06 * H);
    put(blob(0.02 * H, 0.004 * H, 0.002 * H, solid('#1a2c58'), 0), spine, -0.055 * H, 0.21 * H, -0.062 * H);
    const tie = joint(spine, 0, torsoTop + 0.008 * H, -0.04 * H);
    const wood = col(R.tie);
    for (const s of [-1, 1]) put(blob(0.017 * H, 0.011 * H, 0.004 * H, (q, out) => out.copy(wood).multiplyScalar(1 - (0.25 * Math.abs(q.x)) / (0.017 * H) + (Math.sin(q.x * 900) > 0.6 ? 0.08 : 0)), 1), tie, s * 0.015 * H, 0, 0);
    put(blob(0.006 * H, 0.008 * H, 0.005 * H, solid(R.tieKnot), 0), tie, 0, 0, -0.002 * H);
    put(loft(prof([[0.29, 0.04, 0.038], [0.315, 0.036, 0.034]]), solid(R.shirt), { radial: 14, axis: 'y' }), spine);
  } else {
    const dress = col(J.dress), lace = col(J.lace), cardi = col(J.cardigan);
    // Corsage rose en dentelle (motif fin) dans l'ouverture du gilet blanc matelassé (losanges).
    const torsoPaint: Painter = (q, out) => {
      const open = 0.03 * H + Math.max(0, q.y - 0.12 * H) * 0.35;
      if (q.z < 0 && Math.abs(q.x) < open) {
        out.copy(lace);
        const k = Math.sin(q.x * 520) * Math.sin(q.y * 520);
        if (k > 0.55) out.multiplyScalar(1.06);
        else if (k < -0.6) out.multiplyScalar(0.92);
        return out;
      }
      out.copy(cardi);
      const d = Math.sin((q.x + q.y) * 140) * Math.sin((q.x - q.y) * 140 + q.z * 60);
      if (Math.abs(d) < 0.08) out.multiplyScalar(0.9);
      return out;
    };
    put(loft(prof([[0.0, 0.088, 0.064], [0.06, 0.078, 0.056], [0.11, 0.074, 0.054], [0.18, 0.086, 0.064], [0.245, 0.104, 0.06], [0.28, 0.092, 0.052], [0.3, 0.055, 0.04], [0.315, 0.03, 0.029]]), torsoPaint, { radial: 72, axis: 'y', sub: 10 }), spine);
    put(loft(prof([[0.29, 0.033, 0.031], [0.33, 0.029, 0.028]]), solid(J.lace), { radial: 14, axis: 'y' }), spine); // col montant
    // Jupe évasée à plis, de la taille jusque sous le genou.
    skirt = joint(pelvis, 0, 0.075 * H);
    const skirtPaint: Painter = (q, out) => out.copy(dress).multiplyScalar(0.93 + 0.1 * Math.sin(Math.atan2(q.x, q.z) * 13));
    put(
      loft(prof([[-0.36, 0.175, 0.16], [-0.3, 0.16, 0.148], [-0.18, 0.13, 0.115], [-0.06, 0.092, 0.075], [0.0, 0.078, 0.06], [0.02, 0.074, 0.056]]), skirtPaint, {
        radial: 28,
        axis: 'y',
        cap: false,
        ripple: (a, u) => 1 + 0.045 * Math.sin(a * 13) * (1 - u),
      }),
      skirt,
      0,
      0,
      0,
      true,
    );
    put(loft(prof([[-0.06, 0.07, 0.056], [0.0, 0.09, 0.064], [0.04, 0.086, 0.062]]), solid(J.dress), { radial: 16, axis: 'y' }), pelvis);
  }

  // ---------- Jambes ----------
  const legs = ([-1, 1] as const).map((side) => {
    const hip = joint(pelvis, side * hw, 0);
    const knee = joint(hip, 0, -BODY.thigh * H);
    const ankle = joint(knee, 0, -BODY.shin * H);
    if (robin) {
      const tr = col(R.trousers);
      const crease: Painter = (q, out) => out.copy(tr).multiplyScalar(Math.abs(q.x) < 0.0015 * H && q.z < 0 ? 0.88 : 1);
      put(limb(BODY.thigh * H, 0.058 * H, 0.042 * H, crease, 12), hip);
      put(limb(BODY.shin * H - 0.02 * H, 0.042 * H, 0.036 * H, crease, 12), knee);
      // Basket : loft le long du pied, semelle blanche, lacets plus clairs.
      const shoe = col(R.shoe), sole = col(R.sole);
      const shoePaint: Painter = (q, out) => {
        if (q.y < -0.033 * H) return out.copy(sole);
        out.copy(shoe);
        if (q.z < -0.02 * H && q.z > -0.07 * H && q.y > -0.012 * H && Math.abs(q.x) < 0.012 * H && Math.sin(q.z * 900) > 0.4) out.multiplyScalar(1.25);
        return out;
      };
      put(
        loft(
          [
            { t: -0.115 * H, w: 0.012 * H, h: 0.012 * H, y: -0.03 * H },
            { t: -0.1 * H, w: 0.028 * H, h: 0.016 * H, y: -0.026 * H },
            { t: -0.05 * H, w: 0.032 * H, h: 0.02 * H, y: -0.022 * H },
            { t: 0, w: 0.03 * H, h: 0.028 * H, y: -0.012 * H },
            { t: 0.03 * H, w: 0.026 * H, h: 0.024 * H, y: -0.016 * H },
            { t: 0.04 * H, w: 0.014 * H, h: 0.014 * H, y: -0.022 * H },
          ],
          shoePaint,
          { radial: 14 },
        ),
        ankle,
      );
    } else {
      put(limb(BODY.thigh * H, 0.054 * H, 0.036 * H, solid(J.skin), 12), hip);
      put(limb(BODY.shin * H - 0.015 * H, 0.034 * H, 0.021 * H, solid(J.skin), 12), knee);
      // Escarpin noir à bride, petit talon.
      put(
        loft(
          [
            { t: -0.105 * H, w: 0.008 * H, h: 0.008 * H, y: -0.036 * H },
            { t: -0.09 * H, w: 0.02 * H, h: 0.01 * H, y: -0.034 * H },
            { t: -0.04 * H, w: 0.024 * H, h: 0.013 * H, y: -0.028 * H },
            { t: 0, w: 0.022 * H, h: 0.016 * H, y: -0.018 * H },
            { t: 0.025 * H, w: 0.016 * H, h: 0.012 * H, y: -0.014 * H },
          ],
          solid(J.shoe),
          { radial: 12 },
        ),
        ankle,
      );
      put(limb(0.028 * H, 0.008 * H, 0.006 * H, solid(J.shoe), 6), ankle, 0, -0.008 * H, 0.02 * H);
      const strap = new THREE.TorusGeometry(0.023 * H, 0.0035 * H, 4, 14);
      strap.rotateX(Math.PI / 2);
      strap.deleteAttribute('uv');
      strap.setAttribute('color', new THREE.BufferAttribute(new Float32Array(strap.attributes.position.count * 3).fill(0.01), 3));
      put(strap, ankle, 0, 0.004 * H, 0);
    }
    return { hip, knee, ankle };
  });

  // ---------- Bras ----------
  const arms = ([-1, 1] as const).map((side) => {
    const shoulder = joint(spine, side * sh, (BODY.shoulder - BODY.hip - 0.02) * H);
    const elbow = joint(shoulder, 0, -BODY.upperArm * H);
    const wrist = joint(elbow, 0, -BODY.forearm * H);
    const sleeve = solid(robin ? R.jacket : J.cardigan);
    const k = robin ? 1 : 0.84;
    put(limb(BODY.upperArm * H, 0.042 * H * k, 0.035 * H * k, sleeve, 12), shoulder);
    put(limb(BODY.forearm * H, 0.034 * H * k, 0.029 * H * k, sleeve, 12), elbow);
    if (robin) put(loft(prof([[-0.004, 0.024, 0.024], [0.01, 0.025, 0.025]]), solid(R.shirt), { radial: 12, axis: 'y' }), wrist); // poignet de chemise
    // Main : paume aplatie, doigts serrés, pouce vers l'avant.
    put(blob(0.019 * H * k, 0.04 * H * k, 0.026 * H * k, (q, out) => out.copy(skinC).multiplyScalar(q.y < -0.025 * H ? 0.96 : 1), 1), wrist, 0, -0.04 * H * k, 0);
    const th = put(blob(0.008 * H * k, 0.02 * H * k, 0.009 * H * k, solid(skin), 1), wrist, -side * 0.006 * H, -0.03 * H * k, -0.02 * H * k);
    th.rotation.set(0.5, 0, side * 0.3);
    return { shoulder, elbow, wrist, side };
  });

  // ---------- Tête ----------
  put(limb(0.06 * H, 0.03 * H, 0.033 * H, solid(skin), 12), neck, 0, 0.03 * H, 0);
  const hr = BODY.head * H * 0.5;
  const hy = hr * 0.95; // centre du crâne
  const cheek = col(robin ? '#e8a690' : '#f0a898');
  const beard = col(R.beard);
  const lips = col(robin ? '#9a5a50' : J.lips);
  // Peau du visage : joues rosées ; Robin : barbe, moustache et favoris peints, bouche dans la barbe.
  const facePaint: Painter = (q, out) => {
    out.copy(skinC);
    const fx = q.x / hr, fy = q.y / hr, fz = q.z / hr;
    const cheekK = Math.exp(-((Math.abs(fx) - 0.45) ** 2 + (fy + 0.1) ** 2) * 18) * sm(-0.2, -0.6, fz);
    out.lerp(cheek, cheekK * (robin ? 0.25 : 0.4));
    const mouth = Math.abs(fx) < 0.2 && Math.abs(fy + 0.36) < 0.045 && fz < -0.6;
    if (robin) {
      const jaw = fy < -0.18 && fz < 0.45;
      const stache = Math.abs(fx) < 0.34 && fy < -0.2 && fy > -0.3 && fz < -0.55;
      const side = Math.abs(fx) > 0.62 && fy < 0.15 && fz > -0.35 && fz < 0.35;
      if ((jaw || stache || side) && !mouth) out.copy(beard).multiplyScalar(0.92 + 0.12 * Math.sin(q.x * 1300 + q.y * 900));
    }
    if (mouth) out.copy(lips);
    return out;
  };
  const skull = blob(hr * 0.8, hr, hr * 0.9, facePaint, 3);
  {
    // Mâchoire un peu plus étroite et menton : on pince le bas de la sphère.
    const p = skull.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / hr;
      if (y < 0) {
        p.setX(i, p.getX(i) * (1 - 0.18 * sm(0, -1, y)));
        if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * (1 - 0.08 * sm(-0.3, -1, y)));
      }
    }
    skull.computeVertexNormals();
  }
  put(skull, head, 0, hy, 0);
  if (robin) {
    // La barbe a du volume : une coque sous le menton.
    put(blob(hr * 0.7, hr * 0.42, hr * 0.62, (q, out) => out.copy(beard).multiplyScalar(0.9 + 0.1 * Math.sin(q.x * 1100)), 2), head, 0, hy - hr * 0.62, -hr * 0.2);
  }
  for (const s of [-1, 1]) {
    // Œil : blanc, iris, pupille, reflet.
    const ex = s * hr * 0.31, ey = hy + hr * 0.05, ez = -hr * 0.76;
    put(blob(hr * 0.12, hr * 0.085, hr * 0.06, solid('#f6f2ee'), 1), head, ex, ey, ez);
    put(blob(hr * 0.062, hr * 0.062, hr * 0.03, solid(robin ? R.iris : J.iris), 1), head, ex, ey, ez - hr * 0.045);
    put(blob(hr * 0.03, hr * 0.03, hr * 0.015, solid('#0c0806'), 0), head, ex, ey, ez - hr * 0.07);
    put(blob(hr * 0.013, hr * 0.013, hr * 0.008, solid('#ffffff'), 0), head, ex + s * hr * 0.02, ey + hr * 0.025, ez - hr * 0.08);
    // Sourcil, oreille, boucle d'oreille.
    const br = put(blob(hr * 0.16, hr * 0.028, hr * 0.03, solid(robin ? R.hair : J.hair), 1), head, s * hr * 0.31, hy + hr * 0.21, -hr * 0.78);
    br.rotation.z = -s * 0.08;
    put(blob(hr * 0.07, hr * 0.17, hr * 0.12, (q, out) => out.copy(skinC).multiplyScalar(0.94), 1), head, s * hr * 0.8, hy - hr * 0.02, hr * 0.02);
    if (!robin) put(blob(hr * 0.035, hr * 0.08, hr * 0.035, solid(J.earring), 1), head, s * hr * 0.82, hy - hr * 0.3, -hr * 0.02);
  }
  // Nez : petit loft le long de Z.
  put(
    loft(
      [
        { t: -hr * 1.02, w: hr * 0.07, h: hr * 0.06, y: -hr * 0.08 },
        { t: -hr * 0.95, w: hr * 0.12, h: hr * 0.09, y: -hr * 0.06 },
        { t: -hr * 0.82, w: hr * 0.08, h: hr * 0.18, y: 0.02 * hr },
        { t: -hr * 0.7, w: hr * 0.05, h: hr * 0.12, y: 0.12 * hr },
      ],
      (q, out) => out.copy(skinC).multiplyScalar(0.98),
      { radial: 10 },
    ),
    head,
    0,
    hy - hr * 0.05,
    0,
  );

  // Cheveux.
  const hairC = col(robin ? R.hair : J.hair);
  const hairPaint: Painter = (q, out) => out.copy(hairC).multiplyScalar(0.9 + 0.14 * Math.sin(q.x * 700 + q.z * 300) * Math.sin(q.y * 500));
  if (robin) {
    // Courts, un peu de volume sur le dessus, nuque couverte.
    const cap = new THREE.SphereGeometry(hr * 1.07, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    paintGeo(cap, hairPaint);
    const m = put(cap, head, 0, hy + hr * 0.08, hr * 0.06);
    m.scale.set(0.84, 0.9, 0.96);
    m.rotation.x = 0.42; // bord avant relevé sur le front
  } else {
    // Longs et raides, raie au milieu, jusque sous les épaules ; mèches qui encadrent le visage.
    const cap = new THREE.SphereGeometry(hr * 1.08, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    paintGeo(cap, (q, out) => (Math.abs(q.x) < hr * 0.03 && q.z < 0 ? out.copy(hairC).multiplyScalar(0.7) : hairPaint(q, out)));
    const m = put(cap, head, 0, hy + hr * 0.0, hr * 0.08);
    m.scale.set(0.87, 0.95, 0.97);
    m.rotation.x = 0.62; // front dégagé (raie au milieu, pas de frange)
    // Nappe dans le dos : du crâne jusqu'aux omoplates (derrière le cou).
    put(
      loft(
        [
          { t: -hr * 2.5, w: hr * 0.95, h: hr * 0.22, y: hr * 0.75 },
          { t: -hr * 1.6, w: hr * 0.9, h: hr * 0.3, y: hr * 0.6 },
          { t: -hr * 0.6, w: hr * 0.85, h: hr * 0.42, y: hr * 0.45 },
          { t: hr * 0.3, w: hr * 0.9, h: hr * 0.62, y: hr * 0.24 },
          { t: hr * 0.75, w: hr * 0.62, h: hr * 0.45, y: hr * 0.3 },
        ],
        hairPaint,
        { radial: 18, axis: 'y' },
      ),
      head,
      0,
      hy,
      0,
    );
    for (const s of [-1, 1]) {
      // Mèche de devant, le long de la joue jusqu'à la poitrine.
      put(
        loft(
          [
            { t: -hr * 2.3, w: hr * 0.14, h: hr * 0.08, x: s * hr * 0.92, y: hr * 0.05 },
            { t: -hr * 1.2, w: hr * 0.18, h: hr * 0.12, x: s * hr * 0.9, y: -hr * 0.05 },
            { t: -hr * 0.2, w: hr * 0.17, h: hr * 0.16, x: s * hr * 0.85, y: -hr * 0.12 },
            { t: hr * 0.6, w: hr * 0.12, h: hr * 0.16, x: s * hr * 0.75, y: -hr * 0.25 },
          ],
          hairPaint,
          { radial: 10, axis: 'y' },
        ),
        head,
        0,
        hy,
        0,
      );
    }
  }

  // Fusion des pièces fixes de chaque articulation (≈ 20 dessins au lieu d'une centaine).
  mergeStatic(root, T, rigRefs({ legs, arms, skirt, body, pelvis, spine, neck, head }));
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });

  const walkSpeed = spec.speed;
  const bodyY = body.position.y;
  let air = 0;
  let last = performance.now();
  let t = 0;
  let gaze = 0;
  return {
    root,
    eyes: H * 0.93,
    animate(s) {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      const sp = s.speed ?? 0;
      const asp = Math.abs(sp);
      const walkK = clamp01(asp / (walkSpeed * 0.5));
      const runK = clamp01((asp - walkSpeed * 1.4) / (walkSpeed * 1.4));
      air = lerp(air, s.grounded ? 0 : 1, 1 - Math.exp(-dt * (s.grounded ? 14 : 7)));
      const back = sp < -0.05 ? -1 : 1;
      const ph = s.flapPhase;
      const sn = Math.sin(ph);
      const cs = Math.cos(ph);
      const vy = s.vy ?? 0;
      const idle = 1 - walkK;

      // Jambes : balancier de la cuisse, genou plié pendant que la jambe revient vers l'avant.
      const thighA = lerp(0.42, 0.85, runK) * walkK;
      const kneeA = lerp(0.75, 1.65, runK) * walkK;
      legs.forEach((leg, i) => {
        const p = i === 0 ? 0 : Math.PI;
        const sw = Math.sin(ph + p);
        const fwd = Math.cos(ph + p) * back; // > 0 : la jambe avance
        let th = sw * thighA * back + runK * 0.15;
        let kn = -(0.06 + Math.max(0, fwd) * kneeA + Math.max(0, -sw) * 0.15 * walkK);
        // Saut : jambes repliées à la montée, tendues vers le sol à la descente.
        const rising = vy > 0 ? 1 : 0;
        th = lerp(th, i === 0 ? lerp(0.25, 0.7, rising) : lerp(0.05, 0.15, rising), air);
        kn = lerp(kn, lerp(-0.35, -1.1, rising), air);
        leg.hip.rotation.set(th, 0, 0);
        leg.knee.rotation.set(kn, 0, 0);
        leg.ankle.rotation.set(-(th + kn) * 0.55 * (1 - air) + air * 0.3, 0, 0);
      });
      // Bras : opposés aux jambes, coude plié en courant.
      const armA = lerp(0.35, 0.9, runK) * walkK;
      arms.forEach((arm, i) => {
        const p = i === 0 ? Math.PI : 0;
        const a = Math.sin(ph + p) * armA * back + Math.sin(t * 1.6) * 0.02 * idle;
        const up = air * (vy > 0 ? 0.9 : 0.5);
        arm.shoulder.rotation.set(a + up, 0, arm.side * (0.08 + air * 0.35 + runK * 0.05));
        arm.elbow.rotation.set(lerp(0.15, 1.5, runK) * Math.max(walkK, 0.6) + Math.max(0, a) * 0.3 + air * 0.4, 0, 0);
      });
      // Corps : rebond à chaque pas, bassin qui pivote, buste penché en avant en courant, respiration à l'arrêt.
      const bob = (0.012 * cs * cs - 0.006) * H * walkK * (1 - runK) + (Math.abs(sn) * 0.03 - 0.015) * H * runK;
      body.position.y = bodyY + bob * (1 - air) - 0.01 * H * runK;
      pelvis.rotation.set(0, sn * 0.12 * walkK * back, 0);
      spine.rotation.set(-0.2 * runK - air * 0.08 + Math.sin(t * 1.7) * 0.012 * idle, -sn * 0.16 * walkK * back, 0);
      // Tête : stable pendant la marche, regarde autour de temps en temps à l'arrêt.
      gaze = lerp(gaze, idle * (Math.sin(t * 0.37) * 0.5 + Math.sin(t * 1.1) * 0.1), 1 - Math.exp(-dt * 2));
      neck.rotation.set(0.15 * runK + air * 0.05, sn * 0.12 * walkK * back, 0);
      head.rotation.set(Math.sin(t * 0.6) * 0.05 * idle, gaze, Math.sin(t * 0.29) * 0.04 * idle);
      if (skirt) skirt.rotation.set(air * 0.1, -sn * 0.12 * walkK, 0);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/** Peint une géométrie (couleurs de sommets) avec une fonction de couleur. */
function paintGeo(g: THREE.BufferGeometry, paint: Painter) {
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  const k = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    paint({ x, y, z, u: 0, up: 0, side: Math.sign(x) }, k);
    c.set([k.r, k.g, k.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

/** Allure humaine (m) : longueur d'un cycle complet (deux pas) au pas et en courant, selon la taille. */
export function humanStride(height: number) {
  return { walk: 0.8 * height, run: 1.6 * height };
}
