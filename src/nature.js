// Grass, rice, trees, palms, flowers, birds and fireflies. Everything that sways uses the
// shared wind uniforms, so storms bend the whole countryside at once.
import * as THREE from "three";
import { A, geometryByMaterial } from "./assets.js";
import { addCloudShadow } from "./fx.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng, fbm, clamp } from "./noise.js";
import { heightAt, riverX, villageCenter } from "./world.js";

export const wind = { uTime: { value: 0 }, uWind: { value: 0.2 }, uWindDir: { value: new THREE.Vector2(1, 0.35).normalize() } };

// Bend vertices sideways with the wind: more at the top (height h), phase from world position
function addWind(material, { height = 1, bend = 1, flutter = 0 } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, wind);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uWind; uniform vec2 uWindDir;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = instanceMatrix[3].xyz;
          #else
            vec3 ip = modelMatrix[3].xyz;
          #endif
          float k = clamp(position.y / ${height.toFixed(2)}, 0.0, 1.5); k *= k;
          float ph = dot(ip.xz, vec2(0.11, 0.07));
          float gust = 0.55 + 0.45 * sin(uTime * 0.7 + ph * 0.3);
          float sway = (sin(uTime * (1.6 + uWind * 2.5) + ph) * (0.35 + uWind) + uWind * 1.4 * gust) * ${bend.toFixed(3)};
          // Instances are rotated, so push in local space toward the wind roughly
          transformed.xz += uWindDir * sway * k;
          transformed.y -= abs(sway) * k * 0.15 * ${bend.toFixed(3)};
          ${flutter ? `transformed += normal * sin(uTime * 9.0 + position.x * 4.0 + ph) * ${flutter.toFixed(3)} * (0.3 + uWind);` : ""}
        }`);
  };
  return addCloudShadow(material);
}

// Shadow-casting cut-out leaves need a matching depth material
function alphaDepth(map) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 });
}

// ---------------------------------------------------------------- Grass & rice
function bladeGeometry(w = 0.12, h = 1, segs = 3) {
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, ww = w * (1 - t * 0.92);
    const bend = t * t * 0.25;
    pos.push(-ww / 2, t * h, bend, ww / 2, t * h, bend);
  }
  for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Point normals up a bit so blades light like a lawn instead of flat cards
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.4, 0.9, n.getZ(i) * 0.4);
  return g;
}

function tuft(blades, w, h, r) {
  const parts = [];
  for (let i = 0; i < blades; i++) {
    const g = bladeGeometry(w, h * (0.7 + r() * 0.5));
    g.rotateY(r() * Math.PI * 2);
    g.rotateX((r() - 0.5) * (blades > 6 ? 0.9 : 0.35));
    g.rotateY(r() * Math.PI * 2);
    g.translate((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3);
    parts.push(g);
  }
  const m = mergeGeometries(parts);
  // Soft, mostly-up normals: a tuft shades like a clump rather than a few flat cards
  const n = m.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i); if (v.y < 0) v.negate(); v.multiplyScalar(0.35).add(new THREE.Vector3(0, 0.65, 0)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return m;
}

function grassMaterial(root, tip) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvH = position.y;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        diffuseColor.rgb *= mix(vec3(${root.join(",")}), vec3(${tip.join(",")}), clamp(vH * 1.1, 0.0, 1.0));`);
  };
  return addWind(m, { height: 0.9, bend: 0.32 });
}

// ---------------------------------------------------------------- Broadleaf trees
function broadleafParts(r) {
  // Trunk with two main branches
  const trunk = new THREE.CylinderGeometry(0.28, 0.45, 5.2, 9, 4);
  trunk.translate(0, 2.6, 0);
  const b1 = new THREE.CylinderGeometry(0.14, 0.24, 3.2, 7); b1.rotateZ(0.7); b1.translate(-1.0, 5.4, 0);
  const b2 = new THREE.CylinderGeometry(0.12, 0.22, 3.0, 7); b2.rotateZ(-0.6); b2.rotateY(1.2); b2.translate(0.5, 5.6, 0.8);
  const wood = mergeGeometries([trunk, b1, b2]);
  // Canopy: many leaf cards in a lumpy dome; normals point outward so it shades like a crown
  const cards = [];
  const C = new THREE.Vector3(0, 7.2, 0);
  for (let i = 0; i < 70; i++) {
    const g = new THREE.PlaneGeometry(2.6, 2.6);
    const dir = new THREE.Vector3(r() - 0.5, (r() - 0.25) * 0.8, r() - 0.5).normalize();
    const rad = 2.2 + r() * 1.9;
    const at = C.clone().addScaledVector(dir, rad).multiply(new THREE.Vector3(1.15, 0.72, 1.15));
    g.lookAt(dir);
    g.rotateZ(r() * Math.PI);
    g.translate(at.x, at.y + C.y * 0.28, at.z);
    const n = g.attributes.normal;
    for (let j = 0; j < n.count; j++) n.setXYZ(j, dir.x, dir.y * 0.6 + 0.4, dir.z);
    cards.push(g);
  }
  return { wood, leaves: mergeGeometries(cards) };
}

function palmParts(r) {
  const pts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(Math.sin(t * 1.4) * 1.6, t * 10.5, 0)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const trunk = new THREE.TubeGeometry(curve, 24, 0.22, 8, false);
  // Rings on the trunk via UV stretch
  const top = curve.getPoint(1);
  const fronds = [];
  for (let i = 0; i < 13; i++) {
    const g = new THREE.PlaneGeometry(5.2, 1.5, 10, 1);
    const pos = g.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const x = pos.getX(j) + 2.6; // 0..5.2 from the crown outward
      pos.setX(j, x);
      pos.setZ(j, -0.09 * x * x + 0.18 * x); // droop (becomes vertical after rotateX)
    }
    g.computeVertexNormals();
    g.rotateX(-Math.PI / 2 + (r() - 0.5) * 0.2);
    g.rotateY((i / 13) * Math.PI * 2 + r() * 0.3);
    g.rotateZ(-0.15 + r() * 0.3);
    g.translate(top.x, top.y, top.z);
    fronds.push(g);
  }
  return { wood: trunk, leaves: mergeGeometries(fronds) };
}

function bambooParts(r) {
  // A clump of tall culms leaning outward, with feathery leaves on the upper half
  const culms = [], cards = [];
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, rr = r() * 0.9, h = 8 + r() * 4, lean = 0.06 + r() * 0.12;
    const g = new THREE.CylinderGeometry(0.045, 0.065, h, 6, 4);
    g.translate(0, h / 2, 0);
    g.rotateZ(lean); g.rotateY(a);
    g.translate(Math.cos(a) * rr, 0, Math.sin(a) * rr);
    culms.push(g);
    for (let k = 0; k < 9; k++) {
      const t = 0.45 + r() * 0.55, c = new THREE.PlaneGeometry(1.5, 1.1);
      const dir = new THREE.Vector3(r() - 0.5, r() * 0.3 - 0.1, r() - 0.5).normalize();
      c.lookAt(dir); c.rotateZ(r() * Math.PI);
      const along = new THREE.Vector3(0, t * h, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), lean).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      c.translate(along.x + Math.cos(a) * rr + dir.x * 0.7, along.y, along.z + Math.sin(a) * rr + dir.z * 0.7);
      const n = c.attributes.normal;
      for (let j = 0; j < n.count; j++) n.setXYZ(j, dir.x, 0.6, dir.z);
      cards.push(c);
    }
  }
  return { wood: mergeGeometries(culms), leaves: mergeGeometries(cards) };
}

// Kash: tall river-bank grass with soft white plumes (autumn on the chars)
function kashMaterial() {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvH = position.y;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        diffuseColor.rgb *= mix(mix(vec3(0.2, 0.28, 0.08), vec3(0.52, 0.56, 0.3), clamp(vH / 1.2, 0.0, 1.0)), vec3(1.02, 0.98, 0.9), smoothstep(1.25, 1.5, vH));`);
  };
  return addWind(m, { height: 1.9, bend: 0.5 });
}
function kashTuft(r) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const g = bladeGeometry(0.07, 1.5 + r() * 0.4, 4);
    g.rotateY(r() * Math.PI * 2); g.rotateX((r() - 0.5) * 0.5);
    g.translate((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3);
    parts.push(g);
  }
  // Soft plumes: thin feathery strips fanning out and drooping from the tops
  for (let i = 0; i < 9; i++) {
    const g = new THREE.PlaneGeometry(0.05, 0.62, 1, 3);
    const pos = g.attributes.position;
    for (let j = 0; j < pos.count; j++) { const t = (pos.getY(j) + 0.31) / 0.62; pos.setX(j, pos.getX(j) * (0.6 + Math.sin(t * Math.PI) * 1.6)); pos.setZ(j, t * t * 0.18); }
    g.translate(0, 0.31, 0);
    g.rotateX(-0.25 - r() * 0.35);
    g.rotateY(r() * Math.PI * 2);
    g.translate((r() - 0.5) * 0.25, 1.3 + r() * 0.35, (r() - 0.5) * 0.25);
    g.deleteAttribute("uv");
    parts.push(g);
  }
  return mergeGeometries(parts);
}

// Everything plants need, built once and shared by every chunk of the river
export function makePlantKit(T) {
  const r = rng(301);
  let banana = null, bananaMat = null;
  const shared = (g) => { g.userData.shared = true; return g; };
  const barkMat = new THREE.MeshStandardMaterial({ map: T.bark, roughness: 0.95 });
  const leafMat = addWind(new THREE.MeshStandardMaterial({ map: T.leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }), { height: 9, bend: 0.22, flutter: 0.04 });
  const palmTrunkMat = new THREE.MeshStandardMaterial({ map: T.bark, color: 0xb8a088, roughness: 0.9 });
  const frondMat = addWind(new THREE.MeshStandardMaterial({ map: T.frond, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 }), { height: 11, bend: 0.5, flutter: 0.06 });
  const bambooMat = addWind(new THREE.MeshStandardMaterial({ color: 0x8a9a3a, roughness: 0.55 }), { height: 10, bend: 0.35 });
  const bambooLeafMat = addWind(new THREE.MeshStandardMaterial({ map: T.leaves, color: 0xd8e890, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75 }), { height: 10, bend: 0.35, flutter: 0.05 });
  let tree = broadleafParts(r), palm = palmParts(r), bamboo = bambooParts(r);
  for (const p of [tree, palm, bamboo]) { shared(p.wood); shared(p.leaves); }
  // The Blender trees (mango, coconut palm, bamboo clump, banana) when they're loaded
  const one = (n) => geometryByMaterial(n, "trees")[0]?.geo;
  if (A.gltf.trees && A.tex.leaves) {
    tree = { wood: one("mango_wood"), leaves: one("mango_leaves"), tint: [0.25, 0.25, 0.82] };
    palm = { wood: one("palm_wood"), leaves: one("palm_leaves"), tint: [0.2, 0.15, 0.9] };
    bamboo = { wood: one("bamboo_wood"), leaves: one("bamboo_leaves") };
    const bark = A.tex.bark;
    barkMat.map = bark.map; barkMat.normalMap = bark.normal; barkMat.aoMap = bark.arm; barkMat.roughnessMap = bark.arm; barkMat.roughness = 1;
    palmTrunkMat.map = bark.map; palmTrunkMat.normalMap = bark.normal; palmTrunkMat.color.setHex(0xc8b8a0);
    leafMat.map = A.tex.leaves; leafMat.alphaTest = 0.4; leafMat.roughness = 0.65;
    bambooLeafMat.map = A.tex.leaves; bambooLeafMat.color.setHex(0xc8e070);
    bambooMat.color.setHex(0x6f7f2c);
    // Blender's own vertex colours are the second set (the first is plain white)
    for (const g of [palm.leaves, one("banana")]) if (g && g.attributes.color_1) { g.setAttribute("color", g.attributes.color_1); g.deleteAttribute("color_1"); }
    frondMat.map = null; frondMat.alphaTest = 0; frondMat.vertexColors = true; frondMat.color.setRGB(2.2, 2.2, 2.2);
    bananaMat = addWind(new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2), side: THREE.DoubleSide, roughness: 0.6 }), { height: 3, bend: 0.25, flutter: 0.04 });
    banana = one("banana");
  }
  const g = shared(tuft(11, 0.038, 0.62, r)), rice = shared(tuft(7, 0.05, 0.75, r)), kash = shared(kashTuft(r));
  return {
    grass: { geo: g, mat: grassMaterial([0.06, 0.1, 0.025], [0.42, 0.52, 0.2]) },
    rice: { geo: rice, mat: grassMaterial([0.16, 0.24, 0.04], [0.52, 0.62, 0.18]) },
    kash: { geo: kash, mat: kashMaterial() },
    tree: { ...tree, woodMat: barkMat, leafMat, depth: alphaDepth(leafMat.map) },
    palm: { ...palm, woodMat: palmTrunkMat, leafMat: frondMat, depth: frondMat.map ? alphaDepth(T.frond) : null },
    bamboo: { ...bamboo, woodMat: bambooMat, leafMat: bambooLeafMat, depth: alphaDepth(bambooLeafMat.map) },
    banana: banana ? { geo: banana, mat: bananaMat } : null,
    fruit: { geo: shared(new THREE.SphereGeometry(0.16, 8, 6)), mat: new THREE.MeshStandardMaterial({ color: 0xc0271e, roughness: 0.4 }) },
  };
}

// Instanced copies of one plant: spots are { x, y, z, rot, scale, sy?, color? }
export function plantInstances(geo, mat, spots, { shadow = true, depth = null } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach((sp, i) => {
    p.set(sp.x, sp.y, sp.z);
    q.setFromAxisAngle(up, sp.rot);
    s.set(sp.scale, sp.scale * (sp.sy || 1), sp.scale);
    m.setMatrixAt(i, m4.compose(p, q, s));
    if (sp.color) m.setColorAt(i, sp.color);
  });
  m.count = spots.length;
  m.castShadow = shadow; m.receiveShadow = true;
  if (depth) m.customDepthMaterial = depth;
  m.computeBoundingSphere();
  return m;
}

// ---------------------------------------------------------------- Flower garden
export function buildFlowers(scene, center) {
  const r = rng(401);
  const petals = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.CircleGeometry(0.09, 8);
    g.scale(1, 1.7, 1);
    g.translate(0, 0.12, 0);
    g.rotateX(-Math.PI / 2 + 0.35);
    g.rotateY((i / 5) * Math.PI * 2);
    petals.push(g);
  }
  const petalGeo = mergeGeometries(petals);
  petalGeo.translate(0, 0.55, 0);
  const stemGeo = new THREE.CylinderGeometry(0.015, 0.02, 0.55, 5); stemGeo.translate(0, 0.275, 0);
  const centreGeo = new THREE.SphereGeometry(0.06, 8, 6); centreGeo.translate(0, 0.57, 0);

  const bloom = { value: 1 };
  const petalMat = addWind(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), { height: 0.6, bend: 0.12 });
  // Petals open and close slowly, like the blooming flowers of the 2D version
  const prev = petalMat.onBeforeCompile;
  petalMat.onBeforeCompile = (sh, rr) => {
    prev(sh, rr);
    sh.uniforms.uBloom = bloom;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uBloom;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        { vec3 c = vec3(0.0, 0.55, 0.0); vec3 o = transformed - c; float open = mix(0.35, 1.0, uBloom);
          transformed = c + vec3(o.x * open, o.y * open + (1.0 - open) * 0.05, o.z * open); }`);
  };
  const stemMat = addWind(new THREE.MeshStandardMaterial({ color: 0x3f7a22 }), { height: 0.6, bend: 0.12 });
  const centreMat = new THREE.MeshStandardMaterial({ color: 0xf3c623, roughness: 0.5 });

  const rows = 6, cols = 9, N = rows * cols;
  const pm = new THREE.InstancedMesh(petalGeo, petalMat, N);
  const sm = new THREE.InstancedMesh(stemGeo, stemMat, N);
  const cm = new THREE.InstancedMesh(centreGeo, centreMat, N);
  // Marigolds, hibiscus, jasmine and pink periwinkle
  const palette = [0xe8860c, 0xf0a818, 0xb8141c, 0xf2efe6, 0xd8508a, 0xe8760a];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  let i = 0;
  for (let a = 0; a < rows; a++) for (let b = 0; b < cols; b++) {
    const x = center.x + (b - cols / 2) * 0.9 + (r() - 0.5) * 0.3, z = center.z + (a - rows / 2) * 0.9 + (r() - 0.5) * 0.3;
    p.set(x, heightAt(x, z), z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
    s.setScalar(0.9 + r() * 0.5);
    m4.compose(p, q, s);
    pm.setMatrixAt(i, m4); sm.setMatrixAt(i, m4); cm.setMatrixAt(i, m4);
    pm.setColorAt(i, c.set(palette[Math.floor(r() * palette.length)]));
    i++;
  }
  for (const m of [pm, sm, cm]) { m.castShadow = true; scene.add(m); }
  return { bloom };
}

// ---------------------------------------------------------------- Bird flocks
// opts: color, count, height, size, flap (wing beats), speed, radius [x, z], center(), seed
export function buildBirds(scene, opts = {}) {
  const o = { color: 0x1a1a1f, count: 16, height: 38, size: 1, flap: 9, speed: 0.05, radius: [90, 120], spread: 14, seed: 501, center: null, ...opts };
  const g = new THREE.BufferGeometry();
  // Two wings and a slim body; wing tips flap in the shader
  g.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 0, 0.35, -0.9, 0, -0.05, 0, 0, -0.25,
    0, 0, 0.35, 0, 0, -0.25, 0.9, 0, -0.05,
    0, 0.04, 0.55, -0.06, 0, -0.5, 0.06, 0, -0.5,
  ], 3));
  g.computeVertexNormals();
  const uniforms = { uTime: wind.uTime };
  const mat = new THREE.MeshBasicMaterial({ color: o.color, side: THREE.DoubleSide, transparent: true, opacity: 1 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        float ph = float(gl_InstanceID) * 1.7;
        transformed.y += sin(uTime * ${o.flap.toFixed(1)} + ph) * abs(position.x) * 0.55;`);
  };
  const mesh = new THREE.InstancedMesh(g, mat, o.count);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const r = rng(o.seed);
  const birds = Array.from({ length: o.count }, () => ({ off: new THREE.Vector3((r() - 0.5) * o.spread, (r() - 0.5) * 4, (r() - 0.5) * o.spread), ph: r() * 6, s: (0.8 + r() * 0.5) * o.size }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const v = villageCenter();
  const center = o.center || (() => ({ x: (v.x + riverX(v.z)) / 2, z: v.z }));
  const pathAt = (t) => { const a = t * o.speed, c = center(); return { x: c.x + Math.cos(a) * o.radius[0], z: c.z + Math.sin(a * 1.3) * o.radius[1] }; };
  return {
    mesh,
    update(t, visible) {
      mat.opacity = visible;
      mesh.visible = visible > 0.02;
      if (!mesh.visible) return;
      // The flock follows a slow looping path; heading comes from where it goes next
      const c = pathAt(t), n = pathAt(t + 0.5);
      const heading = Math.atan2(n.x - c.x, n.z - c.z);
      birds.forEach((b, i) => {
        p.set(c.x + b.off.x + Math.sin(t * 0.6 + b.ph) * 2, o.height + b.off.y + Math.sin(t * 0.9 + b.ph) * 1.5, c.z + b.off.z);
        e.set(Math.sin(t + b.ph) * 0.1, heading, Math.sin(t * 0.7 + b.ph) * 0.2);
        q.setFromEuler(e);
        sc.setScalar(b.s);
        mesh.setMatrixAt(i, m4.compose(p, q, sc));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- Fireflies (night, no rain)
// They hover over the land near the boat and are moved along as the boat travels.
export function buildFireflies(scene, T) {
  const r = rng(601);
  const N = 260;
  const base = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) seed[i] = r() * 100;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(base, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: wind.uTime, uAlpha: { value: 0 }, uMap: { value: T.dot } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime; attribute float aSeed; varying float vB;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.4 + aSeed) * 1.5, sin(uTime * 0.7 + aSeed * 2.0) * 0.6, cos(uTime * 0.35 + aSeed) * 1.5);
        vB = pow(0.5 + 0.5 * sin(uTime * 2.2 + aSeed * 7.0), 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = 26.0 / -mv.z * 10.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform float uAlpha; varying float vB;
      void main() { float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vec3(1.6, 2.4, 0.6) * vB, a * vB * uAlpha); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  let next = 0, last = null;
  return {
    uniforms,
    // Re-seat the fireflies that are furthest behind, a few at a time, over land near the boat
    update(boatPos) {
      if (!last) { last = boatPos.clone(); for (let i = 0; i < N * 3; i++) place(i % N); }
      for (let k = 0; k < 6; k++) {
        const i = next; next = (next + 1) % N;
        if (Math.hypot(base[i * 3] - boatPos.x, base[i * 3 + 2] - boatPos.z) > 150 || base[i * 3 + 1] < -50) place(i);
      }
      function place(i) {
        for (let tries = 0; tries < 12; tries++) {
          const a = r() * Math.PI * 2, d = 12 + r() * 130;
          const x = boatPos.x + Math.cos(a) * d, z = boatPos.z + Math.sin(a) * d, y = heightAt(x, z);
          if (y > 0.4) { base[i * 3] = x; base[i * 3 + 1] = y + 0.6 + r() * 3; base[i * 3 + 2] = z; g.attributes.position.needsUpdate = true; return; }
        }
        base[i * 3 + 1] = -100; // nowhere to land (open water): hide it
        g.attributes.position.needsUpdate = true;
      }
    },
  };
}

export { addWind, clamp };
