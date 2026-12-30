// Heure du jour et météo (désactivables dans le menu pause) :
//   - le soleil fait le tour du ciel en ~20 minutes (la nuit passe plus vite que le jour) ; aube et crépuscule
//     dorés, nuit bleutée et étoilée mais jouable ;
//   - la météo change toutes les quelques minutes : beau temps, voilé, nuageux, brume, petite pluie.
// `skyAt` (pur, testé) calcule l'état du ciel ; `buildSky` l'applique à une scène en style standard
// (lumières, ciel, brouillard, étoiles, nuages, pluie) ; le mode réaliste reçoit le même état via son module.
import * as THREE from 'three';
import { mulberry32 } from './terrain';

/** Durée d'un jour complet (s). */
export const DAY_LENGTH = 20 * 60;
/** Heure de départ et heure « fixe » quand le cycle est coupé (0 = minuit, 0,5 = midi). */
export const DEFAULT_TIME = 0.42;

export type Weather = 'clair' | 'voile' | 'nuageux' | 'brume' | 'pluie';
export const WEATHER: Record<Weather, { overcast: number; fog: number; rain: number }> = {
  clair: { overcast: 0, fog: 1, rain: 0 },
  voile: { overcast: 0.3, fog: 0.85, rain: 0 },
  nuageux: { overcast: 0.62, fog: 0.75, rain: 0 },
  brume: { overcast: 0.45, fog: 0.38, rain: 0 },
  pluie: { overcast: 0.85, fog: 0.55, rain: 1 },
};

export interface SkyState {
  /** Heure (0..1, 0 = minuit). */
  time: number;
  /** Direction du soleil (vecteur unitaire, y > 0 le jour). */
  sun: [number, number, number];
  /** 0 la nuit, 1 en plein jour. */
  daylight: number;
  /** Lumière dorée de l'aube et du crépuscule (0..1). */
  warmth: number;
  /** Couverture nuageuse (0..1). */
  overcast: number;
  /** Multiplicateur de distance du brouillard (1 = normal, plus petit = plus de brume). */
  fog: number;
  /** Pluie (0..1). */
  rain: number;
  /** Cycle coupé : garder le soleil tel que la carte l'a placé. */
  fixedSun?: boolean;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** État du ciel pour une heure et une météo (éventuellement en transition de `from` vers `to`, k = 0..1). */
export function skyAt(time: number, from: Weather = 'clair', to: Weather = from, k = 1): SkyState {
  const t = ((time % 1) + 1) % 1;
  // Soleil : lever à 0,25, zénith à 0,5, coucher à 0,75 ; sa course passe au sud (z > 0).
  const ang = (t - 0.25) * Math.PI * 2;
  const elev = Math.sin(ang) * 1.05;
  const sun: [number, number, number] = [Math.cos(ang) * 0.85, Math.sin(Math.min(1, Math.max(-1, elev))), 0.45];
  const len = Math.hypot(...sun);
  const s = [sun[0] / len, sun[1] / len, sun[2] / len] as [number, number, number];
  const daylight = smooth(-0.2, 0.12, s[1]);
  const warmth = Math.max(0, 1 - Math.abs(s[1] - 0.06) / 0.22) * smooth(-0.15, 0.0, s[1]);
  const a = WEATHER[from];
  const b = WEATHER[to];
  const m = Math.min(1, Math.max(0, k));
  return {
    time: t,
    sun: s,
    daylight,
    warmth,
    overcast: a.overcast + (b.overcast - a.overcast) * m,
    fog: a.fog + (b.fog - a.fog) * m,
    rain: a.rain + (b.rain - a.rain) * m,
  };
}

/** Avance de l'heure : la nuit défile 2,5× plus vite que le jour (on vole surtout de jour). */
export function advanceTime(time: number, dt: number): number {
  const s = skyAt(time);
  const speed = s.sun[1] < -0.05 ? 2.5 : 1;
  return (time + (dt * speed) / DAY_LENGTH) % 1;
}

/** Prochaine météo (chaîne simple : le temps change progressivement, la pluie reste rare). */
export function nextWeather(w: Weather, rnd: () => number): Weather {
  const table: Record<Weather, [Weather, number][]> = {
    clair: [['clair', 4], ['voile', 3], ['brume', 1]],
    voile: [['clair', 3], ['nuageux', 3], ['voile', 1]],
    nuageux: [['voile', 3], ['pluie', 2], ['brume', 1], ['nuageux', 1]],
    brume: [['clair', 2], ['voile', 2], ['nuageux', 1]],
    pluie: [['nuageux', 3], ['voile', 1]],
  };
  const opts = table[w];
  let r = rnd() * opts.reduce((s, [, p]) => s + p, 0);
  for (const [n, p] of opts) if ((r -= p) <= 0) return n;
  return opts[0][0];
}

/** Horloge du ciel : heure + météo en transition, réglages activables à chaud. */
export class SkyClock {
  time = DEFAULT_TIME;
  from: Weather = 'clair';
  to: Weather = 'clair';
  k = 1;
  private timer = 150;
  private rnd = mulberry32((Date.now() & 0xffff) ^ 0x51);
  constructor(
    public cycle: boolean,
    public weather: boolean,
    /** Carte de nuit : l'heure reste fixée à minuit passé. */
    private fixedNight = false,
  ) {
    if (fixedNight) this.time = 0.02;
  }
  /** Heure imposée (missions de nuit ou de jour) ; null = heure normale. */
  force: number | null = null;
  update(dt: number): SkyState {
    if (this.force !== null) this.time = this.force;
    else if (this.fixedNight) this.time = 0.02;
    else if (this.cycle) this.time = advanceTime(this.time, dt);
    else this.time += (DEFAULT_TIME - this.time) * Math.min(1, dt * 0.5); // retour doux vers la mi-journée
    if (this.weather) {
      this.timer -= dt;
      if (this.timer <= 0 && this.k >= 1) {
        this.from = this.to;
        this.to = nextWeather(this.to, this.rnd);
        this.k = 0;
        this.timer = 120 + this.rnd() * 180;
      }
    } else if (this.to !== 'clair' && this.k >= 1) {
      this.from = this.to;
      this.to = 'clair';
      this.k = 0;
    }
    if (this.k < 1) this.k = Math.min(1, this.k + dt / 40); // transitions de 40 s
    return skyAt(this.time, this.from, this.to, this.k);
  }
}

// ---------------------------------------------------------------------------------------------
// Application à une scène en style standard

const C = (h: string) => new THREE.Color(h);
const NIGHT_SKY = C('#0f1734');
const NIGHT_FOG = C('#1a2340');
const DUSK = C('#f5955a');
const GREY = C('#a7b0b9');
const MOON = C('#9fb3ff');
const WARM_SUN = C('#ffb46a');

export interface SkyApplier {
  update(s: SkyState, camera: THREE.Camera, dt: number): void;
}

/**
 * Prend les lumières et couleurs de la carte telles qu'elles ont été construites (« plein jour, beau temps »)
 * et les fait varier selon l'heure et la météo.
 */
export function buildSky(
  scene: THREE.Scene,
  track: <T extends { dispose(): void }>(x: T) => T,
  opts: { mobile: boolean; /** false en mode réaliste : il gère lui-même soleil, ciel et brume. */ lights?: boolean },
): SkyApplier {
  const lights = opts.lights !== false;
  const hemis: { l: THREE.HemisphereLight; sky: THREE.Color; ground: THREE.Color; i: number }[] = [];
  const suns: { l: THREE.DirectionalLight; c: THREE.Color; i: number; dist: number }[] = [];
  const ambs: { l: THREE.AmbientLight; i: number }[] = [];
  let dome: THREE.ShaderMaterial | null = null;
  scene.traverse((o) => {
    if (!lights) return;
    if ((o as THREE.HemisphereLight).isHemisphereLight) {
      const l = o as THREE.HemisphereLight;
      hemis.push({ l, sky: l.color.clone(), ground: l.groundColor.clone(), i: l.intensity });
    } else if ((o as THREE.DirectionalLight).isDirectionalLight) {
      const l = o as THREE.DirectionalLight;
      suns.push({ l, c: l.color.clone(), i: l.intensity, dist: Math.max(50, l.position.length()) });
    } else if ((o as THREE.AmbientLight).isAmbientLight) {
      const l = o as THREE.AmbientLight;
      ambs.push({ l, i: l.intensity });
    } else if ((o as THREE.Mesh).isMesh && o.name === 'ciel-degrade') dome = (o as THREE.Mesh).material as THREE.ShaderMaterial;
  });
  const bg0 = scene.background instanceof THREE.Color ? scene.background.clone() : C('#9fd0f0');
  const fog0 = scene.fog instanceof THREE.Fog ? { c: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far } : null;
  const domeTop0 = dome ? (dome as THREE.ShaderMaterial).uniforms.top.value.clone() : null;
  const domeBottom0 = dome ? (dome as THREE.ShaderMaterial).uniforms.bottom.value.clone() : null;

  // Étoiles (visibles la nuit, par temps dégagé).
  const rnd = mulberry32(77);
  const starPos: number[] = [];
  for (let i = 0; i < (opts.mobile ? 350 : 700); i++) {
    const th = rnd() * Math.PI * 2;
    const ph = Math.acos(1 - rnd() * 0.95);
    starPos.push(Math.cos(th) * Math.sin(ph) * 800, Math.cos(ph) * 800, Math.sin(th) * Math.sin(ph) * 800);
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = track(new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0, depthWrite: false }));
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = -8;
  if (lights) scene.add(stars); // en mode réaliste, le ciel a les siennes (atmosphere.ts)

  // Pluie : traits qui tombent dans une boîte autour de la caméra.
  const nRain = opts.mobile ? 500 : 1100;
  const rainPos = new Float32Array(nRain * 6);
  const drops = Array.from({ length: nRain }, () => [(rnd() - 0.5) * 50, rnd() * 30, (rnd() - 0.5) * 50]);
  const rainGeo = track(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = track(new THREE.LineBasicMaterial({ color: '#c9d6e6', transparent: true, opacity: 0, depthWrite: false }));
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  // Nuages bas (gris par mauvais temps) : quelques amas qui dérivent ; leur nombre suit la couverture.
  const puffGeo = track(new THREE.IcosahedronGeometry(1, 1));
  const puffMat = track(new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#6d7884', flatShading: true, transparent: true, opacity: 0.92 }));
  const nClouds = opts.mobile ? 10 : 16;
  const clouds = new THREE.InstancedMesh(puffGeo, puffMat, nClouds * 4);
  const cloudData = Array.from({ length: nClouds }, (_, i) => ({
    a: rnd() * Math.PI * 2,
    r: 60 + rnd() * 260,
    y: 70 + rnd() * 40,
    s: 0.002 + rnd() * 0.004,
    puffs: Array.from({ length: 4 }, () => [(rnd() - 0.5) * 30, (rnd() - 0.4) * 5, (rnd() - 0.5) * 14, 6 + rnd() * 8]),
    k: i / nClouds,
  }));
  clouds.frustumCulled = false;
  // En mode réaliste, le ciel physique a ses propres nuages : pas d'amas low-poly.
  if (lights) scene.add(clouds);
  const dummy = new THREE.Object3D();

  const tmp = new THREE.Color();
  return {
    update(s, camera, dt) {
      const day = s.daylight;
      const oc = s.overcast;
      // Lumières.
      for (const h of hemis) {
        h.l.intensity = h.i * (0.22 + 0.78 * day) * (1 - 0.3 * oc);
        h.l.color.copy(h.sky).lerp(MOON, 1 - day).lerp(GREY, oc * 0.5);
        h.l.groundColor.copy(h.ground).multiplyScalar(0.35 + 0.65 * day);
      }
      for (const l of suns) {
        if (s.fixedSun) {
          l.l.intensity = l.i * (1 - 0.7 * oc);
          l.l.color.copy(l.c);
          continue;
        }
        const up = s.sun[1] > -0.02;
        // La nuit, la « lumière du soleil » devient un clair de lune venant d'en face.
        const dir = up ? s.sun : [-s.sun[0], Math.abs(s.sun[1]) * 0.6 + 0.3, -s.sun[2]];
        l.l.position.set(dir[0] * l.dist, dir[1] * l.dist, dir[2] * l.dist);
        l.l.intensity = up ? l.i * Math.max(0.15, day) * (1 - 0.7 * oc) : l.i * 0.22 * (1 - 0.8 * oc);
        l.l.color.copy(l.c).lerp(WARM_SUN, s.warmth * 0.8).lerp(MOON, up ? 0 : 1);
      }
      for (const a of ambs) a.l.intensity = a.i * (0.3 + 0.7 * day);
      // Ciel et brouillard.
      const sky = tmp.copy(bg0).lerp(GREY, oc * 0.7).lerp(DUSK, s.warmth * 0.8 * (1 - oc * 0.6)).lerp(NIGHT_SKY, 1 - day);
      if (lights && scene.background instanceof THREE.Color) scene.background.copy(sky);
      if (lights && scene.fog instanceof THREE.Fog && fog0) {
        scene.fog.color.copy(fog0.c).lerp(GREY, oc * 0.7).lerp(DUSK, s.warmth * 0.7).lerp(NIGHT_FOG, 1 - day);
        scene.fog.near = fog0.near * s.fog;
        scene.fog.far = fog0.far * (0.35 + 0.65 * s.fog);
      }
      if (dome && domeTop0 && domeBottom0) {
        const u = (dome as THREE.ShaderMaterial).uniforms;
        u.top.value.copy(domeTop0).lerp(GREY, oc * 0.6).lerp(NIGHT_SKY, 1 - day);
        u.bottom.value.copy(domeBottom0).lerp(GREY, oc * 0.7).lerp(DUSK, s.warmth * 0.6).lerp(NIGHT_FOG, 1 - day);
      }
      // Étoiles autour de la caméra.
      stars.position.copy(camera.position);
      starMat.opacity = Math.max(0, 1 - day * 1.6) * (1 - oc);
      stars.visible = starMat.opacity > 0.01;
      // Nuages : couverture → nombre de nuages visibles, gris et bas par mauvais temps.
      let k = 0;
      for (const c of cloudData) {
        c.a += c.s * dt;
        const show = c.k < oc * 1.1 + 0.05;
        for (const [dx, dy, dz, sz] of c.puffs) {
          dummy.position.set(Math.cos(c.a) * c.r + dx, c.y - oc * 25 + dy, Math.sin(c.a) * c.r + dz);
          const v = show ? sz : 0;
          dummy.scale.set(v * 1.5, v * 0.6, v);
          dummy.updateMatrix();
          clouds.setMatrixAt(k++, dummy.matrix);
        }
      }
      clouds.instanceMatrix.needsUpdate = true;
      puffMat.color.copy(C('#ffffff')).lerp(GREY, oc * 0.8).multiplyScalar(0.35 + 0.65 * day);
      puffMat.emissive.copy(C('#6d7884')).multiplyScalar(0.3 + 0.7 * day);
      // Pluie.
      rainMat.opacity = 0.55 * s.rain;
      rain.visible = s.rain > 0.02;
      if (rain.visible) {
        const cx = camera.position.x;
        const cy = camera.position.y;
        const cz = camera.position.z;
        for (let i = 0; i < nRain; i++) {
          const d = drops[i];
          d[1] -= dt * 14;
          if (d[1] < -8) d[1] += 30;
          const x = cx + d[0];
          const y = cy + d[1];
          const z = cz + d[2];
          rainPos.set([x, y, z, x + 0.05, y - 0.7, z], i * 6);
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
    },
  };
}
