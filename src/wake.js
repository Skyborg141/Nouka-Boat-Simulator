// A boat's wake: a foam ribbon laid on the water behind the stern. Its two arms spread out in a V
// (wider the faster you go), the propeller churns the middle, and the whole trail fades with age
// while riding up and down on the same waves the water shader draws.
import * as THREE from "three";
import { waveHeight } from "./water.js";

export function makeWake(scene, T, { samples = 150, step = 0.6, maxAge = 10 } = {}) {
  const N = samples;
  const pos = new Float32Array(N * 2 * 3), side = new Float32Array(N * 2), age = new Float32Array(N * 2), spd = new Float32Array(N * 2), wid = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { side[i * 2] = 0; side[i * 2 + 1] = 1; }
  const idx = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
  g.setAttribute("aAge", new THREE.BufferAttribute(age, 1));
  g.setAttribute("aSpeed", new THREE.BufferAttribute(spd, 1));
  g.setAttribute("aWidth", new THREE.BufferAttribute(wid, 1));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uNoise: { value: null }, uLight: { value: 1 }, uTime: { value: 0 }, uMaxAge: { value: maxAge } }]),
    transparent: true, depthWrite: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `attribute float aSide; attribute float aAge; attribute float aSpeed; attribute float aWidth;
      varying float vU; varying float vAge; varying float vSpeed; varying vec2 vW; varying float vWidth;
      #include <fog_pars_vertex>
      void main() {
        vU = aSide; vAge = aAge; vSpeed = aSpeed; vW = position.xz; vWidth = aWidth;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D uNoise; uniform float uLight; uniform float uTime; uniform float uMaxAge;
      varying float vU; varying float vAge; varying float vSpeed; varying vec2 vW; varying float vWidth;
      #include <fog_pars_fragment>
      void main() {
        float k = clamp(vAge / uMaxAge, 0.0, 1.0);
        float n = texture2D(uNoise, vW * 0.21 + vec2(0.0, uTime * 0.02)).r;
        float n2 = texture2D(uNoise, vW * 0.53 - vec2(uTime * 0.03, 0.0)).g;
        // Two thin arms at the edges of the V (in metres), and the churned water right behind the propeller
        float edgeM = min(vU, 1.0 - vU) * 2.0 * vWidth;
        float armW = 0.35 + k * 1.2;
        float arms = smoothstep(armW, 0.0, edgeM) * (0.55 + 0.45 * smoothstep(0.0, 0.25, edgeM));
        float midM = abs(vU - 0.5) * 2.0 * vWidth;
        float mid = smoothstep(0.55 + k * 1.5, 0.0, midM) * (1.0 - smoothstep(0.0, 0.3, k)) * 0.8;
        float streaks = smoothstep(0.42, 0.8, n * 0.7 + n2 * 0.5 + 0.05 - k * 0.25);
        float foam = (arms * 0.9 + mid) * streaks + mid * 0.12;
        float a = foam * pow(1.0 - k, 1.4) * smoothstep(0.5, 3.0, vSpeed) * 0.65;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.9, 0.94, 0.94) * uLight, a);
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.uNoise.value = T.waterNormal;
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  scene.add(mesh);

  // Trail samples, newest first: where the stern was, which way was "right", how old, how fast
  const S = [];
  let travelled = 0;
  return {
    mesh,
    clear() { S.length = 0; travelled = 0; },
    update(dt, t, { x, z, fx, fz, speed, half, beam }, amp, light, visible = true) {
      mesh.visible = visible;
      if (!visible) return;
      const sx = x - fx * half, sz = z - fz * half, v = Math.abs(speed);
      travelled += v * dt;
      if (travelled >= step && v > 0.6) {
        travelled = 0;
        S.unshift({ x: sx, z: sz, rx: fz, rz: -fx, age: 0, speed: v, beam });
        if (S.length > N - 1) S.length = N - 1;
      }
      for (const s of S) s.age += dt;
      while (S.length && S[S.length - 1].age > maxAge) S.pop();
      // Head of the ribbon stays glued to the stern
      const head = { x: sx, z: sz, rx: fz, rz: -fx, age: 0, speed: v, beam };
      const all = [head, ...S];
      for (let i = 0; i < N; i++) {
        const s = all[Math.min(i, all.length - 1)];
        const dead = i >= all.length;
        const w = s.beam * 0.5 + s.age * Math.min(s.speed, 14) * 0.34;
        for (const k of [0, 1]) {
          const j = (i * 2 + k) * 3, sg = k ? -1 : 1;
          const px = s.x + s.rx * w * sg, pz = s.z + s.rz * w * sg;
          pos[j] = px; pos[j + 1] = waveHeight(px, pz, t, amp) + 0.07; pos[j + 2] = pz;
          wid[i * 2 + k] = w;
          age[i * 2 + k] = dead ? maxAge : s.age;
          spd[i * 2 + k] = s.speed;
        }
      }
      for (const n of ["position", "aAge", "aSpeed", "aWidth"]) g.attributes[n].needsUpdate = true;
      mat.uniforms.uLight.value = light;
      mat.uniforms.uTime.value = t;
    },
  };
}
