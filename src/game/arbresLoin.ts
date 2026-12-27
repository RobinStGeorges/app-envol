// Arbres du mode réaliste (ez-tree) : le vrai modèle (~20 000 triangles) seulement près de l'animal, et au-delà une
// image de l'arbre (« imposteur ») photographiée au chargement sous 48 angles, avec ses reliefs : elle prend la même
// lumière et la même ombre. Une forêt de milliers d'arbres coûte alors moins cher que quelques centaines avant.
// Le passage de l'un à l'autre se fait en fondu tramé.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';

/** Un arbre posé : pied, hauteur (m), rotation, teinte. */
export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  h: number;
  rot: number;
  tint: number;
}

export const AZIMUTHS = 12;
export const ELEVATIONS = [0, 24, 48, 74].map((d) => (d * Math.PI) / 180);

/** Distance (m) où le modèle laisse place à l'image, largeur du fondu, modèles proches par espèce, côté d'une photographie (px). */
const FULL = { near: 36, band: 9, cap: 90, frame: 192 };
const LITE = { near: 17, band: 5, cap: 16, frame: 160 };

/** Vue photographiée la plus proche d'une direction (repère de l'arbre) : [azimut, élévation]. Pure ; même calcul que le shader. */
export function frameFor(x: number, y: number, z: number): [number, number] {
  const az = Math.atan2(z, x) / (Math.PI * 2);
  const i = ((Math.round(az * AZIMUTHS) % AZIMUTHS) + AZIMUTHS) % AZIMUTHS;
  const el = Math.asin(Math.max(-1, Math.min(1, y / (Math.hypot(x, y, z) || 1))));
  let j = 0;
  ELEVATIONS.forEach((e, k) => {
    if (Math.abs(e - el) < Math.abs(ELEVATIONS[j] - el)) j = k;
  });
  return [i, j];
}

/** Lumière qui traverse les feuilles (à contre-jour) : s'ajoute après les lumières, `leaf` = part de feuille (0..1). */
const translucid = (leaf: string) => `#include <lights_fragment_end>
  #if NUM_DIR_LIGHTS > 0
  {
    float contre = pow(clamp(dot(-geometryViewDir, directLight.direction), 0.0, 1.0), 3.0);
    reflectedLight.directDiffuse += ${leaf} * directLight.color * diffuseColor.rgb * vec3(1.15, 1.2, 0.55) * (0.1 + 0.32 * contre);
  }
  #endif`;

const DITHER = 'float tramage(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';
const fade = (lod: typeof FULL) => `smoothstep(${lod.near.toFixed(1)}, ${(lod.near + lod.band).toFixed(1)}, distance(uEye, instanceMatrix[3].xyz))`;

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  track: <T extends { dispose(): void }>(x: T) => T;
  uTime: { value: number };
  /** Œil du joueur (le même pour l'image et pour les cartes d'ombre). */
  uEye: { value: THREE.Vector3 };
  /** Direction du soleil (les ombres des images sont vues depuis le soleil). */
  uSunDir: { value: THREE.Vector3 };
  /** Qualité Normale (téléphone) : modèles simplifiés, plus près. */
  lite?: boolean;
}

export interface Species {
  preset: string;
  /** Teinte des feuilles (multiplie la texture). */
  leaf: string;
  seed: number;
}

/** Une espèce : modèle proche + image lointaine, posés à tous les `spots`. */
function buildSpecies(ctx: Ctx, sp: Species, spots: TreeSpot[]) {
  const { renderer, scene, track, uTime, uEye, uSunDir } = ctx;
  const lod = ctx.lite ? LITE : FULL;
  const FRAME = lod.frame;
  const tree = new Tree();
  tree.loadPreset(sp.preset);
  tree.options.seed = sp.seed;
  if (ctx.lite) {
    // Environ trois fois moins de triangles : branches moins rondes, feuilles moins nombreuses mais plus grandes.
    const { sections, segments } = tree.options.branch as { sections: Record<string, number>; segments: Record<string, number> };
    for (const k of Object.keys(sections)) sections[k] = Math.max(2, Math.round(sections[k] * 0.55));
    for (const k of Object.keys(segments)) segments[k] = Math.max(3, Math.round(segments[k] * 0.6));
    tree.options.leaves.count = Math.max(3, Math.round(tree.options.leaves.count * 0.55));
    tree.options.leaves.size *= 1.3;
  }
  tree.generate();
  const box = new THREE.Box3();
  for (const m of [tree.branchesMesh, tree.leavesMesh]) {
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!);
  }
  box.min.y = Math.max(box.min.y, -0.5);
  const H = box.max.y - box.min.y;
  const center = new THREE.Vector3(0, (box.min.y + box.max.y) / 2, 0);

  // Feuilles : normales en boule autour du houppier (volume doux, pas un tas de cartes éclairées au hasard).
  const lg = track(tree.leavesMesh.geometry);
  lg.computeBoundingBox();
  const crown = lg.boundingBox!.getCenter(new THREE.Vector3());
  crown.y -= H * 0.12;
  const p = lg.attributes.position;
  const nrm = lg.attributes.normal;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  let R = 0;
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(p, i);
    R = Math.max(R, Math.hypot(a.x, a.z));
    b.fromBufferAttribute(nrm, i);
    a.sub(crown).normalize();
    if (b.dot(a) < 0) b.negate();
    a.lerp(b, 0.35).normalize();
    nrm.setXYZ(i, a.x, a.y, a.z);
  }
  nrm.needsUpdate = true;
  const bg = track(tree.branchesMesh.geometry);
  const half = Math.max(R, ...ELEVATIONS.map((e) => (H / 2) * Math.cos(e) + R * Math.sin(e))) * 1.03;

  const barkSrc = tree.branchesMesh.material as THREE.MeshPhongMaterial;
  const leafSrc = tree.leavesMesh.material as THREE.MeshPhongMaterial;
  const leafColor = new THREE.Color(sp.leaf);

  // ---------- Modèle proche ----------
  const cap = Math.min(spots.length, lod.cap);
  const bark = track(new THREE.MeshStandardMaterial({ map: barkSrc.map, normalMap: barkSrc.normalMap, color: barkSrc.color, roughness: 1 }));
  const leaves = track(new THREE.MeshStandardMaterial({ map: leafSrc.map, color: leafColor, roughness: 0.62, side: THREE.DoubleSide, alphaTest: 0.25, alphaToCoverage: true }));
  for (const [mat, leafy] of [[bark, false], [leaves, true]] as const) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime, uEye });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uEye; varying float vFondu; varying vec3 vPosM;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vPosM = (instanceMatrix * vec4(position, 1.0)).xyz;
        vFondu = ${fade(lod)};
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
        // Le tronc et les branches plient ensemble ; les feuilles frémissent en plus.
        float plie = pow(clamp((position.y - ${box.min.y.toFixed(2)}) / ${H.toFixed(2)}, 0.0, 1.0), 2.0) * ${(H * 0.006).toFixed(3)};
        transformed.x += plie * (sin(uTime * 0.9 + ph) + 0.4 * sin(uTime * 2.1 + ph * 1.7));
        transformed.z += plie * 0.7 * cos(uTime * 0.8 + ph * 1.3);
        ${leafy ? `transformed += objectNormal * ${(H * 0.004).toFixed(3)} * uv.y * sin(uTime * 3.4 + ph + position.x * 1.7 + position.y * 1.1);` : ''}
        #endif`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying float vFondu; varying vec3 vPosM; ${DITHER}`)
        // Branche dans la caméra : elle s'efface au lieu de boucher la vue.
        .replace('#include <map_fragment>', 'float tr = tramage(gl_FragCoord.xy);\nif (vFondu > tr || smoothstep(0.35, 1.5, distance(vPosM, cameraPosition)) <= tr) discard;\n#include <map_fragment>');
      if (leafy)
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
          .replace('#include <lights_fragment_end>', translucid('1.0'));
    };
    mat.customProgramCacheKey = () => `arbre|${leafy}|${H.toFixed(2)}|${box.min.y.toFixed(2)}`;
  }
  const nearMeshes = [new THREE.InstancedMesh(bg, bark, cap), new THREE.InstancedMesh(lg, leaves, cap)];
  for (const m of nearMeshes) {
    m.count = 0;
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false; // recentrés en continu autour du joueur
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.userData.pbr = true;
    scene.add(m);
    track({ dispose: () => m.dispose() });
  }

  // ---------- Photographies ----------
  const W = FRAME * AZIMUTHS;
  const HH = FRAME * ELEVATIONS.length;
  const target = () => {
    const t = track(new THREE.WebGLRenderTarget(W, HH, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }));
    t.texture.anisotropy = 2;
    return t;
  };
  const tColor = target();
  const tNormal = target();
  const shoot = new THREE.Scene();
  const parts = [new THREE.Mesh(bg), new THREE.Mesh(lg)];
  shoot.add(...parts);
  const shots = (normals: boolean) =>
    [barkSrc, leafSrc].map(
      (src, i) =>
        new THREE.ShaderMaterial({
          side: i ? THREE.DoubleSide : THREE.FrontSide,
          uniforms: { map: { value: src.map }, col: { value: i ? leafColor : barkSrc.color }, uvM: { value: (src.map?.updateMatrix(), src.map?.matrix ?? new THREE.Matrix3()) } },
          vertexShader: 'varying vec2 vU; varying vec3 vN; uniform mat3 uvM; void main(){ vU = (uvM * vec3(uv, 1.0)).xy; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `varying vec2 vU; varying vec3 vN; uniform sampler2D map; uniform vec3 col;
          void main(){ vec4 t = texture2D(map, vU); ${i ? 'if (t.a < 0.35) discard;' : ''}
            ${normals ? `gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, ${i ? '1.0' : '0.0'});` : 'gl_FragColor = vec4(sqrt(t.rgb * col), 1.0);'} }`,
        }),
    );
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, half * 6);
  const keep = { t: renderer.getRenderTarget(), auto: renderer.autoClear, c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha(), sh: renderer.shadowMap.enabled };
  renderer.autoClear = false;
  renderer.shadowMap.enabled = false;
  for (const [t, normals] of [[tColor, false], [tNormal, true]] as const) {
    const mats = shots(normals);
    parts.forEach((m, i) => (m.material = mats[i]));
    t.viewport.set(0, 0, W, HH);
    t.scissorTest = false;
    renderer.setRenderTarget(t);
    // Fond noir et transparent : le shader divise la couleur par la couverture, donc pas de liseré sombre aux bords.
    if (normals) renderer.setClearColor(new THREE.Color().setRGB(0.5, 0.85, 0.5, THREE.LinearSRGBColorSpace), 1);
    else renderer.setClearColor('#000000', 0);
    renderer.clear();
    ELEVATIONS.forEach((el, j) => {
      for (let i = 0; i < AZIMUTHS; i++) {
        const az = (i / AZIMUTHS) * Math.PI * 2;
        cam.position.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(half * 3).add(center);
        cam.lookAt(center);
        t.viewport.set(i * FRAME, j * FRAME, FRAME, FRAME);
        renderer.setRenderTarget(t);
        renderer.render(shoot, cam);
      }
    });
    mats.forEach((m) => m.dispose());
  }
  renderer.setRenderTarget(keep.t);
  renderer.autoClear = keep.auto;
  renderer.shadowMap.enabled = keep.sh;
  renderer.setClearColor(keep.c, keep.a);

  // ---------- Images lointaines ----------
  const quad = track(new THREE.PlaneGeometry(2, 2));
  /** `eye` : direction de vue, en repère monde (position de l'œil, ou soleil pour les ombres). */
  const billboard = (shadow: boolean) => `
    float vuDist = ${fade(lod)};
    mat3 pose = mat3(instanceMatrix);
    float k2 = dot(pose[0], pose[0]);
    vec3 cL = vec3(0.0, ${center.y.toFixed(3)}, 0.0);
    vec3 n = transpose(pose) * ${shadow ? 'uSunDir' : '(uEye - (instanceMatrix * vec4(cL, 1.0)).xyz)'} / k2;
    n = normalize(n);
    n = normalize(vec3(n.x, clamp(n.y, -0.15, 0.965), n.z));
    vec3 droite = normalize(vec3(n.z, 0.0, -n.x));
    vec3 haut = cross(n, droite);
    float ai = mod(floor(atan(n.z, n.x) / 6.2831853 * ${AZIMUTHS.toFixed(1)} + 0.5) + ${AZIMUTHS.toFixed(1)}, ${AZIMUTHS.toFixed(1)});
    float el = asin(n.y);
    float ej = el < ${((ELEVATIONS[0] + ELEVATIONS[1]) / 2).toFixed(4)} ? 0.0 : el < ${((ELEVATIONS[1] + ELEVATIONS[2]) / 2).toFixed(4)} ? 1.0 : el < ${((ELEVATIONS[2] + ELEVATIONS[3]) / 2).toFixed(4)} ? 2.0 : 3.0;
    vAtlas = (vec2(ai, ej) + (position.xy * 0.985 * 0.5 + 0.5)) / vec2(${AZIMUTHS.toFixed(1)}, ${ELEVATIONS.length.toFixed(1)});
    vec3 transformed = cL + (droite * position.x + haut * position.y) * ${half.toFixed(3)};
    if (vuDist <= ${shadow ? '0.5' : '0.0'}) transformed = vec3(0.0);
    vTourne = normalize(vec2(pose[0].x, -pose[0].z));
    vFondu = vuDist;`;
  const VARY = 'varying vec2 vAtlas; varying vec2 vTourne; varying float vFondu;';
  const far = track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, alphaToCoverage: true, alphaTest: 0.01 }));
  far.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uEye, uSunDir, tCouleur: { value: tColor.texture }, tRelief: { value: tNormal.texture } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform vec3 uEye; uniform vec3 uSunDir; ${VARY}`).replace('#include <begin_vertex>', billboard(false));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D tCouleur; uniform sampler2D tRelief; ${VARY} ${DITHER}`)
      .replace(
        '#include <map_fragment>',
        `if (vFondu <= tramage(gl_FragCoord.xy)) discard;
        vec4 tC = texture2D(tCouleur, vAtlas);
        vec4 tR = texture2D(tRelief, vAtlas);
        float couv = clamp((tC.a - 0.38) / max(fwidth(tC.a), 0.001) + 0.5, 0.0, 1.0);
        tC.rgb /= max(tC.a, 0.1);
        diffuseColor.rgb *= tC.rgb * tC.rgb;
        diffuseColor.a = couv;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 nL = tR.xyz * 2.0 - 1.0;
        normal = normalize((viewMatrix * vec4(vTourne.x * nL.x + vTourne.y * nL.z, nL.y, -vTourne.y * nL.x + vTourne.x * nL.z, 0.0)).xyz);`,
      )
      .replace('#include <lights_fragment_end>', translucid('tR.a'));
  };
  far.customProgramCacheKey = () => `image-arbre|${half.toFixed(3)}|${center.y.toFixed(3)}`;
  const depth = track(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }));
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uEye, uSunDir, tCouleur: { value: tColor.texture } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform vec3 uEye; uniform vec3 uSunDir; ${VARY}`).replace('#include <begin_vertex>', billboard(true));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D tCouleur; ${VARY}`)
      .replace('#include <map_fragment>', 'if (texture2D(tCouleur, vAtlas).a < 0.4) discard;');
  };
  depth.customProgramCacheKey = () => `ombre-arbre|${half.toFixed(3)}|${center.y.toFixed(3)}`;
  const farMesh = new THREE.InstancedMesh(quad, far, spots.length);
  farMesh.customDepthMaterial = depth;
  farMesh.castShadow = farMesh.receiveShadow = true;
  farMesh.frustumCulled = false;
  farMesh.userData.noWeb = farMesh.userData.pbr = true;
  farMesh.raycast = () => {};
  scene.add(farMesh);
  track({ dispose: () => farMesh.dispose() });

  const matrices = spots.map((s) => {
    const k = s.h / H;
    return new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y - box.min.y * k - 0.06 * k, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot), new THREE.Vector3(k, k, k));
  });
  const colors = spots.map((s) => new THREE.Color().setRGB(0.92 + s.tint * 0.42, 0.95 + s.tint * 0.16, 0.95 - s.tint * 0.3));
  spots.forEach((_, i) => {
    farMesh.setMatrixAt(i, matrices[i]);
    farMesh.setColorAt(i, colors[i]);
  });
  // (Les textures d'ez-tree sont partagées entre les arbres : seuls ses matériaux d'origine sont jetés.)
  barkSrc.dispose();
  leafSrc.dispose();

  return {
    farMesh,
    /** Remplit le modèle détaillé avec les arbres proches de l'œil. */
    update(eye: THREE.Vector3) {
      const d2 = (lod.near + lod.band + 4) ** 2;
      let n = 0;
      for (let i = 0; i < spots.length && n < cap; i++) {
        const s = spots[i];
        const dx = s.x - eye.x, dy = s.y - eye.y, dz = s.z - eye.z;
        if (dx * dx + dy * dy + dz * dz > d2) continue;
        for (const m of nearMeshes) {
          m.setMatrixAt(n, matrices[i]);
          m.setColorAt(n, colors[i]);
        }
        n++;
      }
      for (const m of nearMeshes) {
        m.count = n;
        m.visible = n > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    },
  };
}

export function buildTrees(ctx: Ctx, groups: { species: Species; spots: TreeSpot[] }[]) {
  const all = groups.filter((g) => g.spots.length).map((g) => buildSpecies(ctx, g.species, g.spots));
  const last = new THREE.Vector3(1e9, 0, 0);
  return {
    update(eye: THREE.Vector3) {
      if (last.distanceToSquared(eye) < 9) return; // la marge (4 m) couvre ce déplacement
      last.copy(eye);
      for (const s of all) s.update(eye);
    },
    /** Images lointaines montrées ou non (cachées sous l'eau). */
    setVisible(on: boolean) {
      for (const s of all) s.farMesh.visible = on;
    },
  };
}
