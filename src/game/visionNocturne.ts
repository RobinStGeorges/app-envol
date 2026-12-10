// Vision nocturne de la chouette : la nuit, elle voit devant elle comme avec une lampe torche.
// Post-traitement en plein écran, centré sur le regard (le centre de l'image) :
//   - le cœur : on y voit comme en plein jour (image éclaircie, teinte bleue de la nuit neutralisée) ;
//   - l'anneau du milieu : on y voit bien, un peu moins clair ;
//   - le bord : formes et reliefs seulement ;
// au-delà, la nuit normale, un peu assombrie pour faire ressortir le cône. Bords doux. Éteint le jour.
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Rayons des cercles (en hauteur d'écran) et gain de lumière que chacun ajoute (le cœur cumule les trois). */
export const VISION = {
  rings: [
    { radius: 0.17, soft: 0.06, gain: 2.4 },
    { radius: 0.31, soft: 0.08, gain: 1.4 },
    { radius: 0.48, soft: 0.14, gain: 0.7 },
  ],
  /** Assombrissement hors du cône (0 = aucun). */
  outside: 0.2,
  /** Relèvement des zones sombres au cœur (gain maximal pour un pixel presque noir). */
  lift: 14,
  /** Lampes (cônes de lumière depuis l'œil) : lumière au cœur, en unités de la lumière de jour. */
  light: 3.2,
};
const TOTAL = VISION.rings.reduce((s, r) => s + r.gain, 0);

/** Force de la vision nocturne (0 de jour, 1 en pleine nuit), selon la lumière du jour (0..1). Pure. */
export function nightVisionLevel(daylight: number): number {
  const k = Math.min(1, Math.max(0, (0.6 - daylight) / 0.5));
  return k * k * (3 - 2 * k);
}

/**
 * Force de la vision (0..1) à une distance `d` du centre (en hauteur d'écran) : 1 au cœur, environ la moitié
 * dans l'anneau du milieu, un peu au bord, 0 au-delà. Même calcul que le shader. Pure (testée).
 */
export function visionMask(d: number): number {
  let g = 0;
  for (const r of VISION.rings) {
    const t = Math.min(1, Math.max(0, (d - (r.radius - r.soft)) / r.soft));
    g += r.gain * (1 - t * t * (3 - 2 * t));
  }
  return Math.min(1, g / TOTAL);
}

/** Luminosité perçue à travers la vision : un pixel sombre `L` (linéaire) devient… Pure (testée). */
export function visionLift(L: number, mask: number): number {
  const k = Math.min(1, Math.max(0, (L - 0.003) / 0.027));
  const G = 1 + VISION.lift * mask * (1 - 0.88 * k * k * (3 - 2 * k));
  const Lt = (0.42 * (L * G)) / (L * G + 0.12);
  return L + (Lt - L) * mask;
}

const glslRings = VISION.rings
  .map(
    (r) =>
      `g += ${r.gain.toFixed(3)} * (1.0 - smoothstep(${(r.radius - r.soft).toFixed(3)}, ${r.radius.toFixed(3)}, d));`,
  )
  .join('\n      ');

/** Passe de post-traitement (à placer avant la sortie, sur l'image en couleurs linéaires). */
export function createVisionPass(): ShaderPass & { uniforms: { uLevel: { value: number }; uAspect: { value: number } } } {
  const pass = new ShaderPass({
    name: 'VisionNocturne',
    uniforms: { tDiffuse: { value: null }, uLevel: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float uLevel; uniform float uAspect; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        float d = length(p);
        float g = 0.0;
      ${glslRings}
        float outside = d > ${VISION.rings[2].radius.toFixed(3)} ? ${VISION.outside.toFixed(3)} * smoothstep(${VISION.rings[2].radius.toFixed(3)}, ${(VISION.rings[2].radius + 0.15).toFixed(3)}, d) : 0.0;
        // Les zones sombres sont relevées beaucoup plus que les claires (comme l'œil de la chouette qui
        // s'adapte) : le sol noir redevient lisible sans que le ciel ne devienne une tache laiteuse.
        float m = clamp(g / ${TOTAL.toFixed(3)}, 0.0, 1.0) * uLevel;
        float L = max(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-5);
        // Le ciel et la brume (déjà plus clairs) sont moins relevés que le sol : le contraste reste naturel.
        float G = 1.0 + ${VISION.lift.toFixed(1)} * m * mix(1.0, 0.12, smoothstep(0.003, 0.03, L));
        float Lt = 0.42 * (L * G) / (L * G + 0.12);
        float scale = mix(1.0, Lt / L, m) * (1.0 - uLevel * outside);
        // Au cœur, la lumière bleutée de la nuit redevient neutre (couleurs du jour).
        float core = uLevel * (1.0 - smoothstep(${(VISION.rings[1].radius - VISION.rings[1].soft).toFixed(3)}, ${VISION.rings[1].radius.toFixed(3)}, d));
        vec3 col = c.rgb * scale;
        col *= mix(vec3(1.0), vec3(1.2, 1.07, 0.78), core);
        gl_FragColor = vec4(col, c.a);
      }`,
  });
  return pass as ShaderPass & { uniforms: { uLevel: { value: number }; uAspect: { value: number } } };
}

/**
 * Lumière « de jour » dans les cônes : trois projecteurs partent de la caméra (l'œil) dans l'axe du regard,
 * donc leurs cercles restent centrés à l'écran. Ils redonnent aux surfaces leurs vraies couleurs ; la passe
 * d'image ci-dessus relève en plus ce que la lumière rasante n'atteint pas. Toujours présents (intensité 0
 * le jour) : ajouter ou retirer une lumière forcerait la recompilation de tous les matériaux.
 */
export function buildVisionLights(scene: THREE.Scene, opts: { realistic: boolean }) {
  const shares = [0.5, 0.3, 0.2];
  const lights = VISION.rings.map((r, i) => {
    // Demi-angle tel que le cercle couvre r.radius de la hauteur d'écran (fov vertical ≈ 70° → tan ≈ 0.7).
    const angle = Math.atan(r.radius * 2 * 0.7);
    const l = new THREE.SpotLight(i === 0 ? '#fffaf0' : i === 1 ? '#e8eeff' : '#c4cfff', 0, 0, angle, (r.soft / r.radius) * 1.6, 0);
    l.castShadow = false;
    scene.add(l, l.target);
    return { l, share: shares[i] };
  });
  const k = VISION.light * (opts.realistic ? 1.6 : 1);
  return {
    update(camera: THREE.Camera, level: number) {
      for (const { l, share } of lights) {
        l.intensity = k * share * level;
        camera.getWorldPosition(l.position);
        camera.getWorldDirection(l.target.position).multiplyScalar(50).add(l.position);
        l.target.updateMatrixWorld();
      }
    },
    dispose() {
      for (const { l } of lights) {
        scene.remove(l, l.target);
        l.dispose();
      }
    },
  };
}
