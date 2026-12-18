import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { makeTextures } from "./textures.js";
import { terrainMaterial, heightAt, WATER_Y, villageCenter, riverX, biomeAt, biomeName, BIOME_NAME, VILLAGE } from "./world.js";
import { createChunks } from "./chunks.js";
import { makeHouseKit } from "./hamlets.js";
import { buildWater } from "./water.js";
import { buildSky } from "./sky.js";
import { wind, makePlantKit, buildFlowers, buildBirds, buildFireflies } from "./nature.js";
import { buildVillage } from "./village.js";
import { buildBoat } from "./boat.js";
import { createAtmosphere, WEATHERS, WEATHER_KEYS } from "./atmosphere.js";
import { createAudio } from "./audio.js";
import { lerp } from "./noise.js";
import { buildAnimals } from "./animals.js";
import { buildPeople } from "./people.js";
import { createGame } from "./game/game.js";
import { cloudU, createReflection, createLensPass } from "./fx.js";
import { loadAssets } from "./assets.js";
import { gust, stormGust } from "./windfield.js";

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const params = new URLSearchParams(location.search);

async function init() {
  const status = (s) => { $("loading-text").textContent = s; return nextFrame(); };
  await status("Painting textures…");

  // ---- Renderer ----
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, params.has("low") ? 1 : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $("app").appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 2500);
  // Wider view in portrait and in first person (camMode is read when called, after it is set)
  const fitFov = () => { camera.fov = (camera.aspect < 1 ? 72 : 55) + (camMode === "first" ? 14 : 0); camera.updateProjectionMatrix(); };

  const T = makeTextures();
  await status("Loading models and materials…");
  await loadAssets(renderer, (f) => { $("loading-text").textContent = `Loading models and materials… ${Math.round(f * 100)}%`; });
  await status("Shaping the river and fields…");
  const sky = buildSky();
  scene.add(sky.mesh);
  const terrain = terrainMaterial(T);
  const water = buildWater(T);
  scene.add(water);

  await status("Building the village…");
  // The home village, its people and animals are hand-placed; they hide when you're far away
  const homeGroup = new THREE.Group();
  scene.add(homeGroup);
  const village = buildVillage(homeGroup, T);
  const flowers = buildFlowers(homeGroup, village.garden);
  // Flocks fly around a point that drifts along with the boat
  const flockAt = new THREE.Vector3();
  const birds = buildBirds(scene, { center: () => ({ x: flockAt.x - 70, z: flockAt.z + 90 }) }); // crows over the land
  const egretFlock = buildBirds(scene, { color: 0xf4f4ef, count: 9, height: 17, size: 1.6, flap: 5.5, speed: 0.035, radius: [70, 150], spread: 18, seed: 777,
    center: () => ({ x: flockAt.x + 110, z: flockAt.z + 40 }) }); // egrets over the fields, gulls over open water
  await status("Letting the animals out…");
  const animals = buildAnimals(homeGroup);
  const people = buildPeople(scene, village);
  const fireflies = buildFireflies(scene, T);
  const boat = buildBoat(scene, T);
  // Start somewhere else on the river with ?z=metres (positive is downstream)
  if (params.has("z")) { const z = Number(params.get("z")) || 0; boat.state.z = z; boat.state.x = riverX(z) - 6; }

  await status("Shaping the river and fields…");
  const chunks = createChunks(scene, { T, kit: makePlantKit(T), houseKit: makeHouseKit(T, village), terrainMat: terrain.mat });
  chunks.prime(boat.state.z, 700);
  await status("Growing trees and rice…");
  chunks.prime(boat.state.z, 1100);

  const atmo = createAtmosphere({ scene, renderer, sky, T });
  const audio = createAudio();
  atmo.onThunder = (d) => audio.thunder(d);
  if (params.get("weather") && WEATHERS[params.get("weather")]) atmo.setWeather(params.get("weather"));
  if (params.get("hour")) atmo.env.hour = Number(params.get("hour")) % 24;
  if (params.has("weather")) Object.assign(atmo.env.cur, WEATHERS[atmo.env.weather]); // start fully in that weather

  // ---- Post-processing: HDR, multisampled, bloom for sun, windows, lanterns, lightning ----
  const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.4, 0.55, 0.9);
  composer.addPass(bloom);
  const lens = createLensPass();
  composer.addPass(lens);
  composer.addPass(new OutputPass());
  const lu = lens.uniforms;
  lu.uRes.value.set(window.innerWidth, window.innerHeight);

  // ---- Realism extras: cloud shadows, river reflections ----
  cloudU.uCloudTex.value = T.clouds;
  camera.layers.enable(1); // grass, rice and kash live on layer 1 (left out of the reflections)
  const reflection = createReflection(renderer, scene, camera, water);

  // ---- Graphics quality: Low (phones, old laptops) · Medium · High ----
  const GFX = ["low", "medium", "high"];
  let gfx = (() => { try { const v = localStorage.getItem("nouka.gfx"); if (GFX.includes(v)) return v; } catch { /* ignore */ }
    return params.has("low") || matchMedia("(pointer: coarse)").matches ? "low" : "high"; })();
  if (params.get("gfx") && GFX.includes(params.get("gfx"))) gfx = params.get("gfx");
  function setGraphics(q) {
    gfx = q;
    try { localStorage.setItem("nouka.gfx", q); } catch { /* ignore */ }
    const pr = Math.min(window.devicePixelRatio, q === "low" ? 1 : q === "medium" ? 1.25 : 1.5);
    renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight); composer.setSize(window.innerWidth, window.innerHeight);
    reflection.quality = q;
    sky.setQuality(q);
    lu.uShafts.value = q === "low" ? 0 : 1;
    const ms = q === "low" ? 1024 : 2048;
    if (atmo.sun.shadow.mapSize.x !== ms) { atmo.sun.shadow.mapSize.set(ms, ms); atmo.sun.shadow.map?.dispose(); atmo.sun.shadow.map = null; }
    water.material.envMapIntensity = q === "low" ? 1 : 0.55;
  }
  setGraphics(gfx);

  // ---- Cameras: chase (behind the boat) and free orbit ----
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 6; controls.maxDistance = 260;
  const CAMS = ["chase", "first", "orbit"];
  const CAM_LABEL = { chase: "🚣 Chase", first: "👁 First person", orbit: "🎥 Orbit" };
  let camMode = CAMS.includes(params.get("cam")) ? params.get("cam") : "chase";
  const nextCam = () => setCam(CAMS[(CAMS.indexOf(camMode) + 1) % CAMS.length]);
  // First person: drag to look around (yaw all the way round, pitch ±70°); double-click to look ahead again
  let fpYaw = 0, fpPitch = -0.05, fpDrag = null;
  const qBody = new THREE.Quaternion(), qLook = new THREE.Quaternion(), eLook = new THREE.Euler(0, 0, 0, "YXZ");
  function placeFirst() {
    boat.eye.getWorldPosition(camera.position);
    boat.body.getWorldQuaternion(qBody);
    eLook.set(fpPitch, Math.PI + fpYaw, 0);
    camera.quaternion.copy(qBody).multiply(qLook.setFromEuler(eLook));
  }
  renderer.domElement.addEventListener("pointerdown", (e) => { if (camMode === "first") { fpDrag = { x: e.clientX, y: e.clientY, id: e.pointerId }; renderer.domElement.setPointerCapture(e.pointerId); } });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (!fpDrag || e.pointerId !== fpDrag.id) return;
    fpYaw -= (e.clientX - fpDrag.x) * 0.005;
    fpPitch = Math.max(-1.2, Math.min(1.2, fpPitch - (e.clientY - fpDrag.y) * 0.004));
    fpDrag.x = e.clientX; fpDrag.y = e.clientY;
  });
  const endDrag = () => { fpDrag = null; };
  renderer.domElement.addEventListener("pointerup", endDrag);
  renderer.domElement.addEventListener("pointercancel", endDrag);
  renderer.domElement.addEventListener("dblclick", () => { if (camMode === "first") { fpYaw = 0; fpPitch = -0.05; } });
  const boatPos = new THREE.Vector3(), lastBoat = new THREE.Vector3(), lookAt = new THREE.Vector3(), want = new THREE.Vector3();
  function placeChase(snap) {
    const f = boat.forward;
    want.set(boatPos.x - f.x * 13, boatPos.y + 5.2, boatPos.z - f.z * 13);
    const k = snap ? 1 : 0.06;
    camera.position.lerp(want, k);
    lookAt.lerp(new THREE.Vector3(boatPos.x + f.x * 6, boatPos.y + 1.5, boatPos.z + f.z * 6), snap ? 1 : 0.12);
    camera.lookAt(lookAt);
  }
  function setCam(mode, auto = false) {
    const was = camMode;
    camMode = mode;
    fitFov();
    controls.enabled = mode === "orbit";
    controls.autoRotate = auto; controls.autoRotateSpeed = 0.5;
    if (mode === "orbit" && auto) { camera.position.set(boatPos.x - 14, boatPos.y + 6, boatPos.z - 16); }
    if (mode === "chase" && was !== "chase") placeChase(true);
    if (mode === "orbit") { controls.target.copy(boatPos).setY(boatPos.y + 1.5); controls.update(); }
    $("btn-cam").textContent = CAM_LABEL[mode];
    if (mode === "first") { fpYaw = 0; fpPitch = -0.05; }
  }

  // ---- Input ----
  let game = null; // set up below, once the HUD exists
  const keys = {};
  const input = { forward: 0, back: 0, left: 0, right: 0 };
  const joy = { x: 0, y: 0 };
  window.addEventListener("keydown", (e) => {
    audio.start();
    keys[e.code] = true;
    const n = Number(e.key);
    if (n >= 1 && n <= WEATHER_KEYS.length && game?.weatherFree) chooseWeather(WEATHER_KEYS[n - 1]);
    if (e.code === "Escape" || e.code === "KeyP") game?.pause();
    if (e.code === "KeyC") nextCam();
    if (e.code === "KeyM") toggleSound();
    if (e.code === "KeyH") $("help").classList.toggle("show");
    $("help").classList.remove("intro");
  });
  window.addEventListener("keyup", (e) => { keys[e.code] = false; });
  window.addEventListener("pointerdown", () => audio.start());

  function readInput() {
    if (!game?.canSteer) { input.forward = input.back = input.left = input.right = 0; return; }
    input.forward = keys.KeyW || keys.ArrowUp ? 1 : Math.max(0, -joy.y);
    input.back = keys.KeyS || keys.ArrowDown ? 1 : Math.max(0, joy.y);
    input.left = keys.KeyA || keys.ArrowLeft ? 1 : Math.max(0, -joy.x);
    input.right = keys.KeyD || keys.ArrowRight ? 1 : Math.max(0, joy.x);
  }

  // Touch joystick (phones and tablets)
  const pad = $("joy"), knob = $("joy-knob");
  let joyId = null;
  const joyMove = (e) => {
    const r = pad.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    joy.x = x; joy.y = y;
    knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
  };
  pad.addEventListener("pointerdown", (e) => { joyId = e.pointerId; pad.setPointerCapture(e.pointerId); joyMove(e); audio.start(); e.stopPropagation(); });
  pad.addEventListener("pointermove", (e) => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = () => { joyId = null; joy.x = joy.y = 0; knob.style.transform = ""; };
  pad.addEventListener("pointerup", joyEnd); pad.addEventListener("pointercancel", joyEnd);

  // ---- HUD ----
  const wbar = $("weather");
  WEATHER_KEYS.forEach((k, i) => {
    const b = document.createElement("button");
    b.dataset.w = k;
    b.innerHTML = `<span class="ic">${WEATHERS[k].icon}</span><span>${WEATHERS[k].label}</span><kbd>${i + 1}</kbd>`;
    b.onclick = () => { audio.start(); if (game?.weatherFree) chooseWeather(k); };
    wbar.appendChild(b);
  });
  function chooseWeather(k) {
    atmo.setWeather(k);
    wbar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.w === k));
    $("w-name").textContent = WEATHERS[k].label;
  }
  chooseWeather(atmo.env.weather);
  function toggleSound() { audio.start(); const on = audio.toggle(); $("btn-sound").textContent = on ? "🔊 Sound" : "🔇 Muted"; }
  $("btn-cam").onclick = nextCam;
  $("btn-sound").onclick = toggleSound;
  $("btn-help").onclick = () => $("help").classList.toggle("show");
  setCam(camMode);

  // ---- The game: menus, levels, boatyard, saves ----
  const teleport = (z) => {
    chunks.prime(z, 700);
    boatPos.copy(boat.group.position).setZ(z).setX(boat.state.x);
    water.userData.follow(boatPos);
    flockAt.copy(boatPos);
    lastBoat.copy(boatPos);
    placeChase(true);
  };
  game = createGame({
    scene, T, boat, atmo, audio, teleport, setCam, chunks,
    graphics: { get: () => gfx, set: setGraphics },
    setWeatherUI: (k) => { wbar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.w === k)); $("w-name").textContent = WEATHERS[k].label; },
    showWeatherBar: (on) => wbar.classList.toggle("hidden", !on),
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    fitFov();
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    reflection.resize();
    lu.uRes.value.set(window.innerWidth, window.innerHeight);
  });

  // ---- First frame ----
  boatPos.copy(boat.group.position);
  boat.update(0.016, 0, input, { wind: 0.1, wave: 0.3, night: 0, light: 1 });
  boatPos.copy(boat.group.position); lastBoat.copy(boatPos);
  if (params.get("view") === "village") {
    // Overview of the homestead (used for screenshots): orbit camera aimed at the courtyard
    const v = villageCenter();
    setCam("orbit");
    camera.position.set(v.x + 55, 26, v.z - 38);
    controls.target.set(v.x + 4, 2, v.z);
    controls.update();
  } else if (camMode === "orbit") { camera.position.set(boatPos.x - 35, 22, boatPos.z - 30); setCam("orbit"); } else if (camMode === "first") placeFirst(); else placeChase(true);
  atmo.update(0.016, camera, boatPos);

  $("loading").classList.add("done");
  $("help").classList.remove("intro");
  // ?level=3 starts that level straight away, ?free=1 goes straight to free roam (handy for testing)
  if (params.has("level")) {
    game.start(Number(params.get("level")) || 1);
    if (WEATHERS[params.get("weather")]) { atmo.setWeather(params.get("weather")); Object.assign(atmo.env.cur, WEATHERS[params.get("weather")]); }
  } else if (params.has("free")) game.free();
  else game.title();

  const clock = new THREE.Clock();
  let t = 0, hudT = 0;
  const sunScreen = new THREE.Vector3();
  function frame() {
    requestAnimationFrame(frame);
    const realDt = Math.min(clock.getDelta(), 0.05);
    if (game.mode === "quit") return; // nothing to draw after quitting
    const dt = game.frozen ? 0 : realDt; // menus over a level pause the world
    t += dt;
    readInput();
    const env = atmo.env;
    // Open water: bigger swell and stronger wind on the waves
    const reach = biomeAt(boat.state.z);
    const waveAmp = Math.min(1.75, (0.15 + env.wave * 1.25) * (1 + reach.open * 0.4));

    // Gusts: uneven storm gusts along the weather's wind, plus a tornado's spiralling wind when one is near
    const wdx = 1, wdz = 0.35 + Math.sin(t * 0.05) * 0.2, wdl = Math.hypot(wdx, wdz);
    const sg = stormGust(t, env.wind);
    gust.x = (wdx / wdl) * sg + gust.tx; gust.z = (wdz / wdl) * sg + gust.tz;
    gust.speed = Math.hypot(gust.x, gust.z);
    const gustK = Math.min(1, gust.speed / 45);

    // Shared animation values: trees, grass and rice bend harder and swing toward the gust
    wind.uTime.value = t;
    wind.uWind.value = env.wind + gustK * 1.1;
    const gw = Math.min(1, gust.tornado / 15);
    wind.uWindDir.value.set(wdx / wdl * (1 - gw) + (gust.x / (gust.speed || 1)) * gw, wdz / wdl * (1 - gw) + (gust.z / (gust.speed || 1)) * gw).normalize();
    // Near a tornado the water heaps up into a short, steep chop
    const chop = Math.min(0.9, gust.tornado / 45);
    const waveAmpG = Math.min(2.4, waveAmp + chop);

    boat.update(dt, t, input, { wind: env.wind, wave: waveAmpG, night: env.night * (1 - env.day * 0.5), light: env.light, rain: env.rain, gust });
    boatPos.copy(boat.group.position);

    // Camera
    if (camMode === "chase") placeChase(false);
    else if (camMode === "first") placeFirst();
    else {
      // Orbit follows the boat
      const delta = new THREE.Vector3().subVectors(boatPos, lastBoat);
      camera.position.add(delta); controls.target.add(delta);
      controls.update();
    }
    lastBoat.copy(boatPos);
    // Shake from explosions, bites and tornado winds
    if (game.shake > 0.01) camera.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(game.shake * 0.5));
    // Never below the ground or the water
    const ground = Math.max(heightAt(camera.position.x, camera.position.z), WATER_Y) + 1.2;
    if (camMode !== "first" && camera.position.y < ground) camera.position.y = ground;

    atmo.update(dt, camera, boatPos);
    sky.mesh.position.copy(camera.position);

    // World reacts to weather and time
    const wu = water.userData.uniforms;
    water.userData.follow(boatPos);
    chunks.update(dt, t, env, boatPos, camera, waveAmp);
    homeGroup.visible = Math.abs(boatPos.z - VILLAGE.z) < 1900;
    flockAt.lerp(boatPos, Math.min(1, dt * 0.05));
    wu.uTime.value = t; wu.uAmp.value = waveAmpG; wu.uRain.value = env.rain; wu.uFlow.value = 0.6 + env.wind * 0.8 + gustK; wu.uDetail.value = 0.14 + env.wind * 0.42 + gustK * 0.35;
    terrain.uniforms.uWet.value = env.wet; terrain.uniforms.uTime.value = t;
    const glow = env.night;
    village.windowMat.emissiveIntensity = glow * (2.2 + Math.sin(t * 7) * 0.08);
    village.lanternMat.emissiveIntensity = glow * 3.5;
    village.lights.forEach((l, i) => { l.intensity = glow * (5 + Math.sin(t * 9 + i * 2) * 0.6); });
    flowers.bloom.value = lerp(0.15, 0.5 + 0.5 * Math.sin(t * 0.35), env.day) * (1 - env.rain * 0.4);
    const birdsOut = env.day * (1 - env.rain) * (1 - env.cur.fog * 25) * (1 - env.wind * 0.6);
    birds.update(t, birdsOut * (1 - reach.open));
    egretFlock.update(t, birdsOut);
    if (homeGroup.visible) animals.update(dt, t, boatPos, waveAmp);
    fireflies.update(boatPos);
    people.update(dt, t, env, boatPos, camera);
    fireflies.uniforms.uAlpha.value = env.night * (1 - env.rain) * (1 - env.wind);
    bloom.strength = lerp(0.85, 0.35, env.day) + env.flash * 0.15;

    game.update(dt, t, { env, amp: waveAmp, camera });
    try {
      // While a menu is open only the menu clicks are heard: the engine, weather and river go quiet
      audio.setWorld(!game.menuOpen);
      audio.update(dt, env, boat.state.speed, boat.state.dead ? 0 : boat.state.rpm);
    } catch (e) { console.warn(e); } // sound must never stop the game

    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.25;
      $("clock").textContent = atmo.clock();
      $("phase").textContent = atmo.phase();
      $("speed").textContent = `${env.speed < 0.3 ? "⏸" : env.speed > 2 ? "⏩" : "▶"} ${env.speed.toFixed(1)}×`;
      $("knots").textContent = `${Math.abs(boat.state.speed * 1.94).toFixed(1)} kn`;
      const windKmh = Math.round((2 + env.wind * 40) + gust.speed * 3.6);
      const wEl = $("windspeed");
      wEl.textContent = `${windKmh} km/h`;
      wEl.style.color = windKmh > 90 ? "#ff6b5a" : windKmh > 55 ? "#ffc14d" : "";
      const km = (boat.state.z - 18) / 1000;
      $("place").textContent = `${BIOME_NAME[biomeName(boat.state.z)]} · ${Math.abs(km) < 0.05 ? "home" : `${Math.abs(km).toFixed(1)} km ${km > 0 ? "downstream" : "upstream"}`}`;
    }

    // Cloud shadows drift with the wind; only on fairly clear days with the sun up
    cloudU.uCloudOff.value.x += wind.uWindDir.value.x * dt * (0.004 + env.wind * 0.012);
    cloudU.uCloudOff.value.y += wind.uWindDir.value.y * dt * (0.004 + env.wind * 0.012);
    cloudU.uCloudAmt.value = env.day * (1 - env.cur.overcast) * (0.25 + env.cur.cloud * 0.5);
    // Lens: rain on the lens (not under the canopy in first person), sun shafts when the sun is in view
    lu.uTime.value = t;
    lu.uRain.value = env.rain * (camMode === "first" ? 0.45 : 1);
    sunScreen.copy(camera.position).addScaledVector(env.sunDir, 1000).project(camera);
    const inView = sunScreen.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(sunScreen.x), Math.abs(sunScreen.y)) * 0.7) : 0;
    lu.uSun.value.set(sunScreen.x * 0.5 + 0.5, sunScreen.y * 0.5 + 0.5);
    // Sun glare only when the sun is actually out (not behind a cloud)
    lu.uSunAmt.value = inView * env.day * (1 - env.cur.overcast * 0.6) * (1 - env.cur.fog * 20) * (env.sunT ?? 1);
    lu.uSat.value = 1.06 - env.cur.overcast * 0.12 + env.dusk * 0.08;
    lu.uTint.value.set(1 + env.dusk * 0.04, 1, 1 - env.dusk * 0.03 + env.night * 0.04);
    sky.uniforms.uMirror.value = 1;
    reflection.render(0);
    sky.uniforms.uMirror.value = 0;
    composer.render(dt);
  }
  window.__app = { atmo, boat, setCam, scene, renderer, camera, controls, people, village, chunks, water, game, riverX, heightAt, gust, stormGust, audio };
  requestAnimationFrame(frame);
}

init().catch((e) => {
  console.error(e);
  $("loading-text").textContent = "Your browser couldn't start WebGL 2. Try a recent Chrome, Edge, Firefox or Safari.";
});
