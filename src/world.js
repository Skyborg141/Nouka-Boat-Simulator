// The shape of the land: a winding river through flat Bengal countryside.
// heightAt() and riverDist() are used by the terrain, the water, the boat and to place things.
import * as THREE from "three";
import { fbm, smoothstep, lerp, clamp } from "./noise.js";

export const WORLD = 900;          // metres across
export const HALF = WORLD / 2;
export const WATER_Y = 0;

// River centre line: x as a function of z
export const riverX = (z) => 26 * Math.sin(z * 0.0105) + 11 * Math.sin(z * 0.027 + 1.3);
const riverSlope = (z) => 26 * 0.0105 * Math.cos(z * 0.0105) + 11 * 0.027 * Math.cos(z * 0.027 + 1.3);
export const riverHalfWidth = (z) => 27 + 6 * Math.sin(z * 0.019 + 0.7);

// Horizontal distance from the river centre line (signed: west < 0 < east)
export function riverSigned(x, z) {
  return (x - riverX(z)) / Math.sqrt(1 + riverSlope(z) ** 2);
}
export const riverDist = (x, z) => Math.abs(riverSigned(x, z));

// The village sits on the west bank; paddy fields fill the east bank
export const VILLAGE = { z: 10, side: -1 };
export const villageCenter = () => ({ x: riverX(VILLAGE.z) - 70, z: VILLAGE.z });

// Every house: the main homestead around its courtyard, plus smaller homesteads along both banks.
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
  // West bank homesteads face east (the river); east bank ones face west
  for (const [z, off, w] of [[-205, 30, 7], [-150, 24, 8], [-85, 34, 7], [95, 26, 8], [150, 30, 7], [215, 24, 8], [270, 32, 7]]) {
    homeList.push({ x: riverX(z) - riverHalfWidth(z) - off, z, rot: Math.PI / 2, w, d: 5.2 });
  }
  for (const [z, w] of [[-120, 7], [60, 6.5], [185, 7]]) {
    homeList.push({ x: riverX(z) + riverHalfWidth(z) + 8.5, z, rot: -Math.PI / 2, w, d: 4.6 });
  }
  return homeList;
}
// Is (x, z) within r metres of a house (or the main courtyard)?
export function nearHome(x, z, r = 8) {
  const v = villageCenter();
  if (Math.hypot(x - v.x, z - v.z) < 31) return true;
  return homes().some((h) => Math.hypot(x - h.x, z - h.z) < r + h.w / 2);
}

export function heightAt(x, z) {
  const d = riverDist(x, z);
  const hw = riverHalfWidth(z);
  // Gentle rolling land, flatter near the river
  const roll = (fbm(x * 0.006 + 40, z * 0.006 - 13, { octaves: 4, seed: 5 }) - 0.45) * 7;
  const far = smoothstep(hw + 25, hw + 160, d);
  let land = 0.85 + roll * far + far * 1.5;
  // Low raised ridge at the world edge (tree lines, embankments)
  const edge = Math.max(Math.abs(x), Math.abs(z));
  land += smoothstep(HALF - 120, HALF, edge) * 10 * fbm(x * 0.01, z * 0.01, { octaves: 3, seed: 8 });
  // Flat yard around the village
  const vc = villageCenter();
  const vy = smoothstep(70, 30, Math.hypot(x - vc.x, z - vc.z));
  land = lerp(land, 1.1, vy);
  for (const h of homes()) {
    if (h.main) continue;
    const f = smoothstep(16, 8, Math.hypot(x - h.x, z - h.z));
    if (f > 0) land = lerp(land, 1.0, f);
  }
  // River bed: deepest in the middle, muddy slope up to the bank
  const bedDepth = -3.2 + fbm(x * 0.03, z * 0.03, { octaves: 2, seed: 6 }) * 0.8;
  const bed = lerp(bedDepth, -0.6, smoothstep(hw * 0.35, hw, d));
  const t = smoothstep(hw - 3, hw + 4, d);
  return lerp(bed, land, t);
}

// Unit vector pointing downstream (+z) along the river at z
export function riverDir(z) {
  const s = riverSlope(z);
  const l = Math.sqrt(1 + s * s);
  return { x: s / l, z: 1 / l };
}

export function buildTerrain(T) {
  const SEG = 360;
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const n = pos.count;
  const uv = new Float32Array(n * 2);
  const splat = new Float32Array(n * 2); // x: mud/bank, y: paddy field
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = heightAt(x, z);
    pos.setY(i, y);
    uv[i * 2] = x / 7; uv[i * 2 + 1] = z / 7;
    const d = riverDist(x, z), hw = riverHalfWidth(z), side = riverSigned(x, z);
    // Mud on the banks and under water, plus worn paths
    let mud = 1 - smoothstep(hw + 1, hw + 7, d);
    const path = 1 - smoothstep(1.2, 2.6, Math.abs(z - (VILLAGE.z + 6 + Math.sin(x * 0.05) * 4)));
    if (side < 0 && d > hw && d < hw + 90) mud = Math.max(mud, path * 0.85);
    for (const h of homes()) if (!h.main) mud = Math.max(mud, smoothstep(11, 6, Math.hypot(x - h.x, z - h.z)) * 0.8);
    mud = clamp(mud + (fbm(x * 0.08, z * 0.08, { octaves: 2, seed: 15 }) - 0.6) * 0.6 * (1 - mud), 0, 1);
    // Paddy fields east of the river: rectangular plots
    let field = side > 0 && d > hw + 12 && d < hw + 220 && Math.abs(z) < 320 ? 1 : 0;
    if (field && homes().some((h) => !h.main && Math.hypot(x - h.x, z - h.z) < 12)) field = 0;
    splat[i * 2] = mud; splat[i * 2 + 1] = field;
    // Large-scale tint so the grass isn't uniform
    const tint = fbm(x * 0.01, z * 0.01, { octaves: 3, seed: 25 });
    col[i * 3] = 0.85 + tint * 0.3; col[i * 3 + 1] = 0.9 + tint * 0.2; col[i * 3 + 2] = 0.85 + tint * 0.2;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("aSplat", new THREE.BufferAttribute(splat, 2));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({ map: T.grass, vertexColors: true, roughness: 0.92, metalness: 0 });
  const uniforms = { uMud: { value: T.mud }, uWet: { value: 0 }, uTime: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aSplat;\nvarying vec2 vSplat;\nvarying vec3 vWPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = aSplat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uMud;\nuniform float uWet;\nvarying vec2 vSplat;\nvarying vec3 vWPos;")
      .replace("#include <map_fragment>", `
        vec4 grassC = texture2D(map, vMapUv);
        vec4 mudC = texture2D(uMud, vMapUv * 0.8);
        // Paddy: young rice, striped rows, slightly yellow-green
        float rows = 0.5 + 0.5 * sin(vWPos.x * 3.1);
        vec3 paddy = mix(vec3(0.33, 0.47, 0.13), vec3(0.52, 0.6, 0.2), rows * 0.5 + 0.25) ;
        // Plot borders (ails) every ~28 m
        vec2 cell = abs(fract(vWPos.xz / vec2(28.0, 22.0)) - 0.5);
        float ail = smoothstep(0.47, 0.49, max(cell.x, cell.y));
        vec3 field = mix(paddy * (0.85 + 0.3 * grassC.g), mudC.rgb * 0.9, ail);
        vec3 c = mix(grassC.rgb, field, vSplat.y);
        c = mix(c, mudC.rgb, vSplat.x);
        diffuseColor.rgb *= c;
        // Wet ground is darker
        diffuseColor.rgb *= mix(1.0, 0.62, uWet * (0.6 + 0.4 * vSplat.x));
      `)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, uWet * (0.5 + 0.5 * vSplat.x));");
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.uniforms = uniforms;
  return mesh;
}
