// Formes lisses pour les animaux et les personnages construits en code : « loft » (une suite de sections
// elliptiques le long d'un axe, comme les couples d'une coque de bateau) et membres effilés. Chaque sommet
// reçoit sa couleur d'une fonction (pelage plus clair dessous, taches, chaussettes…) : un seul matériau
// blanc à couleurs de sommets pour tout l'animal, que fusion.ts regroupe ensuite en quelques dessins.
import * as THREE from 'three';

export interface Section {
  /** Position le long de l'axe (m). */
  t: number;
  /** Demi-largeur et demi-hauteur (m). */
  w: number;
  h: number;
  /** Décalage du centre de la section (m) : vertical, et latéral si besoin. */
  y?: number;
  x?: number;
  /** Forme : 2 = ellipse, plus grand = plus carré (super-ellipse). */
  p?: number;
}

/** Information donnée à la fonction de couleur pour chaque sommet. */
export interface Paint {
  /** Position du sommet dans le repère de la pièce. */
  x: number;
  y: number;
  z: number;
  /** Avancement le long de l'axe (0 au début, 1 à la fin). */
  u: number;
  /** Angle autour de l'axe : 1 = dessus, -1 = dessous, 0 = sur les côtés. */
  up: number;
  /** Côté : -1 gauche, 1 droite. */
  side: number;
}

export type Painter = (q: Paint, out: THREE.Color) => THREE.Color;

const sgnPow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;

/**
 * Loft le long de l'axe Z (`axis: 'z'`, t croissant vers +Z) ou Y (`axis: 'y'`, t croissant vers le haut).
 * Bouts fermés par un sommet central. Normales lisses.
 */
export function loft(
  sections: Section[],
  paint: Painter,
  o: {
    radial?: number;
    axis?: 'z' | 'y';
    cap?: boolean;
    /** Ondulation du rayon selon l'angle (plis d'une jupe). */
    ripple?: (angle: number, u: number) => number;
    /** Sections intermédiaires (courbe lisse de Catmull-Rom) entre deux sections données : détails peints plus nets. */
    sub?: number;
  } = {},
): THREE.BufferGeometry {
  if (o.sub && o.sub > 1) sections = refine(sections, o.sub);
  const N = o.radial ?? 12;
  const axis = o.axis ?? 'z';
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const t0 = sections[0].t;
  const t1 = sections[sections.length - 1].t;
  const put = (a: number, b: number, t: number, q: Paint) => {
    // a = latéral (x), b = vertical (y) si l'axe est Z ; si l'axe est Y, b devient la profondeur (z).
    if (axis === 'z') pos.push(a, b, t);
    else pos.push(a, t, b);
    paint(q, c);
    col.push(c.r, c.g, c.b);
  };
  for (const s of sections) {
    const e = 2 / (s.p ?? 2);
    const u = (s.t - t0) / (t1 - t0 || 1);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const k = o.ripple ? o.ripple(a, u) : 1;
      const x = (s.x ?? 0) + s.w * k * sgnPow(ca, e);
      const y = (s.y ?? 0) + s.h * k * sgnPow(sa, e);
      put(x, y, s.t, { x, y: axis === 'z' ? y : s.t, z: axis === 'z' ? s.t : y, u, up: sa, side: Math.sign(ca) });
    }
  }
  for (let k = 0; k < sections.length - 1; k++) {
    for (let i = 0; i < N; i++) {
      const a = k * N + i, b = k * N + ((i + 1) % N), cc = (k + 1) * N + i, d = (k + 1) * N + ((i + 1) % N);
      // Faces tournées vers l'extérieur (sens trigonométrique vu du dehors).
      if (axis === 'z') idx.push(a, b, cc, b, d, cc);
      else idx.push(a, cc, b, b, cc, d);
    }
  }
  if (o.cap !== false) {
    // Bouchons : un sommet au centre de la première et de la dernière section.
    for (const [k, s] of [[0, sections[0]], [sections.length - 1, sections[sections.length - 1]]] as const) {
      const ci = pos.length / 3;
      put(s.x ?? 0, s.y ?? 0, s.t, { x: s.x ?? 0, y: s.y ?? 0, z: s.t, u: k === 0 ? 0 : 1, up: 0, side: 0 });
      for (let i = 0; i < N; i++) {
        const a = k * N + i, b = k * N + ((i + 1) % N);
        const first = k === 0;
        if ((axis === 'z') !== first) idx.push(ci, a, b);
        else idx.push(ci, b, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Une couleur unie (sRGB) pour toute la pièce. */
export const solid = (hex: string): Painter => {
  const k = new THREE.Color(hex);
  return (_q, out) => out.copy(k);
};

/** Pelage : couleur du dessus, du dessous, et passage progressif entre les deux. */
export const countershade = (top: string, bottom: string, edge = -0.25, soft = 0.35): Painter => {
  const a = new THREE.Color(top), b = new THREE.Color(bottom);
  return (q, out) => out.copy(a).lerp(b, Math.min(1, Math.max(0, (edge - q.up) / soft + 0.5)));
};

/** Membre effilé le long de -Y (de l'articulation vers le bas), longueur `len`, rayons haut / bas. */
export function limb(len: number, r0: number, r1: number, paint: Painter, radial = 8, flat = 1): THREE.BufferGeometry {
  // Bouts arrondis qui dépassent un peu de l'articulation : pas de jour entre deux segments.
  const s: Section[] = [
    { t: r0 * 0.45, w: r0 * 0.45, h: r0 * 0.45 * flat },
    { t: r0 * 0.15, w: r0 * 0.9, h: r0 * 0.9 * flat },
    { t: -r0 * 0.3, w: r0, h: r0 * flat },
    { t: -len * 0.5, w: (r0 + r1) / 2, h: ((r0 + r1) / 2) * flat },
    { t: -len + r1 * 0.2, w: r1, h: r1 * flat },
    { t: -len - r1 * 0.25, w: r1 * 0.8, h: r1 * 0.8 * flat },
    { t: -len - r1 * 0.55, w: r1 * 0.35, h: r1 * 0.35 * flat },
  ];
  return loft(s.reverse(), paint, { radial, axis: 'y' });
}

/** Ellipsoïde lisse à couleurs de sommets. */
export function blob(rx: number, ry: number, rz: number, paint: Painter, detail = 2): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 8 + detail * 4, 6 + detail * 3);
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  const k = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x * rx, y * ry, z * rz);
    paint({ x: x * rx, y: y * ry, z: z * rz, u: (z + 1) / 2, up: y, side: Math.sign(x) }, k);
    c.set([k.r, k.g, k.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}

/** Ajoute `sub - 1` sections entre chaque paire, sur une courbe lisse passant par les sections données. */
export function refine(sec: Section[], sub: number): Section[] {
  const out: Section[] = [];
  const keys = ['t', 'w', 'h', 'y', 'x', 'p'] as const;
  const get = (i: number, k: (typeof keys)[number]) => {
    const s = sec[Math.max(0, Math.min(sec.length - 1, i))];
    return k === 'p' ? (s.p ?? 2) : k === 'y' || k === 'x' ? (s[k] ?? 0) : s[k];
  };
  for (let i = 0; i < sec.length - 1; i++) {
    for (let j = 0; j < sub; j++) {
      const f = j / sub;
      const s: Section = { t: 0, w: 0, h: 0 };
      for (const k of keys) {
        const p0 = get(i - 1, k), p1 = get(i, k), p2 = get(i + 1, k), p3 = get(i + 2, k);
        // Catmull-Rom (t reste monotone : on l'interpole linéairement).
        const v = k === 't' ? p1 + (p2 - p1) * f : 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
        (s as unknown as Record<string, number>)[k] = k === 'w' || k === 'h' ? Math.max(1e-4, v) : v;
      }
      out.push(s);
    }
  }
  out.push({ ...sec[sec.length - 1] });
  return out;
}
