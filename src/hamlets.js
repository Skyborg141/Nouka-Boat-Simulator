// Homesteads along the endless river: mud-walled houses with tin roofs, a haystack, sometimes a
// small bathing ghat. All the houses of one chunk are merged per material, so a whole village
// costs only a handful of draw calls. Windows and lanterns share the home village's glowing materials.
import * as THREE from "three";
import { hasHouseModel, housePieces } from "./houses3d.js";
import { A, pbr } from "./assets.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { heightAt, riverX, riverHalfWidth } from "./world.js";

export function makeHouseKit(T, village) {
  const wallTex = T.wall.clone(); wallTex.repeat.set(2.2, 1); wallTex.needsUpdate = true;
  const tinTex = T.tin.clone(); tinTex.repeat.set(3, 1); tinTex.needsUpdate = true;
  const tinBump = T.tinBump.clone(); tinBump.repeat.set(3, 1); tinBump.needsUpdate = true;
  // Older roofs are rusty; a few houses are thatched with straw
  return {
    wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }),
    plinth: new THREE.MeshStandardMaterial({ map: T.mud, color: 0xb89a7a, roughness: 1 }),
    roof: new THREE.MeshStandardMaterial({ map: tinTex, bumpMap: tinBump, bumpScale: 2.5, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide }),
    rust: new THREE.MeshStandardMaterial({ map: tinTex, bumpMap: tinBump, bumpScale: 2.5, color: 0xb0704a, metalness: 0.35, roughness: 0.6, side: THREE.DoubleSide }),
    thatch: new THREE.MeshStandardMaterial({ map: T.straw, roughness: 1, side: THREE.DoubleSide }),
    wood: A.tex.planks_light ? pbr("planks_light", {}) : new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.8 }),
    straw: A.tex.thatch ? pbr("thatch", { color: 0xe8d8a8, key: "stack" }) : new THREE.MeshStandardMaterial({ map: T.straw, roughness: 1 }),
    window: village.windowMat,
    lantern: village.lanternMat,
  };
}

// Build every homestead in `houses` into one group (one mesh per material)
export function buildHamlet(kit, houses, seedOf = (h) => h.seed || 1) {
  const buckets = new Map();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  let frame = new THREE.Matrix4();
  const add = (geo, mat, local) => {
    if (local) geo.applyMatrix4(local);
    geo.applyMatrix4(frame);
    if (geo.index) geo = geo.toNonIndexed();
    if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(geo);
  };
  const at = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), one);

  for (const h of houses) {
    const rnd = (() => { let s = seedOf(h) >>> 0; return () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return s / 4294967296; }; })();
    const w = h.w, d = h.d, ht = h.small ? 2.3 : 2.5 + rnd() * 0.4;
    const y0 = heightAt(h.x, h.z);
    frame = m4.compose(new THREE.Vector3(h.x, y0, h.z), q.setFromAxisAngle(up, h.rot), one).clone();
    const roofMat = rnd() < 0.2 ? kit.thatch : rnd() < 0.35 ? kit.rust : kit.roof;
    if (hasHouseModel()) {
      for (const { geo, mat } of housePieces(roofMat === kit.thatch ? "thatch" : "tin", w, d, rnd, kit.window)) add(geo, mat);
      add(new THREE.BoxGeometry(0.22, 0.32, 0.22), kit.lantern, at(0.95, 2.45, d / 2 + 0.12));
    } else {
    add(new THREE.BoxGeometry(w + 0.8, 0.5, d + 0.8), kit.plinth, at(0, 0.2, 0));
    add(new THREE.BoxGeometry(w, ht, d), kit.wall, at(0, 0.45 + ht / 2, 0));
    const pitch = roofMat === kit.thatch ? 0.62 : 0.5, rise = (d / 2) * Math.tan(pitch);
    const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]);
    for (const sx of [-1, 1]) add(new THREE.ShapeGeometry(tri), kit.wall, at(sx * w / 2, 0.45 + ht, 0, 0, (Math.PI / 2) * sx));
    const over = 0.7, slopeLen = (d / 2 + over) / Math.cos(pitch);
    for (const sz of [-1, 1]) add(new THREE.BoxGeometry(w + 1.2, roofMat === kit.thatch ? 0.18 : 0.05, slopeLen), roofMat, at(0, 0.45 + ht + rise / 2 - (over * Math.tan(pitch)) / 2 + 0.05, sz * (d / 2 + over) / 2, sz * pitch));
    add(new THREE.BoxGeometry(1.1, 2.0, 0.08), kit.wood, at(0, 1.45, d / 2 + 0.02));
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.9, 0.75, 0.06), kit.window, at(sx * w * 0.3, 2.0, d / 2 + 0.03));
      add(new THREE.BoxGeometry(1.1, 0.1, 0.18), kit.wood, at(sx * w * 0.3, 1.57, d / 2 + 0.06));
    }
    add(new THREE.BoxGeometry(0.22, 0.32, 0.22), kit.lantern, at(0.95, 2.7, d / 2 + 0.25));
    }
    if (h.small) continue;
    // Haystack beside the house
    const hx = -(w / 2 + 4), hz = -4, s = 0.65 + rnd() * 0.25;
    const hy = heightAt(h.x + Math.cos(h.rot) * hx + Math.sin(h.rot) * hz, h.z - Math.sin(h.rot) * hx + Math.cos(h.rot) * hz) - y0;
    add(new THREE.CylinderGeometry(1.9 * s, 2.1 * s, 2.2 * s, 14), kit.straw, at(hx, hy + 1.1 * s, hz));
    add(new THREE.ConeGeometry(2.0 * s, 2.4 * s, 14), kit.straw, at(hx, hy + 3.4 * s, hz));
    add(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 5), kit.wood, at(hx, hy + 4.4 * s + 0.4, hz));
  }
  // Bathing ghats: a short plank jetty from the bank into the river
  frame = new THREE.Matrix4();
  for (const h of houses) {
    if (!h.ghat) continue;
    const z = h.z, side = h.side, hw = riverHalfWidth(z), bankX = riverX(z) + side * hw;
    const g = at(bankX - side * 2.5, 0.75, z, 0, 0, 0);
    add(new THREE.BoxGeometry(7, 0.16, 2), kit.wood, g);
    for (let i = 0; i < 3; i++) for (const sz of [-1, 1]) add(new THREE.CylinderGeometry(0.1, 0.12, 3.2, 6), kit.wood, at(bankX - side * (0.5 + i * 2.4), -0.8, z + sz * 0.85));
  }
  const group = new THREE.Group();
  for (const [mat, list] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = mat !== kit.window && mat !== kit.lantern;
    mesh.receiveShadow = true;
    group.add(mesh);
    list.forEach((g) => g.dispose());
  }
  return group;
}
