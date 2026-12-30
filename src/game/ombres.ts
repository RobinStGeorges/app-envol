// Ombres du soleil en trois cartes emboîtées (mode réaliste) : très nettes autour de l'animal, encore fines sur les
// alentours, et une grande carte jusqu'au bord du monde, redessinée seulement quand on se déplace ou que le soleil tourne.
// Trois lumières de même direction portent les cartes (la première seule éclaire) ; le morceau de shader de Three.js qui
// additionne les lumières est remplacé le temps de la partie pour choisir la carte au lieu d'additionner.
import * as THREE from 'three';

const LOOP = /#pragma unroll_loop_start\s*for \( int i = 0; i < NUM_DIR_LIGHTS; i \+\+ \) \{[\s\S]*?#pragma unroll_loop_end/;

/** Choix de la carte d'ombre parmi `n`, de la plus large à la plus fine, fondues sur leurs bords. */
const cascades = (n: number) => `defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == ${n}
		directionalLight = directionalLights[ 0 ];
		getDirectionalLightInfo( directionalLight, directLight );
		if ( receiveShadow ) {
			float csHors[ ${n} ];
			${Array.from({ length: n }, (_, i) => `csHors[ ${i} ] = smoothstep( 0.42, 0.49, max( abs( vDirectionalShadowCoord[ ${i} ].x - 0.5 ), abs( vDirectionalShadowCoord[ ${i} ].y - 0.5 ) ) );`).join('\n\t\t\t')}
			float csOmbre = 1.0;
			${Array.from({ length: n }, (_, k) => n - 1 - k)
        .map(
          (i) => `if ( csHors[ ${i} ] < 1.0 ${i ? `&& csHors[ ${i - 1} ] > 0.0` : ''} ) {
				directionalLightShadow = directionalLightShadows[ ${i} ];
				csOmbre = mix( getShadow( directionalShadowMap[ ${i} ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ ${i} ] ), csOmbre, csHors[ ${i} ] );
			}`,
        )
        .join('\n\t\t\t')}
			directLight.color *= csOmbre;
		}
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
`;

/** Remplace la boucle des lumières directionnelles ; renvoie de quoi remettre l'original. Lève une erreur si Three.js a changé. */
export function patchLights(): () => void {
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  const original = chunks.lights_fragment_begin;
  if (original.includes('csOmbre')) return () => {};
  const loop = LOOP.exec(original);
  if (!loop) throw new Error('Ombres : le shader de Three.js a changé (lights_fragment_begin)');
  chunks.lights_fragment_begin = original.replace(loop[0], () => `\t#if ${cascades(3)}\t#elif ${cascades(2)}\t#else\n${loop[0]}\n\t#endif`);
  return () => {
    chunks.lights_fragment_begin = original;
  };
}

/** Centre d'une carte d'ombre, recalé sur la grille `step` dans le plan de la lumière (les ombres ne scintillent pas). Pure. */
export function snapCenter(c: THREE.Vector3, dir: THREE.Vector3, step: number, out = new THREE.Vector3()): THREE.Vector3 {
  const lx = new THREE.Vector3(-dir.z, 0, dir.x);
  if (lx.lengthSq() < 1e-8) lx.set(1, 0, 0);
  lx.normalize();
  const ly = new THREE.Vector3().crossVectors(dir, lx).normalize();
  const a = c.dot(lx);
  const b = c.dot(ly);
  return out
    .copy(c)
    .addScaledVector(lx, Math.round(a / step) * step - a)
    .addScaledVector(ly, Math.round(b / step) * step - b);
}

export interface SunShadows {
  /** Lumière qui éclaire vraiment (couleur, intensité). */
  sun: THREE.DirectionalLight;
  update(focus: { x: number; y: number; z: number }, dir: THREE.Vector3): void;
  dispose(): void;
}

/** `near` : demi-côté (m) de la carte la plus fine. `lite` : deux cartes (la grande, plus courte, presque jamais redessinée). */
export function createSunShadows(scene: THREE.Scene, near: number, lite = false): SunShadows {
  const restore = patchLights();
  const halves = lite ? [Math.max(11, near), 130] : [near, Math.max(48, near * 2.2), 340];
  const far = halves.length - 1;
  const sizes = lite ? [1024, 2048] : [2048, 2048, 2048];
  const lights = halves.map((h, i) => {
    const size = sizes[i];
    const l = new THREE.DirectionalLight('#ffffff', i ? 0 : 1);
    l.castShadow = true;
    l.shadow.mapSize.set(size, size);
    const c = l.shadow.camera;
    c.left = c.bottom = -h;
    c.right = c.top = h;
    c.near = 1;
    c.far = i === far ? 1700 : 900;
    const texel = (2 * h) / size;
    l.shadow.bias = -0.0002 - i * 0.0001;
    l.shadow.normalBias = 0.012 + texel * 1.6;
    l.shadow.radius = i === 0 ? 2.2 : 1.6;
    if (i) l.shadow.autoUpdate = false;
    l.shadow.needsUpdate = true;
    scene.add(l, l.target);
    return l;
  });
  const focusV = new THREE.Vector3();
  const lastDir = new THREE.Vector3();
  const lastFar = new THREE.Vector3(1e9, 0, 0);
  let frame = 0;
  const place = (i: number, dir: THREE.Vector3) => {
    const l = lights[i];
    if (i === 0 && lite) l.shadow.autoUpdate = false;
    snapCenter(focusV, dir, (2 * halves[i]) / sizes[i], l.target.position);
    l.position.copy(l.target.position).addScaledVector(dir, i === far ? 850 : 450);
    l.target.updateMatrixWorld();
    l.updateMatrixWorld();
    l.shadow.needsUpdate = true;
  };
  return {
    sun: lights[0],
    update(f, dir) {
      focusV.set(f.x, f.y, f.z);
      // Allégé : la carte fine une image sur deux ; les ombres bougent encore 30 fois par seconde.
      if (!lite || frame < 3 || frame % 2 === 0) place(0, dir);
      // Carte moyenne : une image sur deux. Grande carte : tous les 25 m, ou quand le soleil a tourné d'environ un quart de degré.
      if (far === 2 && frame % 2 === 0) place(1, dir);
      // Allégé : jamais dans la même image que la carte fine, pour ne pas faire d'à-coup.
      if (frame < 3 || ((!lite || frame % 2 === 1) && (lastFar.distanceToSquared(focusV) > 625 || lastDir.dot(dir) < (lite ? 0.9999 : 0.99999)))) {
        lastFar.copy(focusV);
        lastDir.copy(dir);
        place(far, dir);
      }
      frame++;
    },
    dispose() {
      restore();
      for (const l of lights) {
        l.shadow.dispose();
        l.dispose();
      }
    },
  };
}
