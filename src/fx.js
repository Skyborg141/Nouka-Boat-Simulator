// Extra realism: drifting cloud shadows, mirror reflections on the river, and a final lens pass
// (rain drops running down the lens, sun shafts, vignette and a little colour grading).
import * as THREE from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

// ---------------------------------------------------------------- Cloud shadows
// Shared by every material that gets them; main.js drifts the offset with the wind.
export const cloudU = { uCloudTex: { value: null }, uCloudOff: { value: new THREE.Vector2() }, uCloudAmt: { value: 0 } };

// Dims only the direct sunlight (not the sky light) where a cloud passes overhead
export function addCloudShadow(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, cloudU);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCsW;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        {
          vec4 csw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            csw = instanceMatrix * csw;
          #endif
          vCsW = (modelMatrix * csw).xz;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCsW; uniform sampler2D uCloudTex; uniform vec2 uCloudOff; uniform float uCloudAmt;")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        if (uCloudAmt > 0.001) {
          float cov = texture2D(uCloudTex, vCsW * 0.0021 + uCloudOff).r;
          float cs = 1.0 - uCloudAmt * smoothstep(0.45, 0.66, cov);
          reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs;
        }`);
  };
  // Every wrapped material compiles its own program (the wrapper's source text alone can't tell them apart)
  material.customProgramCacheKey = () => material.uuid;
  return material;
}

// ---------------------------------------------------------------- River reflections
// The scene is drawn a second time from a camera mirrored under the water surface (at reduced
// resolution); the water shader samples it, rippled by the waves, weighted by the Fresnel angle.
export function createReflection(renderer, scene, camera, water) {
  const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType });
  rt.texture.generateMipmaps = false;
  const mirror = new THREE.PerspectiveCamera();
  mirror.layers.set(0); // grass and other tiny things (layer 1) are left out of the reflection
  const n = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), camPos = new THREE.Vector3(), rot = new THREE.Matrix4();
  const look = new THREE.Vector3(), target = new THREE.Vector3(), view = new THREE.Vector3();
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const tm = new THREE.Matrix4();
  const u = water.userData.uniforms;
  u.uRefl.value = rt.texture;
  let scale = 0.5, on = true;
  function resize() {
    const w = Math.max(2, Math.round(innerWidth * renderer.getPixelRatio() * scale)), h = Math.max(2, Math.round(innerHeight * renderer.getPixelRatio() * scale));
    rt.setSize(w, h);
  }
  resize();
  return {
    resize,
    set quality(q) { on = q !== "low"; scale = q === "high" ? 0.5 : 0.33; resize(); u.uReflAmt.value = on ? 1 : 0; },
    render(waterY = 0) {
      if (!on) return;
      P.set(camera.position.x, waterY, camera.position.z);
      camPos.setFromMatrixPosition(camera.matrixWorld);
      view.subVectors(P, camPos);
      if (view.dot(n) > 0) return; // camera under the surface
      view.reflect(n).negate().add(P);
      rot.extractRotation(camera.matrixWorld);
      look.set(0, 0, -1).applyMatrix4(rot).add(camPos);
      target.subVectors(P, look).reflect(n).negate().add(P);
      mirror.position.copy(view);
      mirror.up.set(0, 1, 0).applyMatrix4(rot).reflect(n);
      mirror.lookAt(target);
      mirror.far = camera.far;
      mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      tm.multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
      u.uReflMat.value.copy(tm);
      // Oblique near plane = the water surface, so nothing under the water shows up in the mirror
      plane.setFromNormalAndCoplanarPoint(n, P).applyMatrix4(mirror.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const pm = mirror.projectionMatrix.elements;
      q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
      q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
      q.z = -1; q.w = (1 + pm[10]) / pm[14];
      clip.multiplyScalar(2 / clip.dot(q));
      pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1 - 0.003; pm[14] = clip.w;
      mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
      // Draw (without the water itself, and without redrawing the shadow maps)
      const vis = water.visible, au = renderer.shadowMap.autoUpdate, prevRT = renderer.getRenderTarget();
      water.visible = false; renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, mirror);
      renderer.setRenderTarget(prevRT);
      water.visible = vis; renderer.shadowMap.autoUpdate = au;
    },
  };
}

// ---------------------------------------------------------------- Lens pass
export function createLensPass() {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
      uRain: { value: 0 }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunAmt: { value: 0 }, uShafts: { value: 1 },
      uVignette: { value: 0.32 }, uSat: { value: 1.05 }, uTint: { value: new THREE.Vector3(1, 1, 1) },
    },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime; uniform float uRain;
      uniform vec2 uSun; uniform float uSunAmt; uniform float uShafts; uniform float uVignette; uniform float uSat; uniform vec3 uTint;
      varying vec2 vUv;
      float h(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
      // Rain drops on the lens: each grid cell may hold a drop that slowly slides down, then a new one forms
      vec2 drops(vec2 uv, float scale, float speed, out float edge) {
        vec2 a = vec2(uRes.x / uRes.y, 1.0);
        vec2 st = uv * a * scale;
        st.y += uTime * 0.02 * speed;
        vec2 id = floor(st), f = fract(st) - 0.5;
        float r1 = h(id), r2 = h(id + 7.1), r3 = h(id + 3.3);
        float life = fract(uTime * (0.08 + r3 * 0.1) * speed + r1);
        vec2 c = vec2((r2 - 0.5) * 0.55, 0.3 - life * life * 0.8);
        float rad = 0.12 + r3 * 0.16;
        vec2 d = (f - c) * vec2(1.0, 0.85);
        float dist = length(d);
        float present = step(r1, uRain * 0.85) * smoothstep(1.0, 0.85, life) * smoothstep(0.0, 0.08, life);
        float m = smoothstep(rad, rad * 0.6, dist) * present;
        edge = smoothstep(rad * 0.55, rad, dist) * m;
        return d / rad * m;
      }
      void main() {
        vec2 uv = vUv;
        // Lens drops bend the image behind them
        if (uRain > 0.01) {
          float e1, e2;
          vec2 o = drops(uv, 7.0, 1.0, e1) * 0.018 + drops(uv + 0.37, 15.0, 1.6, e2) * 0.008;
          uv -= o;
          vec3 c = texture2D(tDiffuse, uv).rgb;
          c += (e1 + e2 * 0.6) * 0.06;
          gl_FragColor = vec4(c, 1.0);
        } else gl_FragColor = texture2D(tDiffuse, uv);
        vec3 col = gl_FragColor.rgb;
        // Sun shafts: smear the brightest light outward from the sun across the screen
        if (uSunAmt > 0.01 && uShafts > 0.5) {
          vec2 dir = (uSun - vUv) / 26.0;
          vec2 p = vUv; float decay = 1.0; vec3 acc = vec3(0.0);
          for (int i = 0; i < 26; i++) {
            p += dir;
            vec3 s = texture2D(tDiffuse, p).rgb;
            float sl = dot(s, vec3(0.2126, 0.7152, 0.0722));
            acc += s * (max(sl - 2.2, 0.0) / max(sl, 0.001)) * decay;
            decay *= 0.92;
          }
          float nearSun = smoothstep(0.9, 0.0, length((uSun - vUv) * vec2(uRes.x / uRes.y, 1.0)));
          col += min(acc * 0.035, vec3(0.6)) * uSunAmt * nearSun * vec3(1.0, 0.88, 0.7);
        }
        // Gentle grade: saturation, tint and a soft vignette
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, uSat) * uTint;
        float v = smoothstep(0.95, 0.25, length((vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0)) * 0.95);
        col *= mix(1.0, v, uVignette);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  return pass;
}
