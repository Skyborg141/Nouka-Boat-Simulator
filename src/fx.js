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

      // ---- Rain on the lens ----
      // A water drop on the glass is a tiny out-of-focus lens: it shows a flipped, shrunken, blurred
      // copy of what's behind it, with a darker rim where light bends away and a faint highlight.
      // d: offset from the drop centre, r: radius (both in screen-height units); seed varies the outline.
      // Returns the sampling offset (xy), coverage (z) and rim darkness (w).
      vec4 bead(vec2 d, float r, float seed) {
        float ang = atan(d.y, d.x);
        // Irregular outline, and heavier (rounder, lower) at the bottom like real hanging water
        float rr = r * (1.0 + 0.11 * sin(ang * 2.0 + seed * 6.3) + 0.06 * sin(ang * 3.0 + seed * 13.0));
        vec2 dd = d * vec2(1.0, d.y < 0.0 ? 0.9 : 1.08);
        float q = length(dd) / rr;
        if (q >= 1.0) return vec4(0.0);
        float m = smoothstep(1.0, 0.72, q);               // soft, defocused edge
        // Tiny droplets are soft specks: only bigger drops show a dark refracting rim
        float rim = smoothstep(0.45, 0.92, q) * m * smoothstep(0.003, 0.014, r);
        m *= mix(0.55, 1.0, smoothstep(0.002, 0.01, r));
        // Inverted, minified view through the drop, plus the refraction of its curved surface
        vec2 off = -d * 2.4 - dd / max(sqrt(1.0 - q * q), 0.25) * rr * 0.35;
        return vec4(off * m, m, rim);
      }
      void addBead(inout vec4 acc, vec4 b) { if (b.z > acc.z) acc = vec4(b.xy, b.z, max(acc.w, b.w)); else acc.w = max(acc.w, b.w * 0.5); }

      // Beads that sit on the glass: they form as the rain hits, stay a while, and dry off
      void staticLayer(inout vec4 acc, vec2 uv, float scale, float rmin, float rmax, float density, float rate, float wiped) {
        float asp = uRes.x / uRes.y;
        vec2 st = vec2(uv.x * asp, uv.y) * scale;
        vec2 id = floor(st), f = fract(st) - 0.5;
        float r1 = h(id), r2 = h(id + 7.13), r3 = h(id + 3.37), r4 = h(id + 9.71);
        float life = fract(uTime * rate * (0.6 + r3) + r1);
        float on = step(r4, density) * smoothstep(0.0, 0.04, life) * smoothstep(1.0, 0.6, life) * (1.0 - wiped);
        if (on <= 0.0) return;
        vec2 c = vec2(r1 - 0.5, r2 - 0.5) * 0.5;
        float rad = mix(rmin, rmax, r3 * r3);            // mostly small, a few big
        vec4 b = bead((f - c) / scale, rad / scale, r2);
        b.z *= on; b.xy *= on; b.w *= on;
        addBead(acc, b);
      }

      // Bigger drops that cling, then slip and run down in a wobbly path, wiping a clear streak
      // through the mist and leaving a line of tiny beads behind. Returns how wiped this point is.
      float runners(inout vec4 acc, vec2 uv, float cols, float seedOff) {
        float asp = uRes.x / uRes.y;
        float x = uv.x * asp * cols / asp;               // columns 1/cols of the screen width wide
        float id = floor(x) + seedOff;
        float r1 = h(vec2(id, 1.3)), r2 = h(vec2(id, 7.7)), r3 = h(vec2(id, 4.1));
        if (r1 > uRain * 0.75) return 0.0;
        // Stick-slip motion: pauses, then a quick lurch (monotone, so it never runs uphill)
        float speed = 0.035 + r2 * 0.05;
        float p = fract(uTime * speed + r3);
        float k = 5.0 + floor(r2 * 4.0);
        float travel = p - sin(p * 6.2832 * k) / (6.2832 * k);
        float yHead = 1.15 - travel * 1.45;
        // The path wobbles as it goes down (a function of height, so the trail follows it)
        #define PATH(y) ((r2 - 0.5) * 0.45 + 0.13 * sin((y) * 17.0 + r1 * 40.0) + 0.05 * sin((y) * 41.0 + r3 * 20.0))
        // The drop moves as one piece (its centre follows the path); the trail follows the path point by point
        vec2 d = vec2((fract(x) - 0.5 - PATH(yHead)) / cols * asp, uv.y - yHead);
        float rh = 0.016 + 0.016 * r3;
        vec4 b = bead(vec2(d.x, d.y * 0.82), rh, r1);
        d.x = (fract(x) - 0.5 - PATH(uv.y)) / cols * asp;
        addBead(acc, b);
        // The trail above the moving drop
        float above = uv.y - yHead;
        float L = 0.18 + 0.3 * r2;
        if (above > 0.0 && above < L) {
          float fade = 1.0 - above / L;
          float wiped = smoothstep(rh * 0.95, rh * 0.4, abs(d.x)) * fade;
          // Tiny beads left behind at fixed spots on the glass
          float n = 70.0;
          float cell = floor(uv.y * n);
          float th = h(vec2(id, cell));
          if (th < 0.55) {
            vec2 td = vec2(d.x + (th - 0.27) * rh * 0.8, fract(uv.y * n) - 0.5) ;
            td.y /= n;
            vec4 tb = bead(td, rh * (0.18 + 0.3 * th) * fade, th);
            addBead(acc, tb);
          }
          return wiped;
        }
        return 0.0;
      }

      // Soft-focus sample: drops on the lens are far out of focus
      vec3 soft(vec2 uv, float r) {
        vec2 px = vec2(r * uRes.y / uRes.x, r);
        return (texture2D(tDiffuse, uv).rgb * 2.0 + texture2D(tDiffuse, uv + vec2(px.x, px.y * 0.5)).rgb + texture2D(tDiffuse, uv + vec2(-px.x, -px.y * 0.5)).rgb
          + texture2D(tDiffuse, uv + vec2(-px.x * 0.5, px.y)).rgb + texture2D(tDiffuse, uv + vec2(px.x * 0.5, -px.y)).rgb) / 6.0;
      }

      void main() {
        vec2 uv = vUv;
        if (uRain > 0.01) {
          vec4 acc = vec4(0.0);
          float wiped = 0.0;
          wiped = max(wiped, runners(acc, uv, 7.0, 0.0));
          wiped = max(wiped, runners(acc, uv + vec2(0.071, 0.0), 11.0, 50.0));
          // A haze of fine droplets that builds up with the rain, wiped where runners pass
          staticLayer(acc, uv, 55.0, 0.08, 0.26, uRain * 0.55, 0.05, wiped);
          staticLayer(acc, uv + 0.21, 30.0, 0.1, 0.3, uRain * 0.38, 0.035, wiped);
          staticLayer(acc, uv + 0.53, 13.0, 0.12, 0.34, uRain * 0.28, 0.025, wiped);
          vec3 base = texture2D(tDiffuse, uv).rgb;
          // Overall, a wet lens softens the picture a little in heavy rain
          base = mix(base, soft(uv, 0.0035), uRain * 0.35 * (1.0 - wiped));
          vec3 c = base;
          if (acc.z > 0.0) {
            vec3 seen = soft(uv + acc.xy, 0.004 + 0.004 * acc.z);
            float lum = dot(seen, vec3(0.2126, 0.7152, 0.0722));
            seen *= 1.06;
            seen *= 1.0 - acc.w * 0.45;                // dark refracting rim
            seen += vec3(0.9, 0.95, 1.0) * acc.w * acc.z * 0.05 * min(lum * 2.0 + 0.1, 1.0);
            c = mix(base, seen, acc.z);
          } else if (acc.w > 0.0) c *= 1.0 - acc.w * 0.2;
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
