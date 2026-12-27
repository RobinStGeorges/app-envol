// Eau du mode réaliste : reflet du ciel du moment (Fresnel), vaguelettes à trois échelles qui s'apaisent au loin,
// fond visible près du bord, eau de plus en plus sombre au large, écume qui va et vient sur la plage.
import * as THREE from 'three';

export function waterMaterial(o: { sea: boolean; normal: THREE.Texture; noise: THREE.Texture; depth: THREE.Texture; size: number; uTime: { value: number } }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.08, metalness: 0, transparent: true, envMapIntensity: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tVague: { value: o.normal },
      tBruit: { value: o.noise },
      tFond: { value: o.depth },
      uCote: { value: o.size },
      uTime: o.uTime,
      uMer: { value: o.sea ? 1 : 0 },
      uCreux: { value: new THREE.Color(o.sea ? '#093440' : '#10261f') },
      uClair: { value: new THREE.Color(o.sea ? '#2c7a78' : '#3c4a2e') },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWPos; uniform sampler2D tVague; uniform sampler2D tBruit; uniform sampler2D tFond; uniform float uCote; uniform float uTime; uniform float uMer; uniform vec3 uCreux; uniform vec3 uClair;\nfloat ecume; float eauLoin;',
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wp = vWPos.xz;
        eauLoin = distance(vWPos, cameraPosition);
        float fond = texture2D(tFond, clamp(wp / uCote + 0.5, 0.0, 1.0)).r * 6.0;
        float v = clamp(dot(normalize(cameraPosition - vWPos), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
        float trajet = fond / max(v, 0.25);
        diffuseColor.rgb = mix(uClair, uCreux, 1.0 - exp(-fond * 0.55));
        float opaque = 1.0 - exp(-trajet * (uMer > 0.5 ? 0.42 : 1.7));
        float fres = 0.02 + 0.98 * pow(1.0 - v, 5.0);
        diffuseColor.a = clamp(max(opaque, fres) + 0.04, 0.0, 1.0);
        // Écume : des lignes qui montent sur la plage, trouées par le bruit.
        ecume = 0.0;
        if (uMer > 0.5) {
          float br = texture2D(tBruit, wp / 9.0 + uTime * 0.006).r;
          float fin = texture2D(tBruit, wp / 6.5 - uTime * 0.011).a * 0.55 + texture2D(tBruit, wp.yx / 3.1 + uTime * 0.013).g * 0.45;
          float ligne = fond + (br - 0.5) * 0.7;
          float vague = fract(ligne * 0.62 + uTime * 0.085);
          ecume = smoothstep(0.86, 0.97, vague) * (1.0 - smoothstep(0.9, 2.6, ligne)) * smoothstep(0.32, 0.6, fin);
          ecume = max(ecume, (1.0 - smoothstep(0.03, 0.22, ligne + 0.1 * sin(uTime * 0.6))) * smoothstep(0.3, 0.7, fin));
          // Moutons au large
          ecume = max(ecume, smoothstep(0.8, 0.95, texture2D(tBruit, wp / 38.0 + vec2(uTime * 0.012, 0.0)).b * 0.5 + fin * 0.55) * smoothstep(2.5, 5.5, fond) * 0.5);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.92), ecume);
        diffuseColor.a = max(diffuseColor.a, ecume * 0.95);
        `,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.05, 0.24, smoothstep(20.0, 700.0, eauLoin)), 0.9, ecume);')
      .replace(
        '#include <normal_fragment_maps>',
        `{
          vec2 a = texture2D(tVague, wp / 2.7 + uTime * vec2(0.03, 0.021)).xy * 2.0 - 1.0;
          vec2 b = texture2D(tVague, wp.yx / 8.3 - uTime * vec2(0.017, 0.024)).xy * 2.0 - 1.0;
          vec2 c = texture2D(tVague, wp / 41.0 + uTime * vec2(0.006, -0.004)).xy * 2.0 - 1.0;
          float force = (uMer > 0.5 ? 0.2 : 0.085);
          vec2 n2 = (a * 0.5 * (1.0 - smoothstep(12.0, 90.0, eauLoin)) + b * 0.8 * (1.0 - smoothstep(60.0, 420.0, eauLoin)) + c) * force;
          vec3 nW = normalize(vec3(n2.x, 1.0, n2.y));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'eau-realiste';
  return mat;
}
