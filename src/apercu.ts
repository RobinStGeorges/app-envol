// Page de dev (apercu.html?oiseau=<id>) : un oiseau seul, ailes ouvertes, vu de trois quarts avant, fond transparent.
// Sert à fabriquer les images du menu « Choisis ton oiseau » (scripts/apercus.py).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { birdById } from './lib/catalog';
import { buildBird, type BirdModel } from './game/bird';
import { skinnedBounds } from './game/gltfBird';

const params = new URLSearchParams(location.search);
const spec = birdById(params.get('oiseau') ?? 'mesange');
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const sun = new THREE.DirectionalLight('#fff4e4', 2.2);
sun.position.set(-3, 5, 4);
scene.add(sun);
scene.add(new THREE.HemisphereLight('#ffffff', '#7a8a6a', 0.5));

async function main() {
  let bird: BirdModel = buildBird(spec);
  // Animaux du décor (faune.ts) : apercu.html?animal=chevreuil[&phase=1.2]
  const animal = params.get('animal');
  if (animal) {
    const { CRITTERS } = await import('./game/faune');
    const { makeCritter } = await import('./game/animaux');
    const { mergeStatic, rigRefs } = await import('./game/fusion');
    bird.dispose();
    const sp = CRITTERS[animal as keyof typeof CRITTERS];
    const rig = makeCritter(sp, (x) => x, new Map());
    mergeStatic(rig.root, (x) => x, rigRefs(rig));
    const ph = parseFloat(params.get('phase') ?? '0.9');
    for (const l of rig.legs) {
      const p2 = ph + (l.front ? 0 : Math.PI) + (l.left ? Math.PI : 0);
      l.g.rotation.x = l.rest[0] + Math.sin(p2) * 0.35;
      if (l.knee) l.knee.rotation.x = l.rest[1] - Math.max(0, Math.cos(p2)) * 0.5;
    }
    bird = { root: rig.root, animate: () => {}, dispose: () => {} };
  }
  if (animal) {
    // déjà construit
  } else if (spec.swimmer === 'poisson') {
    const { buildFish } = await import('./game/poisson');
    bird.dispose();
    const f = buildFish(spec.length ?? 0.16);
    f.animate({ mode: 'swim', flapPhase: parseFloat(params.get('phase') ?? '0.8'), speed: 0.3 } as never, false);
    bird = f;
  } else if (spec.human) {
    bird.dispose();
    // ?code : la version construite en code (secours hors ligne) au lieu du modèle Blender.
    const human =
      spec.model && params.get('code') === null
        ? await (await import('./game/gltfHumain')).loadGltfHuman(spec, `${import.meta.env.BASE_URL}oiseaux/${spec.model}-${params.get('lod') ?? 'pc'}.glb`, { radius: 0.25 })
        : (await import('./game/humain')).buildHuman(spec, 0.25);
    bird = human;
    // Pose : marche (phase, vitesse), saut (?saut=vy, ?sorte=simple|double|super, ?t=temps du saut), charge (?charge=s).
    const phase = parseFloat(params.get('phase') ?? '0.9');
    const speed = parseFloat(params.get('vitesse') ?? '0');
    const vyS = params.get('saut');
    const st = {
      mode: 'walk' as const,
      flapPhase: phase,
      grounded: vyS === null,
      speed,
      vy: parseFloat(vyS ?? '0'),
      charge: parseFloat(params.get('charge') ?? '0'),
      jumpKind: (params.get('sorte') ?? undefined) as 'simple' | 'double' | 'super' | undefined,
      jumpT: parseFloat(params.get('t') ?? '0'),
    };
    for (let i = 0; i < 60; i++) human.step?.(st, 1 / 60);
  } else if (spec.climber) {
    const { buildSpider } = await import('./game/araignee');
    bird.dispose();
    const sp = buildSpider(spec.wingspan);
    sp.animate({ mode: 'walk', flapPhase: parseFloat(params.get('phase') ?? '0.8'), grounded: true, speed: 0.2 } as never, 0.016);
    bird = { root: sp.root, animate: () => {}, dispose: () => sp.dispose() };
  } else if (spec.walker) {
    const { loadGltfChat } = await import('./game/gltfChat');
    bird.dispose();
    bird = await loadGltfChat(spec, `${import.meta.env.BASE_URL}oiseaux/${spec.model}-pc.glb`, { radius: 0.11, detail: 'pc' });
    // En marche, une patte levée ; vu de trois quarts.
    const phase = parseFloat(params.get('phase') ?? '1.1');
    const speed = parseFloat(params.get('vitesse') ?? String(spec.speed));
    const sol = params.get('saut') === null;
    for (let i = 0; i < 40; i++) bird.animate({ mode: 'walk', flapPhase: phase, grounded: sol, speed, vy: parseFloat(params.get('saut') ?? '0') }, false);
  } else if (spec.model) {
    const { loadGltfBird } = await import('./game/gltfBird');
    bird.dispose();
    bird = await loadGltfBird(spec, `${import.meta.env.BASE_URL}oiseaux/${spec.model}-pc.glb`);
  }
  // Plané, ailes ouvertes, légèrement incliné vers la caméra.
  const walker = spec.walker || !!animal;
  if (!walker) bird.animate({ mode: 'fly', flapPhase: 1.2, grounded: false }, false);
  bird.root.rotation.order = 'YXZ';
  bird.root.rotation.set(walker ? 0 : -0.12, Math.PI + (walker ? 0.75 : 0.62), walker ? 0 : 0.12);
  if (spec.swimmer === 'poisson' && !animal) bird.root.rotation.set(-0.08, Math.PI + 1.25, 0.05); // de profil, on voit la queue
  const angle = params.get('angle');
  if (angle) bird.root.rotation.y = Math.PI + parseFloat(angle);
  scene.add(bird.root);
  bird.root.updateMatrixWorld(true);
  // Cadrage : la boîte englobante remplit l'image.
  const box = skinnedBounds(bird.root);
  // Gros plan sur le visage (réglage des personnages) : apercu.html?oiseau=robin&cadre=tete
  if (params.get('cadre') === 'tete') box.min.y = box.max.y - (box.max.y - box.min.y) * 0.17;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const camera = new THREE.PerspectiveCamera(28, w / h, 0.001, 100);
  const dir = new THREE.Vector3(0.25, walker ? 0.3 : 0.42, 1).normalize();
  const r = Math.max(size.x, size.y, size.z) * 0.5;
  // Distance pour que la sphère englobante tienne en largeur comme en hauteur (avec une petite marge).
  const half = THREE.MathUtils.degToRad(28 / 2);
  const halfH = Math.atan(Math.tan(half) * (w / h));
  const dist = (r / Math.sin(Math.min(half, halfH))) * (spec.swimmer === 'poisson' ? 1.05 : spec.human ? 1.08 : 0.9);
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.lookAt(center);
  renderer.render(scene, camera);
  // Deuxième image : textures décodées entre-temps.
  await new Promise((res) => setTimeout(res, 300));
  renderer.render(scene, camera);
  Object.assign(window, { __bird: bird.root, __THREE: THREE }); // inspection (taille réelle)
  (window as unknown as { __ready: boolean }).__ready = true;
}
main().catch((e) => {
  console.error(e);
  (window as unknown as { __ready: string }).__ready = String(e);
});
