// Vitrine de dev (http://localhost:5183/envol/oiseaux.html) : tous les oiseaux à la même taille,
// en vol, en plané, posés ou sur place, pour régler les plumages. Pas inclus dans le build.
import * as THREE from 'three';
import { BIRDS } from './lib/catalog';
import { buildBird, modelWingspan } from './game/bird';
import type { FlightMode } from './game/flight';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#cfe3f2');
scene.add(new THREE.HemisphereLight('#ffffff', '#8a9a70', 1.6));
const sun = new THREE.DirectionalLight('#fff4e0', 2);
sun.position.set(3, 6, 4);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);

const cols = 4;
const birds = BIRDS.map((spec, i) => {
  const m = buildBird(spec);
  // Même taille pour tous : envergure ramenée à 1,6 unité.
  m.root.scale.setScalar(1.6 / modelWingspan(spec.shape?.wing ?? 1));
  m.root.position.set(((i % cols) - (cols - 1) / 2) * 2.1, -Math.floor(i / cols) * 1.7 + 0.9, 0);
  scene.add(m.root);
  return { m, spec };
});

let mode: FlightMode | 'glide' = 'fly';
const ui = document.getElementById('ui')!;
for (const [k, label] of [['fly', 'Vol'], ['glide', 'Plané'], ['perched', 'Posé'], ['hover', 'Sur place'], ['landing', 'Atterrissage']] as const) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => (mode = k);
  ui.appendChild(b);
}
const params = new URLSearchParams(location.search);
if (params.get('mode')) mode = params.get('mode') as typeof mode;
const view = params.get('vue') ?? 'trois-quarts';

const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

let t = 0;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;
  const pos = view === 'dessus' ? [0, 9, 3] : view === 'face' ? [0, 0.6, -8] : [5, 3.2, 7];
  camera.position.set(pos[0], pos[1], pos[2]);
  camera.lookAt(0, 0, 0);
  for (const { m, spec } of birds) {
    const phase = (t * 9 * (spec.flapRate ?? 1)) % (Math.PI * 2);
    const flying = mode === 'fly';
    const md: FlightMode = mode === 'glide' ? 'fly' : mode;
    m.animate({ mode: md, flapPhase: mode === 'glide' ? t : phase, grounded: md === 'perched' }, flying || md === 'hover');
    m.root.rotation.set(md === 'hover' ? 0.55 : 0, Math.PI + 0.5 + (params.has('tourne') ? t * 0.6 : 0), 0);
  }
  renderer.render(scene, camera);
});
