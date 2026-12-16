// Villagers going about their day: farmers planting rice, people fishing from the bank and the
// jetty, washing clothes at the ghat, sweeping yards, sitting and chatting, walking the bank path
// with pots and bundles, a herder with the cattle and children playing football.
// They wave when the boat passes close, and go indoors at night or in heavy rain.
import * as THREE from "three";
import { hasHumanModel, makeHuman, applyPose } from "./human3d.js";
export { applyPose };
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng, lerp } from "./noise.js";
import { heightAt, riverX, riverHalfWidth, riverSigned, villageCenter, VILLAGE, homes } from "./world.js";

const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
function part(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.scale(sx, sy, sz); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z);
  const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
  return g;
}
function mesh(parts) { const m = new THREE.Mesh(mergeGeometries(parts), MAT); m.castShadow = true; m.receiveShadow = true; return m; }
const cyl = (a, b, h, s = 8) => new THREE.CylinderGeometry(a, b, h, s);
const sph = (r) => new THREE.SphereGeometry(r, 12, 8);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cone = (r, h, s = 10) => new THREE.ConeGeometry(r, h, s);

const SKIN = [0x8d5a3b, 0x7a4b30, 0x9c6a48, 0x6b4128, 0xa0704c];
const SHIRT = [0xf2efe6, 0x3b6ea8, 0xd9c48c, 0x8a3b2e, 0xe8e4d8, 0x4c7a5a];
const LUNGI = [0x2f5e8f, 0x3f7a4a, 0x6b3a7a, 0x4a4a5a, 0x7a2f2f];
const SAREE = [0xc2185b, 0xe0a100, 0xd84315, 0x2e7d32, 0x6a1b9a, 0x1565c0, 0xb71c1c];
const HAIR = 0x15110f;

// ---------------------------------------------------------------- A person with joints
export function human(r, opts = {}) {
  // The Blender-made, skinned person when it's loaded; the old blocky one otherwise
  if (hasHumanModel()) return makeHuman(r, opts);
  return blockHuman(r, opts);
}
function blockHuman(r, { female = false, kid = false, hat = false, prop = null, hostile = false, police = null } = {}) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const skin = pick(SKIN);
  // River dacoits dress dark, with a red cloth tied round the head
  // Police wear navy blue; the coast guard wear white shirts
  const top = police ? (police === "coastguard" ? 0xe8e8e4 : 0x26406e) : hostile ? pick([0x23272b, 0x2e3328, 0x3a2622]) : female ? pick(SAREE) : kid ? pick(SHIRT.concat(SAREE)) : pick(SHIRT);
  const lower = police ? 0x1c2436 : hostile ? 0x1e1e22 : female ? top : kid ? 0x3a3a48 : pick(LUNGI);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  body.scale.setScalar((kid ? 0.62 : 0.95) * (0.95 + r() * 0.1));
  // Clothing below the waist (lungi, sari or shorts) stays with the hips
  const skirt = kid
    ? part(cyl(0.19, 0.21, 0.32, 10), lower, { y: 0.8 })
    : female ? part(cyl(0.19, 0.29, 0.92, 12), lower, { y: 0.52 }) : part(cyl(0.19, 0.24, 0.66, 12), lower, { y: 0.64 });
  body.add(mesh([skirt]));
  // Legs from the hips
  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(sx * 0.09, 0.92, 0); body.add(hip);
    hip.add(mesh([part(cyl(0.07, 0.055, 0.88, 7), skin, { y: -0.44 }), part(box(0.1, 0.06, 0.22), 0x3a2a20, { y: -0.89, z: 0.05 })]));
    legs.push(hip);
  }
  // Upper body bends at the waist
  const spine = new THREE.Group(); spine.position.y = 0.92; body.add(spine);
  const up = [
    part(cyl(0.17, 0.2, 0.6, 10), top, { y: 0.3 }),
    part(cyl(0.05, 0.05, 0.1, 6), skin, { y: 0.63 }),
    part(sph(0.115), skin, { y: 0.76 }),
    part(sph(0.12), HAIR, { y: 0.8, z: -0.025, sy: 0.75 }),
  ];
  if (female) up.push(part(box(0.08, 0.62, 0.2), top, { x: 0.12, y: 0.32, z: 0.04, rz: 0.5 }), part(sph(0.06), HAIR, { y: 0.78, z: -0.13 })); // sari drape, bun
  if (hat) up.push(part(cone(0.34, 0.16, 14), 0xc9a45a, { y: 0.93 }));
  if (police) up.push(part(cyl(0.13, 0.13, 0.1, 12), police === "coastguard" ? 0x1c2436 : 0x1a2a4a, { y: 0.88 }), part(box(0.2, 0.025, 0.12), 0x111111, { y: 0.84, z: 0.12 }), part(box(0.36, 0.3, 0.05), 0x2a2a2a, { y: 0.32, z: 0.19 })); // cap and vest
  if (hostile) up.push(part(cyl(0.125, 0.125, 0.08, 12), 0xc0281e, { y: 0.82 }), part(box(0.05, 0.22, 0.03), 0xc0281e, { y: 0.72, z: -0.13, rx: 0.3 }));
  if (prop === "pot") up.push(part(sph(0.16), 0xb07a2a, { y: 1.0, sy: 0.85 }), part(cyl(0.07, 0.08, 0.08), 0xb07a2a, { y: 1.15 }));
  if (prop === "bundle") up.push(part(box(0.5, 0.22, 0.4), 0xd8c49a, { y: 1.0 }));
  spine.add(mesh(up));
  // Arms from the shoulders (sleeves in the shirt colour)
  const arms = [];
  for (const sx of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(sx * 0.22, 0.54, 0); spine.add(sh);
    sh.add(mesh([part(cyl(0.065, 0.06, 0.22, 7), top, { y: -0.1 }), part(cyl(0.05, 0.045, 0.62, 7), skin, { y: -0.33 })]));
    arms.push(sh);
  }
  // Something in the right hand
  const hand = new THREE.Group(); hand.position.y = -0.62; arms[0].add(hand);
  if (prop === "rod") {
    const rod = mesh([part(cyl(0.012, 0.022, 2.8, 5), 0x8a6a3a, { y: 1.4 })]);
    rod.rotation.x = 1.95; // forward and up while the arm reaches forward
    hand.add(rod);
  }
  if (prop === "broom") {
    const b = mesh([part(cyl(0.015, 0.02, 1.0, 5), 0x9a7a4a, { y: -0.45 }), part(cone(0.12, 0.35, 8), 0xc8b070, { y: -1.05, rx: Math.PI })]);
    b.rotation.x = 0.35;
    hand.add(b);
  }
  if (prop === "stick") hand.add(mesh([part(cyl(0.015, 0.018, 1.5, 5), 0x6a4a2a, { y: -0.2 })]));
  let muzzle = null, held = null;
  if (prop === "rifle") {
    // Points along the arm (forward when the arm is raised to aim)
    hand.add(mesh([part(box(0.07, 0.45, 0.11), 0x5a3a20, { y: 0.12 }), part(cyl(0.022, 0.022, 0.85, 6), 0x1a1a1c, { y: -0.48 }), part(box(0.05, 0.18, 0.08), 0x5a3a20, { y: -0.2, z: 0.02 })]));
    muzzle = new THREE.Object3D(); muzzle.position.y = -0.92; hand.add(muzzle);
  }
  if (prop === "grenade") {
    held = mesh([part(sph(0.075), 0x3a4a2a), part(cyl(0.02, 0.02, 0.06, 5), 0x888888, { y: 0.08 })]);
    held.position.y = -0.06; hand.add(held);
  }
  return { root, body, spine, arms, legs, kid, muzzle, held, hand };
}

// Pose helpers (front is +z; arms swing forward with negative x rotation)
export function pose(p, k, t, ph) {
  const [aR, aL] = p.arms, [lR, lL] = p.legs;
  let spine = 0, ar = [0.05, 0, 0], al = [0.05, 0, 0], lr = 0, ll = 0, drop = 0, spineYaw = 0;
  if (k === "walk" || k === "run") {
    const amp = k === "run" ? 0.85 : 0.5, s = Math.sin(ph);
    lr = s * amp; ll = -s * amp; ar = [-s * amp * 0.8, 0, -0.05]; al = [s * amp * 0.8, 0, 0.05]; spine = k === "run" ? 0.18 : 0.04;
  } else if (k === "bend") { // planting rice / washing clothes
    spine = 1.15 + Math.sin(t * 1.3 + ph) * 0.08;
    ar = [-0.35 + Math.sin(t * 3 + ph) * 0.35, 0, -0.1]; al = [-0.35 - Math.sin(t * 3 + ph) * 0.35, 0, 0.1];
    lr = 0.12; ll = -0.12;
  } else if (k === "scrub") {
    spine = 1.0; ar = [-0.6 + Math.sin(t * 6 + ph) * 0.3, 0, -0.1]; al = [-0.6 + Math.sin(t * 6 + ph + 1) * 0.3, 0, 0.1];
    lr = -0.3; ll = -0.3; drop = 0.18;
  } else if (k === "sweep") {
    spine = 0.5; const s = Math.sin(t * 2.6 + ph);
    ar = [-0.75, 0, -0.15 + s * 0.45]; al = [-0.85, 0, 0.25 + s * 0.45];
  } else if (k === "sit") {
    drop = 0.47; lr = -1.45; ll = -1.45; ar = [-0.35, 0, -0.1]; al = [-0.35, 0, 0.1];
    spineYaw = Math.sin(t * 0.4 + ph) * 0.35; spine = -0.05 + Math.sin(t * 0.7 + ph) * 0.04;
  } else if (k === "sitFish") {
    drop = 0.47; lr = -1.1 + Math.sin(t * 0.8 + ph) * 0.1; ll = -1.15 - Math.sin(t * 0.8 + ph) * 0.1;
    ar = [-1.0 + (Math.sin(t * 0.3 + ph) > 0.97 ? -0.4 : 0), 0, 0]; al = [-0.9, 0, 0.25];
  } else if (k === "fish") {
    ar = [-1.0 + (Math.sin(t * 0.35 + ph) > 0.96 ? -0.45 : 0), 0, 0]; al = [-0.95, 0, 0.3]; lr = 0.08; ll = -0.08;
  } else if (k === "carry") { // walking while holding something on the head
    const s = Math.sin(ph); lr = s * 0.45; ll = -s * 0.45; al = [0, 0, 2.75]; ar = [-s * 0.35, 0, -0.05];
  } else if (k === "aim") { // rifle at the shoulder, both hands forward
    ar = [-1.52, 0, 0.12]; al = [-1.4, 0, -0.42]; lr = 0.22; ll = -0.18; spine = 0.06;
  } else if (k === "throw") { // p.throwK: 0 = ready, 0..0.8 wind back, 0.8..1 release
    const w = p.throwK || 0, back = w < 0.8 ? w / 0.8 : 1 - (w - 0.8) / 0.2;
    ar = [lerp(-2.4, 1.1, back), 0, -0.25]; al = [-0.9, 0, 0.3]; lr = 0.3; ll = -0.25; spine = lerp(-0.05, -0.25, back); spineYaw = lerp(0, 0.5, back);
  } else { // idle: breathing and the odd glance
    spine = Math.sin(t * 1.2 + ph) * 0.015; spineYaw = Math.sin(t * 0.3 + ph) * 0.25;
  }
  if (p.waving) { ar = [0, 0, -2.6 + Math.sin(t * 9) * 0.35]; }
  p.spine.rotation.set(spine, spineYaw, 0);
  aR.rotation.set(...ar); aL.rotation.set(...al);
  lR.rotation.x = lr; lL.rotation.x = ll;
  p.body.position.y = -drop * p.body.scale.y;
  if (p.skinned) {
    // Knees and elbows (the skinned people have them)
    let kr = 0.04, kl = 0.04, er = -0.18, el = -0.18;
    if (k === "walk" || k === "run" || k === "carry") {
      const amp = k === "run" ? 1.4 : 0.8, c = Math.cos(ph);
      kr = 0.08 + Math.max(0, -c) * amp; kl = 0.08 + Math.max(0, c) * amp; er = el = k === "run" ? -1.1 : -0.3;
      if (k === "carry") el = -0.4;
    } else if (k === "bend") { kr = kl = 0.3; er = el = -0.35; }
    else if (k === "scrub") { kr = kl = 1.0; er = el = -0.5; }
    else if (k === "sweep") { kr = kl = 0.2; er = -0.4; el = -0.6; }
    else if (k === "sit") { kr = kl = 0.15; er = el = -0.7; }
    else if (k === "sitFish") { kr = 1.2; kl = 1.1; er = -0.4; el = -0.7; }
    else if (k === "fish") { kr = kl = 0.1; er = -0.4; el = -0.7; }
    else if (k === "aim") { kr = 0.15; kl = 0.25; er = -0.25; el = -0.35; }
    else if (k === "throw") { kr = 0.25; kl = 0.15; er = -0.7; el = -0.4; }
    if (p.waving) er = -0.6 + Math.sin(t * 9) * 0.2;
    p.knees[0] = kr; p.knees[1] = kl; p.elbows[0] = er; p.elbows[1] = el;
    p.head.rotation.set(0, spineYaw * 0.6, 0);
    applyPose(p);
  }
}

// ---------------------------------------------------------------- The village population
export function buildPeople(scene, village) {
  const r = rng(4242);
  const v = villageCenter();
  const doors = village.doors;
  const nearestDoor = (x, z, side = 0) => doors.filter((d) => !side || Math.sign(riverSigned(d.x, d.z)) === side)
    .reduce((b, d) => (Math.hypot(d.x - x, d.z - z) < Math.hypot(b.x - x, b.z - z) ? d : b));
  const G = village.ghat;
  const onJetty = (x, z) => x > G.bankX - 3 && x < G.bankX + 9 && Math.abs(z - G.z) < 1.4;
  const yAt = (x, z) => (onJetty(x, z) ? G.deckY : Math.max(heightAt(x, z), 0.2));
  const bankPoint = (z, off, side = -1) => ({ x: riverX(z) + side * (riverHalfWidth(z) + off), z });
  // A path that follows the bank between two z values
  const bankPath = (z0, z1, off) => { const pts = []; for (let z = z0; z <= z1; z += 6) pts.push(bankPoint(z, off)); return pts; };

  const people = [];
  function add(kind, opts, spot, extra = {}) {
    const p = human(r, opts);
    scene.add(p.root);
    const door = extra.door || nearestDoor(spot.x, spot.z, extra.side || 0);
    const P = { ...p, kind, spot, door, x: spot.x, z: spot.z, heading: spot.face ?? r() * 6.28, ph: r() * 6.28, mode: "out", wait: r() * 6,
      speed: opts.kid ? 2.2 : 1.15, waveCd: r() * 10, waving: false, waveT: 0, pathI: 0, pathDir: 1, target: null, timer: r() * 5, ...extra };
    people.push(P);
    return P;
  }
  const faceRiver = (x, z) => (riverSigned(x, z) < 0 ? Math.PI / 2 : -Math.PI / 2) + (r() - 0.5) * 0.4;

  // ---- Main homestead ----
  add("sweep", { female: true, prop: "broom" }, { x: v.x + 3, z: v.z + 3 }, { door: doors[0] });
  const d1 = doors[1];
  add("sit", {}, { x: d1.x + 1.2, z: d1.z - 1.4, face: Math.PI / 2 - 0.7 }, { door: d1 });
  add("sit", { female: true }, { x: d1.x + 2.6, z: d1.z + 0.4, face: -Math.PI / 2 - 2.0 }, { door: d1 });
  // Children playing football
  const field = { x: v.x + 18, z: v.z + 40, r: 8 };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5 }));
  ball.castShadow = true; scene.add(ball);
  const B = { x: field.x, z: field.z, vx: 0, vz: 0 };
  for (let i = 0; i < 4; i++) add("football", { kid: true, female: i === 3 }, { x: field.x + (r() - 0.5) * 8, z: field.z + (r() - 0.5) * 8 }, { door: doors[2] });

  // ---- At the ghat: washing clothes, and fishing from the end of the jetty ----
  add("wash", { female: true }, { x: G.bankX - 0.6, z: G.z - 2.6, face: Math.PI / 2 }, { door: doors[0] });
  add("fishSit", { prop: "rod" }, { x: G.bankX + 8.2, z: G.z + 0.3, face: Math.PI / 2 }, { door: doors[1] });

  // ---- Farmers planting rice in the paddies (east bank, bamboo hats) ----
  for (let i = 0; i < 5; i++) {
    const z = -140 + i * 62 + (r() - 0.5) * 20;
    const x = riverX(z) + riverHalfWidth(z) + 22 + r() * 40;
    add("plant", { hat: true, female: i % 3 === 1 }, { x, z, face: r() * 6.28 }, { side: 1 });
  }
  // ---- Fishing from the banks ----
  for (const z of [-62, 122, -170]) { const p = bankPoint(z, 1.2); add("fish", { prop: "rod", hat: z > 0 }, { ...p, face: faceRiver(p.x, p.z) }, { side: -1 }); }
  // ---- Walking the bank path with water pots and bundles ----
  for (const [z0, z1, female] of [[-150, -40, true], [55, 160, false], [175, 265, true]]) {
    const path = bankPath(z0, z1, 7.5 + r() * 2);
    add("walk", { female, prop: female ? "pot" : "bundle" }, { ...path[0] }, { path, pathI: Math.floor(r() * path.length), side: -1 });
  }
  // ---- A herder with a stick, near the cows ----
  add("herd", { prop: "stick", hat: true }, { x: v.x + 4, z: v.z - 62 }, { home: { x: v.x + 4, z: v.z - 62, r: 22 } });
  // ---- Someone at each of the other homesteads ----
  homes().forEach((h, i) => {
    if (h.main) return;
    const door = doors[i];
    const out = { x: door.x + Math.sin(h.rot) * 2 + Math.cos(h.rot) * (r() - 0.5) * 4, z: door.z + Math.cos(h.rot) * 2 - Math.sin(h.rot) * (r() - 0.5) * 4 };
    const kinds = ["sweep", "sit", "chores", "idle"];
    const k = kinds[i % kinds.length];
    add(k, { female: k === "sweep" || r() < 0.4, prop: k === "sweep" ? "broom" : k === "chores" ? "bundle" : null },
      { ...out, face: h.rot + (r() - 0.5) * 1.2 }, { door, stack: { x: h.x - Math.sin(h.rot) * 5 + Math.cos(h.rot) * (h.w / 2 + 2.5), z: h.z - Math.cos(h.rot) * 5 - Math.sin(h.rot) * (h.w / 2 + 2.5) } });
  });

  // ---------------------------------------------------------------- Behaviour
  const turnTo = (P, a, dt, rate = 4) => { const d = ((a - P.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI; P.heading += d * Math.min(1, dt * rate); };
  function walkTo(P, tx, tz, dt, speed = P.speed) {
    const dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz);
    if (d < 0.25) return true;
    turnTo(P, Math.atan2(dx, dz), dt, 6);
    const step = Math.min(d, speed * dt);
    P.x += (dx / d) * step; P.z += (dz / d) * step;
    P.ph += dt * speed * (P.kid ? 7 : 5.5);
    return false;
  }

  function update(dt, t, env, boatPos, camera) {
    const outside = env.day > 0.32 && env.rain < 0.4;
    // Ball rolls and slows down, and stays on the field
    B.vx *= Math.exp(-dt * 1.3); B.vz *= Math.exp(-dt * 1.3);
    B.x += B.vx * dt; B.z += B.vz * dt;
    const bd = Math.hypot(B.x - field.x, B.z - field.z);
    if (bd > field.r) { B.vx -= ((B.x - field.x) / bd) * 4 * dt * 3; B.vz -= ((B.z - field.z) / bd) * 4 * dt * 3; }
    ball.position.set(B.x, heightAt(B.x, B.z) + 0.11, B.z);
    ball.rotation.x += B.vz * dt / 0.11; ball.rotation.z -= B.vx * dt / 0.11;
    let anyKidOut = false;

    for (const P of people) {
      // Go in at night or in heavy rain, each in their own time
      if (!outside && (P.mode === "out" || P.mode === "goingOut")) { P.wait -= dt; if (P.wait <= 0) { P.mode = "goingHome"; P.wait = 1 + Math.random() * 8; } }
      if (outside && (P.mode === "inside" || P.mode === "goingHome")) {
        P.wait -= dt;
        if (P.wait <= 0) { if (P.mode === "inside") { P.x = P.door.x; P.z = P.door.z; } P.mode = "goingOut"; P.wait = 1 + Math.random() * 8; }
      }
      if (P.mode === "inside") { P.root.visible = false; continue; }

      let k = "idle";
      if (P.mode === "goingHome") {
        k = "walk";
        if (walkTo(P, P.door.x, P.door.z, dt)) { P.mode = "inside"; P.root.visible = false; continue; }
      } else if (P.mode === "goingOut") {
        k = "walk";
        const tgt = P.path ? P.path[P.pathI] : P.spot;
        if (walkTo(P, tgt.x, tgt.z, dt)) P.mode = "out";
      } else {
        // Doing their thing
        switch (P.kind) {
          case "sweep":
            k = "sweep"; P.heading += Math.sin(t * 0.2 + P.ph) * dt * 0.3;
            P.timer -= dt; if (P.timer <= 0) { P.timer = 4 + Math.random() * 5; P.target = { x: P.spot.x + (Math.random() - 0.5) * 4, z: P.spot.z + (Math.random() - 0.5) * 4 }; }
            if (P.target && !walkTo(P, P.target.x, P.target.z, dt, 0.4)) k = "walk"; else P.target = null;
            break;
          case "sit": k = "sit"; turnTo(P, P.spot.face, dt); break;
          case "plant":
            k = "bend";
            P.timer -= dt;
            if (P.timer <= 0) { P.timer = 3 + Math.random() * 3; P.x -= Math.sin(P.heading) * 0.35; P.z -= Math.cos(P.heading) * 0.35; } // step back along the row
            break;
          case "wash": k = "scrub"; turnTo(P, P.spot.face, dt); break;
          case "fish": k = "fish"; turnTo(P, P.spot.face, dt); break;
          case "fishSit": k = "sitFish"; turnTo(P, P.spot.face, dt); break;
          case "idle": k = "idle"; break;
          case "walk": {
            k = "carry";
            const tgt = P.path[P.pathI];
            if (walkTo(P, tgt.x, tgt.z, dt, 1.0)) {
              if (P.pathI + P.pathDir < 0 || P.pathI + P.pathDir >= P.path.length) { P.pathDir *= -1; P.timer = 3; }
              P.pathI += P.pathDir;
            }
            if (P.timer > 0) { P.timer -= dt; k = "idle"; }
            break;
          }
          case "herd": {
            P.timer -= dt;
            if (P.timer <= 0) { P.timer = 6 + Math.random() * 8; const a = Math.random() * 6.28, d = Math.random() * P.home.r; P.target = { x: P.home.x + Math.cos(a) * d, z: P.home.z + Math.sin(a) * d }; if (heightAt(P.target.x, P.target.z) < 0.5) P.target = null; }
            if (P.target) { k = "walk"; if (walkTo(P, P.target.x, P.target.z, dt, 0.8)) P.target = null; }
            break;
          }
          case "chores": {
            // Fetch straw from the haystack and carry it to the door, again and again
            const goingToStack = Math.floor(P.pathI) % 2 === 0;
            const tgt = goingToStack ? P.stack : P.door;
            k = goingToStack ? "walk" : "carry";
            if (walkTo(P, tgt.x, tgt.z, dt, 0.9)) { P.timer -= dt; k = "idle"; if (P.timer <= 0) { P.pathI++; P.timer = 2 + Math.random() * 3; } }
            break;
          }
          case "football": {
            anyKidOut = true;
            k = "run";
            const tx = B.x + Math.sin(P.ph * 0.1) * 0.6, tz = B.z + Math.cos(P.ph * 0.1) * 0.6;
            walkTo(P, tx, tz, dt, P.speed * (0.7 + 0.3 * Math.sin(t + P.ph)));
            if (Math.hypot(P.x - B.x, P.z - B.z) < 0.55 && Math.hypot(B.vx, B.vz) < 2.5) {
              const a = Math.random() * 6.28, s = 3 + Math.random() * 3;
              B.vx = Math.cos(a) * s; B.vz = Math.sin(a) * s;
            }
            break;
          }
        }
      }

      // Wave at the boat when it passes close
      const bdist = Math.hypot(boatPos.x - P.x, boatPos.z - P.z);
      P.waveCd -= dt;
      if (P.mode === "out" && P.kind !== "football" && bdist < 26 && P.waveCd <= 0) { P.waving = true; P.waveT = 3.5; P.waveCd = 30 + Math.random() * 20; }
      if (P.waving) {
        P.waveT -= dt;
        if (P.waveT <= 0) P.waving = false;
        else if (!["sit", "sitFish", "plant", "wash"].includes(P.kind)) { turnTo(P, Math.atan2(boatPos.x - P.x, boatPos.z - P.z), dt, 3); if (k !== "walk" && k !== "carry") k = "idle"; }
      }

      // Hide people far from the camera (fog hides them anyway)
      const far = Math.hypot(camera.position.x - P.x, camera.position.z - P.z) > 260;
      P.root.visible = !far;
      if (far) continue;
      P.root.position.set(P.x, yAt(P.x, P.z), P.z);
      P.root.rotation.y = P.heading;
      pose(P, k, t, P.ph);
    }
    ball.visible = anyKidOut;
  }

  return { update, people };
}
