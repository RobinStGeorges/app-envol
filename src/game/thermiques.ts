// Courants ascendants (thermiques) : colonnes d'air chaud au-dessus des pentes ensoleillées, des champs et
// des toits. En planant dedans, l'oiseau monte sans battre des ailes, comme un vrai rapace.
// On les repère aux graines et duvets qui montent en spirale, et aux rapaces qui y tournent.
import * as THREE from 'three';
import { mulberry32, seedOf } from './terrain';

export interface Thermal {
  x: number;
  z: number;
  /** Rayon de la colonne (m). */
  r: number;
  /** Vitesse ascendante au centre (m/s). */
  strength: number;
  /** Altitude où l'ascendance s'éteint (m). */
  top: number;
}

/** Thermiques d'une carte (fonction pure, reproductible). */
export function thermalsFor(decorId: string, groundAt: (x: number, z: number) => number, ceiling = 140): Thermal[] {
  const rnd = mulberry32(seedOf(decorId) ^ 0x7e43);
  const out: Thermal[] = [];
  const add = (n: number, rMin: number, rMax: number, s: [number, number], width: [number, number], height: number, filter?: (x: number, z: number) => boolean) => {
    let tries = 0;
    while (out.length < n && tries++ < 300) {
      const a = rnd() * Math.PI * 2;
      const d = rMin + rnd() * (rMax - rMin);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (filter && !filter(x, z)) continue;
      if (out.some((t) => Math.hypot(t.x - x, t.z - z) < t.r * 3)) continue;
      const g = groundAt(x, z);
      out.push({ x, z, r: width[0] + rnd() * (width[1] - width[0]), strength: s[0] + rnd() * (s[1] - s[0]), top: Math.min(ceiling - 4, g + height) });
    }
  };
  switch (decorId) {
    case 'montagne':
      // Au-dessus des premières pentes et des falaises, puissants et hauts.
      add(7, 55, 170, [2.4, 3.6], [14, 24], 95);
      break;
    case 'parc':
    case 'foret':
      add(4, 30, 200, [1.8, 2.6], [12, 20], 75);
      break;
    case 'mer':
      // Seulement au-dessus de la plage (à l'est), faibles.
      add(2, 30, 160, [1.4, 1.9], [12, 18], 55, (x) => x > 30);
      break;
    case 'canyon':
      // Le grès surchauffe : thermiques puissants au-dessus du plateau et des gorges (sous le plafond, plus bas).
      add(8, 30, 230, [2.6, 3.6], [12, 20], 70);
      break;
    case 'maison':
      // Un petit ascendant au-dessus des toits chauds du quartier.
      out.push({ x: 12, z: 4, r: 9, strength: 1.1, top: 26 });
      break;
    default:
      break; // la nuit : pas de thermiques (le sol ne chauffe plus)
  }
  return out;
}

/** Vitesse ascendante (m/s) au point (x, y, z). `scale` : 0 la nuit ou sous la pluie, 1 en plein soleil. */
export function liftAt(list: Thermal[], x: number, y: number, z: number, scale = 1): number {
  let lift = 0;
  for (const t of list) {
    const d = Math.hypot(x - t.x, z - t.z);
    if (d >= t.r || y >= t.top) continue;
    const radial = 1 - (d / t.r) ** 2;
    const fade = Math.min(1, (t.top - y) / 15); // s'éteint en douceur en haut de la colonne
    lift += t.strength * radial * fade;
  }
  return lift * scale;
}

/** Graines et duvets qui montent en spirale dans chaque thermique (repère visuel discret). */
export function buildThermalVisuals(
  scene: THREE.Scene,
  list: Thermal[],
  groundAt: (x: number, z: number) => number,
  track: <T extends { dispose(): void }>(x: T) => T,
  mobile: boolean,
) {
  const per = mobile ? 18 : 36;
  const n = list.length * per;
  if (!n) return { update: () => {} };
  const pos = new Float32Array(n * 3);
  const state = Array.from({ length: n }, (_, i) => {
    const t = list[Math.floor(i / per)];
    const rnd = mulberry32(i * 7919 + 1);
    const g = groundAt(t.x, t.z);
    return { t, a: rnd() * Math.PI * 2, r: Math.sqrt(rnd()) * t.r * 0.8, y: g + rnd() * (t.top - g), g, w: 0.4 + rnd() * 0.6 };
  });
  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = track(
    new THREE.PointsMaterial({ color: '#fffaf0', size: 0.35, sizeAttenuation: true, transparent: true, opacity: 0.75, depthWrite: false }),
  );
  // Duvets ronds et flous (pas des carrés) quand le navigateur sait dessiner la texture.
  const disc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const g2 = disc?.getContext('2d');
  if (disc && g2) {
    disc.width = disc.height = 32;
    const gr = g2.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.75)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g2.fillStyle = gr;
    g2.fillRect(0, 0, 32, 32);
    mat.map = track(new THREE.CanvasTexture(disc));
  }
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return {
    /** `scale` : force des thermiques (0 la nuit / sous la pluie) — les duvets disparaissent avec. */
    update(dt: number, scale = 1) {
      mat.opacity = 0.75 * Math.min(1, scale);
      pts.visible = scale > 0.05;
      if (!pts.visible) return;
      for (let i = 0; i < n; i++) {
        const s = state[i];
        s.a += dt * 0.6 * s.w;
        s.y += dt * s.t.strength * 0.8 * s.w * scale;
        if (s.y > s.t.top) s.y = s.g + 1;
        pos[i * 3] = s.t.x + Math.cos(s.a) * s.r;
        pos[i * 3 + 1] = s.y;
        pos[i * 3 + 2] = s.t.z + Math.sin(s.a) * s.r;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
