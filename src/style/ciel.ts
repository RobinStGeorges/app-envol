// Ciel de la charte : dégradé du haut du ciel vers l'horizon (= couleur de la brume), halo autour du soleil
// ou de la lune, étoiles et aurore discrète la nuit, nuages en volumes doux qui dérivent.
import * as THREE from 'three';
import { ecran, type AmbianceVive } from './palette';
import { GRADE_GLSL, U } from './toon';

export interface Ciel {
  group: THREE.Group;
  update(a: AmbianceVive, camera: THREE.Camera, dt: number): void;
  dispose(): void;
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunDir; uniform float uNight; uniform float uTime;
varying vec3 vDir;
${GRADE_GLSL}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(0.0, 0.62, h), 0.8));
  // Sous l'horizon : la brume continue (le sol lointain s'y fond).
  col = d.y < 0.0 ? uHorizon : col;
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  float halo = pow(s, 9.0) * 0.55 + pow(s, 64.0) * 0.6;
  float disc = smoothstep(0.9993, 0.9997, s);
  col = mix(col, uSun, clamp(halo, 0.0, 1.0) * (1.0 - uNight * 0.55));
  col = mix(col, vec3(1.0, 0.98, 0.94), disc * (1.0 - uNight * 0.3));
  if (uNight > 0.01) {
    // Étoiles : un point par cellule de direction, scintillement lent.
    vec3 q = d * 260.0;
    vec3 c = floor(q);
    float r = hash(c);
    vec3 f = fract(q) - 0.5;
    float star = step(0.985, r) * smoothstep(0.32, 0.0, length(f)) * smoothstep(0.02, 0.25, h);
    star *= 0.6 + 0.4 * sin(uTime * (1.0 + r * 3.0) + r * 40.0);
    col += vec3(star) * uNight * 0.9;
    // Aurore : rubans verts-turquoise très discrets.
    float band = sin(d.x * 6.0 + uTime * 0.05 + sin(d.z * 4.0) * 1.3) * 0.5 + 0.5;
    float aur = smoothstep(0.08, 0.3, h) * smoothstep(0.65, 0.25, h) * pow(band, 3.0);
    col += vec3(0.25, 0.85, 0.7) * aur * 0.16 * uNight;
  }
  gl_FragColor = vec4(envolGrade(col), 1.0);
}`;

/** Texture d'un nuage : boules douces qui se chevauchent, plus claires en haut. */
function cloudTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 11; i++) {
    const x = 50 + rnd() * 156, y = 62 + rnd() * 24, r = 22 + rnd() * 26;
    const gr = g.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.75, 'rgba(255,255,255,0.85)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Dessous un peu plus sombre (ombre propre du nuage).
  const sh = g.createLinearGradient(0, 40, 0, 128);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(60,70,120,0.28)');
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = sh;
  g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeCiel(): Ciel {
  const group = new THREE.Group();
  const uniforms = {
    ...U,
    uTop: { value: new THREE.Vector3() },
    uHorizon: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.BackSide, depthWrite: false, fog: false });
  const dome = new THREE.Mesh(geo, mat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  group.add(dome);

  // Nuages : quelques grands panneaux tournés vers le centre, loin, qui dérivent lentement.
  const textures = [cloudTexture(7), cloudTexture(23), cloudTexture(91)];
  const clouds: { sprite: THREE.Sprite; ang: number; dist: number; y: number; speed: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.SpriteMaterial({ map: textures[i % 3], fog: false, depthWrite: false, transparent: true, opacity: 0.95 });
    const sp = new THREE.Sprite(m);
    const w = 150 + (i % 4) * 45;
    sp.scale.set(w, w * 0.45, 1);
    sp.renderOrder = -9;
    group.add(sp);
    clouds.push({ sprite: sp, ang: (i / 9) * Math.PI * 2 + (i % 2) * 0.3, dist: 520 + (i % 3) * 90, y: 95 + (i % 4) * 28, speed: 0.004 + (i % 3) * 0.002 });
  }

  const cTop = new THREE.Color(), cWhite = new THREE.Color(), tmp = new THREE.Color();
  return {
    group,
    update(a, camera, dt) {
      ecran(a.hautCiel, uniforms.uTop.value);
      ecran(a.horizon, uniforms.uHorizon.value);
      ecran(a.soleil, uniforms.uSun.value);
      uniforms.uSunDir.value.copy(a.dir);
      dome.position.copy(camera.position);
      // Nuages : clairs côté soleil, teintés par l'heure ; la nuit, sombres et discrets.
      cTop.copy(a.soleil).lerp(cWhite.setRGB(1, 1, 1), 0.45);
      for (const c of clouds) {
        c.ang += c.speed * dt;
        c.sprite.position.set(camera.position.x + Math.cos(c.ang) * c.dist, c.y, camera.position.z + Math.sin(c.ang) * c.dist);
        const m = c.sprite.material;
        tmp.copy(cTop).lerp(a.horizon, 0.25).lerp(a.hautCiel, a.nuit * 0.75);
        m.color.copy(tmp);
        m.opacity = 0.95 - a.nuit * 0.55;
      }
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      for (const t of textures) t.dispose();
      for (const c of clouds) c.sprite.material.dispose();
    },
  };
}
