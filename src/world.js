// The shape of the land: an endless winding river through Bengal.
// The river runs along z forever. Every 800 m it changes character (a "reach"): your home village,
// other villages, open paddy, bamboo forest, wide char sandbars or the mohona, where the banks fall
// away and there is only water to the horizon. Neighbouring reaches blend into each other.
// Everything is generated from z (and x), so the same place always looks the same.
import * as THREE from "three";
import { addCloudShadow } from "./fx.js";
import { A } from "./assets.js";
import { fbm, smoothstep, lerp, clamp } from "./noise.js";

export const WATER_Y = 0;
export const SEG = 800;     // length of a reach
export const HOME = 400;    // the home reach: -400 ≤ z < 400
export const CHUNK = 200;   // terrain is built in 200 m slices along the river
export const EXT = 1600;    // land reaches this far either side of the river

// River centre line: x as a function of z
export const riverX = (z) => 26 * Math.sin(z * 0.0105) + 11 * Math.sin(z * 0.027 + 1.3);
const riverSlope = (z) => 26 * 0.0105 * Math.cos(z * 0.0105) + 11 * 0.027 * Math.cos(z * 0.027 + 1.3);

// ---------------------------------------------------------------- Reaches
export const BIOMES = ["home", "village", "paddy", "forest", "char", "open"];
export const BIOME_NAME = { home: "Home village", village: "Village", paddy: "Paddy fields", forest: "Bamboo forest", char: "Char sandbars", open: "Mohona · open water" };
const WIDTH = { village: 29, paddy: 33, forest: 21, char: 90, open: 2300 };
const DOWNSTREAM = ["paddy", "char", "open", "open", "village", "forest"]; // reaches 1, 2, 3…
const UPSTREAM = ["forest", "paddy", "village", "char", "open", "open"];   // reaches -1, -2, -3…

function ihash(n) {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
export const cellHash = (a, b) => ihash(Math.imul(a, 73856093) ^ Math.imul(b, 19349663));

export const segOf = (z) => Math.floor((z + SEG / 2) / SEG);
const segCache = new Map();
export function segBiome(g) {
  if (g === 0 || !Number.isFinite(g)) return "home";
  if (g > 0 && g <= DOWNSTREAM.length) return DOWNSTREAM[g - 1];
  if (g < 0 && -g <= UPSTREAM.length) return UPSTREAM[-g - 1];
  if (segCache.has(g)) return segCache.get(g);
  const h = ihash(g * 7919 + 13);
  let b = h < 0.26 ? "village" : h < 0.46 ? "paddy" : h < 0.63 ? "forest" : h < 0.8 ? "char" : "open";
  const back = g - Math.sign(g);
  // Open water comes in pairs at most; a lone open reach becomes a pair so it feels like a real estuary
  if (b === "open" && segBiome(back) === "open" && segBiome(back - Math.sign(g)) === "open") b = "char";
  if (b !== "open" && segBiome(back) === "open" && segBiome(back - Math.sign(g)) !== "open") b = "open";
  segCache.set(g, b);
  return b;
}
// Half-width of the blend between two reaches (open water flares out slowly)
const blendW = (a, b) => (segBiome(a) === "open" || segBiome(b) === "open" ? 380 : 140);

let wz = NaN, wcache = null;
// Weights of each kind of reach at z (sum to 1)
export function biomeAt(z) {
  if (z === wz) return wcache;
  const w = { home: 0, village: 0, paddy: 0, forest: 0, char: 0, open: 0 };
  const g = segOf(z), u = z + SEG / 2 - g * SEG; // 0..SEG through the reach
  const t0 = blendW(g - 1, g), t1 = blendW(g, g + 1);
  const fromPrev = 1 - smoothstep(-t0, t0, u), toNext = smoothstep(SEG - t1, SEG + t1, u);
  w[segBiome(g)] += 1 - fromPrev - toNext;
  w[segBiome(g - 1)] += fromPrev;
  w[segBiome(g + 1)] += toNext;
  wz = z; wcache = w;
  return w;
}
// The kind of reach you are in (the biggest weight)
export function biomeName(z) {
  const w = biomeAt(z);
  return BIOMES.reduce((a, b) => (w[b] > w[a] ? b : a), "home");
}

let hz = NaN, hcache = 0;
export function riverHalfWidth(z) {
  if (z === hz) return hcache;
  const w = biomeAt(z);
  const wobble = Math.sin(z * 0.019 + 0.7);
  // Blend in log space so a river opening into the mohona flares out like a funnel
  let lw = w.home * Math.log(27 + 6 * wobble);
  for (const k of ["village", "paddy", "forest", "char", "open"]) if (w[k]) lw += w[k] * Math.log(WIDTH[k] * (1 + 0.18 * wobble));
  hz = z; hcache = Math.exp(lw);
  return hcache;
}

// Horizontal distance from the river centre line (signed: west < 0 < east)
export function riverSigned(x, z) {
  return (x - riverX(z)) / Math.sqrt(1 + riverSlope(z) ** 2);
}
export const riverDist = (x, z) => Math.abs(riverSigned(x, z));

// Unit vector pointing downstream (+z) along the river at z
export function riverDir(z) {
  const s = riverSlope(z);
  const l = Math.sqrt(1 + s * s);
  return { x: s / l, z: 1 / l };
}

// ---------------------------------------------------------------- Houses
// The home village sits on the west bank of the home reach
export const VILLAGE = { z: 10, side: -1 };
export const villageCenter = () => ({ x: riverX(VILLAGE.z) - 70, z: VILLAGE.z });

// The houses of the home reach: the main homestead around its courtyard, plus homesteads along both banks.
// rot turns the front door (+z) toward the courtyard or the river.
let homeList = null;
export function homes() {
  if (homeList) return homeList;
  const v = villageCenter();
  homeList = [
    { x: v.x - 2, z: v.z - 17, rot: 0, w: 8, d: 5.5, main: true },
    { x: v.x - 19, z: v.z + 1, rot: Math.PI / 2, w: 9, d: 6, main: true },
    { x: v.x - 2, z: v.z + 18, rot: Math.PI, w: 7, d: 5, main: true },
  ];
  for (const [z, off, w] of [[-205, 30, 7], [-150, 24, 8], [-85, 34, 7], [95, 26, 8], [150, 30, 7], [215, 24, 8], [270, 32, 7]]) {
    homeList.push({ x: riverX(z) - riverHalfWidth(z) - off, z, rot: Math.PI / 2, w, d: 5.2 });
  }
  for (const [z, w] of [[-120, 7], [60, 6.5], [185, 7]]) {
    homeList.push({ x: riverX(z) + riverHalfWidth(z) + 8.5, z, rot: -Math.PI / 2, w, d: 4.6 });
  }
  return homeList;
}

// Homesteads of the other reaches, made up per 200 m chunk from its own seed
function makeHouses(ci) {
  const z0 = ci * CHUNK;
  let seed = (Math.imul(ci, 2654435761) ^ 0x5bd1e995) >>> 0;
  const r = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return seed / 4294967296; };
  const w = biomeAt(z0 + CHUNK / 2);
  if (riverHalfWidth(z0 + CHUNK / 2) > 200) return [];
  const want = w.village * 4.6 + w.paddy * 0.9 + w.forest * 0.6 + w.char * 0.5;
  const n = Math.floor(want + r());
  const list = [];
  for (let tries = 0; list.length < n && tries < 40; tries++) {
    const z = z0 + 16 + r() * (CHUNK - 32);
    const ww = biomeAt(z), hw = riverHalfWidth(z);
    const side = r() < 0.55 ? -1 : 1;
    const pick = r() * (ww.village + ww.paddy + ww.forest + ww.char + 1e-6);
    let off;
    if (pick < ww.village) off = hw + 16 + r() * 42;
    else if (pick < ww.village + ww.paddy) off = hw + 40 + r() * 260;
    else if (pick < ww.village + ww.paddy + ww.forest) off = hw + 15 + r() * 22;
    else off = hw + 16 + r() * 30;
    const x = riverX(z) + side * off;
    if (list.some((h) => Math.hypot(h.x - x, h.z - z) < 26)) continue;
    const rot = (side < 0 ? Math.PI / 2 : -Math.PI / 2) + (r() - 0.5) * 0.5;
    const h = { x, z, rot, w: 6.4 + r() * 2.2, d: 4.5 + r() * 1.1, side, seed: Math.floor(r() * 1e6), proc: true, ghat: off < hw + 30 && r() < 0.45 };
    list.push(h);
    // A smaller second house at right angles, beside the yard
    if (r() < 0.55) {
      const rx = Math.cos(rot), rz = -Math.sin(rot), s = r() < 0.5 ? -1 : 1;
      list.push({ x: x + rx * s * (h.w / 2 + 5.5) - Math.sin(rot) * 3, z: z + rz * s * (h.w / 2 + 5.5) - Math.cos(rot) * 3, rot: rot - s * Math.PI / 2, w: 5, d: 4, proc: true, small: true, seed: Math.floor(r() * 1e6) });
    }
  }
  return list;
}

const houseCache = new Map(), bandCache = new Map();
export function housesForChunk(ci) {
  let list = houseCache.get(ci);
  if (list) return list;
  const z0 = ci * CHUNK, z1 = z0 + CHUNK;
  list = z1 > -HOME && z0 < HOME ? homes().filter((h) => h.z >= z0 && h.z < z1) : makeHouses(ci);
  if (houseCache.size > 4000) { houseCache.clear(); bandCache.clear(); }
  houseCache.set(ci, list);
  return list;
}
// Houses in the chunk holding z and its neighbours
export function housesNear(z) {
  const ci = Math.floor(z / CHUNK);
  let b = bandCache.get(ci);
  if (!b) { b = [...housesForChunk(ci - 1), ...housesForChunk(ci), ...housesForChunk(ci + 1)]; bandCache.set(ci, b); }
  return b;
}
// Is (x, z) within r metres of a house (or the home courtyard)?
export function nearHome(x, z, r = 8) {
  if (Math.abs(z - VILLAGE.z) < 80) { const v = villageCenter(); if (Math.hypot(x - v.x, z - v.z) < 31) return true; }
  for (const h of housesNear(z)) if (Math.abs(h.z - z) < r + 8 && Math.hypot(x - h.x, z - h.z) < r + h.w / 2) return true;
  return false;
}

// ---------------------------------------------------------------- Fields and sandbars
// Rice paddies come in 28 × 22 m plots; each plot is a field or not
export function fieldAt(x, z) {
  const w = biomeAt(z), hw = riverHalfWidth(z), s = riverSigned(x, z), d = Math.abs(s);
  if (d < hw + 12) return 0;
  let p = 0;
  if (w.home) p += w.home * (s > 0 && d < hw + 220 && Math.abs(z) < 320 ? 1 : 0);
  p += w.paddy * (d < hw + 600 ? 1 : 0);
  p += w.village * ((s > 0 ? d > hw + 70 && d < hw + 360 : d > hw + 90 && d < hw + 380) ? 0.85 : 0);
  p += w.char * (d > hw + 50 && d < hw + 240 ? 0.45 : 0);
  if (p <= 0.001) return 0;
  if (!w.home && cellHash(Math.floor(x / 28), Math.floor(z / 22)) > p) return 0;
  if (nearHome(x, z, 9)) return 0;
  return 1;
}

// Sandbar islands in the char reaches (0 = none, 1 = dry sand); a winding channel always stays open
export function islandAt(x, z) {
  const w = biomeAt(z);
  if (w.char < 0.05) return 0;
  const hw = riverHalfWidth(z), s = riverSigned(x, z);
  const chan = hw * 0.45 * Math.sin(z * 0.0042 + 1.1);
  const n = fbm(x * 0.012 + 7, z * 0.0055 - 3, { octaves: 3, seed: 71 });
  let m = smoothstep(0.5, 0.64, n) * smoothstep(16, 34, Math.abs(s - chan)) * smoothstep(hw - 6, hw - 22, Math.abs(s));
  return m * smoothstep(0.05, 0.6, w.char);
}

// ---------------------------------------------------------------- Height
export function heightAt(x, z) {
  const w = biomeAt(z);
  const s = riverSigned(x, z), d = Math.abs(s);
  const hw = riverHalfWidth(z);
  const t = smoothstep(hw - 3, hw + 4, d);
  let y = 0;
  if (t < 1) {
    // River bed: deepest in the middle, muddy slope up to the bank; open water is deeper
    const bedDepth = -3.2 - w.open * 2.5 + fbm(x * 0.03, z * 0.03, { octaves: 2, seed: 6 }) * 0.8;
    y = lerp(bedDepth, -0.6, smoothstep(hw * 0.35, hw, d));
  }
  if (t > 0) {
    // Gentle rolling land, flatter near the river and in the paddy reaches
    const far = smoothstep(hw + 25, hw + 160, d);
    const roll = far > 0 ? (fbm(x * 0.006 + 40, z * 0.006 - 13, { octaves: 4, seed: 5 }) - 0.45) * 7 * (1 - 0.6 * w.paddy) : 0;
    let land = 0.85 + roll * far + far * (1.5 + w.forest * 1.8);
    // Flat yards around the houses
    if (Math.abs(z - VILLAGE.z) < 80) {
      const vc = villageCenter();
      land = lerp(land, 1.1, smoothstep(70, 30, Math.hypot(x - vc.x, z - vc.z)));
    }
    if (d < hw + 420) for (const h of housesNear(z)) {
      if (h.main || Math.abs(h.z - z) > 17) continue;
      const f = smoothstep(16, 8, Math.hypot(x - h.x, z - h.z));
      if (f > 0) land = lerp(land, 1.0, f);
    }
    y = lerp(y, land, t);
  }
  // Sandbars rise out of the river
  if (w.char > 0.05 && d < hw) {
    const isl = islandAt(x, z);
    if (isl > 0) y = lerp(y, 0.55 + fbm(x * 0.05, z * 0.05, { octaves: 2, seed: 72 }) * 0.9, isl);
  }
  return y;
}

// Sand on the char islands and banks, and the beaches where the river opens up
export function sandAt(x, z, y) {
  const w = biomeAt(z), hw = riverHalfWidth(z), d = riverDist(x, z);
  const beach = (w.char + w.open * 0.8) * (1 - smoothstep(hw + 4, hw + 22, d));
  return clamp(Math.max(beach, islandAt(x, z) * 1.3) * smoothstep(-1.5, 0.2, y), 0, 1);
}

// ---------------------------------------------------------------- Terrain chunks
// Columns follow the river: sparse across the open water, dense around the banks, sparse far inland.
const COLS_IN = 20, COLS_BANK = 120, COLS_OUT = 30, BANK_STEP = 2.5;
function sideOffsets(hw) {
  const out = [];
  const a = Math.min(Math.max(0, hw - 70), EXT);
  for (let i = 0; i < COLS_IN; i++) out.push((a * i) / COLS_IN);
  for (let i = 0; i < COLS_BANK; i++) out.push(Math.min(a + i * BANK_STEP, EXT));
  const base = Math.min(a + COLS_BANK * BANK_STEP, EXT), K = 1.12, KN = Math.pow(K, COLS_OUT) - 1;
  for (let i = 1; i <= COLS_OUT; i++) out.push(base + (EXT - base) * ((Math.pow(K, i) - 1) / KN));
  return out;
}
export const TERRAIN_COLS = 2 * (COLS_IN + COLS_BANK + COLS_OUT) - 1;
const HALF_COLS = COLS_IN + COLS_BANK + COLS_OUT;

export function terrainMaterial(T) {
  // With the Blender-baked texture sets: grass, mud and sand, each with albedo, normal and
  // AO/roughness, blended by the splat weights. Two scales of the same texture are mixed so the
  // repeats don't show in the distance. Without them, the old painted textures.
  const S = A.tex;
  const pbrOn = !!(S.grass && S.grass.map && S.mud && S.sand);
  const mat = new THREE.MeshStandardMaterial({ map: pbrOn ? S.grass.map : T.grass, vertexColors: true, roughness: 0.92, metalness: 0 });
  if (pbrOn) { mat.normalMap = S.grass.normal; mat.normalScale.set(1.2, 1.2); }
  const uniforms = {
    uMud: { value: pbrOn ? S.mud.map : T.mud }, uWet: { value: 0 }, uTime: { value: 0 },
    uMudN: { value: S.mud?.normal || null }, uMudR: { value: S.mud?.arm || null },
    uSandA: { value: S.sand?.map || null }, uSandN: { value: S.sand?.normal || null }, uSandR: { value: S.sand?.arm || null },
    uGrassR: { value: S.grass?.arm || null },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aSplat;\nvarying vec3 vSplat;\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = aSplat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D uMud; uniform float uWet; uniform float uTime;
        uniform sampler2D uMudN; uniform sampler2D uMudR; uniform sampler2D uSandA; uniform sampler2D uSandN; uniform sampler2D uSandR; uniform sampler2D uGrassR;
        varying vec3 vSplat; varying vec3 vWPos;
        float tAO = 1.0, tRough = 0.9;
        // Sample a tiling texture at two scales and blend by distance-independent noise, to hide repeats
        vec4 tex2(sampler2D t, vec2 uv) { return mix(texture2D(t, uv), texture2D(t, uv * 0.31 + 0.17), 0.38); }`)
      .replace("#include <map_fragment>", `
        ${pbrOn ? `
        vec2 tuv = vWPos.xz / 3.2;
        vec3 grassC = tex2(map, tuv).rgb;
        vec3 mudC = tex2(uMud, tuv * 0.9).rgb;
        vec3 sandC = tex2(uSandA, tuv * 0.8).rgb;
        vec3 gR = tex2(uGrassR, tuv).rgb, mR = tex2(uMudR, tuv * 0.9).rgb, sR = tex2(uSandR, tuv * 0.8).rgb;
        ` : `
        vec3 grassC = texture2D(map, vMapUv).rgb;
        vec3 mudC = texture2D(uMud, vMapUv * 0.8).rgb;
        vec3 sandC = vec3(0.8, 0.72, 0.55) * (0.78 + 0.45 * mudC.r);
        vec3 gR = vec3(1.0, 0.9, 0.0), mR = gR, sR = gR;
        `}
        // Paddy: young rice, striped rows, slightly yellow-green
        float rows = 0.5 + 0.5 * sin(vWPos.x * 3.1);
        vec3 paddy = mix(vec3(0.16, 0.26, 0.05), vec3(0.3, 0.38, 0.09), rows * 0.5 + 0.25);
        // Plot borders (ails) every 28 × 22 m
        vec2 cell = abs(fract(vWPos.xz / vec2(28.0, 22.0)) - 0.5);
        float ail = smoothstep(0.47, 0.49, max(cell.x, cell.y));
        vec3 field = mix(mix(paddy, mudC * 0.8, 0.35) * (0.85 + 0.6 * grassC.g), mudC, ail);
        vec3 c = mix(grassC, field, vSplat.y);
        c = mix(c, mudC, vSplat.x);
        c = mix(c, sandC, vSplat.z);
        vec3 arm = mix(mix(mix(gR, mR, vSplat.y * 0.5), mR, vSplat.x), sR, vSplat.z);
        tAO = arm.r; tRough = arm.g;
        // A thin wet, foamy line where the land meets the water
        float edge = smoothstep(0.35, 0.05, abs(vWPos.y - 0.05 - 0.08 * sin(uTime * 1.3 + vWPos.x * 0.4 + vWPos.z * 0.3)));
        c = mix(c * mix(1.0, 0.55, smoothstep(0.6, -0.1, vWPos.y)), vec3(0.6, 0.6, 0.56), edge * 0.12 * (vSplat.x + vSplat.z));
        diffuseColor.rgb *= c * ${pbrOn ? "1.15" : "1.0"};
        // Wet ground is darker
        diffuseColor.rgb *= mix(1.0, 0.62, uWet * (0.6 + 0.4 * max(vSplat.x, vSplat.z)));
      `)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = ${pbrOn ? "tRough" : "roughnessFactor"};
        roughnessFactor = mix(roughnessFactor, 0.3, uWet * (0.5 + 0.5 * vSplat.x));`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= mix(1.0, tAO, 0.8);`);
    if (pbrOn) sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_maps>", `
      {
        vec2 tuv = vWPos.xz / 3.2;
        vec3 nG = tex2(normalMap, tuv).xyz * 2.0 - 1.0;
        vec3 nM = tex2(uMudN, tuv * 0.9).xyz * 2.0 - 1.0;
        vec3 nS = tex2(uSandN, tuv * 0.8).xyz * 2.0 - 1.0;
        vec3 mapN = normalize(mix(mix(mix(nG, nM, vSplat.y * 0.5), nM, vSplat.x), nS, vSplat.z));
        mapN.xy *= normalScale;
        normal = normalize(tbn * mapN);
      }`);
  };
  addCloudShadow(mat);
  return { mat, uniforms };
}

// Built a few rows at a time (a generator) so streaming new land never stalls a frame
export function* terrainChunkGen(ci, mat) {
  const z0 = ci * CHUNK, ROWS = Math.round(CHUNK / BANK_STEP);
  const C = TERRAIN_COLS, n = (ROWS + 1) * C;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), splat = new Float32Array(n * 3), col = new Float32Array(n * 3);
  // One extra row before and after (positions only), so normals match the next chunk exactly
  const edge = [new Float32Array(C * 3), new Float32Array(C * 3)];
  for (let j = -1; j <= ROWS + 1; j++) {
    const z = z0 + j * BANK_STEP;
    const hw = riverHalfWidth(z), w = biomeAt(z), rx = riverX(z);
    const offs = sideOffsets(hw);
    const kSlope = Math.sqrt(1 + riverSlope(z) ** 2); // keep distances perpendicular to the river
    const extra = j < 0 ? edge[0] : j > ROWS ? edge[1] : null;
    if (j % 10 === 9) yield;
    for (let c = 0; c < C; c++) {
      const k = c - (HALF_COLS - 1);
      const o = Math.sign(k) * offs[Math.abs(k)] * kSlope;
      const x = rx + o;
      const y = heightAt(x, z);
      if (extra) { extra[c * 3] = x; extra[c * 3 + 1] = y; extra[c * 3 + 2] = z; continue; }
      const i = j * C + c;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      uv[i * 2] = x / 7; uv[i * 2 + 1] = z / 7;
      const d = Math.abs(o) / kSlope, side = Math.sign(o);
      // Mud on the banks and under water, worn paths to the houses
      let mud = 1 - smoothstep(hw + 1, hw + 7, d);
      if (w.home && Math.abs(z - VILLAGE.z) < 120 && side < 0 && d > hw && d < hw + 90) {
        const path = 1 - smoothstep(1.2, 2.6, Math.abs(z - (VILLAGE.z + 6 + Math.sin(x * 0.05) * 4)));
        mud = Math.max(mud, path * 0.85);
      }
      if (d < hw + 400) for (const h of housesNear(z)) if (!h.main && Math.abs(h.z - z) < 12) mud = Math.max(mud, smoothstep(11, 6, Math.hypot(x - h.x, z - h.z)) * 0.8);
      mud = clamp(mud + (fbm(x * 0.08, z * 0.08, { octaves: 2, seed: 15 }) - 0.6) * 0.6 * (1 - mud), 0, 1);
      const sand = sandAt(x, z, y);
      splat[i * 3] = mud * (1 - sand); splat[i * 3 + 1] = d < hw + 620 ? fieldAt(x, z) : 0; splat[i * 3 + 2] = sand;
      // Large-scale tint so the grass isn't uniform; forest floors are darker
      const tint = fbm(x * 0.01, z * 0.01, { octaves: 3, seed: 25 }), dark = 1 - 0.22 * w.forest;
      col[i * 3] = (0.85 + tint * 0.3) * dark; col[i * 3 + 1] = (0.9 + tint * 0.2) * dark; col[i * 3 + 2] = (0.85 + tint * 0.2) * dark;
    }
  }
  // Normals from the grid: across the river × along it
  const nor = new Float32Array(n * 3);
  const P = (j, c, out) => {
    c = Math.max(0, Math.min(C - 1, c));
    const src = j < 0 ? edge[0] : j > ROWS ? edge[1] : pos, i = (j < 0 || j > ROWS ? c : j * C + c) * 3;
    out[0] = src[i]; out[1] = src[i + 1]; out[2] = src[i + 2];
  };
  const a = [0, 0, 0], b = [0, 0, 0], cc = [0, 0, 0], dd = [0, 0, 0];
  for (let j = 0; j <= ROWS; j++) for (let c = 0; c < C; c++) {
    P(j, c + 1, a); P(j, c - 1, b); P(j + 1, c, cc); P(j - 1, c, dd);
    const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2];
    const vx = cc[0] - dd[0], vy = cc[1] - dd[1], vz = cc[2] - dd[2];
    // v × u points up
    let nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
    let l = Math.hypot(nx, ny, nz);
    // Where columns bunch up into the same point there's no slope to measure: point straight up
    // (a zero normal would turn into NaN in the shader and black out the screen through bloom)
    if (!(l > 1e-9)) { nx = 0; ny = 1; nz = 0; l = 1; }
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const i = (j * C + c) * 3;
    nor[i] = nx / l; nor[i + 1] = ny / l; nor[i + 2] = nz / l;
  }
  const idx = new Uint32Array(ROWS * (C - 1) * 6);
  let k = 0;
  for (let j = 0; j < ROWS; j++) for (let c = 0; c < C - 1; c++) {
    const p = j * C + c, q = p + C;
    idx[k++] = p; idx[k++] = q; idx[k++] = p + 1; idx[k++] = q; idx[k++] = q + 1; idx[k++] = p + 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("aSplat", new THREE.BufferAttribute(splat, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
export function buildTerrainChunk(ci, mat) {
  const g = terrainChunkGen(ci, mat);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}
