// Loads the Blender-made assets (models in public/models, baked PBR textures in public/tex)
// before the world is built, and hands out ready-made materials for them.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export const A = { tex: {}, gltf: {}, ready: false };
const BASE = "./";
const SETS = ["grass", "mud", "sand", "planks", "planks_light", "bark", "plaster", "tin", "thatch", "weave", "cloth", "skin", "croc", "fur"];
const MODELS = ["human", "props", "boat", "trees", "house_tin", "house_thatch", "croc", "animals"];

export async function loadAssets(renderer, onProgress = () => {}) {
  const tl = new THREE.TextureLoader();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = (path, srgb) => new Promise((res) => tl.load(BASE + path, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    res(t);
  }, undefined, () => res(null)));
  const total = SETS.length + MODELS.length + 1;
  let done = 0;
  const tick = () => onProgress(++done / total);
  await Promise.all(SETS.map(async (n) => {
    const [map, normal, arm] = await Promise.all([tex(`tex/${n}_albedo.jpg`, true), tex(`tex/${n}_normal.jpg`), tex(`tex/${n}_arm.jpg`)]);
    A.tex[n] = { map, normal, arm };
    tick();
  }));
  A.tex.leaves = await tex("tex/leaves.png", true); tick();
  const gl = new GLTFLoader();
  await Promise.all(MODELS.map((n) => new Promise((res) => gl.load(BASE + `models/${n}.glb`, (g) => { A.gltf[n] = g; tick(); res(); }, undefined, (e) => { console.warn("missing model", n, e); tick(); res(); }))));
  A.ready = true;
  return A;
}

// A physically based material from one of the baked texture sets
const cache = new Map();
export function pbr(name, { repeat = 1, color = 0xffffff, normalScale = 1, side = THREE.FrontSide, rough = null, metal = null, key = "" } = {}) {
  const id = `${name}|${repeat}|${color}|${normalScale}|${side}|${rough}|${metal}|${key}`;
  if (cache.has(id)) return cache.get(id);
  const t = A.tex[name];
  const m = new THREE.MeshStandardMaterial({ color, side });
  if (t) {
    const rep = (tx) => { if (!tx) return null; if (repeat === 1) return tx; const c = tx.clone(); c.repeat.set(repeat, repeat); c.needsUpdate = true; return c; };
    m.map = rep(t.map); m.normalMap = rep(t.normal); m.normalScale.set(normalScale, normalScale);
    const arm = rep(t.arm);
    m.aoMap = arm; m.roughnessMap = arm; m.metalnessMap = arm;
    m.roughness = rough ?? 1; m.metalness = metal ?? (name === "tin" ? 1 : 0);
    m.aoMapIntensity = 0.8;
  }
  cache.set(id, m);
  return m;
}

// Every mesh under a glTF node, with its material name
export function meshesOf(name, model) {
  const g = A.gltf[model];
  if (!g) return [];
  const node = g.scene.getObjectByName(name);
  if (!node) return [];
  const out = [];
  node.updateWorldMatrix(true, true);
  node.traverse((o) => { if (o.isMesh) out.push(o); });
  return out;
}

// One geometry per material for a glTF node, baked into the node's own space (for instancing / merging)
const geoCache = new Map();
export function geometryByMaterial(name, model) {
  const ck = model + "/" + name;
  if (geoCache.has(ck)) return geoCache.get(ck);
  const res = geometryByMaterialRaw(name, model);
  if (res.length) geoCache.set(ck, res);
  return res;
}
function geometryByMaterialRaw(name, model) {
  const g = A.gltf[model];
  const node = g?.scene.getObjectByName(name);
  if (!node) return [];
  node.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const out = [];
  node.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    geo.userData.shared = true;
    out.push({ geo, mat: o.material.name || "default", src: o.material });
  });
  return out;
}
