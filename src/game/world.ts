// Construction Three.js d'un décor : ciel, lumière, relief, eau, arbres/rochers, étoiles.
// En mode « Réaliste », les arbres low-poly ne sont pas construits : le module realiste.ts
// pose de vrais arbres aux mêmes emplacements (liste `placements`).
import * as THREE from 'three';
import type { DecorSpec } from '../lib/catalog';
import type { Colliders } from './colliders';
import type { SkyState } from './ciel';
import { CEILING, heightAt, mulberry32, seedOf, WORLD_RADIUS } from './terrain';
import { buildMontagne } from './montagne';
import { buildCanyon, CANYON } from './canyon';
import { buildParc, onPath, PARC, parcPlacements } from './parc';
import { buildIbex } from './bouquetins';
import { addDetail } from './detail';
import { addWind } from './vent';
import { addWaterLook, bakeDepth } from './eau';

export type PropKind = 'conifer' | 'leafy' | 'rock' | 'bush';

/** Un élément posé au sol (arbre, rocher), indépendamment de la façon de le dessiner. */
export interface Placement {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  /** Échelle relative (≈ 0,7 à 1,8). */
  s: number;
  /** Rotation autour de la verticale. */
  rot: number;
  color: string;
  /** Hauteur voulue (m), si elle est connue (arbres de la maison) ; sinon tirée de `s`. */
  h?: number;
}

/** Ce que le moteur doit savoir d'une carte, une fois construite. */
export interface WorldInfo {
  groundAt: (x: number, z: number) => number;
  spawn: { x: number; z: number; yaw: number; /** hauteur au-dessus du sol */ above: number };
  radius: number;
  centerX: number;
  centerZ: number;
  ceiling: number;
  colliders: Colliders | null;
  /** Arbres et rochers à poser (déjà construits en low-poly sauf si `props: false`). */
  placements: Placement[];
  /** Maillages du sol et de l'eau, pour que le mode réaliste change leurs matériaux. */
  ground: THREE.Mesh[];
  water: THREE.Mesh | null;
  /** Sol sous l'eau (un chat ne s'y aventure pas). */
  wet?: (x: number, z: number) => boolean;
  /** Fond sous l'eau (relief brut ; `groundAt` s'arrête à la surface). */
  seabed?: (x: number, z: number) => number;
  /** Zones où ne pas faire pousser d'herbe (maison, rue…). */
  noGrass?: (x: number, z: number) => boolean;
  /** Hauteur où faire pousser l'herbe, ou null (carte maison : pelouses de la maquette seulement). */
  grassAt?: (x: number, z: number) => number | null;
  /** Centres des hardes de bouquetins (montagne ; missions). */
  herds?: () => { x: number; z: number }[];
  /** Éléments vivants du décor (animaux, nuages), appelé à chaque image (`player` : l'animal joué). */
  update?: (dt: number, camera?: THREE.Camera, player?: PlayerView) => void;
  // ---- Cartes au style de la charte (maisonCharte.ts) ----
  /** Ciel, lumières et brume gérés par la carte selon l'heure et la météo (à la place de buildSky). */
  sky?: { update(s: SkyState, camera: THREE.Camera, dt: number): void };
  /** Rendu de l'image (charte : NeutralToneMapping). */
  toneMapping?: THREE.ToneMapping;
  /** Met au style de la carte des objets ajoutés ensuite (animaux, repères des missions, animal joué). */
  adopt?: (root: THREE.Object3D, o?: { rim?: number }) => void;
  /** Finesse maximale de l'image (pixels de rendu par pixel CSS) pour la qualité choisie. */
  maxPixelRatio?: number;
  /** Ombres du soleil voulues par la carte (sinon : règle générale du moteur). */
  shadows?: boolean;
  /** L'animal joué (taille, vitesse de croisière, couleurs), pour les effets de la carte. */
  setPlayer?: (p: { wingspan: number; cruise: number; colors: string[] }) => void;
  /** Effet ponctuel : une mission avance (« etape ») ou réussit (« reussite »), là où est l'animal. */
  fx?: (kind: 'reussite' | 'etape', at: { x: number; y: number; z: number }) => void;
  dispose: () => void;
}

/** Ce que le décor voit de l'animal joué (effets, ombre portée simplifiée). */
export interface PlayerView {
  x: number;
  y: number;
  z: number;
  mode: string;
  speed: number;
  pitch: number;
  yaw: number;
}

export interface BuildOptions {
  /** Construire les arbres/rochers low-poly (false en mode réaliste). */
  props: boolean;
  /** Téléphone : un peu moins d'éléments. */
  mobile?: boolean;
  /** Qualité des graphismes choisie (bas : décor simplifié). */
  quality?: 'bas' | 'normal' | 'max';
}

/** Emplacements reproductibles des éléments d'un décor généré (fonction pure). */
export function decorPlacements(d: DecorSpec, factor = 1): Placement[] {
  const rnd = mulberry32(seedOf(d.id));
  const out: Placement[] = [];
  for (let i = 0; i < d.density * factor; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 18 + Math.sqrt(rnd()) * WORLD_RADIUS * 1.05;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = heightAt(x, z, d);
    const color = d.props[Math.floor(rnd() * d.props.length)];
    const s = 0.7 + rnd() * 1.1;
    const k = rnd();
    const rot = rnd() * Math.PI * 2;
    if (d.water && y < 0.3) continue; // rien sous l'eau
    const kind: PropKind = d.id === 'montagne' && k < 0.55 ? 'rock' : k < 0.6 ? 'conifer' : 'leafy';
    out.push({ kind, x, y, z, s, rot, color });
  }
  return out;
}

/**
 * Arbres et rochers low-poly (style standard) : 4 dessins en tout (troncs, cônes, boules, rochers), en instances.
 * Chaque arbre a sa nuance (couleur de la carte légèrement variée) et ses feuillages bougent au vent.
 */
export function buildLowPolyProps(scene: THREE.Scene, list: Placement[], track: <T extends { dispose(): void }>(x: T) => T) {
  const rnd = mulberry32(0x7ee5);
  const trunkMat = track(addDetail(new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), { kind: 'roche', strength: 0.7 }));
  const leafMat = (amp: number) =>
    track(addWind(addDetail(new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), { kind: 'feuillage' }), { base: -0.5, top: 0.5, amp }));
  const rockMat = track(addDetail(new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), { kind: 'roche' }));
  type Inst = { x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; color: THREE.Color };
  const parts: Record<'trunk' | 'cone' | 'ball' | 'rock', Inst[]> = { trunk: [], cone: [], ball: [], rock: [] };
  const trunkColor = new THREE.Color('#6b4a2e');
  const vary = (c: string) => {
    const col = new THREE.Color(c);
    const hsl = { h: 0, s: 0, l: 0 };
    col.getHSL(hsl);
    return col.setHSL(hsl.h + (rnd() - 0.5) * 0.03, hsl.s * (0.9 + rnd() * 0.2), hsl.l * (0.88 + rnd() * 0.24));
  };
  for (const { kind, x, y, z, s, rot, color } of list) {
    if (kind === 'rock') {
      parts.rock.push({ x, y: y + s, z, sx: s * 2.2, sy: s * 2.2, sz: s * 2.2, rx: rot, ry: rot * 0.7, color: vary(color) });
    } else if (kind === 'conifer') {
      const c = vary(color);
      parts.trunk.push({ x, y: y + s, z, sx: s, sy: s * 2, sz: s, rx: 0, ry: rot, color: trunkColor.clone().multiplyScalar(0.9 + rnd() * 0.2) });
      parts.cone.push({ x, y: y + s * 3.6, z, sx: s * 2.4, sy: s * 4, sz: s * 2.4, rx: 0, ry: rot, color: c });
      parts.cone.push({ x, y: y + s * 5.4, z, sx: s * 1.8, sy: s * 3, sz: s * 1.8, rx: 0, ry: rot + 0.5, color: c.clone().multiplyScalar(1.06) });
    } else {
      parts.trunk.push({ x, y: y + s * 1.3, z, sx: s, sy: s * 2.6, sz: s, rx: 0, ry: rot, color: trunkColor.clone().multiplyScalar(0.9 + rnd() * 0.2) });
      parts.ball.push({ x, y: y + s * 3.8, z, sx: s * 2.3, sy: s * 2.3 * (0.9 + rnd() * 0.25), sz: s * 2.3, rx: 0, ry: rot, color: vary(color) });
    }
  }
  const geos = {
    trunk: track(new THREE.CylinderGeometry(0.25, 0.35, 1, 5)),
    cone: track(new THREE.ConeGeometry(1, 1, 6)),
    ball: track(new THREE.IcosahedronGeometry(1, 0)),
    rock: track(new THREE.DodecahedronGeometry(1, 0)),
  };
  const mats = { trunk: trunkMat, cone: leafMat(0.05), ball: leafMat(0.07), rock: rockMat };
  const dummy = new THREE.Object3D();
  for (const k of ['trunk', 'cone', 'ball', 'rock'] as const) {
    const items = parts[k];
    if (!items.length) continue;
    const inst = new THREE.InstancedMesh(geos[k], mats[k], items.length);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.ry, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, it.color);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.userData.lowPoly = k;
    scene.add(inst);
  }
}

export function buildWorld(scene: THREE.Scene, d: DecorSpec, opts: BuildOptions = { props: true }): WorldInfo {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  scene.background = new THREE.Color(d.sky);
  scene.fog = new THREE.Fog(d.fog, 60, WORLD_RADIUS * 1.1);

  const hemi = new THREE.HemisphereLight(d.night ? '#5a6aa8' : '#ffffff', d.ground, d.night ? 0.5 : 1.1);
  const sun = new THREE.DirectionalLight(d.night ? '#9fb3ff' : '#fff4e0', d.night ? 0.6 : 1.6);
  sun.position.set(80, 140, 40);
  scene.add(hemi, sun);

  // Relief : un disque de terrain, en facettes (flatShading) pour le style low-poly.
  let herds: WorldInfo['herds'];
  const canyon = d.id === 'canyon';
  const lite = !opts.props && !!opts.mobile; // réaliste sur téléphone : maillage plus léger
  // Canyon : couloirs de 20 m et falaises en gradins, il faut un maillage fin (≈ 2,6 m, 3,5 m sur téléphone).
  const size = canyon ? 720 : WORLD_RADIUS * 2.6;
  const seg = canyon
    ? opts.props
      ? opts.mobile
        ? 210
        : 280
      : lite
        ? 220
        : 300
    : d.id === 'parc'
      ? opts.props
        ? opts.mobile
          ? 170
          : 220
        : lite
          ? 150
          : 240 // allées et berges du lac : maillage plus fin
      : opts.props
      ? d.id === 'montagne'
        ? 128
        : 96
      : d.id === 'montagne'
        ? lite
          ? 200
          : 320
        : lite
          ? 130
          : 192; // plus fin en mode réaliste (lissé), et pour les reliefs de montagne
  const geo = track(new THREE.PlaneGeometry(size, size, seg, seg));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i), d));
  geo.computeVertexNormals();
  const groundMat = track(new THREE.MeshLambertMaterial({ color: d.ground, flatShading: true }));
  // Style standard : grain d'herbe, taches, strates sur les pentes (le mode réaliste remplace ce matériau).
  if (opts.props) addDetail(groundMat, { kind: 'sol' });
  const ground = new THREE.Mesh(geo, groundMat);
  scene.add(ground);

  let water: THREE.Mesh | null = null;
  if (d.water) {
    const wGeo = track(new THREE.PlaneGeometry(size, size));
    wGeo.rotateX(-Math.PI / 2);
    const wMat = track(new THREE.MeshLambertMaterial({ color: d.water, transparent: true, opacity: 0.85, side: THREE.DoubleSide })); // visible aussi d'en dessous (nage)
    // Style standard : vagues, reflets, écume au rivage (le mode réaliste remplace ce matériau).
    if (opts.props) addWaterLook(wMat, track(bakeDepth((x, z) => heightAt(x, z, d), size, opts.mobile ? 192 : 256)), size, d.sky);
    water = new THREE.Mesh(wGeo, wMat);
    water.position.y = 0;
    scene.add(water);
  }

  // Mode réaliste : deux fois plus d'arbres (ils sont dessinés en instances, donc peu coûteux).
  const placements = canyon
    ? []
    : d.id === 'parc'
      ? parcPlacements(opts.props ? 1 : 1.4)
          .filter((p) => p.kind === 'arbre' || p.kind === 'sapin')
          .map((p) => ({ kind: (p.kind === 'sapin' ? 'conifer' : 'leafy') as PropKind, x: p.x, y: p.y, z: p.z, s: p.s, rot: p.rot, color: p.color ?? '#4f8f3a' }))
      : decorPlacements(d, opts.props ? 1 : d.id === 'foret' ? 3 : 2);
  const updaters: ((dt: number, camera?: THREE.Camera) => void)[] = [];
  if (d.id === 'montagne' && opts.props) {
    // Montagne en style standard : relief coloré, forêt, ciel et nuages dédiés (montagne.ts).
    updaters.push(buildMontagne(scene, ground, track, { mobile: !!opts.mobile }).update);
  } else if (d.id === 'parc') {
    // Parc (les deux modes) : pelouses tondues, allées, lac, mobilier, kiosque ; arbres low-poly en standard.
    buildParc(scene, ground, track, { mobile: !!opts.mobile, realistic: !opts.props });
  } else if (canyon) {
    // Canyon (les deux modes) : strates colorées, cactus, palmiers de l'oasis ; ciel dédié en style standard.
    updaters.push(buildCanyon(scene, ground, track, { mobile: !!opts.mobile, realistic: !opts.props }).update);
  } else if (opts.props) buildLowPolyProps(scene, placements, track);
  if (d.id === 'montagne') {
    // Bouquetins (les deux modes graphiques).
    const groundOnly = (x: number, z: number) => heightAt(x, z, d);
    const ibex = buildIbex(scene, groundOnly, track, { perHerd: opts.mobile ? 4 : 5 });
    updaters.push(ibex.update);
    herds = () => {
      // Un centre par harde (tous les bouquetins d'une harde partagent le même territoire).
      const seen = new Map<string, { x: number; z: number; n: number }>();
      for (const a of ibex.animals) {
        const k = `${a.hx.toFixed(1)},${a.hz.toFixed(1)}`;
        const h = seen.get(k) ?? { x: 0, z: 0, n: 0 };
        h.x += a.x;
        h.z += a.z;
        h.n++;
        seen.set(k, h);
      }
      return [...seen.values()].map((h) => ({ x: h.x / h.n, z: h.z / h.n }));
    };
  }

  if (d.night) {
    const rnd = mulberry32(seedOf(d.id) ^ 0x5eed);
    const starGeo = track(new THREE.BufferGeometry());
    const pts: number[] = [];
    for (let i = 0; i < 600; i++) {
      const th = rnd() * Math.PI * 2;
      const ph = rnd() * Math.PI * 0.45;
      const R = 600;
      pts.push(Math.cos(th) * Math.sin(ph) * R, Math.cos(ph) * R * 0.6 + 80, Math.sin(th) * Math.sin(ph) * R);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const starMat = track(new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false }));
    if (opts.props) scene.add(new THREE.Points(starGeo, starMat)); // en mode réaliste, le ciel a les siennes
  }

  return {
    groundAt: (x, z) => Math.max(heightAt(x, z, d), d.water ? 0 : -Infinity),
    // Canyon : départ au bord de la mare de l'oasis.
    spawn: canyon
      ? { x: 0, z: CANYON.pond + 12, yaw: 0, above: 0 }
      : d.id === 'parc'
        ? { ...PARC.spawn, above: 0 }
        : { x: 0, z: 0, yaw: 0, above: 0 },
    radius: WORLD_RADIUS,
    centerX: 0,
    centerZ: 0,
    ceiling: canyon ? CANYON.ceiling : CEILING,
    herds,
    colliders: null,
    maxPixelRatio: lite ? 1.5 : undefined,
    placements,
    ground: [ground],
    water,
    // Canyon : de l'herbe seulement autour de la mare de l'oasis.
    noGrass: canyon
      ? (x, z) => Math.hypot(x, z) > CANYON.grass || heightAt(x, z, d) < 0.25
      : d.id === 'parc'
        ? (x, z) => onPath(x, z) || heightAt(x, z, d) < 0.25 // pas d'herbe sur les allées
        : d.water ? (x, z) => heightAt(x, z, d) < 0.25 : undefined,
    wet: d.water ? (x, z) => heightAt(x, z, d) < -0.03 : undefined,
    seabed: d.water ? (x, z) => heightAt(x, z, d) : undefined,
    update: updaters.length ? (dt, camera) => updaters.forEach((u) => u(dt, camera)) : undefined,
    dispose: () => {
      for (const x of disposables) x.dispose();
      scene.clear();
    },
  };
}
