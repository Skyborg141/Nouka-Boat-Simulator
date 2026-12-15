// River water: Gerstner waves (stronger with wind), flowing detail ripples, rain rings,
// muddy shallows near the banks and sky reflections from the environment map.
import * as THREE from "three";
import { riverX, riverHalfWidth } from "./world.js";

// [dirX, dirZ, wavelength m, steepness]
const WAVES = [
  [0.9, 0.44, 9.0, 0.22],
  [-0.35, 0.94, 5.5, 0.18],
  [0.62, -0.78, 3.4, 0.14],
  [-0.85, -0.53, 14.0, 0.12],
];

// Same waves on the CPU, for the boat (vertical part only)
export function waveHeight(x, z, t, amp) {
  let y = 0;
  for (const [dx, dz, L, s] of WAVES) {
    const l = Math.hypot(dx, dz), k = (2 * Math.PI) / L, c = Math.sqrt(9.8 / k);
    const f = k * ((dx / l) * x + (dz / l) * z - c * t);
    y += (s * amp / k) * Math.sin(f);
  }
  return y;
}

const glslWaves = WAVES.map(([dx, dz, L, s]) => {
  const l = Math.hypot(dx, dz);
  return `wave(vec2(${(dx / l).toFixed(4)}, ${(dz / l).toFixed(4)}), ${L.toFixed(2)}, ${s.toFixed(3)}, p, P, T, B);`;
}).join("\n");

export function buildWater(T) {
  const geo = new THREE.PlaneGeometry(240, 900, 140, 520);
  geo.rotateX(-Math.PI / 2);
  const uniforms = {
    uTime: { value: 0 }, uAmp: { value: 0.2 }, uRain: { value: 0 }, uFlow: { value: 0.6 },
    uNormal: { value: T.waterNormal }, uDetail: { value: 0.35 }, uLight: { value: 1 },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0x22412f, roughness: 0.07, metalness: 0.0, envMapIntensity: 1.0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const riverGlsl = `
      float riverX(float z) { return 26.0 * sin(z * 0.0105) + 11.0 * sin(z * 0.027 + 1.3); }
      float riverSlope(float z) { return 26.0 * 0.0105 * cos(z * 0.0105) + 11.0 * 0.027 * cos(z * 0.027 + 1.3); }
      float riverHalf(float z) { return 27.0 + 6.0 * sin(z * 0.019 + 0.7); }
    `;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float uTime; uniform float uAmp;
        varying vec3 vWPos; varying float vEdge; varying float vCrest;
        ${riverGlsl}
        void wave(vec2 d, float L, float s, vec2 p0, inout vec3 P, inout vec3 Tn, inout vec3 Bn) {
          float k = 6.2831853 / L; float c = sqrt(9.8 / k);
          float st = s * uAmp; float a = st / k;
          float f = k * (dot(d, p0) - c * uTime);
          float sf = sin(f), cf = cos(f);
          P += vec3(d.x * a * cf, a * sf, d.y * a * cf);
          Tn += vec3(-d.x * d.x * st * sf, d.x * st * cf, -d.x * d.y * st * sf);
          Bn += vec3(-d.x * d.y * st * sf, d.y * st * cf, -d.y * d.y * st * sf);
        }`)
      .replace("#include <beginnormal_vertex>", `
        vec3 wp0 = (modelMatrix * vec4(position, 1.0)).xyz;
        vec2 p = wp0.xz;
        vec3 P = vec3(0.0); vec3 T = vec3(1.0, 0.0, 0.0); vec3 B = vec3(0.0, 0.0, 1.0);
        ${glslWaves}
        vec3 objectNormal = normalize(cross(B, T));
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(1.0, 0.0, 0.0);
        #endif`)
      .replace("#include <begin_vertex>", `
        vec3 transformed = vec3(position) + P;
        vWPos = wp0 + P;
        float d = abs(p.x - riverX(p.y)) / sqrt(1.0 + pow(riverSlope(p.y), 2.0));
        vEdge = d / riverHalf(p.y);
        vCrest = P.y / max(uAmp, 0.05);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uTime; uniform float uRain; uniform float uFlow; uniform sampler2D uNormal; uniform float uDetail; uniform float uAmp;
        varying vec3 vWPos; varying float vEdge; varying float vCrest;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        // Expanding rain rings: gradient added to the surface normal
        vec2 ripples(vec2 p, float cellSize, float t) {
          vec2 g = vec2(0.0);
          vec2 cell = floor(p / cellSize);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 c = cell + vec2(float(i), float(j));
            float r1 = h21(c), r2 = h21(c + 17.3), r3 = h21(c + 41.1);
            vec2 center = (c + vec2(r1, r2)) * cellSize;
            float life = fract(t * (0.9 + r3 * 0.6) + r3);
            vec2 dv = p - center; float dist = length(dv);
            float radius = life * cellSize * 0.9;
            float ring = sin(clamp((dist - radius) * 14.0, -3.1416, 3.1416)) * (1.0 - life) * smoothstep(radius + 0.25, radius, dist) * smoothstep(radius - 0.35, radius - 0.05, dist);
            g += (dist > 0.001 ? dv / dist : vec2(0.0)) * ring;
          }
          return g;
        }`)
      .replace("#include <normal_fragment_maps>", `
        // Flowing detail (downstream is +z)
        vec2 wuv = vWPos.xz * 0.045;
        vec3 n1 = texture2D(uNormal, wuv + vec2(0.0, -uTime * 0.025 * uFlow)).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormal, wuv * 2.3 + vec2(uTime * 0.013, -uTime * 0.05 * uFlow)).xyz * 2.0 - 1.0;
        vec2 slope = (n1.xy + n2.xy) * uDetail * (0.6 + uAmp);
        if (uRain > 0.01) slope += (ripples(vWPos.xz, 1.1, uTime) + ripples(vWPos.xz + 3.7, 0.7, uTime * 1.3)) * 0.55 * uRain;
        vec3 vT = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        vec3 vB = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
        normal = normalize(normal - vT * slope.x - vB * slope.y);`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Muddy, lighter water in the shallows; foam where water meets the bank and on storm crests
        float shallow = smoothstep(0.55, 1.0, vEdge);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.19, 0.11), shallow * 0.75);
        float n = texture2D(uNormal, vWPos.xz * 0.11 + uTime * 0.01).x;
        float foam = smoothstep(0.93, 1.0, vEdge + n * 0.05) + smoothstep(0.55, 0.95, vCrest + n * 0.4) * smoothstep(0.45, 0.8, uAmp);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75), clamp(foam, 0.0, 1.0) * 0.6);`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.2, uRain * 0.6 + shallow * 0.15);`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.uniforms = uniforms;
  return mesh;
}
