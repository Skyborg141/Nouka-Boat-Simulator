// One sky dome does it all: day/night colours, sunrise glow, sun and moon, stars,
// clouds (coverage and darkness follow the weather), overcast grey, lightning flashes,
// and horizon haze that matches the fog so the land blends into the sky.
import * as THREE from "three";

const vert = `
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
    vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }`;

const frag = `
  uniform vec3 uSun; uniform vec3 uMoon; uniform float uTime;
  uniform float uDay; uniform float uDusk; uniform float uCloud; uniform float uCloudDark;
  uniform float uOvercast; uniform float uHaze; uniform vec3 uFogColor; uniform float uFlash; uniform vec2 uWind;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }

  void main() {
    vec3 d = normalize(vDir);
    float h = max(d.y, -0.2);
    float sunUp = clamp(uSun.y * 4.0 + 0.3, 0.0, 1.0);

    // Base gradient for day and night, warm band near the sun at dusk
    vec3 dayZen = vec3(0.13, 0.33, 0.75), dayHor = vec3(0.6, 0.76, 0.92);
    vec3 nightZen = vec3(0.004, 0.008, 0.025), nightHor = vec3(0.025, 0.04, 0.075);
    float g = pow(clamp(h, 0.0, 1.0), 0.45);
    vec3 col = mix(mix(nightHor, dayHor, uDay), mix(nightZen, dayZen, uDay), g);
    float sunAmt = max(dot(d, uSun), 0.0);
    vec3 dusk = vec3(1.0, 0.42, 0.14);
    col = mix(col, dusk * (0.6 + uDay * 0.6), uDusk * pow(sunAmt, 3.0) * (1.0 - g * 0.8) * 0.9);
    col += dusk * uDusk * 0.18 * (1.0 - g);

    // Overcast: flat grey that is darker in storms
    vec3 grey = mix(vec3(0.02, 0.025, 0.03), vec3(0.58, 0.6, 0.63), uDay) * (1.0 - uCloudDark * 0.68);
    col = mix(col, grey, uOvercast);

    // Stars (fade with daylight and cloud)
    vec3 sd = d * 220.0;
    float star = step(0.9975, hash3(floor(sd))) * smoothstep(0.0, 0.25, h);
    float tw = 0.6 + 0.4 * sin(uTime * 3.0 + hash3(floor(sd)) * 40.0);
    col += vec3(0.9, 0.95, 1.0) * star * tw * 2.2 * (1.0 - uDay) * (1.0 - uOvercast) * (1.0 - uCloud * 0.8);

    // Sun disc and glow
    float sunVis = (1.0 - uOvercast * 0.85);
    col += vec3(1.0, 0.92, 0.75) * pow(sunAmt, 900.0) * 60.0 * sunUp * sunVis;
    col += vec3(1.0, 0.75, 0.45) * pow(sunAmt, 12.0) * 0.45 * sunUp * sunVis;

    // Moon disc and halo
    float moonAmt = max(dot(d, uMoon), 0.0);
    float moonUp = clamp(uMoon.y * 4.0 + 0.2, 0.0, 1.0) * (1.0 - uDay);
    col += vec3(0.85, 0.9, 1.0) * smoothstep(0.99955, 0.9997, moonAmt) * 3.5 * moonUp * (1.0 - uOvercast * 0.9);
    col += vec3(0.4, 0.5, 0.7) * pow(moonAmt, 60.0) * 0.25 * moonUp * (1.0 - uOvercast * 0.7);

    // Clouds on a plane high above, drifting with the wind
    if (d.y > 0.0) {
      vec2 uv = d.xz / (d.y + 0.12) * 1.6 + uWind * uTime * 0.004;
      float n = fbm(uv);
      float cover = mix(0.62, 0.22, uCloud);
      float dens = smoothstep(cover, cover + 0.28, n);
      float detail = fbm(uv * 3.0 + 5.0);
      // Lit edges toward the sun, darker bellies in storms
      vec3 lit = mix(vec3(0.05, 0.06, 0.08), vec3(1.0, 0.98, 0.95), uDay) + dusk * uDusk * 0.6;
      vec3 shade = mix(vec3(0.02, 0.025, 0.035), vec3(0.55, 0.58, 0.64), uDay) * (1.0 - uCloudDark * 0.65);
      vec3 cc = mix(lit, shade, clamp(dens * 0.9 + detail * 0.3 + uCloudDark * 0.4, 0.0, 1.0));
      cc += vec3(1.0, 0.8, 0.55) * pow(sunAmt, 8.0) * 0.5 * sunUp * (1.0 - dens * 0.6);
      float fade = smoothstep(0.0, 0.25, d.y);
      col = mix(col, cc, dens * fade * 0.95);
    }

    // Lightning lights the whole sky
    col += vec3(0.7, 0.75, 1.0) * uFlash * (0.6 + 0.4 * g);

    // Horizon haze that matches the scene fog
    float hz = 1.0 - smoothstep(-0.05, mix(0.12, 0.6, uHaze), d.y);
    col = mix(col, uFogColor, clamp(hz * (0.35 + uHaze * 0.65), 0.0, 1.0));
    if (d.y < 0.0) col = mix(col, uFogColor, 0.9);

    gl_FragColor = vec4(col, 1.0);
  }`;

export function buildSky() {
  const uniforms = {
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uTime: { value: 0 },
    uDay: { value: 1 }, uDusk: { value: 0 }, uCloud: { value: 0.3 }, uCloudDark: { value: 0 }, uOvercast: { value: 0 },
    uHaze: { value: 0 }, uFogColor: { value: new THREE.Color() }, uFlash: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0.3) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  // A second dome (sharing the material) lives in its own scene to make the reflection/ambient map
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(mesh.geometry, mat));
  return { mesh, uniforms, envScene };
}
