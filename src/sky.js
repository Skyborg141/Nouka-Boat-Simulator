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
  uniform float uOvercast; uniform float uHaze; uniform vec3 uFogColor; uniform float uFlash; uniform vec2 uWind; uniform float uRain; uniform float uMirror;
  precision highp sampler3D;
  uniform sampler3D uNoise;
  varying vec3 vDir;

  #if CLOUD_STEPS > 0
  // ---- Volumetric clouds: a 1.4 km thick layer starting 1.5 km up, ray marched ----
  const float CB = 1500.0, CT = 2900.0;
  float cloudDensity(vec3 p, float cover, bool detail) {
    float hgt = clamp((p.y - CB) / (CT - CB), 0.0, 1.0);
    // Flat-ish bases, rounded tops; storm clouds tower higher
    float grad = smoothstep(0.0, 0.12, hgt) * smoothstep(1.0, mix(0.35, 0.75, uCloudDark), hgt);
    vec3 drift = vec3(uWind.x, 0.0, uWind.y) * uTime * 9.0;
    vec3 q = (p + drift) * 0.00022;
    float base = texture(uNoise, q).r;
    // Large-scale weather: where clouds can form at all
    float wmap = texture(uNoise, vec3(q.xz * 0.18, 0.37)).r;
    float cov = clamp(cover + (wmap - 0.5) * 0.5, 0.0, 1.0);
    float d = clamp((base * grad - (1.0 - cov)) / max(cov, 0.05), 0.0, 1.0);
    if (detail && d > 0.0) {
      float e = texture(uNoise, q * 4.3 + vec3(0.31, 0.17, 0.53) + drift * 0.00004).r;
      d = clamp(d - (1.0 - e) * 0.32 * (1.0 - d) * (1.0 - hgt * 0.5), 0.0, 1.0);
    }
    return d;
  }
  float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
  // Returns cloud colour (premultiplied) in rgb and transmittance in a
  vec4 marchClouds(vec3 d, vec3 sunDir, vec3 sunCol, vec3 ambTop, vec3 ambBot, float cover) {
    float dy = d.y + 0.035; // the earth curves away: the layer reaches the horizon at a distance
    float t0 = CB / dy, t1 = CT / dy;
    // Short enough steps that far, thin clouds come out smooth rather than grainy
    float len = min(t1 - t0, 4800.0);
    float stepL = len / float(CLOUD_STEPS);
    // Interleaved gradient noise: an even dither instead of white noise, so the clouds don't look grainy
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = t0 + stepL * jit;
    vec3 acc = vec3(0.0); float T = 1.0;
    float mu = dot(d, sunDir);
    float phase = mix(hg(mu, 0.75), hg(mu, -0.2), 0.3) * 4.0 * 3.14159 * 0.6 + 0.4;
    for (int i = 0; i < CLOUD_STEPS; i++) {
      vec3 p = d * t;
      p.y = t * dy;
      // Fine erosion only up close: far away it is smaller than a step and turns into grain
      float den = cloudDensity(p, cover, t < 9000.0);
      if (den > 0.003) {
        // Light reaching this point from the sun: a few steps toward it
        float od = 0.0;
        for (int j = 1; j <= LIGHT_STEPS; j++) od += cloudDensity(p + sunDir * (90.0 * float(j * j)), cover, false) * 90.0 * float(2 * j - 1);
        float sunT = exp(-od * 0.006 * (1.0 + uCloudDark * 2.0));
        float powder = 1.0 - exp(-den * 2.5);
        float hgt = clamp((p.y - CB) / (CT - CB), 0.0, 1.0);
        vec3 amb = mix(ambBot, ambTop, hgt) * (0.55 + 0.45 * hgt);
        vec3 lum = sunCol * sunT * phase * mix(0.6, 1.0, powder) + amb + vec3(0.7, 0.75, 1.0) * uFlash * 1.5;
        float ext = den * 0.0055 * stepL * (1.0 + uCloudDark);
        float a = 1.0 - exp(-ext);
        acc += T * a * lum;
        T *= 1.0 - a;
        if (T < 0.02) break;
      }
      t += stepL;
    }
    return vec4(acc, T);
  }
  #endif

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

    // How much of the night sky shows through the weather: none in rain, storms or full overcast
    float clearSky = clamp(1.0 - uOvercast * 1.35, 0.0, 1.0) * (1.0 - smoothstep(0.02, 0.2, uRain));

    // Stars: each one a small round point at a random spot in its cell, sized to the pixel so it
    // never shimmers or turns into a square, in warm and cool colours, many faint and a few bright.
    // Two layers so they're dense but evenly spread. They twinkle more near the horizon.
    vec3 stars = vec3(0.0);
    float nightAmt = (1.0 - uDay) * clearSky * smoothstep(0.0, 0.12, h);
    if (nightAmt > 0.001) {
      for (int L = 0; L < 2; L++) {
        float scale = L == 0 ? 160.0 : 330.0;
        vec3 sd = d * scale;
        vec3 cell = floor(sd);
        float hv = hash3(cell + float(L) * 17.0);
        if (hv > (L == 0 ? 0.985 : 0.992)) {
          vec3 jit = vec3(hash3(cell + 11.3), hash3(cell + 27.1), hash3(cell + 41.7)) - 0.5;
          vec3 c = normalize(cell + 0.5 + jit * 0.5) * scale;
          float dist = length(sd - c);
          float px = max(length(fwidth(sd)), 1e-4);
          // Wider in the half-resolution river reflection, so a star stays a steady glint there
          float r = max(px * mix(1.05, 1.9, uMirror), 0.05);
          float mag = pow(hash3(cell + 5.0), L == 0 ? 3.0 : 8.0);
          float energy = (0.25 + 3.5 * mag) * (0.05 * 0.05) / (r * r);
          // A slow, gentle twinkle (fast flicker reads as choppy), stronger low in the sky
          float tw = 1.0 - (0.08 + 0.22 * (1.0 - h)) * (0.5 + 0.5 * sin(uTime * (0.6 + hv * 1.8) + hv * 60.0));
          vec3 tint = mix(vec3(1.0, 0.82, 0.65), vec3(0.72, 0.82, 1.0), hash3(cell + 3.0));
          stars += tint * exp(-dist * dist / (r * r)) * min(energy, 2.4) * tw;
        }
      }
      // A faint band of the Milky Way
      float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.55, 0.76))) / 0.2, 2.0));
      float dust = texture(uNoise, d * 1.7).r;
      stars += vec3(0.05, 0.055, 0.07) * band * smoothstep(0.3, 0.8, dust);
    }
    col += stars * nightAmt * 1.6;

    // Sun disc and glow
    #if CLOUD_STEPS > 0
    // The real clouds drawn below cover the sun; here only haze dims it, so it blazes through gaps
    float sunVis = 1.0 - uOvercast * 0.35;
    #else
    float sunVis = (1.0 - uOvercast * 0.85);
    #endif
    col += vec3(1.0, 0.92, 0.75) * pow(sunAmt, 900.0) * 60.0 * sunUp * sunVis;
    col += vec3(1.0, 0.75, 0.45) * pow(sunAmt, 12.0) * 0.45 * sunUp * sunVis;

    // Moon disc and halo
    float moonAmt = max(dot(d, uMoon), 0.0);
    float moonUp = clamp(uMoon.y * 4.0 + 0.2, 0.0, 1.0) * (1.0 - uDay);
    // A soft-edged disc with darker "seas", hidden completely behind rain and storm cloud
    float mdisc = smoothstep(0.99952, 0.99968, moonAmt);
    vec3 mt = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)) + 1e-4), mb = cross(mt, uMoon);
    vec2 mp = vec2(dot(d, mt), dot(d, mb)) * 400.0;
    float seas = texture(uNoise, vec3(mp * 0.035 + 0.2, 0.5)).r * 0.7 + texture(uNoise, vec3(mp * 0.1 + 0.6, 0.15)).r * 0.3;
    vec3 moonCol = vec3(0.92, 0.93, 0.98) * mix(0.55, 1.0, smoothstep(0.3, 0.7, seas));
    // Kept just under the bloom threshold so the disc and its seas stay crisp instead of a white blob
    col += moonCol * mdisc * 1.05 * moonUp * clearSky;
    col += vec3(0.4, 0.5, 0.7) * pow(moonAmt, 120.0) * 0.12 * moonUp * mix(clearSky, 1.0, 0.15) * (1.0 - smoothstep(0.02, 0.2, uRain));

    #if CLOUD_STEPS > 0
    if (d.y > 0.0) {
      vec3 sunDir = normalize(uSun.y > -0.1 ? uSun : uMoon);
      float lightUp = uSun.y > -0.1 ? sunUp : 0.12 * clamp(uMoon.y * 4.0, 0.0, 1.0) * clearSky;
      // Sunlight warms toward sunset; moonlight is a cool silver
      vec3 sunCol = (uSun.y > -0.1 ? mix(vec3(1.0, 0.55, 0.28), vec3(1.0, 0.96, 0.9), clamp(uSun.y * 3.0, 0.0, 1.0)) : vec3(0.72, 0.8, 1.0)) * 2.6 * lightUp * (1.0 - uOvercast * 0.7);
      vec3 ambTop = mix(vec3(0.02, 0.025, 0.04), vec3(0.42, 0.52, 0.68), uDay) * (1.0 - uCloudDark * 0.6) + dusk * uDusk * 0.25;
      vec3 ambBot = mix(vec3(0.01, 0.012, 0.02), vec3(0.3, 0.32, 0.34), uDay) * (1.0 - uCloudDark * 0.7);
      float cover = mix(0.44, 0.86, uCloud) + uOvercast * 0.15;
      vec4 cl = marchClouds(d, sunDir, sunCol, ambTop, ambBot, cover);
      float fade = smoothstep(0.0, 0.08, d.y);
      // Distant clouds melt into the haze
      vec3 hazeC = mix(col, uFogColor, 0.35);
      cl.rgb = mix(hazeC * (1.0 - cl.a), cl.rgb, smoothstep(0.0, 0.25, d.y));
      col = mix(col, col * cl.a + cl.rgb, fade);
    }
    #else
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

    #endif

    // Lightning lights the whole sky
    col += vec3(0.7, 0.75, 1.0) * uFlash * (0.6 + 0.4 * g);

    // Horizon haze that matches the scene fog
    float hz = 1.0 - smoothstep(-0.05, mix(0.12, 0.6, uHaze), d.y);
    col = mix(col, uFogColor, clamp(hz * (0.35 + uHaze * 0.65), 0.0, 1.0));
    if (d.y < 0.0) col = mix(col, uFogColor, 0.9);

    gl_FragColor = vec4(col, 1.0);
  }`;

// Tileable 3D cloud noise (64³): Perlin-like value fbm eroded by inverted Worley cells,
// the usual recipe for billowy cumulus. Built once on the CPU.
function cloudNoise(N = 64) {
  const data = new Uint8Array(N * N * N);
  const hash = (x, y, z, s) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const value = (x, y, z, P) => { // periodic value noise, period P cells
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const c = (a, b, d) => hash(((xi + a) % P + P) % P, ((yi + b) % P + P) % P, ((zi + d) % P + P) % P, P);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
  };
  const worley = (x, y, z, P) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let best = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
      const cx = xi + a, cy = yi + b, cz = zi + d, wx = ((cx % P) + P) % P, wy = ((cy % P) + P) % P, wz = ((cz % P) + P) % P;
      const px = cx + hash(wx, wy, wz, 7 + P), py = cy + hash(wx, wy, wz, 13 + P), pz = cz + hash(wx, wy, wz, 29 + P);
      const dd = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
      if (dd < best) best = dd;
    }
    return Math.min(1, Math.sqrt(best));
  };
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / N, fy = y / N, fz = z / N;
    let p = 0, amp = 0.5, tot = 0;
    for (const P of [4, 8, 16, 32]) { p += amp * value(fx * P, fy * P, fz * P, P); tot += amp; amp *= 0.5; }
    p /= tot;
    const w = (1 - worley(fx * 4, fy * 4, fz * 4, 4)) * 0.625 + (1 - worley(fx * 8, fy * 8, fz * 8, 8)) * 0.25 + (1 - worley(fx * 16, fy * 16, fz * 16, 16)) * 0.125;
    // Perlin-Worley: remap the fbm into the Worley range
    const pw = Math.max(0, Math.min(1, (p - (1 - w) * 0.75) / (1 - (1 - w) * 0.75)));
    data[x + N * (y + N * z)] = Math.round((pw * 0.7 + w * 0.3) * 255);
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export function buildSky() {
  const uniforms = {
    uNoise: { value: cloudNoise() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uTime: { value: 0 }, uRain: { value: 0 }, uMirror: { value: 0 },
    uDay: { value: 1 }, uDusk: { value: 0 }, uCloud: { value: 0.3 }, uCloudDark: { value: 0 }, uOvercast: { value: 0 },
    uHaze: { value: 0 }, uFogColor: { value: new THREE.Color() }, uFlash: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0.3) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false, fog: false, defines: { CLOUD_STEPS: 28, LIGHT_STEPS: 4 } });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  // A second dome (sharing the material) lives in its own scene to make the reflection/ambient map
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(mesh.geometry, mat));
  // Quality: High marches 28 steps (+4 toward the sun), Medium 16 (+3), Low uses the flat cloud layer
  const setQuality = (q) => {
    const [a, b] = q === "high" ? [28, 4] : q === "medium" ? [16, 3] : [0, 0];
    if (mat.defines.CLOUD_STEPS === a) return;
    mat.defines.CLOUD_STEPS = a; mat.defines.LIGHT_STEPS = b; mat.needsUpdate = true;
  };
  // How much sunlight (or moonlight) gets through the clouds right now: the same cloud field the sky
  // draws, marched toward the light from where you stand. 1 = clear, 0 = fully behind cloud.
  const N = 64, nd = uniforms.uNoise.value.image.data;
  const tex3 = (x, y, z) => {
    x = (x - Math.floor(x)) * N - 0.5; y = (y - Math.floor(y)) * N - 0.5; z = (z - Math.floor(z)) * N - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), fx = x - x0, fy = y - y0, fz = z - z0;
    const at = (i, j, k) => nd[((i % N) + N) % N + N * ((((j % N) + N) % N) + N * (((k % N) + N) % N))] / 255;
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(at(x0, y0, z0), at(x0 + 1, y0, z0), fx), l(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), fx), fy),
             l(l(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), fx), l(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), fx), fy), fz);
  };
  const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  function cloudDensity(px, py, pz, cover) {
    const U = uniforms, CB = 1500, CT = 2900;
    const hgt = Math.min(1, Math.max(0, (py - CB) / (CT - CB)));
    const grad = sstep(0, 0.12, hgt) * sstep(1, 0.35 + 0.4 * U.uCloudDark.value, hgt);
    const dx = U.uWind.value.x * U.uTime.value * 9, dz = U.uWind.value.y * U.uTime.value * 9;
    const qx = (px + dx) * 0.00022, qy = py * 0.00022, qz = (pz + dz) * 0.00022;
    const base = tex3(qx, qy, qz);
    const wmap = tex3(qx * 0.18, qz * 0.18, 0.37);
    const cov = Math.min(1, Math.max(0, cover + (wmap - 0.5) * 0.5));
    return Math.min(1, Math.max(0, (base * grad - (1 - cov)) / Math.max(cov, 0.05)));
  }
  function lightThroughClouds(dir) {
    const U = uniforms;
    if (dir.y <= -0.02) return 1;
    const cover = (0.44 + (0.86 - 0.44) * U.uCloud.value) + U.uOvercast.value * 0.15;
    const dy = dir.y + 0.035, t0 = 1500 / dy, t1 = 2900 / dy;
    const len = Math.min(t1 - t0, 4800), steps = 12, st = len / steps;
    let od = 0;
    for (let i = 0; i < steps; i++) {
      const t = t0 + st * (i + 0.5);
      od += cloudDensity(dir.x * t, t * dy, dir.z * t, cover) * st;
    }
    return Math.exp(-od * 0.0055 * (1 + U.uCloudDark.value));
  }
  return { mesh, uniforms, envScene, setQuality, lightThroughClouds };
}
