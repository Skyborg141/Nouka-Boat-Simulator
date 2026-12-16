// River water: Gerstner waves (stronger with wind), flowing detail ripples, rain rings,
// muddy shallows near the banks and sky reflections from the environment map.
// The water surface travels with the boat: fine squares close by, growing toward the horizon.
import * as THREE from "three";
import { riverHalfWidth } from "./world.js";
import { addCloudShadow } from "./fx.js";

const FINE = 1.6, FINE_HALF = 150, FAR = 2700, GROW = 1.14;
function axis() {
  const pos = [0];
  for (let x = FINE; x <= FINE_HALF; x += FINE) pos.push(x);
  let x = pos[pos.length - 1], step = FINE;
  while (x < FAR) { step *= GROW; x += step; pos.push(Math.min(x, FAR)); }
  return [...pos.slice(1).reverse().map((v) => -v), ...pos];
}
// The river's width along z lives in a small texture the shader reads, refreshed as you travel
const WTEX = 1024, WSTEP = 8;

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
  const ax = axis(), n = ax.length;
  const pos = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 3; pos[k] = ax[i]; pos[k + 2] = ax[j]; }
  const idx = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + n; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), FAR * 1.5);
  const wdata = new Float32Array(WTEX);
  const wtex = new THREE.DataTexture(wdata, WTEX, 1, THREE.RedFormat, THREE.FloatType);
  wtex.minFilter = wtex.magFilter = THREE.NearestFilter;
  const uniforms = {
    uTime: { value: 0 }, uAmp: { value: 0.2 }, uRain: { value: 0 }, uFlow: { value: 0.6 },
    uNormal: { value: T.waterNormal }, uDetail: { value: 0.35 }, uLight: { value: 1 },
    uWidth: { value: wtex }, uWidthZ0: { value: 0 },
    uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflAmt: { value: 0 },
  };
  let wz0 = NaN;
  function refreshWidth(z) {
    wz0 = Math.round((z - (WTEX * WSTEP) / 2) / WSTEP) * WSTEP;
    for (let i = 0; i < WTEX; i++) wdata[i] = riverHalfWidth(wz0 + i * WSTEP);
    wtex.needsUpdate = true;
    uniforms.uWidthZ0.value = wz0;
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x22412f, roughness: 0.07, metalness: 0.0, envMapIntensity: 1.0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const riverGlsl = `
      float riverX(float z) { return 26.0 * sin(z * 0.0105) + 11.0 * sin(z * 0.027 + 1.3); }
      float riverSlope(float z) { return 26.0 * 0.0105 * cos(z * 0.0105) + 11.0 * 0.027 * cos(z * 0.027 + 1.3); }
      uniform sampler2D uWidth; uniform float uWidthZ0;
      float riverHalf(float z) {
        float f = clamp((z - uWidthZ0) / ${WSTEP.toFixed(1)}, 0.0, ${(WTEX - 1.001).toFixed(3)});
        int i = int(floor(f));
        return mix(texelFetch(uWidth, ivec2(i, 0), 0).r, texelFetch(uWidth, ivec2(min(i + 1, ${WTEX - 1}), 0), 0).r, fract(f));
      }
    `;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float uTime; uniform float uAmp;
        varying vec3 vWPos; varying float vEdge; varying float vCrest; varying vec3 vWaveN;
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
        vWaveN = objectNormal;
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
        uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflAmt;
        varying vec3 vWPos; varying float vEdge; varying float vCrest; varying vec3 vWaveN;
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
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        if (vEdge > 1.6) discard; // far outside the river: that's land (or nothing)`)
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
      .replace("#include <opaque_fragment>", `
        // Mirror reflection of the banks, trees, boats and sky, broken up by the waves
        if (uReflAmt > 0.0) {
          vec4 rc = uReflMat * vec4(vWPos.x, 0.0, vWPos.z, 1.0);
          vec2 ruv = rc.xy / rc.w + vWaveN.xz * 0.06 + slope * 0.05;
          vec3 refl = texture2D(uRefl, clamp(ruv, 0.001, 0.999)).rgb;
          float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 5.0);
          float k = clamp(fres * 1.15, 0.0, 0.95) * uReflAmt * (1.0 - smoothstep(0.85, 1.0, vEdge) * 0.6);
          outgoingLight = mix(outgoingLight, refl * 0.92, k);
        }
        #include <opaque_fragment>`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.2, uRain * 0.6 + shallow * 0.15);`);
  };
  addCloudShadow(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 2; // after the boats' invisible lids, so the river never shows inside a hull
  mesh.userData.uniforms = uniforms;
  // Keep the surface under the boat (snapped to the fine grid so near waves don't swim)
  mesh.userData.follow = (p) => {
    mesh.position.set(Math.round(p.x / FINE) * FINE, 0, Math.round(p.z / FINE) * FINE);
    if (!(Math.abs(p.z - (wz0 + (WTEX * WSTEP) / 2)) < (WTEX * WSTEP) / 2 - FAR - 200)) refreshWidth(p.z);
  };
  return mesh;
}
