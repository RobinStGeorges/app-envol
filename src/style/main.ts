// Scène test de la charte graphique d'Envol : un coin du jardin de la maison et la mésange, dans le
// nouveau style, aux quatre heures, en ombrage doux ou net, en qualité téléphone ou PC, avec un compteur.
// Page à part (style.html), hors du jeu : rien du jeu n'est modifié.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { isPhone } from '../lib/device';
import { buildJardin, MAISON } from './jardin';
import { buildOiseau, trajet } from './oiseau';
import { AMBIANCES, HEURES, PALETTE, melange, vive, type Heure } from './palette';
import { makeCiel } from './ciel';
import { U } from './toon';
import { buildVegetation } from './vegetation';
import { loadGlb } from './glb';

type Qualite = 'telephone' | 'pc';
type Camera = 'suivre' | 'libre';
const QUALITE: Record<Qualite, { pr: number; ombres: boolean; herbe: number; fleurs: number; feuillage: number }> = {
  telephone: { pr: 1.3, ombres: false, herbe: 7000, fleurs: 450, feuillage: 0.72 },
  pc: { pr: 1.75, ombres: true, herbe: 26000, fleurs: 1400, feuillage: 1 },
};

const params = new URLSearchParams(location.search);
const state = {
  heure: (HEURES.includes(params.get('heure') as Heure) ? params.get('heure') : 'couchant') as Heure,
  ombrage: params.get('ombrage') === 'net' ? 'net' : 'doux',
  qualite: (params.get('qualite') === 'pc' || params.get('qualite') === 'telephone' ? params.get('qualite') : isPhone() ? 'telephone' : 'pc') as Qualite,
  camera: (params.get('camera') === 'libre' ? 'libre' : 'suivre') as Camera,
};

const $ = (id: string) => document.getElementById(id)!;
const progress = (t: string) => ($('charge-texte').textContent = t);

async function start() {
  const canvas = $('scene') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#ffffff', 20, 150);
  const camera = new THREE.PerspectiveCamera(66, 1, 0.05, 1500);

  const sun = new THREE.DirectionalLight('#ffffff', 2.5);
  const target = new THREE.Object3D();
  target.position.set(4.5, -1.25, -11);
  sun.target = target;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
  sun.shadow.bias = -0.0006;
  sun.shadow.camera.layers.enable(1); // ombres des feuillages (formes simples, calque 1)
  sun.shadow.normalBias = 0.03;
  const hemi = new THREE.HemisphereLight('#ffffff', '#445566', 1.2);
  scene.add(sun, target, hemi);

  const ciel = makeCiel();
  scene.add(ciel.group);

  progress('Chargement du jardin…');
  const jardin = await buildJardin(await loadGlb('cartes/maison.glb'));
  scene.add(jardin.group);
  progress('Feuillages et herbe…');
  const veg = buildVegetation({
    plants: jardin.plants,
    lawnAt: (x, z) => jardin.lawn.at(x, z),
    area: { x0: -6, x1: 16, z0: -30, z1: -3.3 },
    house: { ...MAISON, groundAt: jardin.groundAt },
    grassCount: QUALITE.pc.herbe,
    flowerCount: QUALITE.pc.fleurs,
  });
  scene.add(veg.group);

  progress('La mésange…');
  // Trajet entre les arbres du jardin (repérés dans la maquette), de la haie du fond à la façade et retour.
  const path = trajet([
    [5.5, 1.2, -19.5],
    [6.0, 0.9, -16.5],
    [5.6, 0.7, -12.0],
    [5.2, 2.0, -7.5],
    [4.4, 3.4, -4.2],
    [7.0, 4.0, -2.4],
    [10.6, 3.4, -5.6],
    [11.4, 2.5, -12.0],
    [11.0, 1.6, -18.5],
    [8.2, 1.0, -20.6],
  ]);
  const oiseau = await buildOiseau(await loadGlb(state.qualite === 'pc' ? 'oiseaux/mesange-pc.glb' : 'oiseaux/mesange-mobile.glb'), path);
  scene.add(oiseau.model.root);

  // Ombre de la mésange sur le téléphone (sans ombres en temps réel) : une tache douce au sol.
  const blobTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(16, 16, 1, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: PALETTE.ombre, alphaMap: blobTex, transparent: true, opacity: 0.5, depthWrite: false }));
  scene.add(blob);

  // Lucioles la nuit.
  const flyCount = 70;
  const flyGeo = new THREE.BufferGeometry();
  const flyBase = new Float32Array(flyCount * 3);
  for (let i = 0; i < flyCount; i++) {
    const x = -3 + Math.random() * 16, z = -28 + Math.random() * 23;
    flyBase.set([x, jardin.groundAt(x, z) + 0.3 + Math.random() * 1.4, z], i * 3);
  }
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyBase.slice(), 3));
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,240,200,1)');
    gr.addColorStop(0.3, 'rgba(255,200,100,0.8)');
    gr.addColorStop(1, 'rgba(255,180,72,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const flyMat = new THREE.PointsMaterial({ map: glowTex, size: 0.16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: PALETTE.accent });
  const fireflies = new THREE.Points(flyGeo, flyMat);
  scene.add(fireflies);

  // Caméras.
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(4.5, 0.4, -11);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 2;
  controls.maxDistance = 60;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.35;
  controls.addEventListener('start', () => (controls.autoRotate = false));
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), flat = new THREE.Vector3(), want = new THREE.Vector3();
  function placeFollow(dt: number, snap = false) {
    flat.set(oiseau.dir.x, 0, oiseau.dir.z).normalize();
    want.copy(oiseau.pos).addScaledVector(flat, -0.75).add(new THREE.Vector3(0, 0.2 - oiseau.dir.y * 0.25, 0));
    const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    camPos.lerp(want, k);
    if (snap) camPos.copy(want);
    want.copy(oiseau.pos).addScaledVector(oiseau.dir, 1.1);
    camLook.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 8));
    if (snap) camLook.copy(want);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  // Ambiance : fondu d'une heure à l'autre.
  let from = vive(AMBIANCES[state.heure]);
  let to = vive(AMBIANCES[state.heure]);
  const amb = vive(AMBIANCES[state.heure]);
  let fade = 1;
  const skyMix = new THREE.Color(), bounce = new THREE.Color(PALETTE.feuillage), white = new THREE.Color(1, 1, 1);
  function applyAmbiance(dt: number) {
    if (fade < 1) fade = Math.min(1, fade + dt / 1.5);
    const t = fade * fade * (3 - 2 * fade);
    melange(from, to, t, amb);
    const fog = scene.fog as THREE.Fog;
    fog.color.copy(amb.brume);
    fog.near = amb.brumeDebut;
    fog.far = amb.brumeFin;
    sun.color.copy(amb.soleil);
    sun.intensity = amb.forceSoleil;
    sun.position.copy(target.position).addScaledVector(amb.dir, 70);
    hemi.color.copy(skyMix.copy(amb.hautCiel).lerp(white, 0.2).lerp(amb.horizon, 0.15));
    hemi.groundColor.copy(amb.ombre).lerp(amb.horizon, 0.25).lerp(bounce, 0.12);
    hemi.intensity = amb.forceCiel;
    U.uRimColor.value.copy(amb.soleil);
    U.uLift.value.copy(amb.lift);
    U.uGain.value.copy(amb.gain);
    U.uSat.value = amb.saturation + U.uCel.value * 0.07;
    U.uContrast.value = amb.contraste + U.uCel.value * 0.05;
    U.uFogHAmt.value = amb.brumeSol;
    U.uNight.value = amb.nuit;
    U.uSkyTop.value.copy(amb.hautCiel);
    U.uSkyHor.value.copy(amb.horizon);
    (veg.decals.material as THREE.MeshBasicMaterial).color.copy(amb.ombre).multiplyScalar(0.42);
    (veg.decals.material as THREE.MeshBasicMaterial).opacity = (state.qualite === 'pc' ? 0.3 : 0.5) - amb.nuit * 0.14;
    (blob.material as THREE.MeshBasicMaterial).color.copy(amb.ombre).multiplyScalar(0.42);
    flyMat.opacity = amb.nuit;
    fireflies.visible = amb.nuit > 0.02;
    document.documentElement.style.setProperty('--vignette', `#${amb.ombre.getHexString(THREE.SRGBColorSpace)}`);
  }

  function setHeure(h: Heure, instant = false) {
    state.heure = h;
    from = vive(AMBIANCES[h]);
    melange(amb, amb, 0, from);
    to = vive(AMBIANCES[h]);
    fade = instant ? 1 : 0;
    if (instant) from = vive(AMBIANCES[h]);
    refreshUi();
  }
  function setOmbrage(o: string) {
    state.ombrage = o === 'net' ? 'net' : 'doux';
    U.uCel.value = state.ombrage === 'net' ? 1 : 0;
    refreshUi();
  }
  function setQualite(q: Qualite) {
    state.qualite = q;
    const Q = QUALITE[q];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
    const wasOn = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = Q.ombres;
    sun.castShadow = Q.ombres;
    if (wasOn !== Q.ombres) scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true));
    });
    veg.grass!.count = Math.min(veg.grassMax, Q.herbe);
    veg.flowers!.count = Math.min(veg.flowersMax, Q.fleurs);
    U.uDensity.value = Q.feuillage;
    blob.visible = !Q.ombres;
    resize();
    refreshUi();
  }
  function setCamera(c: Camera) {
    state.camera = c;
    if (c === 'libre') {
      controls.enabled = true;
      controls.autoRotate = true;
      camera.position.set(17, 8.5, -27);
      controls.update();
    } else {
      controls.enabled = false;
      placeFollow(0, true);
    }
    refreshUi();
  }

  // Interface.
  function refreshUi() {
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-k]')) {
      const k = b.dataset.k as keyof typeof state;
      b.setAttribute('aria-pressed', String(state[k] === b.dataset.v));
    }
  }
  document.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.v!;
      if (b.dataset.k === 'heure') setHeure(v as Heure);
      else if (b.dataset.k === 'ombrage') setOmbrage(v);
      else if (b.dataset.k === 'qualite') setQualite(v as Qualite);
      else setCamera(v as Camera);
    }),
  );
  $('replier').addEventListener('click', () => {
    const p = $('panneau');
    const open = p.dataset.open !== 'false';
    p.dataset.open = String(!open);
    $('replier').setAttribute('aria-expanded', String(!open));
  });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 80 : 66;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  // Petits écrans : réglages repliés au départ (la scène d'abord).
  if (window.innerHeight < 520 || window.innerWidth < 560) {
    $('panneau').dataset.open = 'false';
    $('replier').setAttribute('aria-expanded', 'false');
  }
  setOmbrage(state.ombrage);
  setQualite(state.qualite);
  setHeure(state.heure, true);
  setCamera(state.camera);

  // Boucle.
  let last = performance.now(), frames = 0, acc = 0, fps = 0;
  const statsEl = $('stats');
  function frame(dt: number) {
    U.uTime.value += dt;
    oiseau.update(dt);
    const gy = jardin.groundAt(oiseau.pos.x, oiseau.pos.z);
    blob.position.set(oiseau.pos.x, gy + 0.03, oiseau.pos.z);
    blob.scale.setScalar(Math.max(0.4, 1.6 - (oiseau.pos.y - gy) * 0.25));
    if (fireflies.visible) {
      const p = flyGeo.attributes.position as THREE.BufferAttribute;
      const t = U.uTime.value;
      for (let i = 0; i < flyCount; i++) p.setXYZ(i, flyBase[i * 3] + Math.sin(t * 0.4 + i) * 0.6, flyBase[i * 3 + 1] + Math.sin(t * 0.9 + i * 1.7) * 0.25, flyBase[i * 3 + 2] + Math.cos(t * 0.3 + i * 0.7) * 0.6);
      p.needsUpdate = true;
    }
    if (state.camera === 'suivre') placeFollow(dt);
    else controls.update(dt);
    applyAmbiance(dt);
    ciel.update(amb, camera, dt);
    renderer.render(scene, camera);
  }
  function loop() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frame(dt);
    frames++;
    acc += dt;
    if (acc >= 1) {
      fps = Math.round(frames / acc);
      frames = 0;
      acc = 0;
      const i = renderer.info.render;
      const px = renderer.getDrawingBufferSize(new THREE.Vector2());
      statsEl.textContent = `${fps} i/s · ${i.calls} objets · ${Math.round(i.triangles / 1000)} k triangles · ${px.x}×${px.y}`;
    }
    raf = requestAnimationFrame(loop);
  }
  let raf = 0;
  const fige = params.has('fige');
  if (!fige) raf = requestAnimationFrame(loop);

  // Crochets pour les captures (outil de vérification).
  (window as unknown as Record<string, unknown>).__style = {
    setHeure: (h: Heure) => setHeure(h, true),
    setOmbrage,
    setQualite,
    setCamera,
    step(n: number, dt = 1 / 60) {
      for (let k = 0; k < n; k++) frame(dt);
      const i = renderer.info.render;
      return { calls: i.calls, tris: i.triangles };
    },
    view(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
      state.camera = 'libre';
      controls.enabled = true;
      controls.autoRotate = false;
      camera.position.set(px, py, pz);
      controls.target.set(tx, ty, tz);
      controls.update();
    },
    stats: () => ({ ...jardin.stats, plants: jardin.plants.length, grass: veg.grass!.count, flowers: veg.flowers!.count }),
    plants: () => jardin.plants.map((p) => ({ k: p.kind, c: p.c.map((v) => +v.toFixed(1)), r: p.r.map((v) => +v.toFixed(1)), t: !!p.trunk })),
    kept: () => {
      const out: string[] = [];
      jardin.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.parent !== jardin.group) {
          const box = new THREE.Box3().setFromObject(m);
          const mat = m.material as THREE.MeshLambertMaterial;
          out.push(`${(m as THREE.InstancedMesh).isInstancedMesh ? 'inst' : 'mesh'}:${mat.transparent ? 'T' : 'O'}:${(m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3}:${mat.name}:#${mat.color.getHexString(THREE.SRGBColorSpace)}:${box.min.toArray().map((v) => v.toFixed(1))}→${box.max.toArray().map((v) => v.toFixed(1))}`);
        }
      });
      return out;
    },
    stop: () => cancelAnimationFrame(raf),
  };
  void raf;
  $('chargement').hidden = true;
}

start().catch((e) => {
  progress(`Le jardin n'a pas pu se charger : ${e instanceof Error ? e.message : String(e)}`);
  console.error(e);
});
