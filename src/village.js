// A small Bengal homestead: mud-walled houses with tin roofs around a courtyard,
// a flower garden, haystacks, a bamboo fence, door lanterns and a wooden ghat (jetty).
import * as THREE from "three";
import { hasHouseModel, housePieces, houseMaterials } from "./houses3d.js";
import { pbr, A } from "./assets.js";
import { heightAt, riverX, riverHalfWidth, villageCenter, VILLAGE, homes } from "./world.js";

export function buildVillage(scene, T) {
  const v = villageCenter();
  const wallTex = T.wall.clone(); wallTex.repeat.set(2.2, 1); wallTex.needsUpdate = true;
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 });
  const plinthMat = new THREE.MeshStandardMaterial({ map: T.mud, color: 0xb89a7a, roughness: 1 });
  const tinTex = T.tin.clone(); tinTex.repeat.set(3, 1); tinTex.needsUpdate = true;
  const tinBump = T.tinBump.clone(); tinBump.repeat.set(3, 1); tinBump.needsUpdate = true;
  const roofMat = new THREE.MeshStandardMaterial({ map: tinTex, bumpMap: tinBump, bumpScale: 2.5, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide });
  const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.8 });
  // Shared by every window: glows warm after dark (driven from main.js)
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x1b140c, emissive: 0xffb45a, emissiveIntensity: 0, roughness: 0.6 });
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0x2a1c0c, emissive: 0xffc070, emissiveIntensity: 0 });

  const lights = [];
  const shadowy = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

  function house(x, z, rot, w = 8, d = 5.5, h = 2.7, withLight = true) {
    const g = new THREE.Group();
    const y0 = heightAt(x, z);
    g.position.set(x, y0, z);
    g.rotation.y = rot;
    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.22), lanternMat);
    lantern.position.set(0.95, 0.45 + 2.25, d / 2 + 0.25);
    g.add(lantern);
    if (hasHouseModel()) {
      const rnd = (() => { let s = Math.floor(x * 73 + z * 19) >>> 0; return () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return s / 4294967296; }; })();
      for (const { geo, mat } of housePieces(withLight || rnd() < 0.75 ? "tin" : "thatch", w, d, rnd, windowMat)) {
        const m = new THREE.Mesh(geo, mat);
        if (mat !== windowMat) shadowy(m);
        g.add(m);
      }
      lantern.position.set(0.95, 2.45, d / 2 + 0.12);
      if (withLight) {
        const light = new THREE.PointLight(0xffb060, 0, 16, 2);
        light.position.copy(lantern.position).add(new THREE.Vector3(0, -0.1, 0.25));
        g.add(light);
        lights.push(light);
      }
      scene.add(g);
      return g;
    }
    g.add(shadowy(new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.5, d + 0.8), plinthMat)).translateY(0.2));
    const walls = shadowy(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat));
    walls.position.y = 0.45 + h / 2;
    g.add(walls);
    // Gable ends
    const pitch = 0.5, rise = (d / 2) * Math.tan(pitch);
    const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]);
    for (const sx of [-1, 1]) {
      const gable = shadowy(new THREE.Mesh(new THREE.ShapeGeometry(tri), wallMat));
      gable.rotation.y = Math.PI / 2 * sx;
      gable.position.set(sx * w / 2, 0.45 + h, 0);
      g.add(gable);
    }
    // Two tin roof slopes with an overhang
    const over = 0.7, slopeLen = (d / 2 + over) / Math.cos(pitch);
    for (const sz of [-1, 1]) {
      const roof = shadowy(new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 0.05, slopeLen), roofMat));
      roof.rotation.x = sz * pitch;
      roof.position.set(0, 0.45 + h + rise / 2 - (over * Math.tan(pitch)) / 2 + 0.05, sz * (d / 2 + over) / 2);
      g.add(roof);
    }
    // Door and windows on the front (+z)
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.08), woodMat);
    door.position.set(0, 0.45 + 1.0, d / 2 + 0.02);
    g.add(door);
    for (const sx of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.06), windowMat);
      win.position.set(sx * w * 0.3, 0.45 + 1.55, d / 2 + 0.03);
      g.add(win);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.18), woodMat);
      sill.position.set(sx * w * 0.3, 0.45 + 1.12, d / 2 + 0.06);
      g.add(sill);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.06), windowMat);
    back.position.set(0, 0.45 + 1.55, -d / 2 - 0.03);
    g.add(back);

    // Real lights only at the main homestead (each light costs every pixel some work)
    if (withLight) {
      const light = new THREE.PointLight(0xffb060, 0, 16, 2);
      light.position.copy(lantern.position).add(new THREE.Vector3(0, -0.1, 0.25));
      g.add(light);
      lights.push(light);
    }
    scene.add(g);
    return g;
  }

  // Every house in the world (see homes() in world.js); remember where each front door is
  const doors = [];
  for (const hm of homes()) {
    house(hm.x, hm.z, hm.rot, hm.w, hm.d, 2.7, !!hm.main);
    const out = hm.d / 2 + 1.6;
    doors.push({ x: hm.x + Math.sin(hm.rot) * out, z: hm.z + Math.cos(hm.rot) * out, home: hm });
  }

  // Haystacks
  const strawMat = A.tex.thatch ? pbr("thatch", { color: 0xe8d8a8, key: "stack" }) : new THREE.MeshStandardMaterial({ map: T.straw, roughness: 1 });
  const stacks = [[v.x - 14, v.z - 31, 1], [v.x + 9, v.z - 30, 0.8], [v.x - 24, v.z + 22, 0.9]];
  // One haystack beside each of the other homesteads, behind and to the side of the house
  for (const hm of homes()) if (!hm.main) stacks.push([hm.x - Math.sin(hm.rot) * 5 + Math.cos(hm.rot) * (hm.w / 2 + 4), hm.z - Math.cos(hm.rot) * 5 - Math.sin(hm.rot) * (hm.w / 2 + 4), 0.75]);
  for (const [x, z, s] of stacks) {
    const y = heightAt(x, z);
    const base = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(1.9 * s, 2.1 * s, 2.2 * s, 18), strawMat));
    base.position.set(x, y + 1.1 * s, z);
    const top = shadowy(new THREE.Mesh(new THREE.ConeGeometry(2.0 * s, 2.4 * s, 18), strawMat));
    top.position.set(x, y + 2.2 * s + 1.2 * s, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 5), woodMat);
    pole.position.set(x, y + 4.4 * s + 0.4, z);
    scene.add(base, top, pole);
  }

  // Flower garden in front of the courtyard, ringed by a bamboo fence
  const garden = { x: v.x + 10, z: v.z };
  const bambooMat = A.tex.bark ? (() => { const m = pbr("bark", { key: "bamboo" }).clone(); m.color.setRGB(2.6, 2.3, 1.4); m.normalScale.set(0.4, 0.4); return m; })() : new THREE.MeshStandardMaterial({ color: 0xc9b06b, roughness: 0.7 });
  const post = new THREE.CylinderGeometry(0.05, 0.06, 1.1, 6);
  const posts = [];
  const W = 10, D = 7;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    posts.push([garden.x - W / 2 + t * W, garden.z - D / 2], [garden.x - W / 2 + t * W, garden.z + D / 2]);
    if (i % 2 === 0 && i <= 14) posts.push([garden.x - W / 2, garden.z - D / 2 + (i / 14) * D], [garden.x + W / 2, garden.z - D / 2 + (i / 14) * D]);
  }
  const pm = new THREE.InstancedMesh(post, bambooMat, posts.length);
  const m4 = new THREE.Matrix4();
  posts.forEach(([x, z], i) => pm.setMatrixAt(i, m4.makeTranslation(x, heightAt(x, z) + 0.55, z)));
  pm.castShadow = true;
  scene.add(pm);
  for (const [x1, z1, x2, z2] of [[-1, -1, 1, -1], [-1, 1, 1, 1], [-1, -1, -1, 1], [1, -1, 1, 1]]) {
    const a = new THREE.Vector3(garden.x + x1 * W / 2, 0, garden.z + z1 * D / 2), b = new THREE.Vector3(garden.x + x2 * W / 2, 0, garden.z + z2 * D / 2);
    for (const hgt of [0.45, 0.85]) {
      const len = a.distanceTo(b);
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 5), bambooMat);
      rail.position.set((a.x + b.x) / 2, heightAt((a.x + b.x) / 2, (a.z + b.z) / 2) + hgt, (a.z + b.z) / 2);
      rail.rotation.z = Math.PI / 2;
      rail.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      scene.add(rail);
    }
  }

  // Ghat: wooden jetty from the west bank into the river
  const gz = VILLAGE.z + 6;
  const bankX = riverX(gz) - riverHalfWidth(gz);
  const deck = shadowy(new THREE.Mesh(new THREE.BoxGeometry(12, 0.18, 2.6), woodMat));
  deck.position.set(bankX + 3, 0.75, gz);
  scene.add(deck);
  for (let i = 0; i < 5; i++) for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.4, 6), woodMat);
    p.position.set(bankX - 2 + i * 2.6, -0.9, gz + sz * 1.15);
    p.castShadow = true;
    scene.add(p);
  }

  return { windowMat, lanternMat, lights, garden, doors, ghat: { x: bankX + 9, z: gz, bankX, deckY: 0.84 } };
}
