// Houses from the Blender models (house_tin / house_thatch: 7 × 5 m, door to +z, floor at y = 0.35).
// Each house is the model's geometry per material, stretched to the house's own width and depth.
import * as THREE from "three";
import { A, pbr, geometryByMaterial } from "./assets.js";

export const hasHouseModel = () => !!(A.gltf.house_tin && A.gltf.house_thatch);

let mats = null;
export function houseMaterials(windowMat) {
  if (mats) return mats;
  const ds = THREE.DoubleSide;
  // Old galvanised sheets: dull grey metal, not a mirror; some have rusted brown
  const tin = pbr("tin", { side: ds, normalScale: 1.2 }).clone(); tin.color.setHex(0x9ea4a8); tin.metalness = 0.55; tin.roughness = 1.25; tin.envMapIntensity = 0.7;
  const rust = pbr("tin", { side: ds, key: "rust" }).clone(); rust.color.setHex(0x9a6448); rust.metalness = 0.25; rust.roughness = 1.4;
  // Dry, packed mud for the plinth (the river mud texture is wet and shiny)
  const mud = pbr("mud", { key: "dry" }).clone(); mud.roughnessMap = null; mud.roughness = 0.95; mud.color.setRGB(1.7, 1.45, 1.15);
  mats = {
    mud,
    plaster: [pbr("plaster", {}), (() => { const m = pbr("plaster", { key: "w" }).clone(); m.color.setHex(0xf2e6d2); return m; })(), (() => { const m = pbr("plaster", { key: "b" }).clone(); m.color.setHex(0xd8e0de); return m; })()],
    planks: pbr("planks", { side: ds, key: "house" }),
    planks_light: pbr("planks_light", { side: ds }),
    tin: [tin, rust],
    thatch: pbr("thatch", { side: ds }),
    bamboo: new THREE.MeshStandardMaterial({ color: 0x9a8a50, roughness: 0.6 }),
    dark_metal: new THREE.MeshStandardMaterial({ color: 0x2a2a2c, metalness: 0.7, roughness: 0.5 }),
    window: windowMat,
  };
  return mats;
}

// [{ geo, mat }] for one house; geometries are new (caller owns them), in the house's local space
export function housePieces(kind, w, d, rnd, windowMat) {
  const M = houseMaterials(windowMat);
  const parts = geometryByMaterial(kind === "thatch" ? "house_thatch" : "house_tin", kind === "thatch" ? "house_thatch" : "house_tin");
  const sx = w / 7, sz = d / 5, sy = Math.min(1.15, Math.max(0.85, (sx + sz) / 2));
  const plaster = M.plaster[Math.floor(rnd() * M.plaster.length)];
  const roof = M.tin[rnd() < 0.35 ? 1 : 0];
  return parts.map(({ geo, mat }) => {
    const g = geo.clone();
    g.scale(sx, sy, sz);
    let m = M[mat];
    if (mat === "plaster") m = plaster;
    else if (mat === "tin") m = roof;
    return { geo: g, mat: m || M.dark_metal };
  });
}
