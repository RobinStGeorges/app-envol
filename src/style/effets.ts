// Réactions visibles de la charte : plumes qui s'envolent au décollage et à l'atterrissage, traînées au bout
// des ailes en piqué, pollen dans la lumière, feuilles qui tombent des arbres proches, étincelles quand une
// mission avance ou réussit. Tout tient en cinq objets à dessiner (instances, points, rubans).
import * as THREE from 'three';
import type { Plant } from '../game/vegetationMaison';
import type { PlayerView } from '../game/world';
import { toonMat } from './toon';

function canvasTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 64): THREE.CanvasTexture | null {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Feuille seule : ellipse pointue claire, nervure centrale (teintée par instance). */
const leafTex = () =>
  canvasTexture((g, s) => {
    g.translate(s / 2, s / 2);
    g.rotate(-0.6);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(0, -s * 0.42);
    g.quadraticCurveTo(s * 0.26, -s * 0.05, 0, s * 0.42);
    g.quadraticCurveTo(-s * 0.26, -s * 0.05, 0, -s * 0.42);
    g.fill();
    g.strokeStyle = 'rgba(150,170,130,0.9)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -s * 0.36);
    g.lineTo(0, s * 0.42);
    g.stroke();
  });

/** Plume : vexille effilé autour d'un rachis clair. */
const featherTex = () =>
  canvasTexture((g, s) => {
    g.translate(s / 2, s / 2);
    const gr = g.createLinearGradient(0, -s * 0.45, 0, s * 0.45);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(1, '#dfe3ea');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -s * 0.46);
    g.bezierCurveTo(s * 0.2, -s * 0.3, s * 0.16, s * 0.2, 0, s * 0.36);
    g.bezierCurveTo(-s * 0.16, s * 0.2, -s * 0.2, -s * 0.3, 0, -s * 0.46);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,1)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -s * 0.4);
    g.lineTo(0, s * 0.47);
    g.stroke();
  });

const discTex = () =>
  canvasTexture((g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.4, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  }, 32);

interface Flottant {
  on: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  size: number;
  life: number;
  max: number;
  /** Sol sous la feuille (elle s'y pose puis s'efface). */
  floor: number;
}

export interface EffetsOptions {
  plants: Plant[];
  groundAt(x: number, z: number): number;
  mobile: boolean;
}

export interface Effets {
  group: THREE.Group;
  setPlayer(p: { wingspan: number; cruise: number; colors: string[] }): void;
  update(dt: number, camera: THREE.Camera, player: PlayerView | undefined, ciel: { nuit: number; pluie: number }): void;
  burst(kind: 'reussite' | 'etape', at: { x: number; y: number; z: number }): void;
  dispose(): void;
}

export function buildEffets(o: EffetsOptions): Effets {
  const group = new THREE.Group();
  group.name = 'charte-effets';
  const disposables: { dispose(): void }[] = [];
  const quad = new THREE.PlaneGeometry(1, 1);
  disposables.push(quad);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);

  // ---------- Plumes et feuilles : quads instanciés (une seule image par sorte) ----------
  const makePool = (tex: THREE.Texture | null, n: number, name: string) => {
    const mat = toonMat({ map: tex ?? undefined, alphaTest: 0.5, side: THREE.DoubleSide }, { rim: 0.25 });
    const mesh = new THREE.InstancedMesh(quad, mat, n);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) {
      mesh.setMatrixAt(i, zero);
      mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    }
    if (tex) disposables.push(tex);
    disposables.push(mat, mesh);
    group.add(mesh);
    const items: Flottant[] = Array.from({ length: n }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), size: 0, life: 0, max: 1, floor: -99 }));
    return { mesh, items };
  };
  const plumes = makePool(featherTex(), 24, 'charte-plumes');
  const feuilles = makePool(leafTex(), o.mobile ? 12 : 22, 'charte-feuilles');
  const leafColors = ['#6FA35A', '#8DB563', '#A8C66C', '#C9B45A', '#5E9A5B'].map((h) => new THREE.Color(h));
  let featherColors = [new THREE.Color('#ffffff')];
  let wingspan = 0.2, cruise = 4;

  const spawn = (pool: ReturnType<typeof makePool>, init: (f: Flottant) => void, color: THREE.Color) => {
    const i = pool.items.findIndex((f) => !f.on);
    if (i < 0) return;
    const f = pool.items[i];
    f.on = true;
    f.life = 0;
    init(f);
    pool.mesh.setColorAt(i, color);
    pool.mesh.instanceColor!.needsUpdate = true;
  };
  const stepPool = (pool: ReturnType<typeof makePool>, dt: number, t: number, leaf: boolean, cam: THREE.Vector3) => {
    let any = false;
    pool.items.forEach((f, i) => {
      if (!f.on) return;
      f.life += dt;
      if (f.life >= f.max) {
        f.on = false;
        pool.mesh.setMatrixAt(i, zero);
        any = true;
        return;
      }
      // Chute freinée, balancement d'un côté à l'autre (feuille morte, plume).
      const sway = Math.sin(t * 2.3 + i * 1.7);
      f.v.y = Math.max(f.v.y - dt * 1.6, leaf ? -0.45 : -0.22);
      f.v.x *= 1 - dt * 1.2;
      f.v.z *= 1 - dt * 1.2;
      f.p.addScaledVector(f.v, dt);
      f.p.x += sway * dt * (leaf ? 0.35 : 0.12);
      if (f.p.y < f.floor) {
        f.p.y = f.floor;
        f.v.set(0, 0, 0);
        f.spin.multiplyScalar(0.9);
      }
      f.rot.x += f.spin.x * dt;
      f.rot.y += f.spin.y * dt;
      f.rot.z += f.spin.z * dt;
      // Plus petite tout contre la caméra (pas de grand aplat à l'écran).
      const near = THREE.MathUtils.smoothstep(f.p.distanceTo(cam), 0.12, 0.45);
      const fade = Math.min(1, (f.max - f.life) / 0.6, f.life / 0.15) * near;
      q.setFromEuler(f.rot);
      pool.mesh.setMatrixAt(i, m4.compose(f.p, q, sc.set(f.size * fade, f.size * fade * (leaf ? 1 : 1.6), f.size * fade)));
      any = true;
    });
    if (any) pool.mesh.instanceMatrix.needsUpdate = true;
  };

  // ---------- Traînées au bout des ailes ----------
  const N = 16;
  /** Longueur maximale d'une traînée (en envergures). */
  const MAXLEN = 6;
  const trailPos = new Float32Array(2 * N * 2 * 3);
  const trailCol = new Float32Array(2 * N * 2 * 4);
  const trailIdx: number[] = [];
  for (let w = 0; w < 2; w++)
    for (let i = 0; i < N - 1; i++) {
      const a = (w * N + i) * 2;
      trailIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 4).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setIndex(trailIdx);
  const trailMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const trails = new THREE.Mesh(trailGeo, trailMat);
  trails.frustumCulled = false;
  trails.visible = false;
  trails.name = 'charte-trainees';
  group.add(trails);
  disposables.push(trailGeo, trailMat);
  const hist = [Array.from({ length: N }, () => new THREE.Vector3()), Array.from({ length: N }, () => new THREE.Vector3())];
  let trailOn = 0; // 0..1 (fondu)
  let filled = 0;
  const eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const right = new THREE.Vector3(), fwd = new THREE.Vector3(), tip = new THREE.Vector3(), side = new THREE.Vector3(), toCam = new THREE.Vector3(), seg = new THREE.Vector3();

  // ---------- Pollen dans la lumière ----------
  const nPollen = o.mobile ? 45 : 90;
  const pollenPos = new Float32Array(nPollen * 3);
  const pollenSeed = Array.from({ length: nPollen }, (_, i) => [Math.sin(i * 12.9898) * 0.5 + 0.5, Math.sin(i * 78.233) * 0.5 + 0.5, Math.sin(i * 37.719) * 0.5 + 0.5]);
  const pollenGeo = new THREE.BufferGeometry();
  pollenGeo.setAttribute('position', new THREE.BufferAttribute(pollenPos, 3).setUsage(THREE.DynamicDrawUsage));
  const disc = discTex();
  const pollenMat = new THREE.PointsMaterial({ map: disc ?? undefined, color: '#FFF1CC', size: 0.035, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
  const pollen = new THREE.Points(pollenGeo, pollenMat);
  pollen.frustumCulled = false;
  pollen.name = 'charte-pollen';
  group.add(pollen);
  disposables.push(pollenGeo, pollenMat);
  if (disc) disposables.push(disc);

  // ---------- Étincelles (mission) ----------
  const nSpark = 90;
  const sparkPos = new Float32Array(nSpark * 3);
  const sparkCol = new Float32Array(nSpark * 4);
  const sparks = Array.from({ length: nSpark }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, c: new THREE.Color() }));
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 4).setUsage(THREE.DynamicDrawUsage));
  const sparkMat = new THREE.PointsMaterial({ map: disc ?? undefined, vertexColors: true, size: 0.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const sparkPts = new THREE.Points(sparkGeo, sparkMat);
  sparkPts.frustumCulled = false;
  sparkPts.visible = false;
  sparkPts.name = 'charte-etincelles';
  group.add(sparkPts);
  disposables.push(sparkGeo, sparkMat);
  const sparkColors = ['#FFB648', '#FFC86E', '#FFE2B0', '#FFF7EA', '#C9E59A'].map((h) => new THREE.Color(h));

  let prevMode = '';
  let t = 0;
  let leafIn = 0.5;
  const trees = o.plants.filter((p) => p.kind === 'houppier');

  return {
    group,
    setPlayer(p) {
      wingspan = p.wingspan;
      cruise = p.cruise;
      featherColors = (p.colors.length ? p.colors : ['#ffffff']).map((h) => new THREE.Color(h).lerp(new THREE.Color('#ffffff'), 0.25));
    },
    burst(kind, at) {
      const n = kind === 'reussite' ? 70 : 12;
      let k = 0;
      for (const s of sparks) {
        if (s.on) continue;
        s.on = true;
        s.life = 0;
        s.max = (kind === 'reussite' ? 1.6 : 0.9) + Math.random() * 0.5;
        s.p.set(at.x, at.y, at.z);
        const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u);
        const sp = (kind === 'reussite' ? 1.6 : 0.8) * (0.4 + Math.random() * 0.8);
        s.v.set(Math.cos(a) * r * sp, Math.abs(u) * sp + 0.6, Math.sin(a) * r * sp);
        s.c.copy(sparkColors[Math.floor(Math.random() * sparkColors.length)]);
        if (++k >= n) break;
      }
      sparkPts.visible = true;
    },
    update(dt, camera, player, ciel) {
      t += dt;
      if (player) {
        // Décollage (posé ou au sol → en vol) : quelques plumes s'échappent ; atterrissage : une ou deux.
        const was = prevMode;
        prevMode = player.mode;
        const takeoff = (was === 'perched' || was === 'walk') && (player.mode === 'fly' || player.mode === 'hover');
        const land = was !== '' && was !== 'perched' && player.mode === 'perched';
        const n = takeoff ? 6 : land ? 2 : 0;
        for (let k = 0; k < n; k++)
          spawn(
            plumes,
            (f) => {
              f.p.set(player.x + (Math.random() - 0.5) * wingspan * 0.6, player.y + (Math.random() - 0.3) * wingspan * 0.3, player.z + (Math.random() - 0.5) * wingspan * 0.6);
              f.v.set((Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.4, (Math.random() - 0.5) * 0.5);
              f.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
              f.spin.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
              f.size = Math.max(0.025, wingspan * 0.2);
              f.max = 2 + Math.random() * 0.8;
              f.floor = o.groundAt(f.p.x, f.p.z) + 0.01;
            },
            featherColors[Math.floor(Math.random() * featherColors.length)],
          );
        // Piqué rapide : traînées d'air au bout des ailes.
        const diving = player.mode === 'fly' && (player.speed > cruise * 1.45 || (player.pitch < -0.35 && player.speed > cruise * 1.1));
        trailOn = Math.max(0, Math.min(1, trailOn + (diving ? dt * 3 : -dt * 4)));
        eul.set(player.pitch, player.yaw, 0, 'YXZ');
        right.set(1, 0, 0).applyEuler(eul);
        fwd.set(0, 0, -1).applyEuler(eul);
        if (trailOn > 0) {
          if (!trails.visible) {
            for (let w = 0; w < 2; w++) for (const h of hist[w]) h.set(player.x, player.y, player.z);
            filled = 0;
          }
          trails.visible = true;
          // Un point de plus seulement quand l'oiseau a avancé (traînée en mètres, pas en images).
          tip.set(player.x, player.y, player.z).addScaledVector(right, wingspan * 0.47).addScaledVector(fwd, -wingspan * 0.08);
          if (tip.distanceTo(hist[1][0]) > wingspan * 0.35 || filled === 0) {
            for (let w = 0; w < 2; w++) {
              const h = hist[w];
              for (let i = N - 1; i > 0; i--) h[i].copy(h[i - 1]);
            }
            filled = Math.min(N, filled + 1);
          }
          for (let w = 0; w < 2; w++)
            hist[w][0].set(player.x, player.y, player.z).addScaledVector(right, (w ? 1 : -1) * wingspan * 0.47).addScaledVector(fwd, -wingspan * 0.08);
          const width = Math.max(0.003, wingspan * 0.018);
          for (let w = 0; w < 2; w++) {
            const h = hist[w];
            let len = 0;
            for (let i = 0; i < N; i++) {
              const a = h[i], b = h[Math.min(N - 1, i + 1)];
              if (i > 0) len += a.distanceTo(h[i - 1]);
              const keep = len < MAXLEN * wingspan ? 1 - len / (MAXLEN * wingspan) : 0;
              seg.subVectors(a, b);
              if (seg.lengthSq() < 1e-10) seg.copy(fwd);
              toCam.subVectors(camera.position, a);
              side.crossVectors(seg, toCam).normalize().multiplyScalar(width * (1 - i / N));
              const v = (w * N + i) * 2;
              trailPos.set([a.x + side.x, a.y + side.y, a.z + side.z, a.x - side.x, a.y - side.y, a.z - side.z], v * 3);
              const al = (i < filled ? keep * 0.32 : 0) * trailOn * (1 - ciel.nuit * 0.5);
              trailCol.set([1, 1, 1, al, 1, 1, 1, al], v * 4);
            }
          }
          trailGeo.attributes.position.needsUpdate = true;
          trailGeo.attributes.color.needsUpdate = true;
        } else trails.visible = false;
      }
      stepPool(plumes, dt, t, false, camera.position);

      // Feuilles : de temps en temps, une feuille se détache d'un arbre proche de la caméra.
      leafIn -= dt;
      if (leafIn <= 0 && trees.length) {
        leafIn = (o.mobile ? 1.1 : 0.6) * (0.5 + Math.random());
        const cx = camera.position.x, cz = camera.position.z;
        const near = trees.filter((p) => Math.hypot(p.c[0] - cx, p.c[2] - cz) < 16);
        if (near.length) {
          const p = near[Math.floor(Math.random() * near.length)];
          spawn(
            feuilles,
            (f) => {
              const a = Math.random() * Math.PI * 2;
              f.p.set(p.c[0] + Math.cos(a) * p.r[0] * 0.8, p.c[1] - p.r[1] * 0.2, p.c[2] + Math.sin(a) * p.r[2] * 0.8);
              f.v.set((Math.random() - 0.5) * 0.3, -0.05, (Math.random() - 0.5) * 0.3);
              f.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
              f.spin.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3);
              f.size = 0.055 + Math.random() * 0.03;
              f.max = 9 + Math.random() * 3;
              f.floor = o.groundAt(f.p.x, f.p.z) + 0.01;
            },
            leafColors[Math.floor(Math.random() * leafColors.length)],
          );
        }
      }
      stepPool(feuilles, dt, t, true, camera.position);

      // Pollen : petits points dorés qui dérivent autour de la caméra, le jour par beau temps.
      const day = (1 - ciel.nuit) * (1 - ciel.pluie);
      pollen.visible = day > 0.05;
      if (pollen.visible) {
        pollenMat.opacity = 0.55 * day;
        const c = camera.position;
        for (let i = 0; i < nPollen; i++) {
          const s = pollenSeed[i];
          const x = ((s[0] * 14 + t * 0.12 * (0.5 + s[1]) + Math.sin(t * 0.5 + i) * 0.15 - c.x) % 14 + 14) % 14 - 7;
          const y = ((s[1] * 6 + t * 0.05 * (s[2] - 0.3) - c.y) % 6 + 6) % 6 - 2.5;
          const z = ((s[2] * 14 + Math.cos(t * 0.4 + i * 0.7) * 0.2 - c.z) % 14 + 14) % 14 - 7;
          pollenPos.set([c.x + x, c.y + y, c.z + z], i * 3);
        }
        pollenGeo.attributes.position.needsUpdate = true;
      }

      // Étincelles.
      if (sparkPts.visible) {
        let any = false;
        sparks.forEach((s, i) => {
          if (s.on) {
            s.life += dt;
            if (s.life >= s.max) s.on = false;
            else {
              s.v.y -= dt * 1.2;
              s.v.multiplyScalar(1 - dt * 0.8);
              s.p.addScaledVector(s.v, dt);
              any = true;
            }
          }
          const a = s.on ? Math.min(1, (s.max - s.life) / 0.5) * (0.6 + 0.4 * Math.sin(t * 20 + i)) : 0;
          sparkPos.set([s.p.x, s.p.y, s.p.z], i * 3);
          sparkCol.set([s.c.r, s.c.g, s.c.b, a], i * 4);
        });
        sparkGeo.attributes.position.needsUpdate = true;
        sparkGeo.attributes.color.needsUpdate = true;
        sparkPts.visible = any;
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
