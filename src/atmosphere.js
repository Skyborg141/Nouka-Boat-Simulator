// Weather, time of day, lights, fog, rain and lightning.
// You choose the weather; time runs by itself with a speed that drifts randomly.
import * as THREE from "three";
import { gust } from "./windfield.js";
import { clamp, lerp, smoothstep, rng } from "./noise.js";

export const WEATHERS = {
  sunny:   { label: "Sunny",   icon: "☀️", rain: 0,    wind: 0.12, cloud: 0.22, dark: 0,    overcast: 0,    fog: 0.0008, wave: 0.18, lightning: 0 },
  cloudy:  { label: "Cloudy",  icon: "☁️", rain: 0,    wind: 0.3,  cloud: 0.8,  dark: 0.3,  overcast: 0.5,  fog: 0.0028, wave: 0.28, lightning: 0 },
  fog:     { label: "Fog",     icon: "🌫️", rain: 0,    wind: 0.04, cloud: 0.55, dark: 0.1,  overcast: 0.75, fog: 0.028,  wave: 0.06, lightning: 0 },
  monsoon: { label: "Monsoon", icon: "🌧️", rain: 0.8,  wind: 0.42, cloud: 0.97, dark: 0.65, overcast: 0.88, fog: 0.0085, wave: 0.42, lightning: 0.09 },
  storm:   { label: "Storm",   icon: "⛈️", rain: 1,    wind: 1,    cloud: 1,    dark: 0.9,  overcast: 1,    fog: 0.011,  wave: 1,    lightning: 0.28 },
};
export const WEATHER_KEYS = Object.keys(WEATHERS);

const phaseName = (h) => (h < 4.5 ? "Night" : h < 6.5 ? "Dawn" : h < 11 ? "Morning" : h < 13.5 ? "Noon" : h < 17 ? "Afternoon" : h < 19 ? "Dusk" : "Night");

export function createAtmosphere({ scene, renderer, sky, T }) {
  const R = rng(Date.now() % 100000);
  const env = {
    weather: "sunny",
    cur: { ...WEATHERS.sunny },      // values blending toward the chosen weather
    hour: 6.5 + R() * 9.5,           // start at a random daytime hour
    speed: 1, speedTarget: 1, nextSpeedChange: 8,
    day: 1, night: 0, dusk: 0, light: 1, wet: 0, flash: 0,
    sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(),
    wind: 0.12, wave: 0.18, rain: 0,
  };
  const DAY_SECONDS = 360; // a full day at speed 1×

  // ---- Lights ----
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -70; sc.right = sc.top = 70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbcd4ff, 0x4a3b22, 0.5);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2(0xaabbcc, 0.002);

  // ---- Reflections / ambient light from the sky (refreshed every couple of seconds) ----
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envTimer = 0;
  function refreshEnv() {
    const old = envRT;
    envRT = pmrem.fromScene(sky.envScene, 0, 1, 2000);
    scene.environment = envRT.texture;
    if (old) old.dispose();
  }

  // ---- Rain: streaks in a box that follows the camera ----
  const DROPS = 16000, BOX = 70, H = 36;
  const rpos = new Float32Array(DROPS * 2 * 3), rseed = new Float32Array(DROPS * 2), rend = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i++) {
    const x = (R() - 0.5) * BOX, y = R() * H, z = (R() - 0.5) * BOX, s = R();
    for (let k = 0; k < 2; k++) { rpos.set([x, y, z], (i * 2 + k) * 3); rseed[i * 2 + k] = s; rend[i * 2 + k] = k; }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.BufferAttribute(rpos, 3));
  rg.setAttribute("aSeed", new THREE.BufferAttribute(rseed, 1));
  rg.setAttribute("aEnd", new THREE.BufferAttribute(rend, 1));
  const rainU = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uRain: { value: 0 }, uWind: { value: new THREE.Vector2() }, uLight: { value: 1 } };
  const rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
    uniforms: rainU, transparent: true, depthWrite: false,
    vertexShader: `
      uniform float uTime; uniform vec3 uCam; uniform float uRain; uniform vec2 uWind;
      attribute float aSeed; attribute float aEnd; varying float vA; varying float vEnd;
      void main() {
        float speed = 22.0 + aSeed * 8.0;
        vec3 p = position;
        p.y = mod(p.y - uTime * speed, ${H.toFixed(1)});
        vec2 slant = uWind * (3.0 + aSeed * 2.0);
        p.xz += slant * (p.y / speed) * -1.0;
        // Wrap the box around the camera
        p.x = mod(p.x - uCam.x + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uCam.x;
        p.z = mod(p.z - uCam.z + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uCam.z;
        p.y += uCam.y - 12.0;
        // Streak length along the fall direction
        p += aEnd * normalize(vec3(-slant.x, speed, -slant.y)) * (0.55 + aSeed * 0.5);
        vA = step(aSeed, uRain) ; vEnd = aEnd;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uLight; varying float vA; varying float vEnd;
      void main() { gl_FragColor = vec4(vec3(0.7, 0.75, 0.82) * uLight, vA * mix(0.05, 0.38, vEnd)); }`,
  }));
  rain.frustumCulled = false;
  scene.add(rain);

  // ---- Lightning bolt ----
  const boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 6.5, 9), transparent: true, opacity: 0, fog: false, depthWrite: false });
  const bolt = new THREE.Mesh(new THREE.BufferGeometry(), boltMat);
  bolt.frustumCulled = false;
  scene.add(bolt);
  const flashLight = new THREE.DirectionalLight(0xc8d4ff, 0);
  scene.add(flashLight, flashLight.target);
  let boltLife = 0, flashes = [], onThunder = null;

  function makeBolt(camera) {
    // A jagged line from the clouds to the ground, 150–450 m away, facing the camera
    // Mostly somewhere ahead of the camera, so you get to see it
    const look = new THREE.Vector3(); camera.getWorldDirection(look);
    const yaw = Math.atan2(look.z, look.x);
    const a = yaw + (Math.random() - 0.5) * (Math.random() < 0.75 ? 1.3 : 6.28), d = 160 + Math.random() * 280;
    const base = new THREE.Vector3(camera.position.x + Math.cos(a) * d, 0, camera.position.z + Math.sin(a) * d);
    const toCam = new THREE.Vector3().subVectors(camera.position, base).setY(0).normalize();
    const side = new THREE.Vector3(-toCam.z, 0, toCam.x);
    const pts = [];
    let p = base.clone().setY(170);
    pts.push(p.clone());
    while (p.y > 0) {
      p = p.clone().add(new THREE.Vector3(0, -(8 + Math.random() * 14), 0)).addScaledVector(side, (Math.random() - 0.5) * 16);
      pts.push(p.clone().setY(Math.max(p.y, 0)));
    }
    const pos = [];
    const w = 1.1;
    for (let i = 0; i < pts.length - 1; i++) {
      const a1 = pts[i], b1 = pts[i + 1];
      const o = side.clone().multiplyScalar(w * (1 - i / pts.length) + 0.3);
      pos.push(...a1.clone().sub(o).toArray(), ...a1.clone().add(o).toArray(), ...b1.clone().add(o).toArray());
      pos.push(...a1.clone().sub(o).toArray(), ...b1.clone().add(o).toArray(), ...b1.clone().sub(o).toArray());
    }
    bolt.geometry.dispose();
    bolt.geometry = new THREE.BufferGeometry();
    bolt.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    flashLight.position.copy(base).setY(200);
    flashLight.target.position.copy(camera.position);
    return d;
  }

  function strike(camera) {
    const dist = makeBolt(camera);
    boltLife = 0.35;
    flashes = [0, 0.09, 0.2].map((t) => t + Math.random() * 0.04);
    if (onThunder) onThunder(dist);
  }

  // ---- Per frame ----
  const fogDay = new THREE.Color(), tmp = new THREE.Color(), skyCol = new THREE.Color();
  let flashClock = 0, simTime = 0;

  function update(dt, camera, focus) {
    simTime += dt;
    // Time of day: speed drifts to a new random value every 15–45 s (sometimes lingering)
    env.nextSpeedChange -= dt;
    if (env.nextSpeedChange <= 0) {
      const r = Math.random();
      env.speedTarget = r < 0.15 ? 0.15 : r < 0.3 ? 3 + Math.random() * 2 : Math.exp(lerp(Math.log(0.35), Math.log(2.6), Math.random()));
      env.nextSpeedChange = 15 + Math.random() * 30;
    }
    env.speed += (env.speedTarget - env.speed) * Math.min(1, dt * 0.4);
    env.hour = (env.hour + (dt * env.speed * 24) / DAY_SECONDS) % 24;

    // Blend weather values toward the chosen preset (~5 s)
    const tgt = WEATHERS[env.weather];
    const k = 1 - Math.exp(-dt / 2.2);
    for (const key of ["rain", "wind", "cloud", "dark", "overcast", "fog", "wave", "lightning"]) env.cur[key] = lerp(env.cur[key], tgt[key], k);
    const c = env.cur;
    env.wind = c.wind; env.wave = c.wave; env.rain = c.rain;
    env.wet = clamp(env.wet + (c.rain > 0.1 ? dt * 0.08 : -dt * 0.015), 0, 1);

    // Sun and moon
    const phi = ((env.hour - 6) / 12) * Math.PI;
    env.sunDir.set(Math.cos(phi), Math.sin(phi) * 0.93, -0.38).normalize();
    env.moonDir.set(-Math.cos(phi) * 0.9, -Math.sin(phi) * 0.85, -0.3).normalize();
    env.day = smoothstep(-0.12, 0.22, env.sunDir.y);
    env.night = 1 - smoothstep(-0.18, 0.05, env.sunDir.y);
    env.dusk = clamp(1 - Math.abs(env.sunDir.y - 0.03) / 0.22, 0, 1) * (1 - c.overcast * 0.85);
    const dim = 1 - c.overcast * 0.55 - c.dark * 0.3;

    // Lightning
    env.flash = 0;
    if (boltLife > 0) {
      boltLife -= dt; flashClock += dt;
      for (const f of flashes) if (flashClock > f && flashClock < f + 0.07) env.flash = 1;
      boltMat.opacity = env.flash ? 1 : 0.25 * Math.max(boltLife, 0) / 0.35;
      if (boltLife <= 0) { boltMat.opacity = 0; flashClock = 0; }
    } else if (Math.random() < c.lightning * dt) strike(camera);
    flashLight.intensity = env.flash * 1.1;

    // Sky
    const u = sky.uniforms;
    u.uSun.value.copy(env.sunDir); u.uMoon.value.copy(env.moonDir); u.uTime.value = simTime;
    u.uDay.value = env.day; u.uDusk.value = env.dusk; u.uCloud.value = c.cloud; u.uCloudDark.value = c.dark;
    u.uRain.value = c.rain;
    u.uOvercast.value = c.overcast; u.uFlash.value = env.flash * 0.9; u.uWind.value.set(1 + c.wind * 6, 0.4 + c.wind * 2);
    u.uHaze.value = clamp(c.fog * 30, 0, 1);

    // Fog colour follows the horizon: blue by day, warm at dusk, grey in bad weather, deep blue at night
    fogDay.setRGB(0.62, 0.72, 0.84).lerp(tmp.setRGB(0.95, 0.6, 0.38), env.dusk * 0.55);
    skyCol.setRGB(0.02, 0.03, 0.055).lerp(fogDay, env.day);
    skyCol.lerp(tmp.setRGB(0.5, 0.53, 0.57).multiplyScalar(lerp(0.06, 1, env.day) * (1 - c.dark * 0.62)), c.overcast);
    if (env.flash) skyCol.lerp(tmp.setRGB(0.55, 0.6, 0.78), 0.35);
    scene.fog.color.copy(skyCol);
    scene.fog.density = c.fog + c.rain * 0.006;
    u.uFogColor.value.copy(skyCol);

    // Sun by day, moon by night (only one shadow-casting light)
    const useSun = env.sunDir.y > -0.02;
    const dir = useSun ? env.sunDir : env.moonDir;
    // Is the sun (or moon) behind a cloud right now? Smoothed, as a cloud's edge slides across it
    const through = sky.lightThroughClouds(dir);
    env.sunT = env.sunT === undefined ? through : lerp(env.sunT, through, 1 - Math.exp(-dt * 2.5));
    const lit = env.sunT;
    sun.position.copy(focus).addScaledVector(dir, 200);
    sun.target.position.copy(focus);
    if (useSun) {
      // Warm, strong sunshine in clear weather; behind a cloud only a little direct light gets through
      const clear = 1 - c.overcast;
      sun.color.setRGB(1, lerp(0.62, lerp(0.93, 0.96, c.overcast), smoothstep(0.0, 0.35, env.sunDir.y)), lerp(0.4, lerp(0.8, 0.9, c.overcast), smoothstep(0.0, 0.35, env.sunDir.y)));
      sun.intensity = lerp(3.2, 4.1, clear) * smoothstep(-0.02, 0.2, env.sunDir.y) * Math.max(1 - c.overcast * 0.35 - c.dark * 0.45, 0.08) * lerp(0.06, 1, Math.pow(lit, 1.5));
    } else {
      sun.color.setRGB(0.6, 0.7, 1.0);
      // No moonlight (or moon shadows, or a moon glint on the water) when rain clouds hide it
      sun.intensity = 0.55 * smoothstep(-0.05, 0.25, env.moonDir.y) * Math.max(0, 1 - c.overcast * 1.35) * (1 - smoothstep(0.02, 0.2, c.rain)) * lit;
    }
    sun.castShadow = sun.intensity > 0.05;
    // When a cloud covers the sun the whole sky glows instead: softer, brighter fill light
    hemi.intensity = lerp(0.07, 0.55, env.day) * (0.7 + 0.3 * dim) + (useSun ? (1 - lit) * 0.2 * env.day * (1 - c.dark) : 0) + env.flash * 0.7;
    hemi.color.copy(skyCol).lerp(tmp.setRGB(0.75, 0.85, 1), 0.4);
    scene.environmentIntensity = lerp(0.3, 0.85, env.day) * (0.55 + 0.45 * dim) + env.flash * 0.25;
    env.light = lerp(0.18, 1, env.day) * (0.5 + 0.5 * dim) + env.flash * 0.5;
    renderer.toneMappingExposure = lerp(1.15, lerp(0.95, 0.92, c.overcast), env.day);

    // Rain follows the camera
    rainU.uTime.value = simTime; rainU.uCam.value.copy(camera.position); rainU.uRain.value = c.rain;
    // Rain slants with the wind, and much harder in gusts and near a tornado
    rainU.uWind.value.set(c.wind * 0.9 + gust.x * 0.05, c.wind * 0.3 + gust.z * 0.05); rainU.uLight.value = env.light;
    rain.visible = c.rain > 0.01;

    envTimer -= dt;
    if (envTimer <= 0) { refreshEnv(); envTimer = 1.5; }
  }

  return {
    env, update, sun,
    setWeather(w) { if (WEATHERS[w]) env.weather = w; },
    strike,
    clock() { const h = Math.floor(env.hour), m = Math.floor((env.hour % 1) * 60); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; },
    phase: () => phaseName(env.hour),
    set onThunder(fn) { onThunder = fn; },
  };
}
