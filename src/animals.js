// Village animals: cows and goats that wander and graze, a duck family on the river that
// paddles away from the boat, and egrets feeding in the paddy fields.
// Each animal is a few merged, vertex-coloured parts so it stays cheap to draw.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng, lerp } from "./noise.js";
import { heightAt, riverX, riverHalfWidth, riverSigned, riverDist, villageCenter, VILLAGE, nearHome } from "./world.js";
import { waveHeight } from "./water.js";
import { A, pbr, geometryByMaterial } from "./assets.js";

// ---- The Blender models (animals.glb): pieces whose origins are the pivots animated below ----
const has = () => !!A.gltf.animals;
const tinted = new Map();
function coatMat(color, set = "fur") {
  const k = set + color;
  if (!tinted.has(k)) { const m = pbr(set, { key: k }).clone(); m.color.setHex(color); m.normalScale.set(0.7, 0.7); tinted.set(k, m); }
  return tinted.get(k);
}
const plainMat = (color, rough = 0.6) => { const k = "p" + color + rough; if (!tinted.has(k)) tinted.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough })); return tinted.get(k); };
function modelPiece(name, mats) {
  const g = new THREE.Group();
  for (const { geo, mat, src } of geometryByMaterial(name, "animals")) {
    const m = new THREE.Mesh(geo, mats[mat] || src);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });

// Paint a geometry one colour and place it
function part(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.scale(sx, sy, sz);
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
  return g;
}
function mesh(parts) {
  const m = new THREE.Mesh(mergeGeometries(parts), MAT);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const sph = (r, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
const cyl = (r1, r2, h, s = 8) => new THREE.CylinderGeometry(r1, r2, h, s);
const cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);

// Land an animal may walk on: not the river, not inside the houses, not off the map
export const onLand = (x, z) => riverDist(x, z) > riverHalfWidth(z) + 4 && heightAt(x, z) > 0.4 && !nearHome(x, z, 4);

// ---------------------------------------------------------------- Cows and goats
export function quadruped({ coat, dark, horn, goat = false }) {
  if (has()) {
    const pre = goat ? "goat" : "cow";
    // Coats are lighter in the texture, so tint a little brighter than the old flat colours
    const c = new THREE.Color(coat).multiplyScalar(1.25).getHex();
    const mats = { coat: coatMat(c), dark: plainMat(dark, 0.5), horn: plainMat(horn, 0.4) };
    const root = new THREE.Group();
    const s = new THREE.Group(); root.add(s);
    s.add(modelPiece(`${pre}_torso`, mats));
    const neck = new THREE.Group(); neck.position.set(0, 1.25, 0.82); s.add(neck);
    neck.add(modelPiece(`${pre}_head`, mats));
    const legs = [];
    for (const [lx, lz] of [[0.24, 0.62], [-0.24, 0.62], [0.24, -0.62], [-0.24, -0.62]]) {
      const hip = new THREE.Group(); hip.position.set(lx * (goat ? 0.8 : 1), 0.82, lz); s.add(hip);
      hip.add(modelPiece(`${pre}_leg_${lz > 0 ? "front" : "back"}`, mats));
      legs.push(hip);
    }
    const tailPivot = new THREE.Group(); tailPivot.position.set(0, goat ? 1.3 : 1.25, -0.98); s.add(tailPivot);
    tailPivot.add(modelPiece(`${pre}_tail`, mats));
    return { root, scaler: s, neck, legs, tail: tailPivot };
  }
  const root = new THREE.Group();
  const s = new THREE.Group(); root.add(s);
  // Body (with a hump for zebu-type village cattle)
  const body = [part(new THREE.CapsuleGeometry(0.42, 1.05, 6, 14), coat, { rx: Math.PI / 2, y: 1.05, sy: 0.95 })];
  if (!goat) body.push(part(sph(0.26), coat, { y: 1.42, z: 0.55, sx: 1.1, sy: 0.8 }));
  if (goat) body.push(part(sph(0.12), dark, { y: 1.28, z: -0.95 })); // short tail tuft
  const torso = mesh(body);
  s.add(torso);
  // Head on a neck pivot, so it can dip to graze
  const neck = new THREE.Group(); neck.position.set(0, 1.25, 0.82); s.add(neck);
  const head = [
    part(cyl(0.16, 0.2, 0.5, 10), coat, { rx: 1.0, y: 0.08, z: 0.18 }),         // neck
    part(box(0.32, 0.34, 0.52), coat, { y: 0.12, z: 0.5, rx: 0.25 }),           // head
    part(box(0.27, 0.22, 0.18), dark, { y: 0.0, z: 0.78, rx: 0.25 }),           // muzzle
    part(box(0.2, 0.07, 0.12), dark, { x: 0.24, y: 0.25, z: 0.36, rz: -0.5 }),  // ears
    part(box(0.2, 0.07, 0.12), dark, { x: -0.24, y: 0.25, z: 0.36, rz: 0.5 }),
  ];
  for (const sx of [-1, 1]) {
    head.push(goat
      ? part(cone(0.04, 0.38, 6), horn, { x: sx * 0.08, y: 0.42, z: 0.3, rx: -0.9, rz: sx * 0.2 })
      : part(cone(0.045, 0.22, 6), horn, { x: sx * 0.15, y: 0.34, z: 0.4, rz: -sx * 0.9 }));
  }
  if (goat) head.push(part(cone(0.05, 0.18, 6), coat, { y: -0.2, z: 0.72, rx: Math.PI })); // beard
  neck.add(mesh(head));
  // Legs on hip pivots
  const legs = [];
  for (const [lx, lz] of [[0.24, 0.62], [-0.24, 0.62], [0.24, -0.62], [-0.24, -0.62]]) {
    const hip = new THREE.Group(); hip.position.set(lx, 0.82, lz); s.add(hip);
    hip.add(mesh([part(cyl(0.085, 0.065, 0.74), coat, { y: -0.37 }), part(cyl(0.075, 0.08, 0.1), dark, { y: -0.77 })]));
    legs.push(hip);
  }
  // Tail
  const tailPivot = new THREE.Group(); tailPivot.position.set(0, 1.25, -0.98); s.add(tailPivot);
  if (!goat) tailPivot.add(mesh([part(cyl(0.025, 0.02, 0.75, 5), coat, { y: -0.37 }), part(sph(0.07), dark, { y: -0.78, sy: 1.6 })]));
  return { root, scaler: s, neck, legs, tail: tailPivot };
}

export function makeHerd(scene, { count, home, radius, kinds, seed, goat, speed }) {
  const r = rng(seed);
  const herd = [];
  for (let i = 0; i < count; i++) {
    const k = kinds[Math.floor(r() * kinds.length)];
    const a = quadruped({ ...k, goat });
    a.scaler.scale.setScalar((goat ? 0.5 : 0.95) * (0.9 + r() * 0.2));
    let x = home.x, z = home.z;
    for (let tries = 0; tries < 30; tries++) {
      const tx = home.x + (r() - 0.5) * radius * 2, tz = home.z + (r() - 0.5) * radius * 2;
      if (onLand(tx, tz)) { x = tx; z = tz; break; }
    }
    scene.add(a.root);
    herd.push({ ...a, x, z, heading: r() * Math.PI * 2, state: "graze", timer: r() * 6, target: null, phase: r() * 6, seed: r() * 10, head: 0.9, headYaw: 0, home, radius, speed, rand: r });
  }
  return herd;
}

export function updateHerd(herd, dt, t) {
  for (const a of herd) {
    a.timer -= dt;
    if (a.timer <= 0) {
      const p = a.rand();
      if (p < 0.5) { a.state = "graze"; a.timer = 6 + a.rand() * 9; }
      else if (p < 0.78) {
        for (let tries = 0; tries < 12; tries++) {
          const tx = a.home.x + (a.rand() - 0.5) * a.radius * 2, tz = a.home.z + (a.rand() - 0.5) * a.radius * 2;
          if (onLand(tx, tz)) { a.target = { x: tx, z: tz }; a.state = "walk"; a.timer = 25; break; }
        }
      } else { a.state = "idle"; a.timer = 3 + a.rand() * 4; }
    }
    let walking = false;
    if (a.state === "walk" && a.target) {
      const dx = a.target.x - a.x, dz = a.target.z - a.z, d = Math.hypot(dx, dz);
      if (d < 0.6) { a.state = "graze"; a.timer = 5 + a.rand() * 6; }
      else {
        const want = Math.atan2(dx, dz);
        let diff = ((want - a.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        a.heading += Math.max(-1, Math.min(1, diff)) * dt * 1.2;
        if (Math.abs(diff) < 1.2) {
          const nx = a.x + Math.sin(a.heading) * a.speed * dt, nz = a.z + Math.cos(a.heading) * a.speed * dt;
          if (onLand(nx, nz)) { a.x = nx; a.z = nz; walking = true; } else { a.state = "idle"; a.timer = 2; }
        }
      }
    }
    // Pose
    const headTarget = a.state === "graze" ? 0.95 + Math.sin(t * 0.8 + a.seed) * 0.1 : a.state === "walk" ? 0.25 : -0.05;
    a.head = lerp(a.head, headTarget, Math.min(1, dt * 2));
    a.headYaw = lerp(a.headYaw, a.state === "idle" ? Math.sin(t * 0.5 + a.seed) * 0.5 : 0, Math.min(1, dt * 2));
    a.neck.rotation.set(a.head, a.headYaw, 0);
    if (walking) a.phase += dt * a.speed * 5.5;
    const sw = walking ? Math.sin(a.phase) * 0.45 : 0;
    a.legs[0].rotation.x = sw; a.legs[3].rotation.x = sw; a.legs[1].rotation.x = -sw; a.legs[2].rotation.x = -sw;
    a.tail.rotation.z = Math.sin(t * 2.2 + a.seed) * 0.35;
    const y = heightAt(a.x, a.z);
    a.root.position.set(a.x, y + (walking ? Math.abs(Math.sin(a.phase)) * 0.03 : 0), a.z);
    a.root.rotation.y = a.heading;
  }
}

// ---------------------------------------------------------------- Ducks
function duck(adult, r) {
  const g = new THREE.Group();
  const coat = adult ? (r() < 0.5 ? 0xf3f1ea : 0x8a6a48) : 0xd9b86a;
  const headCol = adult && coat !== 0xf3f1ea ? 0x1f5b3a : coat;
  const s = adult ? 1 : 0.55;
  if (has()) {
    g.add(modelPiece("duck", { feather: coatMat(coat), duckhead: headCol === coat ? coatMat(coat) : plainMat(headCol, 0.35), bill: plainMat(0xe08a18, 0.45) }));
    g.scale.setScalar(s);
    return g;
  }
  g.add(mesh([
    part(sph(0.2), coat, { sx: 0.85, sy: 0.6, sz: 1.35, y: 0.05 }),
    part(cone(0.08, 0.18, 6), coat, { y: 0.1, z: -0.3, rx: -1.9 }),             // tail
    part(sph(0.1), headCol, { y: 0.24, z: 0.2 }),                              // head
    part(cone(0.045, 0.14, 6), 0xf0a020, { y: 0.22, z: 0.34, rx: Math.PI / 2 }), // beak
  ]));
  g.scale.setScalar(s);
  return g;
}

function makeDucks(scene) {
  const r = rng(707);
  const gz = VILLAGE.z + 30;
  const flock = { x: riverX(gz) - riverHalfWidth(gz) + 7, z: gz, vx: 0, vz: 0, wander: 0 };
  const list = [];
  for (let i = 0; i < 11; i++) {
    const adult = i < 3;
    const m = duck(adult, r);
    scene.add(m);
    list.push({ m, x: flock.x, z: flock.z - i * 0.7, heading: 0, slot: i, bob: r() * 6 });
  }
  return { flock, list };
}

function updateDucks(D, dt, t, boatPos, amp) {
  const f = D.flock;
  // Wander slowly along the bank; hurry away when the boat comes close
  f.wander += dt * 0.07;
  const hw = riverHalfWidth(f.z);
  let ax = Math.sin(f.wander) * 0.25, az = Math.cos(f.wander * 0.7) * 0.35;
  const bx = f.x - boatPos.x, bz = f.z - boatPos.z, bd = Math.hypot(bx, bz);
  if (bd < 16) { ax += (bx / bd) * 2.2; az += (bz / bd) * 2.2; }
  f.vx = lerp(f.vx, ax, Math.min(1, dt * 1.5)); f.vz = lerp(f.vz, az, Math.min(1, dt * 1.5));
  f.x += f.vx * dt; f.z += f.vz * dt;
  // Stay in the water, close to the west bank, and near the village
  const sd = riverSigned(f.x, f.z);
  const lo = -(hw - 3), hi = -(hw - 16);
  if (sd < lo) f.x += (lo - sd) * Math.min(1, dt * 3);
  if (sd > hi) f.x -= (sd - hi) * Math.min(1, dt * 1);
  f.z = Math.max(VILLAGE.z - 60, Math.min(VILLAGE.z + 90, f.z));
  const speed = Math.hypot(f.vx, f.vz);
  const dirx = speed > 0.05 ? f.vx / speed : 0, dirz = speed > 0.05 ? f.vz / speed : 1;
  D.list.forEach((d, i) => {
    // Mother leads, ducklings follow in a wobbly line
    const tx = f.x - dirx * i * 0.8 + Math.sin(t * 0.7 + i) * 0.4 * (i ? 1 : 0), tz = f.z - dirz * i * 0.8 + Math.cos(t * 0.6 + i) * 0.4 * (i ? 1 : 0);
    const dx = tx - d.x, dz = tz - d.z;
    d.x += dx * Math.min(1, dt * 1.8); d.z += dz * Math.min(1, dt * 1.8);
    if (Math.hypot(dx, dz) > 0.05) d.heading = lerp(d.heading, Math.atan2(dx, dz), Math.min(1, dt * 3));
    const y = waveHeight(d.x, d.z, t, amp);
    d.m.position.set(d.x, y + Math.sin(t * 2 + d.bob) * 0.015, d.z);
    d.m.rotation.set(Math.sin(t * 1.6 + d.bob) * 0.08, d.heading, Math.sin(t * 1.3 + d.bob) * 0.06);
  });
}

// ---------------------------------------------------------------- Egrets in the paddies
export function egret() {
  const g = new THREE.Group();
  if (has()) {
    const mats = { egret_white: coatMat(0xffffff), egret_leg: plainMat(0x151512, 0.5), egret_beak: plainMat(0xe0b020, 0.4) };
    g.add(modelPiece("egret_body", mats));
    const neck = new THREE.Group(); neck.position.set(0, 0.8, 0.18); g.add(neck);
    neck.add(modelPiece("egret_neck", mats));
    return { g, neck };
  }
  g.add(mesh([
    part(sph(0.16), 0xf6f6f2, { sx: 0.85, sy: 0.85, sz: 1.6, y: 0.68, rx: -0.3 }),
    part(cyl(0.012, 0.012, 0.58, 4), 0x222222, { x: 0.05, y: 0.29 }),
    part(cyl(0.012, 0.012, 0.58, 4), 0x222222, { x: -0.05, y: 0.29 }),
  ]));
  const neck = new THREE.Group(); neck.position.set(0, 0.8, 0.18); g.add(neck);
  neck.add(mesh([
    part(cyl(0.035, 0.045, 0.42, 6), 0xf6f6f2, { y: 0.2, rx: 0.25 }),
    part(sph(0.06), 0xf6f6f2, { y: 0.42, z: 0.07 }),
    part(cone(0.018, 0.2, 5), 0xe8b820, { y: 0.41, z: 0.2, rx: Math.PI / 2 + 0.15 }),
  ]));
  return { g, neck };
}

function makeEgrets(scene) {
  const r = rng(808);
  const list = [];
  for (let tries = 0; list.length < 16 && tries < 400; tries++) {
    const z = (r() - 0.5) * 520;
    const off = r() < 0.35 ? riverHalfWidth(z) + 1.5 + r() * 3 : riverHalfWidth(z) + 16 + r() * 70;
    const x = riverX(z) + off;
    const e = egret();
    e.g.position.set(x, heightAt(x, z), z);
    e.g.rotation.y = r() * Math.PI * 2;
    e.g.scale.setScalar(1.1 + r() * 0.3);
    scene.add(e.g);
    list.push({ ...e, seed: r() * 50, turn: r() * 20 });
  }
  return list;
}

export function updateEgrets(list, dt, t) {
  for (const e of list) {
    // Mostly still; now and then a quick dip of the beak into the water
    const c = (t + e.seed) % 7;
    const dip = c < 0.9 ? Math.sin((c / 0.9) * Math.PI) : 0;
    e.neck.rotation.x = dip * 1.5 + Math.sin(t * 0.5 + e.seed) * 0.05;
    e.turn -= dt;
    if (e.turn <= 0) { e.turn = 12 + (e.seed % 10); e.g.rotation.y += (Math.sin(e.seed + t) > 0 ? 1 : -1) * 0.8; }
  }
}

// ---------------------------------------------------------------- All animals
export function buildAnimals(scene) {
  const v = villageCenter();
  const cows = makeHerd(scene, {
    count: 9, seed: 901, speed: 0.65, goat: false, home: { x: v.x + 4, z: v.z - 62 }, radius: 26,
    kinds: [{ coat: 0x7a4a26, dark: 0x2a1a10, horn: 0xd8cfb8 }, { coat: 0xd9cbb0, dark: 0x3a3028, horn: 0xe8e0cc }, { coat: 0xeee8dc, dark: 0x5a4a40, horn: 0xd8cfb8 }, { coat: 0x3a2a22, dark: 0x140e0a, horn: 0xcfc6b0 }],
  });
  const z2 = -110;
  const cows2 = makeHerd(scene, {
    count: 5, seed: 902, speed: 0.6, goat: false, home: { x: riverX(z2) - riverHalfWidth(z2) - 28, z: z2 }, radius: 20,
    kinds: [{ coat: 0x8a5a33, dark: 0x2a1a10, horn: 0xd8cfb8 }, { coat: 0xe2d8c4, dark: 0x4a3a30, horn: 0xe0d6c0 }],
  });
  const goats = makeHerd(scene, {
    count: 7, seed: 903, speed: 0.85, goat: true, home: { x: v.x - 30, z: v.z + 44 }, radius: 16,
    kinds: [{ coat: 0xf0eeea, dark: 0x3a3a38, horn: 0x6a6258 }, { coat: 0x2a2522, dark: 0x141210, horn: 0x5a5248 }, { coat: 0x8a5a33, dark: 0x2a1a10, horn: 0x5a5248 }],
  });
  const ducks = makeDucks(scene);
  const egrets = makeEgrets(scene);
  const herds = [cows, cows2, goats];
  return {
    update(dt, t, boatPos, amp) {
      for (const h of herds) updateHerd(h, dt, t);
      updateDucks(ducks, dt, t, boatPos, amp);
      updateEgrets(egrets, dt, t);
    },
  };
}
