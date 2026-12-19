// Carte « La maison » dans le style de la charte graphique (tranche verticale) : la maquette du quartier
// peinte et fusionnée (style/jardin.ts), houppiers en touffes, haies, herbe et fleurs autour de la caméra,
// ciel en dégradé avec nuages, brume colorée, et une ambiance qui suit l'heure et la météo du jeu en
// mélangeant les quatre heures de la charte. Mêmes collisions, même relief et même départ que maison.ts.
import { assetUrl } from '../lib/assets';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { DecorSpec } from '../lib/catalog';
import { buildColliders, type RawBox } from './colliders';
import { quartierGround } from './terrain';
import type { BuildOptions, PlayerView, WorldInfo } from './world';
import type { SkyState } from './ciel';
import { champ, MAISON, solVisuel, styliseMaquette } from '../style/jardin';
import { buildVegetation } from '../style/vegetation';
import { buildChampHerbe } from '../style/herbe';
import { makeCiel } from '../style/ciel';
import { ambianceDuCiel, nouvelleAmbiance, PALETTE } from '../style/palette';
import { U } from '../style/toon';
import { adoptToon } from '../style/adopte';
import { buildEffets } from '../style/effets';

const CENTER = { x: 5, z: -7 };
const RADIUS = 60;
const inHouse = (x: number, z: number) => x > -0.3 && x < 7.5 && z > -0.3 && z < 9.7;

export type QualiteCharte = 'bas' | 'normal' | 'max';

/** Réglages de chaque qualité (téléphone ou PC). Pur, testé. */
export function presetCharte(q: QualiteCharte, mobile: boolean) {
  if (q === 'bas') return { herbe: 14, fleurs: 0.5, rayon: 8.5, maxHerbe: 4000, maxFleurs: 220, feuillage: 0.78, ombres: false, pr: 1.25 };
  if (q === 'normal')
    return mobile
      ? { herbe: 22, fleurs: 0.8, rayon: 10, maxHerbe: 7500, maxFleurs: 400, feuillage: 0.9, ombres: true, pr: 1.6 }
      : { herbe: 40, fleurs: 1.2, rayon: 13, maxHerbe: 18000, maxFleurs: 800, feuillage: 0.9, ombres: true, pr: 1.75 };
  return { herbe: 64, fleurs: 2, rayon: 16, maxHerbe: 40000, maxFleurs: 2200, feuillage: 1, ombres: true, pr: 2 };
}

function softDisc(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function buildMaisonCharte(scene: THREE.Scene, _d: DecorSpec, opts: BuildOptions = { props: true }): Promise<WorldInfo> {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const quality: QualiteCharte = opts.quality ?? 'normal';
  const Q = presetCharte(quality, !!opts.mobile);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const [gltf, raw] = await Promise.all([
    loader.loadAsync(assetUrl('cartes/maison.glb')),
    fetch(assetUrl('cartes/maison-collisions.json')).then((r) => {
      if (!r.ok) throw new Error(`collisions ${r.status}`);
      return r.json() as Promise<RawBox[]>;
    }),
  ]);
  const colliders = buildColliders(raw);
  const groundAt = (x: number, z: number) => (inHouse(x, z) ? -2.2 : quartierGround(x, z));

  // ---------- Lumières, brume, ciel ----------
  scene.background = new THREE.Color(PALETTE.horizon);
  scene.fog = new THREE.Fog(PALETTE.horizon, 30, 180);
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.name = 'charte-soleil';
  sun.position.set(30, 60, 20);
  // Les houppiers portent leur ombre par des formes simples rangées sur le calque 1 (invisibles à l'écran).
  sun.shadow.camera.layers.enable(1);
  const hemi = new THREE.HemisphereLight('#ffffff', '#445566', 1.6);
  scene.add(sun, hemi);
  const ciel = makeCiel();
  scene.add(ciel.group);
  track(ciel);

  // ---------- Le quartier peint ----------
  const maquette = styliseMaquette(gltf.scene, { tile: 32 });
  scene.add(maquette.group);
  track(maquette);
  const far = champ();
  scene.add(far.mesh);
  track(far);
  // Pelouse libre : rien de posé dessus, et pas recouverte (terrasse, marches, allée plus hautes qu'elle).
  const lawnAt = (x: number, z: number) => {
    const y = maquette.lawn.at(x, z, (q) => colliders.blocked(q, 0.06));
    if (y === null) return null;
    const t = maquette.top.at(x, z);
    return t !== null && t > y + 0.008 ? null : y;
  };
  const veg = buildVegetation({
    plants: maquette.plants,
    lawnAt,
    area: { x0: 0, x1: 0, z0: 0, z1: 0 },
    house: { ...MAISON, groundAt: solVisuel },
    grassCount: 0,
    flowerCount: 0,
  });
  scene.add(veg.group);
  track(veg);
  U.uDensity.value = Q.feuillage;
  U.uCel.value = 0; // ombrage doux (choix de la charte)
  const herbe = buildChampHerbe({ lawnAt, herbe: Q.herbe, fleurs: Q.fleurs, rayon: Q.rayon, maxHerbe: Q.maxHerbe, maxFleurs: Q.maxFleurs });
  scene.add(herbe.group);
  track(herbe);

  // ---------- Réactions visibles (plumes, traînées, pollen, feuilles, étincelles) ----------
  const effets = buildEffets({ plants: maquette.plants, groundAt, mobile: !!opts.mobile });
  scene.add(effets.group);
  track(effets);

  // ---------- Pluie, lucioles, ombre simplifiée de l'animal ----------
  const nRain = opts.mobile ? 500 : 1000;
  const rainPos = new Float32Array(nRain * 6);
  let seed = 17;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const drops = Array.from({ length: nRain }, () => [(rnd() - 0.5) * 40, rnd() * 24, (rnd() - 0.5) * 40]);
  const rainGeo = track(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = track(new THREE.LineBasicMaterial({ color: '#d7e2f0', transparent: true, opacity: 0, depthWrite: false }));
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  const flyCount = opts.mobile ? 50 : 90;
  const flyBase = new Float32Array(flyCount * 3);
  for (let i = 0; i < flyCount; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 34;
    const x = CENTER.x + Math.cos(a) * r, z = CENTER.z + Math.sin(a) * r;
    flyBase.set([x, groundAt(x, z) + 0.3 + rnd() * 1.6, z], i * 3);
  }
  const flyGeo = track(new THREE.BufferGeometry());
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyBase.slice(), 3));
  const glowTex = track(softDisc('rgba(255,236,190,1)', 'rgba(255,180,72,0)'));
  const flyMat = track(new THREE.PointsMaterial({ map: glowTex, size: 0.16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: PALETTE.accent }));
  const fireflies = new THREE.Points(flyGeo, flyMat);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  const blobTex = track(softDisc('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));
  const blobGeo = track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const blobMat = track(new THREE.MeshBasicMaterial({ color: PALETTE.ombre, alphaMap: blobTex, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const blob = new THREE.Mesh(blobGeo, blobMat);
  blob.visible = !Q.ombres;
  blob.renderOrder = 2;
  scene.add(blob);

  // ---------- Ambiance ----------
  const amb = nouvelleAmbiance();
  const skyMix = new THREE.Color(), bounce = new THREE.Color(PALETTE.feuillage), white = new THREE.Color(1, 1, 1);
  const decalMat = veg.decals.material as THREE.MeshBasicMaterial;
  let rainLevel = 0;
  const applySky = (s: SkyState, camera: THREE.Camera, dt: number) => {
    ambianceDuCiel(s, amb);
    const fog = scene.fog as THREE.Fog;
    fog.color.copy(amb.brume);
    fog.near = amb.brumeDebut;
    fog.far = amb.brumeFin;
    (scene.background as THREE.Color).copy(amb.horizon);
    sun.color.copy(amb.soleil);
    sun.intensity = amb.forceSoleil;
    // Position autour de l'origine : setupShadows (engine.ts) la recentre sur le joueur.
    sun.position.copy(amb.dir).multiplyScalar(200);
    hemi.color.copy(skyMix.copy(amb.hautCiel).lerp(white, 0.2).lerp(amb.horizon, 0.15));
    hemi.groundColor.copy(amb.ombre).lerp(amb.horizon, 0.25).lerp(bounce, 0.12);
    hemi.intensity = amb.forceCiel;
    U.uRimColor.value.copy(amb.soleil);
    U.uLift.value.copy(amb.lift);
    U.uGain.value.copy(amb.gain);
    U.uSat.value = amb.saturation;
    U.uContrast.value = amb.contraste;
    U.uFogHAmt.value = amb.brumeSol;
    U.uNight.value = amb.nuit;
    U.uSkyTop.value.copy(amb.hautCiel);
    U.uSkyHor.value.copy(amb.horizon);
    // Ombres de contact : teinte de l'ombre assombrie (elles doivent toujours foncer le sol, jamais l'éclaircir).
    decalMat.color.copy(amb.ombre).multiplyScalar(0.42);
    decalMat.opacity = (Q.ombres ? 0.3 : 0.5) - amb.nuit * 0.14;
    blobMat.color.copy(decalMat.color);
    flyMat.opacity = amb.nuit * (1 - s.rain);
    fireflies.visible = flyMat.opacity > 0.02;
    ciel.update(amb, camera, dt);
    // Pluie : traits qui tombent autour de la caméra.
    rainLevel = s.rain;
    rainMat.opacity = 0.5 * s.rain;
    rain.visible = s.rain > 0.02;
  };

  if (import.meta.env.DEV) (window as unknown as { __charte?: unknown }).__charte = { lawnAt, maquette, herbe, veg, amb, U, effets };
  return {
    groundAt,
    // Départ au fond du jardin, face à la maison, entre les arbres (la maison se voit dès l'arrivée).
    spawn: { x: 6.2, z: -13.5, yaw: 3.0, above: 2.4 },
    radius: RADIUS,
    centerX: CENTER.x,
    centerZ: CENTER.z,
    ceiling: 30,
    colliders,
    placements: [],
    ground: [far.mesh],
    water: null,
    noGrass: (x, z) => x > -60 && x < 60 && z > -62 && z < 66,
    grassAt: (x, z) => lawnAt(x, z),
    sky: { update: applySky },
    toneMapping: THREE.NeutralToneMapping,
    shadows: Q.ombres,
    maxPixelRatio: Q.pr,
    adopt: (root, o) => adoptToon(root, { rim: o?.rim, track: (m) => disposables.push(m) }),
    setPlayer: (p) => effets.setPlayer(p),
    fx: (kind, at) => effets.burst(kind, at),
    update(dt: number, camera?: THREE.Camera, player?: PlayerView) {
      U.uTime.value += dt;
      if (camera) {
        const cx = camera.position.x, cz = camera.position.z;
        // L'intérieur n'est dessiné que près de la maison (de loin, les vitres le cachent).
        const dx = Math.max(MAISON.x0 - cx, 0, cx - MAISON.x1), dz = Math.max(MAISON.z0 - cz, 0, cz - MAISON.z1);
        const near = Math.hypot(dx, dz) < 14;
        for (const m of maquette.interieur) m.visible = near;
        herbe.update(cx, cz, camera.position.y - groundAt(cx, cz));
        if (rain.visible) {
          const cy = camera.position.y;
          for (let i = 0; i < nRain; i++) {
            const d = drops[i];
            d[1] -= dt * 13;
            if (d[1] < -6) d[1] += 24;
            const x = cx + d[0], y = cy + d[1], z = cz + d[2];
            rainPos.set([x, y, z, x + 0.04, y - 0.6, z], i * 6);
          }
          rainGeo.attributes.position.needsUpdate = true;
        }
      }
      if (camera) effets.update(dt, camera, player, { nuit: amb.nuit, pluie: rainLevel });
      if (fireflies.visible) {
        const p = flyGeo.attributes.position as THREE.BufferAttribute;
        const t = U.uTime.value;
        for (let i = 0; i < flyCount; i++)
          p.setXYZ(i, flyBase[i * 3] + Math.sin(t * 0.4 + i) * 0.6, flyBase[i * 3 + 1] + Math.sin(t * 0.9 + i * 1.7) * 0.25, flyBase[i * 3 + 2] + Math.cos(t * 0.3 + i * 0.7) * 0.6);
        p.needsUpdate = true;
      }
      if (player && blob.visible) {
        // Posé (branche, toit, meuble) : la tache est sous les pattes ; en vol, sur le sol, plus pâle en hauteur.
        const posed = player.mode === 'perched' || player.mode === 'walk';
        const gy = posed ? player.y - 0.035 : groundAt(player.x, player.z) + 0.02;
        const h = Math.max(0, player.y - gy);
        blob.position.set(player.x, gy, player.z);
        blob.scale.setScalar(posed ? 0.14 : Math.max(0.05, 0.3 - h * 0.03));
        blobMat.opacity = posed ? 0.5 : Math.max(0, 0.45 - h * 0.04);
      }
    },
    dispose: () => {
      for (const x of disposables) x.dispose();
      scene.clear();
    },
  };
}
