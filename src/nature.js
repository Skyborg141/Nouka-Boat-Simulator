// Grass, rice, trees, palms, flowers, birds and fireflies. Everything that sways uses the
// shared wind uniforms, so storms bend the whole countryside at once.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng, fbm, clamp } from "./noise.js";
import { heightAt, riverDist, riverHalfWidth, riverSigned, riverX, villageCenter, HALF, nearHome } from "./world.js";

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
  return material;
}

// Shadow-casting cut-out leaves need a matching depth material
function alphaDepth(map) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 });
}

const okForPlants = (x, z, margin = 3) => riverDist(x, z) > riverHalfWidth(z) + margin && Math.abs(x) < HALF - 5 && Math.abs(z) < HALF - 5;
function nearVillageBuildings(x, z, r = 7) {
  const v = villageCenter();
  return Math.hypot(x - v.x, z - v.z) < 34 || nearHome(x, z, r);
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
    g.rotateX((r() - 0.5) * 0.35);
    g.translate((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25);
    parts.push(g);
  }
  return mergeGeometries(parts);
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

export function buildGrass(scene) {
  const r = rng(201);
  const geo = tuft(5, 0.11, 0.85, r);
  const mat = grassMaterial([0.12, 0.2, 0.04], [0.42, 0.58, 0.2]);
  const COUNT = 42000;
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  let n = 0;
  for (let tries = 0; n < COUNT && tries < COUNT * 6; tries++) {
    // Mostly along the banks and around the village, thinning out further away
    const along = (r() - 0.5) * (HALF * 2 - 20);
    const side = r() < 0.6 ? -1 : 1;
    const off = riverHalfWidth(along) + 1.5 + Math.pow(r(), 1.8) * 150;
    const x = riverX(along) + side * off, z = along;
    if (!okForPlants(x, z, 1.2) || nearVillageBuildings(x, z)) continue;
    if (side > 0 && off > riverHalfWidth(z) + 12 && Math.abs(z) < 320) continue; // paddy gets rice instead
    if (fbm(x * 0.05, z * 0.05, { octaves: 2, seed: 33 }) < 0.38) continue; // patches
    p.set(x, heightAt(x, z) - 0.05, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
    const sc = 0.55 + r() * 0.6;
    s.set(sc, sc * (0.7 + r() * 0.6), sc);
    mesh.setMatrixAt(n, m4.compose(p, q, s));
    c.setHSL(0.23 + r() * 0.06, 0.45 + r() * 0.2, 0.36 + r() * 0.14);
    mesh.setColorAt(n, c);
    n++;
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  scene.add(mesh);

  // Rice: neat rows of small clumps in the paddy plots on the east bank
  const rg = tuft(7, 0.05, 0.75, r);
  const rmat = grassMaterial([0.16, 0.24, 0.04], [0.52, 0.62, 0.18]);
  const RCOUNT = 30000;
  const rice = new THREE.InstancedMesh(rg, rmat, RCOUNT);
  let k = 0;
  for (let tries = 0; k < RCOUNT && tries < RCOUNT * 4; tries++) {
    const z = (r() - 0.5) * 620;
    const side = riverHalfWidth(z) + 14 + r() * 200;
    const x0 = riverX(z) + side;
    const x = Math.round(x0 / 0.9) * 0.9 + (r() - 0.5) * 0.08; // rows
    const cellX = ((x / 28) % 1 + 1) % 1, cellZ = ((z / 22) % 1 + 1) % 1;
    if (Math.abs(cellX - 0.5) > 0.46 || Math.abs(cellZ - 0.5) > 0.46) continue; // keep ails clear
    if (riverSigned(x, z) < riverHalfWidth(z) + 12 || Math.abs(x) > HALF - 10 || nearHome(x, z, 6)) continue;
    p.set(x, heightAt(x, z) - 0.05, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI * 2);
    const sc = 0.75 + r() * 0.4;
    s.set(sc, sc, sc);
    rice.setMatrixAt(k, m4.compose(p, q, s));
    c.setHSL(0.2 + r() * 0.04, 0.6, 0.45 + r() * 0.1);
    rice.setColorAt(k, c);
    k++;
  }
  rice.count = k;
  rice.receiveShadow = true;
  scene.add(rice);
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

function placeInstances(woodGeo, leafGeo, woodMat, leafMat, spots, scene) {
  const w = new THREE.InstancedMesh(woodGeo, woodMat, spots.length);
  const l = new THREE.InstancedMesh(leafGeo, leafMat, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach((sp, i) => {
    p.set(sp.x, heightAt(sp.x, sp.z) - 0.2, sp.z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sp.rot);
    s.setScalar(sp.scale);
    m4.compose(p, q, s);
    w.setMatrixAt(i, m4); l.setMatrixAt(i, m4);
    c.setHSL(0.27 + (sp.hue || 0), 0.5, 0.5 + (sp.light || 0)); l.setColorAt(i, c);
  });
  for (const m of [w, l]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  l.customDepthMaterial = alphaDepth(leafMat.map);
  return { wood: w, leaves: l };
}

export function buildTrees(scene, T) {
  const r = rng(301);
  const barkMat = new THREE.MeshStandardMaterial({ map: T.bark, roughness: 0.95 });
  const leafMat = addWind(new THREE.MeshStandardMaterial({ map: T.leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }), { height: 9, bend: 0.22, flutter: 0.04 });
  const palmTrunkMat = new THREE.MeshStandardMaterial({ map: T.bark, color: 0xb8a088, roughness: 0.9 });
  const frondMat = addWind(new THREE.MeshStandardMaterial({ map: T.frond, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 }), { height: 11, bend: 0.5, flutter: 0.06 });

  const v = villageCenter();
  const tree = broadleafParts(r);
  const spots = [];
  const tryAdd = (list, x, z, minGap, extra = {}) => {
    if (!okForPlants(x, z, 6) || nearVillageBuildings(x, z, 10)) return false;
    if (list.some((s) => Math.hypot(s.x - x, s.z - z) < minGap)) return false;
    list.push({ x, z, rot: r() * Math.PI * 2, scale: 0.8 + r() * 0.55, hue: (r() - 0.5) * 0.05, light: (r() - 0.5) * 0.1, ...extra });
    return true;
  };
  // Around the village, along the west bank, and scattered on the east bank between fields
  for (let i = 0; i < 400 && spots.length < 34; i++) { const a = r() * Math.PI * 2, d = 36 + r() * 60; tryAdd(spots, v.x + Math.cos(a) * d, v.z + Math.sin(a) * d, 9); }
  for (let i = 0; i < 600 && spots.length < 90; i++) {
    const z = (r() - 0.5) * 800, side = r() < 0.7 ? -1 : 1;
    const off = riverHalfWidth(z) + 8 + r() * (side < 0 ? 120 : 10);
    tryAdd(spots, riverX(z) + side * off, z, 10);
  }
  // Distant tree line around the edge of the world (hides the horizon)
  for (let i = 0; i < 900 && spots.length < 260; i++) {
    const t = r() * Math.PI * 2, rad = HALF - 25 - r() * 40;
    tryAdd(spots, Math.cos(t) * rad, Math.sin(t) * rad, 11, { scale: 1.1 + r() * 0.6 });
  }
  const trees = placeInstances(tree.wood, tree.leaves, barkMat, leafMat, spots, scene);

  // Ripe fruit on the trees near the houses (the red fruit of the original scene)
  const fruitSpots = spots.slice(0, 10);
  const fruitGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const fruitMat = new THREE.MeshStandardMaterial({ color: 0xc0271e, roughness: 0.4 });
  const fruits = new THREE.InstancedMesh(fruitGeo, fruitMat, fruitSpots.length * 14);
  let fi = 0;
  const m4 = new THREE.Matrix4();
  for (const s of fruitSpots) {
    for (let j = 0; j < 14; j++) {
      const a = r() * Math.PI * 2, rr = (2.6 + r() * 1.2) * s.scale;
      const x = s.x + Math.cos(a) * rr, z = s.z + Math.sin(a) * rr, y = heightAt(s.x, s.z) + (5.6 + r() * 1.8) * s.scale;
      fruits.setMatrixAt(fi++, m4.makeTranslation(x, y, z));
    }
  }
  fruits.castShadow = true;
  scene.add(fruits);

  // Coconut palms: along the banks and beside the houses
  const palm = palmParts(r);
  const pspots = [];
  for (let i = 0; i < 300 && pspots.length < 14; i++) { const a = r() * Math.PI * 2, d = 20 + r() * 30; tryAdd(pspots, v.x + Math.cos(a) * d, v.z + Math.sin(a) * d, 6); }
  for (let i = 0; i < 800 && pspots.length < 60; i++) {
    const z = (r() - 0.5) * 800, side = r() < 0.6 ? -1 : 1;
    tryAdd(pspots, riverX(z) + side * (riverHalfWidth(z) + 5 + r() * 14), z, 7);
  }
  placeInstances(palm.wood, palm.leaves, palmTrunkMat, frondMat, pspots, scene);
  return { spots, trees };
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
  const palette = [0xff6b7a, 0xe23b5a, 0xffa3c4, 0xf7d046, 0xff8a3d, 0xc65bd8];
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
export function buildFireflies(scene, T, spots) {
  const r = rng(601);
  const N = 260;
  const base = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const s = spots[Math.floor(r() * Math.min(spots.length, 90))];
    const x = s.x + (r() - 0.5) * 16, z = s.z + (r() - 0.5) * 16;
    base[i * 3] = x; base[i * 3 + 1] = heightAt(x, z) + 0.6 + r() * 3; base[i * 3 + 2] = z;
    seed[i] = r() * 100;
  }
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
  return { uniforms };
}

export { addWind, clamp };
