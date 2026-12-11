// Rayons de lumière sous l'eau : de longs voiles clairs qui descendent de la surface, tournés vers la caméra,
// qui dérivent et palpitent doucement. Une dizaine de plans additifs, dessinés seulement sous l'eau.
import * as THREE from 'three';
import { mulberry32 } from './terrain';

export interface Rays {
  /** `under` : caméra sous l'eau ; `light` : 0 la nuit … 1 en plein jour. */
  update(dt: number, camera: THREE.Camera, under: boolean, light: number): void;
  dispose(): void;
}

export function buildRays(scene: THREE.Scene, level = 0, count = 10): Rays {
  const rnd = mulberry32(0x5a75);
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, -0.5, 0); // le haut du voile à la surface
  const mats: THREE.ShaderMaterial[] = [];
  const rays = Array.from({ length: count }, (_, i) => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uSeed: { value: rnd() * 10 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vUv; uniform float uOpacity; uniform float uTime; uniform float uSeed;
        void main(){
          // Tout est borné : un pow() sur un nombre à peine négatif (bord du plan) donne NaN, qui dessine des
          // traits noirs et, en mode réaliste, se répand dans le flou de l'éblouissement jusqu'à noircir l'écran.
          vec2 uv = clamp(vUv, 0.0, 1.0);
          float edge = sin(3.14159 * uv.x); edge *= edge;
          float down = pow(uv.y, 1.6);                        // s'efface en descendant
          float stripes = 0.65 + 0.35 * sin(uv.x * 9.0 + uSeed + uTime * 0.4);
          float a = clamp(edge * down * stripes * uOpacity, 0.0, 1.0);
          gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * a, a);
        }`,
    });
    mats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 2;
    scene.add(m);
    return { m, x: 0, z: 0, w: 1.2 + rnd() * 2.4, h: 9 + rnd() * 8, ph: rnd() * 6.28, life: -1, i };
  });
  const fwd = new THREE.Vector3();
  let t = 0;
  return {
    update(dt, camera, under, light) {
      t += dt;
      const on = under && light > 0.05;
      for (const r of rays) {
        r.m.visible = on;
        if (!on) {
          r.life = -1;
          continue;
        }
        const cx = camera.position.x;
        const cz = camera.position.z;
        const d = Math.hypot(r.x - cx, r.z - cz);
        if (r.life < 0 || d > 22 || d < 2) {
          // Nouveau voile, plutôt devant la caméra.
          camera.getWorldDirection(fwd);
          const a = Math.atan2(fwd.z, fwd.x) + (rnd() - 0.5) * 2.2;
          const dist = 5 + rnd() * 14;
          r.x = cx + Math.cos(a) * dist;
          r.z = cz + Math.sin(a) * dist;
          r.life = 0;
        }
        r.life += dt;
        // Le voile dérive lentement avec le courant.
        r.x += Math.sin(t * 0.07 + r.ph) * 0.15 * dt;
        r.z += 0.12 * dt;
        r.m.position.set(r.x, level - 0.02, r.z);
        r.m.scale.set(r.w, r.h, 1);
        // Tourné vers la caméra autour de la verticale, un peu incliné (soleil pas tout à fait au zénith).
        r.m.rotation.set(0, Math.atan2(cx - r.x, cz - r.z), 0.18);
        const fadeIn = Math.min(1, r.life / 2);
        const near = Math.min(1, (d - 2) / 3) * (1 - Math.max(0, (d - 14) / 8));
        (r.m.material as THREE.ShaderMaterial).uniforms.uOpacity.value = Math.max(0, 0.26 * light * fadeIn * near * (0.7 + 0.3 * Math.sin(t * 0.5 + r.ph)));
        (r.m.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
      }
    },
    dispose() {
      for (const r of rays) scene.remove(r.m);
      geo.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
