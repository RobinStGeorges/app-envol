// Missions : de petits objectifs par carte (trouver, suivre, passer dans des anneaux, battre un chrono).
// Chaque mission crée un « suivi » qui pose ses repères dans la scène (anneaux, nids, balises…) et, à
// chaque image, dit où on en est (`MissionStatus`). Le moteur l'appelle (engine.startMission), l'écran
// de jeu affiche la barre de mission, et la réussite est gardée sur le téléphone (lib/missions.ts).
// Les morceaux de logique purs (anneaux, tours, suivi, sortie du labyrinthe, sommet) sont testés.
import * as THREE from 'three';
import type { FlightState } from './flight';
import type { Placement } from './world';
import { CANYON, canyonMaze } from './canyon';
import { PARC, inLake, lakeEdge } from './parc';
import { mulberry32 } from './terrain';
import { makeItem, scatter, type Item, type ItemKind, type Prises } from './prises';
import { stepCritter, type Critter, type CritterState } from './faune';
import { makeCritter } from './animaux';
import { mergeStatic, rigRefs } from './fusion';
import { MISSION_INFO, type MissionInfo } from '../lib/missionList';
export { canPlay, NEED_LABEL, type MissionNeed } from '../lib/missionList';


export interface MissionStatus {
  id: string;
  title: string;
  /** Où on en est (« Nids : 2/5 », « Suivi : 8 / 15 s »…). */
  progress: string;
  /** Temps écoulé (s). */
  time: number;
  phase: 'en cours' | 'reussie';
  /** Message bref (« Trop haut ! On recommence. », un indice…). */
  message?: string;
  /** Indice : position de la cible, donnée seulement après un moment sans progrès (flèche à l'écran). */
  target?: V3;
  /** Rempli par le moteur à partir de `target` : direction (rad, 0 = devant, positif = à droite) et distance (m). */
  arrow?: { angle: number; dist: number };
}

export interface MissionWorld {
  decorId: string;
  birdId: string;
  wingspan: number;
  walker: boolean;
  scene: THREE.Scene;
  groundAt: (x: number, z: number) => number;
  ceiling: number;
  placements: Placement[];
  spawn: { x: number; z: number; yaw: number };
  /** Centres des hardes de bouquetins (montagne). */
  herds?: () => { x: number; z: number }[];
  /** Positions des animaux d'une espèce (faune.ts). */
  animals: (id: string) => { x: number; y: number; z: number }[];
  /** Oiseaux sauvages en vol. */
  wild: () => { id: string; x: number; y: number; z: number }[];
  /** Poisson en train de sauter (ou null). */
  fish: () => { x: number; y: number; z: number } | null;
  /** Ombre du poisson qui va sauter (pêche), ou null. */
  fishShadow?: () => { x: number; z: number } | null;
  /** Objets à saisir et à lâcher (prises.ts). */
  prises?: Prises;
  /** Endroit libre au sol : ni eau, ni mur, ni meuble. */
  clear?: (x: number, z: number) => boolean;
  /** Bord de mer : coins des récifs (tunnels, culs-de-sac) et crabes gardiens. */
  sea?: {
    spots: { x: number; y: number; z: number; kind: string }[];
    addCrabs(points: { x: number; z: number }[], range: number): () => void;
  };
}

export interface MissionControl {
  /** Replace l'animal (départ de mission, ou on recommence). */
  teleport(p: { x: number; z: number; yaw: number; above: number; pitch?: number; speed?: number }): void;
  /** Force l'heure (0,02 = nuit, 0,45 = jour) pendant la mission ; null rend la main au cycle. */
  forceTime(t: number | null): void;
  /** Poissons qui sautent plus souvent, devant l'animal (mission de pêche). */
  boostFish(on: boolean): void;
  /** Son ponctuel du pic (tambourinage) : position relative pour le panoramique et le volume. */
  drum(pan: number, gain: number): void;
}

export interface MissionFrame {
  state: FlightState;
  prev: FlightState;
  dt: number;
  /** Bat des ailes (touche ailes ou freinage). */
  flapping: boolean;
  camera: THREE.Camera;
}

export interface MissionTracker {
  update(f: MissionFrame): MissionStatus;
  dispose(): void;
}

export interface MissionDef extends MissionInfo {
  create(w: MissionWorld, c: MissionControl): MissionTracker;
}

// ---------------------------------------------------------------------------------------------
// Logique pure (testée)

export type V3 = [number, number, number];

/** L'animal a-t-il traversé l'anneau (plan de normale `n` passant par `c`, rayon `r`) entre a et b ? */
export function crossedRing(a: V3, b: V3, c: V3, n: V3, r: number): boolean {
  const da = (a[0] - c[0]) * n[0] + (a[1] - c[1]) * n[1] + (a[2] - c[2]) * n[2];
  const db = (b[0] - c[0]) * n[0] + (b[1] - c[1]) * n[1] + (b[2] - c[2]) * n[2];
  if (da > 0 || db < 0) {
    // On accepte aussi un passage « juste dedans » (image trop lente pour voir le changement de signe).
    if (!(Math.abs(db) < 0.3 && Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]) < r)) return false;
    return true;
  }
  const t = da === db ? 0 : da / (da - db);
  const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  return Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) <= r;
}

/** Huîtres perlières : `n` coins de récifs différents (à plus de 20 m les uns des autres), les plus proches
 * du départ, tunnels d'abord à distance égale. Pur. */
export function pickOysterSpots<T extends { x: number; z: number; kind: string }>(spots: T[], from: { x: number; z: number }, n: number): T[] {
  const dist = (p: T) => Math.hypot(p.x - from.x, p.z - from.z) - (p.kind === 'tunnel' ? 15 : 0);
  const out: T[] = [];
  for (const p of [...spots].sort((a, b) => dist(a) - dist(b))) {
    if (out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 20)) continue;
    out.push(p);
    if (out.length === n) break;
  }
  return out;
}

/** Ouverture d'une huître (0 fermée, 1 grande ouverte) : 2,5 s fermée, 4 s ouverte, transitions douces. Pur. */
export function oysterOpen(t: number): number {
  const T = 7.5;
  const u = (((t % T) + T) % T);
  if (u < 2.5) return 0;
  if (u < 3) return (u - 2.5) / 0.5;
  if (u < 7) return 1;
  return 1 - (u - 7) / 0.5;
}

/** Temps de suivi : monte tant que la condition tient, repart à zéro après une seconde de perte. */
export function followTimer(s: { held: number; lost: number }, ok: boolean, dt: number) {
  if (ok) return { held: s.held + dt, lost: 0 };
  const lost = s.lost + dt;
  return lost > 1 ? { held: 0, lost } : { held: s.held, lost };
}

/** Angle parcouru autour d'un centre (rad, signé), pour compter un tour. */
export function angleStep(px: number, pz: number, x: number, z: number, cx: number, cz: number): number {
  const a0 = Math.atan2(pz - cz, px - cx);
  const a1 = Math.atan2(z - cz, x - cx);
  let d = a1 - a0;
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Parcours d'anneaux entre les arbres : chaque anneau à `spacing` m du précédent, loin des troncs. */
export function ringCourse(
  start: { x: number; z: number; yaw: number },
  count: number,
  spacing: number,
  trees: { x: number; z: number }[],
  groundAt: (x: number, z: number) => number,
  height: number,
  seed = 7,
): { c: V3; n: V3 }[] {
  const rnd = mulberry32(seed);
  const clear = (x: number, z: number) => trees.reduce((m, t) => Math.min(m, Math.hypot(t.x - x, t.z - z)), Infinity);
  let x = start.x;
  let z = start.z;
  let yaw = start.yaw;
  const out: { c: V3; n: V3 }[] = [];
  for (let i = 0; i < count; i++) {
    let best = { x, z, yaw, score: -Infinity };
    for (let k = 0; k < 14; k++) {
      const a = yaw + (rnd() - 0.5) * 1.3;
      const nx = x - Math.sin(a) * spacing;
      const nz = z - Math.cos(a) * spacing;
      // Loin des troncs, et pas trop loin du centre du monde.
      const score = Math.min(6, clear(nx, nz)) - Math.max(0, Math.hypot(nx, nz) - 230) * 0.2 + rnd() * 0.5;
      if (score > best.score) best = { x: nx, z: nz, yaw: a, score };
    }
    const n: V3 = [best.x - x, 0, best.z - z];
    const l = Math.hypot(n[0], n[2]);
    out.push({ c: [best.x, groundAt(best.x, best.z) + height, best.z], n: [n[0] / l, 0, n[2] / l] });
    ({ x, z, yaw } = best);
  }
  return out;
}

/** Sommet le plus haut d'un relief (recherche en grille puis affinage). */
export function findSummit(groundAt: (x: number, z: number) => number, radius: number): { x: number; y: number; z: number } {
  let best = { x: 0, y: -Infinity, z: 0 };
  for (let x = -radius; x <= radius; x += 8)
    for (let z = -radius; z <= radius; z += 8) {
      if (Math.hypot(x, z) > radius) continue;
      const y = groundAt(x, z);
      if (y > best.y) best = { x, y, z };
    }
  for (let s = 4; s >= 0.5; s /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dx, dz] of [[s, 0], [-s, 0], [0, s], [0, -s]]) {
        const y = groundAt(best.x + dx, best.z + dz);
        if (y > best.y) {
          best = { x: best.x + dx, y, z: best.z + dz };
          moved = true;
        }
      }
    }
  }
  return best;
}

/** Case de sortie du labyrinthe : sur le bord, la plus loin (en chemin) de l'oasis. */
export function canyonExit(): { i: number; j: number; x: number; z: number; steps: number } {
  const { open } = canyonMaze();
  const N = CANYON.n;
  const c = (N - 1) / 2;
  const dist = Array.from({ length: N }, () => new Array<number>(N).fill(-1));
  dist[c][c] = 0;
  const q: [number, number][] = [[c, c]];
  while (q.length) {
    const [i, j] = q.shift()!;
    const nb: [number, number, boolean][] = [
      [i + 1, j, (open[i][j] & 1) > 0],
      [i - 1, j, i > 0 && (open[i - 1][j] & 1) > 0],
      [i, j + 1, (open[i][j] & 2) > 0],
      [i, j - 1, j > 0 && (open[i][j - 1] & 2) > 0],
    ];
    for (const [a, b, ok] of nb)
      if (ok && a >= 0 && b >= 0 && a < N && b < N && dist[a][b] < 0) {
        dist[a][b] = dist[i][j] + 1;
        q.push([a, b]);
      }
  }
  let best = { i: 0, j: 0, steps: -1 };
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) if ((i === 0 || j === 0 || i === N - 1 || j === N - 1) && dist[i][j] > best.steps) best = { i, j, steps: dist[i][j] };
  const at = (k: number) => (k - c) * CANYON.cell;
  return { ...best, x: at(best.i), z: at(best.j) };
}

// ---------------------------------------------------------------------------------------------
// Repères 3D

type Track = <T extends { dispose(): void }>(x: T) => T;

function glowMat(track: Track, color: string, opacity = 1) {
  return track(new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, fog: false }));
}

/** Anneau doré face à `n`. */
function makeRing(track: Track, r: number, c: V3, n: V3): THREE.Mesh {
  const m = new THREE.Mesh(track(new THREE.TorusGeometry(r, Math.max(0.06, r * 0.07), 8, 32)), glowMat(track, '#ffd34a'));
  m.position.set(...c);
  m.lookAt(c[0] + n[0], c[1] + n[1], c[2] + n[2]);
  m.userData.noWeb = true;
  return m;
}

/** Balise : colonne de lumière translucide (zone à atteindre). */
function makeBeacon(track: Track, r: number, h: number, color: string): THREE.Mesh {
  const g = track(new THREE.CylinderGeometry(r, r, h, 24, 1, true));
  g.translate(0, h / 2, 0);
  const m = new THREE.Mesh(g, track(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false })));
  m.userData.noWeb = true;
  return m;
}

/** Nid : couronne de brindilles et trois œufs bleu pâle. */
function makeNest(track: Track): THREE.Group {
  const g = new THREE.Group();
  const twig = new THREE.Mesh(track(new THREE.TorusGeometry(0.14, 0.06, 6, 12)), track(new THREE.MeshLambertMaterial({ color: '#7a5a36', flatShading: true })));
  twig.rotation.x = Math.PI / 2;
  twig.position.y = 0.05;
  g.add(twig);
  const eggGeo = track(new THREE.SphereGeometry(0.04, 8, 6));
  eggGeo.scale(1, 1.3, 1);
  const eggMat = track(new THREE.MeshLambertMaterial({ color: '#cfe6f2' }));
  for (let i = 0; i < 3; i++) {
    const e = new THREE.Mesh(eggGeo, eggMat);
    e.position.set(Math.cos(i * 2.1) * 0.05, 0.06, Math.sin(i * 2.1) * 0.05);
    g.add(e);
  }
  // Petit éclat qui scintille, pour qu'on le remarque quand on passe tout près.
  const spark = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.05)), glowMat(track, '#fff6c8'));
  spark.position.y = 0.3;
  spark.name = 'eclat';
  g.add(spark);
  return g;
}

/** Arche de pierre (sortie du labyrinthe). */
function makeArch(track: Track, w: number, h: number): THREE.Group {
  const g = new THREE.Group();
  const mat = track(new THREE.MeshLambertMaterial({ color: '#8a4a2c', flatShading: true }));
  const pil = track(new THREE.BoxGeometry(2.2, h, 2.2));
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(pil, mat);
    p.position.set((s * w) / 2, h / 2, 0);
    g.add(p);
  }
  const top = new THREE.Mesh(track(new THREE.BoxGeometry(w + 2.2, 2.2, 2.6)), mat);
  top.position.y = h + 1.1;
  g.add(top);
  return g;
}

/** Pic épeiche accroché à un tronc. */
/** Huître perlière : coquille du bas, valve du haut articulée à l'arrière, perle nacrée qui luit. */
function makeOyster(track: Track) {
  const g = new THREE.Group();
  const shell = track(new THREE.MeshStandardMaterial({ color: '#8a8070', roughness: 0.9, flatShading: true }));
  const nacre = track(new THREE.MeshStandardMaterial({ color: '#e8e0f0', roughness: 0.25, metalness: 0.3, side: THREE.DoubleSide }));
  const valve = (up: boolean) => {
    const geo = track(new THREE.SphereGeometry(0.32, 14, 6, 0, Math.PI * 2, up ? 0 : Math.PI / 2, Math.PI / 2));
    geo.scale(1, 0.32, 0.85);
    // Bord ondulé (côtes de la coquille).
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      pos.setY(i, pos.getY(i) + Math.sin(a * 9) * 0.012);
    }
    geo.computeVertexNormals();
    const o = new THREE.Group();
    o.add(new THREE.Mesh(geo, shell));
    const inner = new THREE.Mesh(geo, nacre);
    inner.scale.setScalar(0.94);
    o.add(inner);
    return o;
  };
  const bottom = valve(false);
  bottom.position.y = 0.1;
  g.add(bottom);
  // Valve du haut : charnière à l'arrière (+z).
  const hinge = new THREE.Group();
  hinge.position.set(0, 0.1, 0.27);
  const top = valve(true);
  top.position.z = -0.27;
  hinge.add(top);
  g.add(hinge);
  const pearl = new THREE.Mesh(track(new THREE.SphereGeometry(0.065, 14, 10)), track(new THREE.MeshStandardMaterial({ color: '#fffaf2', emissive: '#fff0e0', emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.2 })));
  pearl.position.set(0, 0.135, -0.02);
  g.add(pearl);
  // Halo : visible de loin dans l'eau trouble.
  const halo = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: glowTexture(track), color: '#fff2dd', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })));
  halo.scale.setScalar(1.1);
  halo.position.copy(pearl.position);
  g.add(halo);
  return { g, hinge, pearl, halo };
}

function glowTexture(track: Track) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  if (x) {
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.3, 'rgba(255,240,220,0.45)');
    gr.addColorStop(1, 'rgba(255,240,220,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
  }
  return track(new THREE.CanvasTexture(c));
}

function makeWoodpecker(track: Track): THREE.Group {
  const g = new THREE.Group();
  const black = track(new THREE.MeshLambertMaterial({ color: '#1a1a1a', flatShading: true }));
  const white = track(new THREE.MeshLambertMaterial({ color: '#f2f2f2', flatShading: true }));
  const red = track(new THREE.MeshLambertMaterial({ color: '#c8242a', flatShading: true }));
  const body = new THREE.Mesh(track(new THREE.SphereGeometry(0.06, 8, 6)), black);
  body.scale.set(1, 1.6, 0.9);
  g.add(body);
  const chest = new THREE.Mesh(track(new THREE.SphereGeometry(0.05, 8, 6)), white);
  chest.position.set(0, 0.01, -0.025);
  chest.scale.set(1, 1.5, 0.8);
  g.add(chest);
  const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.04, 8, 6)), black);
  head.position.set(0, 0.11, -0.01);
  g.add(head);
  const cap = new THREE.Mesh(track(new THREE.SphereGeometry(0.025, 6, 4)), red);
  cap.position.set(0, 0.13, 0.02);
  g.add(cap);
  const beak = new THREE.Mesh(track(new THREE.ConeGeometry(0.01, 0.05, 4)), black);
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.11, -0.06);
  beak.name = 'bec';
  g.add(beak);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Petit outillage commun aux suivis

function base(w: MissionWorld) {
  const disposables: { dispose(): void }[] = [];
  const objects: THREE.Object3D[] = [];
  const track: Track = (x) => (disposables.push(x), x);
  const add = <T extends THREE.Object3D>(o: T) => (w.scene.add(o), objects.push(o), o);
  let time = 0;
  let message = '';
  let messageT = 0;
  let lastProgress = 0;
  let target: V3 | undefined;
  return {
    track,
    add,
    /** Un pas vers le but (objet trouvé…) : l'indice repart de zéro. */
    progressed() {
      lastProgress = time;
    },
    /** Cible la plus utile ; montrée en flèche seulement après `after` secondes sans progrès. */
    aim(t: V3 | null | undefined, after = 20) {
      target = t && time - lastProgress > after ? t : undefined;
    },
    tick(dt: number) {
      time += dt;
      if (messageT > 0) messageT -= dt;
    },
    say(m: string, secs = 2.5) {
      message = m;
      messageT = secs;
    },
    get time() {
      return time;
    },
    resetTime() {
      time = 0;
    },
    status(id: string, title: string, progress: string, done = false): MissionStatus {
      return { id, title, progress, time, phase: done ? 'reussie' : 'en cours', message: messageT > 0 ? message : undefined, target: done ? undefined : target };
    },
    dispose() {
      for (const o of objects) w.scene.remove(o);
      for (const d of disposables) d.dispose();
    },
  };
}

const posOf = (s: FlightState): V3 => [s.x, s.y, s.z];
const fmt = (s: number) => (Math.round(s * 10) / 10).toFixed(1).replace('.', ',');

/** Mission « trouver N choses » : on s'en approche à moins de `near` m. */
function findMission(
  id: string,
  title: string,
  label: string,
  points: (w: MissionWorld) => V3[],
  near: number,
  opts: { marker?: (b: ReturnType<typeof base>) => THREE.Object3D; hint?: boolean; moving?: (w: MissionWorld) => V3[] } = {},
) {
  return (w: MissionWorld): MissionTracker => {
    const b = base(w);
    const fixed = opts.moving ? [] : points(w);
    const markers = fixed.map((p) => {
      if (!opts.marker) return null;
      const m = b.add(opts.marker(b));
      m.position.set(...p);
      return m;
    });
    const found = new Set<number>();
    // Animaux qui bougent : la liste garde toujours le même ordre (un indice = un animal).
    const want = points(w).length;
    let hintT = 0;
    return {
      update(f) {
        b.tick(f.dt);
        const p = posOf(f.state);
        if (opts.moving) {
          const list = opts.moving(w);
          const total = list.length ? Math.min(want, list.length) : want;
          list.forEach((q, i) => {
            if (found.has(i) || Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) > near) return;
            found.add(i);
            b.progressed();
            b.say(`${label} : ${found.size} !`, 1.5);
          });
          b.aim(nearestOf(list.filter((_, i) => !found.has(i)), p));
          return b.status(id, title, `${label} : ${Math.min(found.size, total)}/${total}`, found.size >= total);
        }
        fixed.forEach((q, i) => {
          if (found.has(i)) return;
          if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < near) {
            found.add(i);
            b.progressed();
            if (markers[i]) markers[i]!.visible = false;
            b.say(`${label} trouvé : ${found.size}/${fixed.length}`, 1.8);
          }
        });
        for (const m of markers) {
          const e = m?.getObjectByName('eclat');
          if (e) e.rotation.y += f.dt * 3;
        }
        if (opts.hint) {
          hintT -= f.dt;
          if (hintT <= 0 && found.size < fixed.length) {
            hintT = 12;
            const d = Math.min(...fixed.filter((_, i) => !found.has(i)).map((q) => Math.hypot(q[0] - p[0], q[2] - p[2])));
            b.say(`Indice : le plus proche est à ${Math.round(d)} m`, 3);
          }
        }
        b.aim(nearestOf(fixed.filter((_, i) => !found.has(i)), p));
        return b.status(id, title, `${label} : ${found.size}/${fixed.length}`, found.size >= fixed.length);
      },
      dispose: b.dispose,
    };
  };
}

/** Le point le plus proche de `p` (à plat), ou null. */
function nearestOf(list: V3[], p: V3): V3 | null {
  let best: V3 | null = null;
  let bd = Infinity;
  for (const q of list) {
    const d = Math.hypot(q[0] - p[0], q[2] - p[2]);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/** Mission « suivre » : rester à moins de `near` m d'une cible mobile pendant `secs` s. */
function followMission(id: string, title: string, label: string, targets: (w: MissionWorld) => V3[], near: number, secs: number) {
  return (w: MissionWorld): MissionTracker => {
    const b = base(w);
    let t = { held: 0, lost: 0 };
    let done = false;
    return {
      update(f) {
        b.tick(f.dt);
        if (!done) {
          const p = posOf(f.state);
          const ok = targets(w).some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < near);
          const before = t.held;
          t = followTimer(t, ok, f.dt);
          if (before > 2 && t.held === 0) b.say(`${label} perdu de vue… on recommence le compte`, 2);
          if (t.held >= secs) done = true;
        }
        return b.status(id, title, `${label} : ${fmt(Math.min(secs, t.held))} / ${secs} s`, done);
      },
      dispose: b.dispose,
    };
  };
}

/** Parcours de portes/anneaux dans l'ordre (le suivant brille), avec chrono. */
function courseMission(
  id: string,
  title: string,
  build: (w: MissionWorld) => { c: V3; n: V3; r: number; zone?: boolean }[],
  opts: { forbid?: (s: FlightState, w: MissionWorld) => string | null; start?: (w: MissionWorld) => Parameters<MissionControl['teleport']>[0] } = {},
) {
  return (w: MissionWorld, ctl: MissionControl): MissionTracker => {
    const b = base(w);
    const gates = build(w);
    const meshes = gates.map((g) => {
      const m = g.zone ? makeBeacon(b.track, g.r, 70, '#ffd34a') : makeRing(b.track, g.r, g.c, g.n);
      if (g.zone) m.position.set(g.c[0], g.c[1], g.c[2]);
      return b.add(m);
    });
    let next = 0;
    const restart = (why: string) => {
      next = 0;
      b.resetTime();
      if (opts.start) ctl.teleport(opts.start(w));
      b.say(why, 2.5);
    };
    if (opts.start) ctl.teleport(opts.start(w));
    return {
      update(f) {
        if (next < gates.length) b.tick(f.dt);
        else return b.status(id, title, `Arrivée en ${fmt(b.time)} s`, true);
        const why = opts.forbid?.(f.state, w);
        if (why) {
          restart(why);
          return b.status(id, title, `Porte 0/${gates.length}`);
        }
        const g = gates[next];
        const hit = g.zone
          ? Math.hypot(f.state.x - g.c[0], f.state.z - g.c[2]) < g.r
          : crossedRing(posOf(f.prev), posOf(f.state), g.c, g.n, g.r);
        if (hit) {
          meshes[next].visible = false;
          next++;
        }
        meshes.forEach((m, i) => {
          const mat = m.material as THREE.MeshBasicMaterial;
          m.visible = i >= next;
          mat.color.set(i === next ? '#ffd34a' : '#8fd1ff');
          mat.opacity = g.zone ? (i === next ? 0.3 : 0.1) : 1;
        });
        return b.status(id, title, `${next < gates.length ? `Porte ${next}/${gates.length}` : 'Arrivée !'} · ${fmt(b.time)} s`, next >= gates.length);
      },
      dispose: b.dispose,
    };
  };
}

// ---------------------------------------------------------------------------------------------
// Les missions

const treesOf = (w: MissionWorld) => w.placements.filter((p) => p.kind !== 'rock');

/** Tire des emplacements au sol, libres d'obstacles. */
const spotsAround = (w: MissionWorld, n: number, c: { x: number; z: number }, r0: number, r1: number, gap: number) =>
  scatter(n, c, r0, r1, gap, (x, z) => w.clear?.(x, z) ?? true, mulberry32(Date.now() & 0xffff));

/** Mission « rapporter » : saisir des objets et les porter jusqu'à un endroit (nid, cachette, corbeille). */
function carryMission(
  id: string,
  title: string,
  o: {
    kind: ItemKind;
    label: string;
    count: number;
    site: (w: MissionWorld) => V3;
    /** Distance (m) à laquelle l'objet est déposé. */
    radius: number;
    from: (w: MissionWorld) => { x: number; z: number; r0: number; r1: number };
    /** Repère posé sur le site ; `grow(k)` suit l'avancement (0..1). */
    marker: (track: Track) => { g: THREE.Object3D; grow?: (k: number) => void };
    bring: string;
  },
) {
  return (w: MissionWorld): MissionTracker => {
    const b = base(w);
    const site = o.site(w);
    const from = o.from(w);
    const mine: Item[] = spotsAround(w, o.count, from, from.r0, from.r1, 3).map((p) => w.prises!.add(o.kind, p.x, p.z, makeItem(o.kind, b.track)));
    const marker = o.marker(b.track);
    marker.g.position.set(...site);
    b.add(marker.g);
    marker.grow?.(0);
    const beacon = b.add(makeBeacon(b.track, Math.min(1.2, o.radius * 0.6), 7, '#ffd34a'));
    beacon.position.set(...site);
    let got = 0;
    let carrying = 0;
    return {
      update(f) {
        const done = () => got >= o.count;
        if (!done()) b.tick(f.dt);
        const p = posOf(f.state);
        const held = w.prises!.held.filter((h) => h.kind === o.kind);
        if (held.length > carrying) {
          b.progressed();
          if (got + held.length === 1) b.say(o.bring, 3);
        }
        if (!done() && held.length && Math.hypot(site[0] - p[0], site[1] - p[1], site[2] - p[2]) < o.radius) {
          for (const h of held) {
            w.prises!.remove(h);
            got = Math.min(o.count, got + 1);
          }
          marker.grow?.(got / o.count);
          b.progressed();
          if (!done()) b.say(`Déposé ! Encore ${o.count - got}.`, 1.8);
          held.length = 0;
        }
        carrying = held.length;
        const left = w.prises!.items.filter((i) => i.kind === o.kind && i.state === 'pose');
        const enough = got + held.length >= o.count || (held.length > 0 && w.prises!.full);
        b.aim(enough ? site : nearestOf(left.map((i) => [i.x, i.y, i.z] as V3), p), enough ? 6 : 12);
        const bag = held.length ? (w.prises!.capacity > 1 ? ` · ${held.length} dans le sac` : ' · à déposer') : '';
        return b.status(id, title, done() ? `${o.label} : ${got}/${o.count} en ${fmt(b.time)} s` : `${o.label} : ${got}/${o.count}${bag}`, done());
      },
      dispose() {
        for (const i of mine) w.prises?.remove(i);
        b.dispose();
      },
    };
  };
}

/** Petit rongeur : invisible de loin, il file dès qu'il entend quelque chose. */
const rodent = (id: string, name: string, body: string): Critter => ({
  id, name, len: 0.11, height: 0.05, colors: { body, belly: '#d9cdbb', head: body, legs: '#a08470' }, gait: 'pas', walk: 0.35, run: 2.4, shy: 1, range: 6, ears: 'rond', tail: 'long', snout: 0.8,
});

/** Mission « chasser » : les proies fuient selon le bruit que fait le chasseur (`noise` : distance de fuite, m). */
function huntMission(id: string, title: string, label: string, sp: Critter, count: number, r: [number, number], noise: (f: MissionFrame) => number, scared: string) {
  return (w: MissionWorld): MissionTracker => {
    const b = base(w);
    const rnd = mulberry32(Date.now() & 0xffff);
    const mats = new Map<string, THREE.Material>();
    const ok = (x: number, z: number) => w.clear?.(x, z) ?? true;
    const prey = spotsAround(w, count, w.spawn, r[0], r[1], 6).map((p) => {
      const rig = makeCritter(sp, b.track, mats);
      mergeStatic(rig.root, b.track, rigRefs(rig));
      const g = makeItem('proie', b.track);
      g.add(rig.root);
      const s: CritterState = { x: p.x, z: p.z, yaw: rnd() * 6.28, mode: 'pause', timer: rnd() * 3, tx: p.x, tz: p.z, hx: p.x, hz: p.z, speed: 0, phase: 0 };
      const item = w.prises!.add('proie', p.x, p.z, g);
      item.name = sp.id === 'souris' ? 'la souris' : 'le campagnol';
      return { rig, s, item, caught: false };
    });
    let got = 0;
    return {
      update(f) {
        b.tick(f.dt);
        const shy = noise(f);
        for (const q of prey) {
          if (q.caught) continue;
          if (q.item.state === 'porte') {
            q.caught = true;
            got++;
            w.prises!.remove(q.item);
            b.progressed();
            b.say(`${label} : ${got}/${prey.length} !`, 1.8);
            continue;
          }
          const was = q.s.mode;
          q.s = stepCritter(q.s, { ...sp, shy }, f.dt, rnd, ok, f.state);
          if (q.s.mode === 'fuite' && was !== 'fuite') b.say(scared, 2);
          q.item.x = q.s.x;
          q.item.z = q.s.z;
          q.item.y = w.prises!.floor(q.s.x, q.s.z);
          q.rig.root.rotation.y = q.s.yaw;
          for (const l of q.rig.legs) l.g.rotation.x = l.rest[0] + Math.sin(q.s.phase + (l.front ? 0 : Math.PI) + (l.left ? Math.PI : 0)) * Math.min(0.7, q.s.speed);
        }
        const left = prey.filter((q) => !q.caught).map((q) => [q.item.x, q.item.y, q.item.z] as V3);
        b.aim(nearestOf(left, posOf(f.state)), 10);
        return b.status(id, title, `${label} : ${got}/${prey.length}`, prey.length > 0 && got >= prey.length);
      },
      dispose() {
        for (const q of prey) w.prises?.remove(q.item);
        b.dispose();
      },
    };
  };
}

/** Fleur tubulaire rouge (celles que les colibris préfèrent), corolles à 1,4 m du sol. */
function makeFlower(track: Track): { g: THREE.Group; petals: THREE.MeshLambertMaterial } {
  const g = new THREE.Group();
  const stem = track(new THREE.MeshLambertMaterial({ color: '#4f8a3a', flatShading: true }));
  const petals = track(new THREE.MeshLambertMaterial({ color: '#d8322e', flatShading: true }));
  const s = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.02, 1.4, 6)), stem);
  s.position.y = 0.7;
  g.add(s);
  const leaf = track(new THREE.SphereGeometry(0.14, 6, 4));
  const bell = track(new THREE.ConeGeometry(0.045, 0.16, 8, 1, true));
  petals.side = THREE.DoubleSide;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const l = new THREE.Mesh(leaf, stem);
    l.scale.set(1.3, 0.12, 0.5);
    l.position.set(Math.cos(a) * 0.14, 0.25 + i * 0.12, Math.sin(a) * 0.14);
    l.rotation.y = -a;
    g.add(l);
    const c = new THREE.Mesh(bell, petals);
    c.position.set(Math.cos(a) * 0.1, 1.36 + (i % 2) * 0.1, Math.sin(a) * 0.1);
    // Gorge de la corolle tournée vers l'extérieur.
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(Math.cos(a), 0.25, Math.sin(a)).normalize());
    g.add(c);
  }
  return { g, petals };
}

/** Corbeille à papier en lattes de bois. */
function makeBin(track: Track): THREE.Group {
  const g = new THREE.Group();
  const wood = track(new THREE.MeshLambertMaterial({ color: '#6b4a2e', flatShading: true }));
  const metal = track(new THREE.MeshLambertMaterial({ color: '#39443f', flatShading: true }));
  const slat = track(new THREE.BoxGeometry(0.09, 0.78, 0.025));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const m = new THREE.Mesh(slat, wood);
    m.position.set(Math.sin(a) * 0.26, 0.45, Math.cos(a) * 0.26);
    m.rotation.y = a;
    g.add(m);
  }
  const hoop = track(new THREE.TorusGeometry(0.28, 0.018, 6, 24).rotateX(Math.PI / 2));
  for (const y of [0.12, 0.8]) {
    const m = new THREE.Mesh(hoop, metal);
    m.position.y = y;
    g.add(m);
  }
  const inside = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.66, 14)), metal);
  inside.position.y = 0.4;
  g.add(inside);
  return g;
}

/** Point sec le plus proche de (x, z), en s'éloignant en cercles. */
function clearNear(w: MissionWorld, x: number, z: number): { x: number; z: number } {
  for (let r = 0; r < 30; r += 1.5)
    for (let k = 0; k < 10; k++) {
      const p = { x: x + Math.cos(k * 0.628) * r, z: z + Math.sin(k * 0.628) * r };
      if (w.clear?.(p.x, p.z) ?? true) return p;
    }
  return { x, z };
}

const CREATORS: Pick<MissionDef, 'id' | 'create'>[] = [
  // ----- La maison
  {
    id: 'maison-nids',
    create: findMission(
      'maison-nids',
      'Les 5 nids cachés',
      'Nids',
      () => [
        [7.05, 8.51, 5.75], // sur la cheminée
        [7.375, 4.1, 0.51], // sous l'avant-toit, côté jardin
        [1.6, 5.22, 4.2], // dans le grenier
        [12.98, 2.87, -49.3], // sur la clôture au fond du jardin
        [-14.7, 10.26, -5.85], // sur la cheminée du voisin
      ],
      1.3,
      { marker: (b) => makeNest(b.track), hint: true },
    ),
  },
  {
    id: 'maison-grenier',
    create(w) {
      const b = base(w);
      const inside = (s: FlightState) => s.x > 0 && s.x < 10.6 && s.z > 0 && s.z < 9.6;
      let entered = false;
      return {
        update(f) {
          b.tick(f.dt);
          const s = f.state;
          if (!entered && inside(s) && s.y < 1.4) {
            entered = true;
            b.say('Dans la maison ! Maintenant, le grenier…');
          }
          if (!entered && s.y > 2.6 && !inside(s) && Math.hypot(s.x - 5, s.z - 4.5) < 14) b.say('Par l’intérieur ! Entre d’abord au rez-de-chaussée.', 2);
          const done = entered && inside(s) && s.y > 5.15;
          return b.status('maison-grenier', 'Du jardin au grenier', entered ? 'Étape 2/2 : monter au grenier' : 'Étape 1/2 : entrer dans la maison', done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'maison-nid',
    create: carryMission('maison-nid', 'Bâtir le nid', {
      kind: 'brindille',
      label: 'Brindilles',
      count: 5,
      site: () => [7.375, 4.0, 0.51], // sous l'avant-toit, côté jardin
      radius: 1.3,
      from: () => ({ x: 6.2, z: -18, r0: 0, r1: 13 }),
      marker: (track) => {
        const g = makeNest(track);
        const eggs = g.children.slice(1);
        return {
          g,
          grow(k) {
            g.scale.setScalar(0.45 + 0.55 * k);
            for (const e of eggs) e.visible = k >= 1;
          },
        };
      },
      bring: 'Une brindille ! Apporte-la sous l’avant-toit (colonne de lumière).',
    }),
  },
  {
    id: 'maison-souris',
    create: huntMission(
      'maison-souris',
      'À pas de velours',
      'Souris',
      rodent('souris', 'Souris', '#8d8478'),
      3,
      [5, 16],
      // Au pas, les coussinets sont silencieux ; en courant, elles entendent de loin.
      (f) => (Math.abs(f.state.speed) > 1.3 || !f.state.grounded ? 5 : 0.35),
      'Elle t’a entendu ! Approche en marchant.',
    ),
  },
  // ----- Le parc
  {
    id: 'parc-cerf',
    create: findMission('parc-cerf', 'Le cerf caché', 'Cerf', () => [[0, 0, 0]], 10, { moving: (w) => w.animals('cerf').map((a) => [a.x, a.y + 0.8, a.z] as V3) }),
  },
  {
    id: 'parc-lac',
    create(w) {
      const b = base(w);
      let turned = 0;
      let prev: FlightState | null = null;
      let done = false;
      return {
        update(f) {
          const s = f.state;
          if (!done) b.tick(f.dt);
          if (!done && prev) {
            const near = lakeEdge(s.x, s.z) < 30;
            const low = s.y - Math.max(0, w.groundAt(s.x, s.z)) < 3;
            const wet = inLake(s.x, s.z) && s.y < 0.12;
            if (!near || !low || wet) {
              if (Math.abs(turned) > 0.3) b.say(wet ? 'Plouf ! On recommence.' : !low ? 'Trop haut ! On recommence (moins de 3 m).' : 'Trop loin du lac ! On recommence.');
              turned = 0;
              b.resetTime();
            } else turned += angleStep(prev.x, prev.z, s.x, s.z, PARC.lake.x, PARC.lake.z);
            if (Math.abs(turned) >= Math.PI * 2) done = true;
          }
          prev = s;
          return b.status('parc-lac', 'Le tour du lac en rase-mottes', done ? `Tour bouclé en ${fmt(b.time)} s` : `Tour : ${Math.round((Math.abs(turned) / (Math.PI * 2)) * 100)} % · ${fmt(b.time)} s`, done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'parc-chien',
    create: followMission(
      'parc-chien',
      'Suivre un chien',
      'Suivi',
      (w) => ['labrador', 'border', 'beagle'].flatMap((id) => w.animals(id).map((a) => [a.x, a.y, a.z] as V3)),
      12,
      15,
    ),
  },
  {
    id: 'parc-moucherons',
    create(w, ctl) {
      const b = base(w);
      const rnd = mulberry32(12);
      const N = 12;
      const M = 18;
      const mat = b.track(new THREE.PointsMaterial({ color: '#14100c', size: 0.1, transparent: true, opacity: 0.9, depthWrite: false }));
      const swarms = scatter(N, PARC.lake, 0, PARC.lake.r, 11, (x, z) => lakeEdge(x, z) < -3 && Math.hypot(x - PARC.island.x, z - PARC.island.z) > PARC.island.r + 6, rnd).map((p, i) => {
        const pos = new Float32Array(M * 3);
        const geo = b.track(new THREE.BufferGeometry());
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const pts = b.add(new THREE.Points(geo, mat));
        pts.frustumCulled = false;
        pts.renderOrder = 5; // après l'eau, qui est transparente
        pts.userData.noWeb = true;
        return { c: [p.x, 1.2 + (i % 4) * 0.7, p.z] as V3, pos, geo, pts, eaten: false };
      });
      ctl.teleport({ ...w.spawn, above: 4, speed: 1 });
      let got = 0;
      return {
        update(f) {
          if (got < swarms.length) b.tick(f.dt);
          const p = posOf(f.state);
          swarms.forEach((s, i) => {
            if (s.eaten) return;
            if (Math.hypot(s.c[0] - p[0], s.c[1] - p[1], s.c[2] - p[2]) < 1.5) {
              s.eaten = true;
              s.pts.visible = false;
              got++;
              return;
            }
            // Danse des moucherons : chacun tourne en montant et descendant autour du centre.
            for (let k = 0; k < M; k++) {
              const a = b.time * (1.6 + (k % 5) * 0.4) + k * 2.4 + i;
              const r = 0.25 + 0.45 * ((k * 7) % 10) * 0.1;
              s.pos[k * 3] = s.c[0] + Math.cos(a) * r;
              s.pos[k * 3 + 1] = s.c[1] + Math.sin(b.time * 3 + k) * 0.45;
              s.pos[k * 3 + 2] = s.c[2] + Math.sin(a * 1.1) * r;
            }
            s.geo.attributes.position.needsUpdate = true;
          });
          const done = got >= swarms.length;
          b.aim(nearestOf(swarms.filter((s) => !s.eaten).map((s) => s.c), p), 0);
          return b.status('parc-moucherons', 'La chasse aux moucherons', done ? `Tout gobé en ${fmt(b.time)} s !` : `Nuages : ${got}/${swarms.length} · ${fmt(b.time)} s`, done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'parc-provisions',
    create: carryMission('parc-provisions', 'Les provisions de l’hiver', {
      kind: 'noix',
      label: 'Noix cachées',
      count: 4,
      site: (w) => {
        // Au pied d'un arbre isolé, ni trop près ni trop loin du départ.
        const d = (t: { x: number; z: number }) => Math.abs(Math.hypot(t.x - w.spawn.x, t.z - w.spawn.z) - 40);
        const t = [...treesOf(w)].sort((a, c) => d(a) - d(c))[0] ?? { x: 20, z: 10 };
        const k = 1.3 / Math.max(0.1, Math.hypot(w.spawn.x - t.x, w.spawn.z - t.z));
        const x = t.x + (w.spawn.x - t.x) * k;
        const z = t.z + (w.spawn.z - t.z) * k;
        return [x, w.groundAt(x, z), z];
      },
      radius: 2.2,
      from: (w) => ({ ...w.spawn, r0: 6, r1: 32 }),
      marker: (track) => {
        const g = new THREE.Group();
        const feuilles = track(new THREE.MeshLambertMaterial({ color: '#a8702e', flatShading: true }));
        const tas = new THREE.Mesh(track(new THREE.SphereGeometry(0.3, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2)), feuilles);
        g.add(tas);
        return { g, grow: (k) => tas.scale.set(0.8 + k * 0.5, 0.25 + k * 0.45, 0.8 + k * 0.5) };
      },
      bring: 'Une noix ! Cache-la au pied de l’arbre (colonne de lumière).',
    }),
  },
  {
    id: 'parc-dechets',
    create: carryMission('parc-dechets', 'Un parc tout propre', {
      kind: 'dechet',
      label: 'Canettes jetées',
      count: 6,
      site: (w) => {
        const p = clearNear(w, PARC.kiosque.x + 11, PARC.kiosque.z);
        return [p.x, w.groundAt(p.x, p.z), p.z];
      },
      radius: 1.8,
      from: () => ({ x: PARC.kiosque.x + 30, z: PARC.kiosque.z, r0: 3, r1: 24 }),
      marker: (track) => ({ g: makeBin(track) }),
      bring: 'Dans le sac ! Tu peux tout porter d’un coup, puis vider à la corbeille.',
    }),
  },
  // ----- La forêt
  {
    id: 'foret-slalom',
    create: courseMission(
      'foret-slalom',
      'Slalom entre les arbres',
      (w) =>
        ringCourse(w.spawn, 10, 24, treesOf(w), w.groundAt, 4.5).map((g) => ({ ...g, r: Math.max(2.4, w.wingspan * 1.4) })),
      { start: (w) => ({ ...w.spawn, above: 4.5, speed: 1 }) },
    ),
  },
  {
    id: 'foret-pic',
    create(w, ctl) {
      const b = base(w);
      const rnd = mulberry32(Date.now() & 0xffff);
      const trees = treesOf(w).filter((t) => {
        const d = Math.hypot(t.x - w.spawn.x, t.z - w.spawn.z);
        return d > 70 && d < 150;
      });
      const t = trees[Math.floor(rnd() * trees.length)] ?? { x: 60, z: 60, y: w.groundAt(60, 60), s: 1 };
      const bird = b.add(makeWoodpecker(b.track));
      // Accroché au tronc, côté départ, à ~3 m.
      const a = Math.atan2(w.spawn.x - t.x, w.spawn.z - t.z);
      const p: V3 = [t.x + Math.sin(a) * 0.4 * t.s, t.y + 3, t.z + Math.cos(a) * 0.4 * t.s];
      bird.position.set(...p);
      bird.rotation.y = a + Math.PI;
      let drumT = 1;
      let done = false;
      return {
        update(f) {
          b.tick(f.dt);
          const s = f.state;
          const d = Math.hypot(p[0] - s.x, p[1] - s.y, p[2] - s.z);
          if (!done) {
            drumT -= f.dt;
            if (drumT <= 0) {
              drumT = 2.5 + rnd() * 3;
              // Panoramique : d'où vient le son par rapport à la caméra.
              const cam = f.camera;
              const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
              const to = new THREE.Vector3(p[0] - cam.position.x, p[1] - cam.position.y, p[2] - cam.position.z).normalize();
              ctl.drum(Math.max(-1, Math.min(1, to.dot(right))), Math.min(1, 12 / Math.max(6, d)));
            }
            const beak = bird.getObjectByName('bec');
            if (beak) beak.position.z = -0.06 - Math.max(0, Math.sin(b.time * 40)) * 0.01 * (drumT > 2 ? 1 : 0);
            if (d < 3.5) done = true;
          }
          b.aim(p, 45); // l'oreille d'abord ; la flèche seulement si on tourne en rond
          return b.status('foret-pic', 'Où est le pic ?', done ? 'Trouvé !' : d < 25 ? 'Tout près…' : d < 60 ? 'On se rapproche' : 'Écoute bien…', done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'foret-traversee',
    create: courseMission('foret-traversee', 'Sous les branches', (w) => [{ c: [0, w.groundAt(0, 0), 0], n: [0, 0, 1], r: 12, zone: true }], {
      start: (w) => ({ x: Math.sin(w.spawn.yaw) * 250, z: Math.cos(w.spawn.yaw) * 250, yaw: w.spawn.yaw, above: 3, speed: 1 }),
      forbid: (s, w) => (s.y - w.groundAt(s.x, s.z) > 6 ? 'Au-dessus des arbres ! On recommence.' : null),
    }),
  },
  {
    id: 'foret-sangliers',
    create(w, ctl) {
      ctl.forceTime(0.02);
      const inner = findMission('foret-sangliers', 'Les sangliers de la nuit', 'Sangliers', () => [[0, 0, 0], [0, 0, 0], [0, 0, 0]], 15, {
        moving: (ww) => ww.animals('sanglier').map((a) => [a.x, a.y + 0.4, a.z] as V3),
      })(w);
      return { update: inner.update, dispose: () => (ctl.forceTime(null), inner.dispose()) };
    },
  },
  // ----- La montagne
  {
    id: 'montagne-thermiques',
    create(w, ctl) {
      const b = base(w);
      const top = findSummit(w.groundAt, 300);
      const beacon = b.add(makeBeacon(b.track, 22, 60, '#ffd34a'));
      beacon.position.set(top.x, top.y, top.z);
      const start = () => ctl.teleport({ ...w.spawn, above: 20, speed: 1 });
      start();
      let done = false;
      return {
        update(f) {
          const s = f.state;
          if (!done) b.tick(f.dt);
          if (!done && f.flapping) {
            start();
            b.resetTime();
            b.say('Un battement d’ailes ! On recommence (seulement planer).');
          }
          const d = Math.hypot(s.x - top.x, s.z - top.z);
          if (!done && d < 22 && s.y > top.y + 1) done = true;
          const above = Math.round(s.y - top.y);
          return b.status('montagne-thermiques', 'Le sommet sans un battement', done ? `Au sommet en ${fmt(b.time)} s !` : `${above >= 0 ? '+' : ''}${above} m par rapport au sommet · ${Math.round(d)} m`, done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'montagne-bouquetins',
    create(w) {
      const b = base(w);
      const seen = new Set<number>();
      return {
        update(f) {
          b.tick(f.dt);
          const herds = w.herds?.() ?? [];
          const s = f.state;
          herds.forEach((h, i) => {
            if (seen.has(i)) return;
            if (Math.hypot(s.x - h.x, s.z - h.z) < 30 && s.y - w.groundAt(h.x, h.z) < 30) {
              seen.add(i);
              b.progressed();
              b.say(`Harde ${seen.size} survolée !`, 1.8);
            }
          });
          b.aim(nearestOf(herds.filter((_, i) => !seen.has(i)).map((h) => [h.x, w.groundAt(h.x, h.z) + 2, h.z] as V3), posOf(s)), 25);
          return b.status('montagne-bouquetins', 'Les trois hardes', `Hardes : ${seen.size}/${herds.length || 3}`, herds.length > 0 && seen.size >= herds.length);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'montagne-plongeon',
    create(w, ctl) {
      const b = base(w);
      const top = findSummit(w.groundAt, 300);
      const valley = Math.min(...[0, 40, 80].map((r) => w.groundAt(r, 0))) + 25;
      const start = () => ctl.teleport({ x: top.x, z: top.z, yaw: Math.atan2(top.x, top.z), above: 4, pitch: -0.5, speed: 1.4 });
      start();
      let done = false;
      return {
        update(f) {
          const s = f.state;
          if (!done) b.tick(f.dt);
          const g = w.groundAt(s.x, s.z);
          if (!done && g < valley && s.y - g < 8) done = true;
          if (!done && b.time > 20) {
            start();
            b.resetTime();
            b.say('Plus de 20 s ! On repart du sommet.');
          }
          return b.status('montagne-plongeon', 'Le grand plongeon', done ? `En bas en ${fmt(b.time)} s !` : `${fmt(Math.max(0, 20 - b.time))} s · ${Math.round(s.y - g)} m du sol`, done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'montagne-os',
    create(w) {
      const b = base(w);
      const N = 3;
      const bones = spotsAround(w, N, w.spawn, 12, 45, 12).map((p) => w.prises!.add('os', p.x, p.z, makeItem('os', b.track)));
      const seen = new Set<Item>();
      let got = 0;
      return {
        update(f) {
          b.tick(f.dt);
          const s = f.state;
          for (const i of w.prises!.items) {
            if (i.kind !== 'os' || i.impact === undefined || seen.has(i)) continue;
            if (i.broken) {
              seen.add(i);
              got++;
              b.progressed();
              b.say(got < N ? `Crac ! Encore ${N - got}.` : 'Crac ! Festin de moelle.', 2);
            } else {
              i.impact = undefined;
              b.say('Pas assez haut, l’os est intact. Lâche-le à plus de 30 m.', 3);
            }
          }
          const holding = w.prises!.held.some((h) => h.kind === 'os');
          const left = w.prises!.items.filter((i) => i.kind === 'os' && i.state === 'pose' && !i.broken);
          b.aim(holding ? null : nearestOf(left.map((i) => [i.x, i.y, i.z] as V3), posOf(s)), 6);
          const h = Math.round(s.y - w.groundAt(s.x, s.z));
          const done = got >= N;
          return b.status('montagne-os', 'Le casseur d’os', `Os cassés : ${Math.min(got, N)}/${N}${holding ? ` · ${h} m${h >= 30 ? ' : lâche-le !' : ' de haut'}` : ''}`, done);
        },
        dispose() {
          for (const i of bones) w.prises?.remove(i);
          b.dispose();
        },
      };
    },
  },
  // ----- Le bord de mer
  {
    id: 'mer-peche',
    create(w, ctl) {
      const b = base(w);
      ctl.boostFish(true);
      let done = false;
      return {
        update(f) {
          b.tick(f.dt);
          const fish = w.fish();
          // Gros poisson : on l'attrape à moins de 2 m (ou une envergure).
          if (!done && fish && Math.hypot(fish.x - f.state.x, fish.y - f.state.y, fish.z - f.state.z) < Math.max(2, w.wingspan)) {
            done = true;
            b.say('Attrapé ! 🐟');
          }
          const shadow = w.fishShadow?.();
          b.aim(!done && shadow && !fish ? [shadow.x, 0, shadow.z] : null, 0); // flèche vers l'ombre
          const msg = done ? 'Poisson attrapé !' : fish ? 'Il saute… attrape-le !' : shadow ? 'Une ombre sous l’eau : il va sauter 3 fois tout droit !' : 'Guette les ombres sous l’eau';
          return b.status('mer-peche', 'La pêche', msg, done);
        },
        dispose: () => (ctl.boostFish(false), b.dispose()),
      };
    },
  },
  {
    id: 'mer-perles',
    create(w) {
      const b = base(w);
      const N = 3;
      const spots = w.sea ? pickOysterSpots(w.sea.spots, w.spawn, N) : [];
      const oysters = spots.map((p, i) => {
        const m = makeOyster(b.track);
        m.g.position.set(p.x, p.y - 0.02, p.z);
        m.g.rotation.y = i * 2.1;
        b.add(m.g);
        return { ...m, p, phase: i * 2.3, taken: false };
      });
      // Deux crabes gardiens par huître, de part et d'autre.
      const removeGuards = w.sea?.addCrabs(spots.flatMap((p) => [{ x: p.x + 0.7, z: p.z + 0.5 }, { x: p.x - 0.6, z: p.z - 0.6 }]), 3);
      let t = 0;
      let got = 0;
      let closedHint = 0;
      return {
        update(f) {
          b.tick(f.dt);
          t += f.dt;
          const s = f.state;
          let nearest = Infinity;
          for (const o of oysters) {
            const k = o.taken ? 1 : oysterOpen(t + o.phase);
            o.hinge.rotation.x = k * 0.85;
            if (o.taken) continue;
            o.halo.material.opacity = 0.25 + 0.55 * k;
            const pw = o.pearl.getWorldPosition(new THREE.Vector3());
            const d = Math.hypot(s.x - pw.x, s.y - pw.y, s.z - pw.z);
            nearest = Math.min(nearest, Math.hypot(s.x - o.p.x, s.z - o.p.z));
            if (d < Math.max(0.6, w.wingspan * 2)) {
              if (k > 0.6) {
                o.taken = true;
                o.pearl.visible = o.halo.visible = false;
                got++;
                b.progressed();
                b.say(got < N ? `Une perle ! Encore ${N - got}.` : 'Les 3 perles ! 🦪');
              } else if (closedHint <= 0) {
                b.say('L’huître est fermée… attends qu’elle s’ouvre.');
                closedHint = 3;
              }
            }
          }
          closedHint -= f.dt;
          b.aim(nearestOf(oysters.filter((o) => !o.taken).map((o) => [o.p.x, o.p.y + 0.2, o.p.z] as V3), posOf(s)), 25);
          const done = got >= N;
          const where = Number.isFinite(nearest) ? ` · la plus proche à ${Math.round(nearest)} m` : '';
          return b.status('mer-perles', 'Les perles des crabes', done ? `3 perles en ${fmt(b.time)} s !` : `Perles : ${got}/${N}${where}`, done);
        },
        dispose: () => (removeGuards?.(), b.dispose()),
      };
    },
  },
  // ----- Le grand canyon
  {
    id: 'canyon-sortie',
    create(w, ctl) {
      const b = base(w);
      const exit = canyonExit();
      const arch = b.add(makeArch(b.track, 14, 16));
      const g = w.groundAt(exit.x, exit.z);
      arch.position.set(exit.x, g - 0.5, exit.z);
      const start = () => ctl.teleport({ ...w.spawn, above: w.walker ? 0 : 5, speed: 1 });
      start();
      let done = false;
      return {
        update(f) {
          const s = f.state;
          if (!done) b.tick(f.dt);
          if (!done && s.y > CANYON.plateau - 4) {
            start();
            b.resetTime();
            b.say('Pas au-dessus des murs ! Retour à l’oasis.');
          }
          if (!done && Math.hypot(s.x - exit.x, s.z - exit.z) < 9) done = true;
          b.aim([exit.x, g, exit.z], 75);
          return b.status('canyon-sortie', 'La sortie du labyrinthe', done ? `Sorti en ${fmt(b.time)} s !` : `${fmt(b.time)} s`, done);
        },
        dispose: b.dispose,
      };
    },
  },
  {
    id: 'canyon-lezards',
    create(w, ctl) {
      ctl.forceTime(0.45);
      const inner = findMission('canyon-lezards', 'Les lézards au soleil', 'Lézards', () => [[0, 0, 0], [0, 0, 0], [0, 0, 0]], 4, {
        moving: (ww) => ww.animals('lezard').map((a) => [a.x, a.y, a.z] as V3),
      })(w);
      return { update: inner.update, dispose: () => (ctl.forceTime(null), inner.dispose()) };
    },
  },
  {
    id: 'canyon-course',
    create: courseMission(
      'canyon-course',
      'Le tour de l’oasis',
      (w) => {
        const d = CANYON.cell * 2;
        const pts: [number, number][] = [
          [0, -d],
          [d, 0],
          [0, d],
          [-d, 0],
          [0, 0],
        ];
        return pts.map(([x, z], i) => ({ c: [x, w.groundAt(x, z), z] as V3, n: [0, 0, 1] as V3, r: i === 4 ? CANYON.pond + 8 : 9, zone: true }));
      },
      {
        start: (w) => ({ ...w.spawn, above: w.walker ? 0 : 5, speed: 1 }),
        forbid: (s) => (s.y > CANYON.plateau - 4 ? 'Pas au-dessus des murs ! On recommence.' : null),
      },
    ),
  },
  {
    id: 'canyon-nectar',
    create(w, ctl) {
      const b = base(w);
      const N = 6;
      const SIP = 1.2;
      const flowers = scatter(N, { x: 0, z: 0 }, CANYON.pond + 3, CANYON.pond + 11, 9, (x, z) => (w.clear?.(x, z) ?? true) && w.groundAt(x, z) < 6, mulberry32(5)).map((p) => {
        const y = w.groundAt(p.x, p.z);
        const m = makeFlower(b.track);
        m.g.position.set(p.x, y, p.z);
        b.add(m.g);
        return { ...m, c: [p.x, y + 1.4, p.z] as V3, drunk: 0 };
      });
      ctl.teleport({ ...w.spawn, above: 3, speed: 1 });
      let got = 0;
      return {
        update(f) {
          if (got < flowers.length) b.tick(f.dt);
          const p = posOf(f.state);
          let sip = 0;
          for (const fl of flowers) {
            if (fl.drunk >= SIP || Math.hypot(fl.c[0] - p[0], fl.c[1] - p[1], fl.c[2] - p[2]) > 0.8) continue;
            if (f.state.mode !== 'hover') {
              b.say('Reste sur place devant la fleur !', 1);
              continue;
            }
            fl.drunk += f.dt;
            sip = fl.drunk / SIP;
            if (fl.drunk >= SIP) {
              got++;
              fl.petals.color.set('#e8b9a8');
              b.progressed();
              b.say(got < flowers.length ? `Délicieux ! Encore ${flowers.length - got}.` : 'Plus une goutte !', 1.6);
            }
          }
          const done = got >= flowers.length;
          b.aim(nearestOf(flowers.filter((x) => x.drunk < SIP).map((x) => x.c), p), 8);
          const now = sip > 0 && sip < 1 ? ` · ${Math.round(sip * 100)} %` : '';
          return b.status('canyon-nectar', 'Le nectar de l’oasis', done ? `Tout bu en ${fmt(b.time)} s !` : `Fleurs : ${got}/${flowers.length}${now} · ${fmt(b.time)} s`, done);
        },
        dispose: b.dispose,
      };
    },
  },
  // ----- La nuit étoilée
  {
    id: 'nuit-campagnols',
    create: huntMission(
      'nuit-campagnols',
      'La chasse silencieuse',
      'Campagnols',
      rodent('campagnol', 'Campagnol', '#7a5a3c'),
      3,
      [15, 50],
      // Vol plané de la chouette : aucun bruit ; un battement s'entend.
      (f) => (f.flapping ? 9 : 0),
      'Il a entendu tes ailes ! Finis l’approche en planant.',
    ),
  },
  {
    id: 'nuit-herissons',
    create: findMission('nuit-herissons', 'Les hérissons', 'Hérissons', () => [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], 6, {
      moving: (w) => w.animals('herisson').map((a) => [a.x, a.y, a.z] as V3),
    }),
  },
  {
    id: 'nuit-chauvesouris',
    create: followMission(
      'nuit-chauvesouris',
      'Suivre une chauve-souris',
      'Suivi',
      (w) => w.wild().filter((b) => b.id === 'chauvesouris').map((b) => [b.x, b.y, b.z] as V3),
      10,
      15,
    ),
  },
];

/** Les missions complètes : leur fiche (lib/missionList.ts) et leur code. */
export const MISSIONS: MissionDef[] = MISSION_INFO.map((info) => {
  const c = CREATORS.find((x) => x.id === info.id);
  if (!c) throw new Error(`Mission sans code : ${info.id}`);
  return { ...info, create: c.create };
});

export const missionsFor = (decorId: string) => MISSIONS.filter((m) => m.decor === decorId);
