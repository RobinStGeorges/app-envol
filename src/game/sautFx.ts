// Effets des sauts des humains : traînée lumineuse (ruban qui suit le personnage pendant le saut chargé et le
// double saut), étincelles, cercle de charge au sol qui se remplit en 3 s avec des grains d'énergie qui montent,
// onde de choc et poussière au départ et à la réception du grand saut. Tout est en mélange additif (lumière),
// sans ombre, et ne coûte presque rien quand rien ne se passe (objets cachés).
import * as THREE from 'three';

const AMBRE = new THREE.Color('#ffb648');
const CREME = new THREE.Color('#fff1d0');
const OR = new THREE.Color('#ffd27a');

/** Texture ronde et douce pour les étincelles et la poussière. */
function softDot(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Particle {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  c: THREE.Color;
  /** Accélération verticale (m/s²) : négatif = retombe, positif = s'envole. */
  g: number;
  /** Attraction vers un axe vertical (grains de charge qui tournoient vers le personnage). */
  swirl?: THREE.Vector3;
}

/** Nuage de points à durée de vie (étincelles ou poussière). */
class Pool {
  readonly points: THREE.Points;
  private parts: Particle[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  constructor(
    private max: number,
    size: number,
    map: THREE.Texture | null,
    additive: boolean,
  ) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new THREE.PointsMaterial({
      size,
      map,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      opacity: additive ? 1 : 0.55,
      sizeAttenuation: true,
    });
    mat.userData.noToon = true;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.userData.noWeb = true;
    this.points.renderOrder = 3;
  }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number, c: THREE.Color, g = 0, swirl?: THREE.Vector3) {
    if (this.parts.length >= this.max) this.parts.shift();
    this.parts.push({ p: p.clone(), v: v.clone(), life, max: life, c, g, swirl: swirl?.clone() });
  }
  update(dt: number, additive: boolean) {
    const ps = this.parts;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const q = ps[i];
      q.life -= dt;
      if (q.life <= 0) continue;
      q.v.y += q.g * dt;
      if (q.swirl) {
        // Tourbillon : composante tangentielle + attraction légère vers l'axe.
        const dx = q.p.x - q.swirl.x, dz = q.p.z - q.swirl.z;
        q.v.x += (-dz * 6 - dx * 2.2) * dt;
        q.v.z += (dx * 6 - dz * 2.2) * dt;
      }
      q.v.multiplyScalar(1 - Math.min(1, dt * 1.6));
      q.p.addScaledVector(q.v, dt);
      ps[n++] = q;
    }
    ps.length = n;
    for (let i = 0; i < n; i++) {
      const q = ps[i];
      const a = Math.min(1, q.life / (q.max * 0.4)) * Math.min(1, (q.max - q.life) / 0.06 + 0.2);
      this.pos[i * 3] = q.p.x;
      this.pos[i * 3 + 1] = q.p.y;
      this.pos[i * 3 + 2] = q.p.z;
      const k = additive ? a : 1;
      this.col[i * 3] = q.c.r * k;
      this.col[i * 3 + 1] = q.c.g * k;
      this.col[i * 3 + 2] = q.c.b * k;
    }
    const geo = this.points.geometry;
    geo.setDrawRange(0, n);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    this.points.visible = n > 0;
  }
  get count() {
    return this.parts.length;
  }
}

/** Ruban lumineux qui suit un point, toujours tourné vers la caméra, qui s'amincit et s'efface vers la queue. */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private pts: { p: THREE.Vector3; age: number }[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  life = 0.6;
  width = 0.32;
  constructor(private max = 72) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 2 * 3);
    this.col = new Float32Array(max * 2 * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    mat.userData.noToon = true;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.userData.noWeb = true;
    this.mesh.renderOrder = 3;
  }
  push(p: THREE.Vector3) {
    const last = this.pts[this.pts.length - 1];
    if (last && last.p.distanceToSquared(p) < 0.0004) {
      last.p.copy(p);
      last.age = 0;
      return;
    }
    if (this.pts.length >= this.max) this.pts.shift();
    this.pts.push({ p: p.clone(), age: 0 });
  }
  update(dt: number, cam: THREE.Camera) {
    for (const q of this.pts) q.age += dt;
    while (this.pts.length && this.pts[0].age > this.life) this.pts.shift();
    const n = this.pts.length;
    const camPos = cam.getWorldPosition(_c);
    for (let i = 0; i < n; i++) {
      const p = this.pts[i].p;
      const a = this.pts[Math.max(0, i - 1)].p, b = this.pts[Math.min(n - 1, i + 1)].p;
      _d.subVectors(b, a);
      if (_d.lengthSq() < 1e-8) _d.set(0, 1, 0);
      _v.subVectors(camPos, p);
      _s.crossVectors(_d, _v).normalize();
      const fade = 1 - this.pts[i].age / this.life;
      const u = n > 1 ? i / (n - 1) : 1; // 0 = queue, 1 = tête
      const w = this.width * Math.pow(Math.max(0, fade), 0.6) * (0.25 + 0.75 * u);
      const k = i * 6;
      this.pos[k] = p.x + _s.x * w;
      this.pos[k + 1] = p.y + _s.y * w;
      this.pos[k + 2] = p.z + _s.z * w;
      this.pos[k + 3] = p.x - _s.x * w;
      this.pos[k + 4] = p.y - _s.y * w;
      this.pos[k + 5] = p.z - _s.z * w;
      // Doré, plus clair à la tête ; s'efface vers la queue.
      _col.copy(AMBRE).lerp(OR, u).lerp(CREME, u ** 6 * 0.6);
      const al = Math.max(0, fade) ** 1.3 * (0.1 + 0.9 * u) * 0.72;
      for (const j of [0, 1]) {
        const o = (i * 2 + j) * 4;
        this.col[o] = _col.r * al;
        this.col[o + 1] = _col.g * al;
        this.col[o + 2] = _col.b * al;
        this.col[o + 3] = al;
      }
    }
    const geo = this.mesh.geometry;
    geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    this.mesh.visible = n > 1;
  }
  clear() {
    this.pts.length = 0;
  }
  get length() {
    return this.pts.length;
  }
}
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _col = new THREE.Color();

/** Anneau à plat au sol (onde de choc ou cercle de charge). */
function flatRing(inner: number, outer: number, color: THREE.Color, seg = 64) {
  const geo = new THREE.RingGeometry(inner, outer, seg, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0 });
  mat.userData.noToon = true;
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.visible = false;
  m.userData.noWeb = true;
  m.renderOrder = 2;
  return m;
}

export interface JumpFx {
  /** Charge en cours (0..1) au point des pieds. */
  charge(level: number, feet: THREE.Vector3, ground: number): void;
  /** Départ d'un saut : double (souffle) ou chargé (onde de choc, poussière). */
  launch(kind: 'double' | 'super', feet: THREE.Vector3, ground: number): void;
  /** Réception du grand saut (force 0..1). */
  land(feet: THREE.Vector3, ground: number, strength: number): void;
  /** Point suivi par la traînée (poitrine) ; `on` : en saut chargé ou double saut. */
  trail(p: THREE.Vector3, on: false | 'double' | 'super'): void;
  update(dt: number, cam: THREE.Camera): void;
  dispose(): void;
}

export function createJumpFx(scene: THREE.Scene, o: { mobile?: boolean } = {}): JumpFx {
  const dot = softDot();
  const sparks = new Pool(o.mobile ? 120 : 260, o.mobile ? 0.09 : 0.075, dot, true);
  const dust = new Pool(o.mobile ? 40 : 90, 0.7, dot, false);
  const ribbon = new Ribbon(o.mobile ? 48 : 72);
  const chargeRing = flatRing(0.44, 0.5, AMBRE, 96);
  const chargeBack = flatRing(0.44, 0.5, AMBRE, 64);
  const shock = flatRing(0.86, 1.0, CREME, 64);
  const shock2 = flatRing(0.9, 1.0, OR, 64);
  const group = new THREE.Group();
  group.name = 'effets des sauts';
  group.add(sparks.points, dust.points, ribbon.mesh, chargeRing, chargeBack, shock, shock2);
  scene.add(group);
  let chargeLevel = 0;
  let arc = -1;
  let shockT = -1, shockMax = 0.5, shockR = 3;
  let shock2T = -1;
  let trailOn: false | 'double' | 'super' = false;
  const trailLast = new THREE.Vector3();
  let emitAcc = 0;
  let chargeAcc = 0;
  const tmpP = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const feetPos = new THREE.Vector3();

  const burst = (at: THREE.Vector3, ground: number, n: number, speed: number, dustN: number) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      tmpV.set(Math.cos(a) * rnd(0.3, 1) * speed, rnd(0.4, 1.6) * speed * 0.6, Math.sin(a) * rnd(0.3, 1) * speed);
      tmpP.set(at.x + Math.cos(a) * 0.2, ground + 0.08, at.z + Math.sin(a) * 0.2);
      sparks.emit(tmpP, tmpV, rnd(0.4, 0.9), Math.random() < 0.5 ? CREME : OR, -3);
    }
    for (let i = 0; i < dustN; i++) {
      const a = Math.random() * Math.PI * 2;
      tmpV.set(Math.cos(a) * rnd(1.5, 3.5), rnd(0.2, 0.8), Math.sin(a) * rnd(1.5, 3.5));
      tmpP.set(at.x + Math.cos(a) * 0.3, ground + 0.15, at.z + Math.sin(a) * 0.3);
      dust.emit(tmpP, tmpV, rnd(0.7, 1.3), new THREE.Color('#d9c9a8'), 0.4);
    }
  };

  return {
    charge(level, feet, ground) {
      chargeLevel = level;
      feetPos.set(feet.x, ground + 0.03, feet.z);
    },
    launch(kind, feet, ground) {
      if (kind === 'super') {
        shockT = 0;
        shockMax = 0.55;
        shockR = 3.2;
        shock.position.set(feet.x, ground + 0.04, feet.z);
        burst(feet, ground, o.mobile ? 30 : 60, 4.5, o.mobile ? 10 : 22);
        ribbon.life = 0.75;
        ribbon.width = 0.34;
      } else {
        shock2T = 0;
        shock2.position.copy(feet);
        for (let i = 0; i < (o.mobile ? 10 : 18); i++) {
          const a = (i / 18) * Math.PI * 2;
          tmpV.set(Math.cos(a) * 1.8, -0.4, Math.sin(a) * 1.8);
          sparks.emit(feet, tmpV, rnd(0.25, 0.45), CREME, 0);
        }
        ribbon.life = 0.4;
        ribbon.width = 0.2;
      }
    },
    land(feet, ground, strength) {
      shockT = 0;
      shockMax = 0.5 + 0.25 * strength;
      shockR = 2 + 2.5 * strength;
      shock.position.set(feet.x, ground + 0.04, feet.z);
      burst(feet, ground, Math.round((o.mobile ? 24 : 50) * strength), 3.5 * strength + 1, Math.round((o.mobile ? 10 : 24) * strength));
    },
    trail(p, on) {
      if (on) {
        ribbon.push(p);
        if (trailOn !== on && on === 'super') ribbon.clear();
        // Étincelles semées le long de la traînée.
        const dist = p.distanceTo(trailLast);
        emitAcc += on === 'super' ? 0.9 + dist * 7 : 0.25 + dist * 3;
        while (emitAcc > 1) {
          emitAcc -= 1;
          tmpP.copy(p).add(tmpV.set(rnd(-0.12, 0.12), rnd(-0.15, 0.15), rnd(-0.12, 0.12)));
          tmpV.set(rnd(-0.4, 0.4), rnd(-0.2, 0.5), rnd(-0.4, 0.4));
          sparks.emit(tmpP, tmpV, rnd(0.4, 0.8), Math.random() < 0.3 ? CREME : OR, -1.2);
        }
      }
      trailLast.copy(p);
      trailOn = on;
    },
    update(dt, cam) {
      // Cercle de charge : l'arc se remplit, pulse quand il est presque plein ; grains qui montent en tournoyant.
      const lv = chargeLevel;
      if (lv > 0.001) {
        const want = Math.round(lv * 96) / 96;
        if (Math.abs(want - arc) > 0.005) {
          arc = want;
          chargeRing.geometry.dispose();
          const g = new THREE.RingGeometry(0.44, 0.5 + 0.05 * lv, 96, 1, Math.PI / 2, -Math.PI * 2 * Math.max(0.01, arc));
          g.rotateX(-Math.PI / 2);
          chargeRing.geometry = g;
        }
        const pulse = lv > 0.85 ? 0.5 + 0.5 * Math.sin(performance.now() * 0.025) : 0;
        chargeRing.position.copy(feetPos);
        chargeBack.position.copy(feetPos);
        (chargeRing.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.45 * lv + 0.3 * pulse;
        (chargeBack.material as THREE.MeshBasicMaterial).opacity = 0.16;
        chargeRing.scale.setScalar(1 + 0.08 * pulse);
        chargeRing.visible = chargeBack.visible = true;
        chargeAcc += dt * (8 + 70 * lv * lv) * (o.mobile ? 0.5 : 1);
        while (chargeAcc > 1) {
          chargeAcc -= 1;
          const a = Math.random() * Math.PI * 2;
          const r = rnd(0.35, 0.7);
          tmpP.set(feetPos.x + Math.cos(a) * r, feetPos.y + rnd(0, 0.15), feetPos.z + Math.sin(a) * r);
          tmpV.set(0, rnd(0.8, 1.6) * (0.6 + lv), 0);
          sparks.emit(tmpP, tmpV, rnd(0.5, 0.9), lv > 0.85 ? CREME : AMBRE, 1.5, feetPos);
        }
      } else if (chargeRing.visible) {
        chargeRing.visible = chargeBack.visible = false;
        arc = -1;
      }
      // Ondes de choc.
      if (shockT >= 0) {
        shockT += dt;
        const u = shockT / shockMax;
        if (u >= 1) {
          shockT = -1;
          shock.visible = false;
        } else {
          shock.visible = true;
          const r = 0.3 + (shockR - 0.3) * (1 - (1 - u) * (1 - u));
          shock.scale.set(r, 1, r);
          (shock.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - u);
        }
      }
      if (shock2T >= 0) {
        shock2T += dt;
        const u = shock2T / 0.32;
        if (u >= 1) {
          shock2T = -1;
          shock2.visible = false;
        } else {
          shock2.visible = true;
          const r = 0.15 + 0.85 * (1 - (1 - u) * (1 - u));
          shock2.scale.set(r, 1, r);
          (shock2.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - u);
        }
      }
      sparks.update(dt, true);
      dust.update(dt, false);
      ribbon.update(dt, cam);
    },
    dispose() {
      scene.remove(group);
      for (const m of [sparks.points, dust.points, ribbon.mesh, chargeRing, chargeBack, shock, shock2]) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      dot?.dispose();
    },
  };
}
