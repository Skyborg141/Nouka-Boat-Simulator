// The engine nouka: a Bengali wooden river boat with a bamboo canopy, a lantern, a long-tail
// diesel engine at the stern and a boatman at the tiller.
// - The river never draws inside the hull (an invisible lid masks it).
// - Water gets in only as rain and spray: it collects as bilge water that sloshes and drains.
// - Spray flies off the bow in rough water; the exhaust puffs smoke with the throttle.
import * as THREE from "three";
import { riverX, riverDir, heightAt } from "./world.js";
import { waveHeight } from "./water.js";
import { wind } from "./nature.js";
import { human, pose } from "./people.js";
import { rng } from "./noise.js";

const L = 7.6, BEAM = 1.15;
// Hull shape at a point along its length (t: 0 stern → 1 bow)
function station(t) {
  const s = Math.sin(Math.PI * t);
  return {
    z: (t - 0.5) * L,
    w: BEAM * Math.pow(s, 0.55),
    // The bow sweeps up high; the stern is lower and squarer to carry the engine
    top: 0.55 + (t > 0.5 ? 1.1 : 0.42) * Math.pow(Math.abs(2 * t - 1), 3.2),
    bottom: -0.4 * Math.pow(s, 0.45),
  };
}
// Half-width of the hull at height y (local), or 0 where the hull is lower than y
function halfWidthAt(st, y) {
  if (y <= st.bottom) return 0;
  if (y >= st.top) return st.w;
  const c = 1 - (y - st.bottom) / (st.top - st.bottom);
  return st.w * Math.sin(Math.acos(Math.max(-1, Math.min(1, c))));
}
// Flat outline of the hull's inside at height y, as a horizontal shape
function insideShape(y, shrink = 0) {
  const left = [], right = [];
  for (let i = 0; i <= 48; i++) {
    const st = station(i / 48);
    const hw = Math.max(0, halfWidthAt(st, y) - shrink);
    right.push(new THREE.Vector2(hw, st.z));
    left.unshift(new THREE.Vector2(-hw, st.z));
  }
  const g = new THREE.ShapeGeometry(new THREE.Shape([...right, ...left]));
  g.rotateX(Math.PI / 2); // shape XY → horizontal XZ (y of the shape becomes z)
  g.translate(0, y, 0);
  return g;
}

function hullGeometry() {
  const NS = 40, NC = 14;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS, st = station(t);
    for (let j = 0; j <= NC; j++) {
      const a = (j / NC - 0.5) * Math.PI;
      pos.push(st.w * Math.sin(a), st.bottom + (st.top - st.bottom) * (1 - Math.cos(a)), st.z);
      uv.push(t * 4, j / NC);
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NC; j++) {
    const a = i * (NC + 1) + j, b = a + NC + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A small pool of soft round particles (spray, smoke)
function particles(scene, T, max, color, additive = false) {
  const pos = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
  const vel = new Float32Array(max * 3), life = new Float32Array(max).fill(-1), age = new Float32Array(max);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: T.dot }, uColor: { value: new THREE.Color(color) }, uLight: { value: 1 } },
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vA = aAlpha * smoothstep(0.8, 3.5, -mv.z); // don't blot out the view when a drop flies past the camera
        gl_PointSize = aSize * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; uniform float uLight; varying float vA;
      void main() { float a = texture2D(uMap, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor * uLight, a); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  let next = 0;
  return {
    mat, pos, vel, life, age, size, alpha,
    spawn(x, y, z, vx, vy, vz, lifeS, s0) {
      const i = next; next = (next + 1) % max;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      life[i] = lifeS; age[i] = 0; size[i] = s0; alpha[i] = 1;
      return i;
    },
    commit() { g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true; },
    max,
  };
}

// A plain nouka for the fishermen moored out on the river (hull, floor and a half canopy)
let mooredKit = null;
export function mooredBoat(T, r) {
  if (!mooredKit) {
    const hullGeo = hullGeometry(); hullGeo.userData.shared = true;
    const floorGeo = new THREE.BoxGeometry(1.5, 0.06, 5.4); floorGeo.translate(0, -0.12, 0); floorGeo.userData.shared = true;
    const canopyGeo = new THREE.CylinderGeometry(0.95, 0.95, 2.2, 16, 1, true, -Math.PI / 2, Math.PI);
    canopyGeo.rotateX(-Math.PI / 2); canopyGeo.translate(0, 0.45, 0.6); canopyGeo.userData.shared = true;
    const lid = insideShape(0.5); lid.userData.shared = true;
    const matTex = T.mat.clone(); matTex.repeat.set(3, 2); matTex.needsUpdate = true;
    mooredKit = {
      hullGeo, floorGeo, canopyGeo, lid,
      wood: new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.7, side: THREE.DoubleSide }),
      dark: new THREE.MeshStandardMaterial({ map: T.wood, color: 0x6a5a48, roughness: 0.75, side: THREE.DoubleSide }),
      canopy: new THREE.MeshStandardMaterial({ map: matTex, side: THREE.DoubleSide, roughness: 0.9 }),
      lidMat: new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }),
    };
  }
  const K = mooredKit;
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  const hull = new THREE.Mesh(K.hullGeo, r() < 0.5 ? K.wood : K.dark);
  hull.castShadow = true; hull.receiveShadow = true;
  body.add(hull, new THREE.Mesh(K.floorGeo, K.wood));
  if (r() < 0.7) { const c = new THREE.Mesh(K.canopyGeo, K.canopy); c.castShadow = true; body.add(c); }
  const lid = new THREE.Mesh(K.lid, K.lidMat); lid.renderOrder = 1; body.add(lid);
  group.scale.setScalar(0.85 + r() * 0.2);
  return { group, body };
}

export function buildBoat(scene, T) {
  const boat = new THREE.Group();
  const body = new THREE.Group(); // rolls and pitches inside the heading group
  boat.add(body);

  const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.7, side: THREE.DoubleSide });
  const hull = new THREE.Mesh(hullGeometry(), woodMat);
  hull.castShadow = true; hull.receiveShadow = true;
  body.add(hull);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 5.4), woodMat);
  floor.position.y = -0.12;
  floor.receiveShadow = true;
  body.add(floor);

  // Invisible lid just under the gunwale: drawn after the boat and before the river,
  // it fills the depth buffer so the river can't draw over the inside of the hull.
  const lid = new THREE.Mesh(insideShape(0.5), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  lid.renderOrder = 1;
  body.add(lid);

  // Bilge water: rain and spray that got in. Level rises and falls; it stays level while the boat rocks.
  const bilgeNormal = T.waterNormal.clone(); bilgeNormal.wrapS = bilgeNormal.wrapT = THREE.RepeatWrapping; bilgeNormal.repeat.set(0.7, 0.7); bilgeNormal.needsUpdate = true;
  const bilgeMat = new THREE.MeshStandardMaterial({ color: 0x2e3524, roughness: 0.12, metalness: 0, envMapIntensity: 0.75, side: THREE.DoubleSide, normalMap: bilgeNormal, normalScale: new THREE.Vector2(0.35, 0.35) });
  const bilge = new THREE.Mesh(insideShape(-0.06, 0.03), bilgeMat);
  bilge.visible = false;
  body.add(bilge);

  // Chhoi: half-cylinder bamboo canopy over the middle
  const matTex = T.mat.clone(); matTex.repeat.set(3, 2); matTex.needsUpdate = true;
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.8, 20, 1, true, -Math.PI / 2, Math.PI),
    new THREE.MeshStandardMaterial({ map: matTex, side: THREE.DoubleSide, roughness: 0.9 }));
  canopy.rotation.x = -Math.PI / 2;
  canopy.position.set(0, 0.45, 0.1);
  canopy.castShadow = true;
  body.add(canopy);

  // Lantern hanging at the front of the canopy
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: 0xffb050, emissiveIntensity: 0 });
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 8), lanternMat);
  lantern.position.set(0, 1.05, 1.55);
  body.add(lantern);
  const light = new THREE.PointLight(0xffa850, 0, 22, 2);
  light.position.set(0, 1.0, 1.8);
  body.add(light);

  // ---- Long-tail engine on a pivot at the stern ----
  const metal = new THREE.MeshStandardMaterial({ color: 0x2f4a3c, metalness: 0.6, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.7, roughness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f94, metalness: 0.85, roughness: 0.3 });
  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.6), woodMat);
  mount.position.set(0, 0.62, -3.05);
  body.add(mount);
  const pivot = new THREE.Group(); pivot.position.set(0, 0.7, -3.1); body.add(pivot);
  const engine = new THREE.Group(); pivot.add(engine); // shakes with the engine
  const block = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.66), metal); block.position.set(0, 0.24, 0.05); engine.add(block);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.5), dark); head.position.set(0, 0.53, 0.05); engine.add(head);
  const flywheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 16), steel); flywheel.rotation.z = Math.PI / 2; flywheel.position.set(0.29, 0.2, 0.15); engine.add(flywheel);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.42, 10), new THREE.MeshStandardMaterial({ color: 0xb02a20, roughness: 0.5 })); tank.rotation.z = Math.PI / 2; tank.position.set(0, 0.68, -0.05); engine.add(tank);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), dark); pipe.position.set(-0.17, 0.85, -0.1); engine.add(pipe);
  const exhaustTip = new THREE.Object3D(); exhaustTip.position.set(-0.17, 1.22, -0.1); engine.add(exhaustTip);
  // Long shaft back and down into the water, with the propeller at its end
  const shaftLen = 2.5, shaftAngle = 0.5;
  const shaftPivot = new THREE.Group(); shaftPivot.position.set(0, 0.2, -0.25); shaftPivot.rotation.x = -shaftAngle; engine.add(shaftPivot);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, shaftLen, 8), steel);
  shaft.rotation.x = Math.PI / 2; shaft.position.z = -shaftLen / 2; shaftPivot.add(shaft);
  const prop = new THREE.Group(); prop.position.z = -shaftLen; shaftPivot.add(prop);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.02), steel);
    blade.position.y = 0.13; const arm = new THREE.Group(); arm.rotation.z = (i / 3) * Math.PI * 2; arm.add(blade); blade.rotation.y = 0.5; prop.add(arm);
  }
  const propTip = new THREE.Object3D(); prop.add(propTip);
  // Tiller handle reaching forward to the boatman
  const tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), dark);
  tiller.rotation.x = Math.PI / 2 - 0.25; tiller.position.set(0.32, 0.45, 0.62); engine.add(tiller);
  engine.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // Boatman sitting in front of the engine, hand on the tiller
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.32), woodMat); seat.position.set(0, 0.32, -2.15); body.add(seat);
  const boatman = human(rng(97), { hat: true });
  boatman.root.position.set(0, 0.32 - 0.45 * 0.95, -2.15);
  body.add(boatman.root);
  boatman.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // Where your eyes are in first person: standing at the bow, looking ahead
  const eye = new THREE.Object3D();
  eye.position.set(0, 2.1, 2.7);
  body.add(eye);

  scene.add(boat);

  // ---- Wake: foam puffs left behind the stern and the propeller ----
  const MAX = 420;
  const wpos = new Float32Array(MAX * 3), wage = new Float32Array(MAX).fill(99);
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.BufferAttribute(wpos, 3));
  wg.setAttribute("aAge", new THREE.BufferAttribute(wage, 1));
  const wmat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: T.dot }, uLight: { value: 1 } },
    transparent: true, depthWrite: false,
    vertexShader: `attribute float aAge; varying float vA;
      void main() { vA = aAge; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (0.45 + aAge * 0.9) * 150.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uLight; varying float vA;
      void main() { float a = texture2D(uMap, gl_PointCoord).a * clamp(1.0 - vA / 4.0, 0.0, 1.0) * 0.3;
        gl_FragColor = vec4(vec3(0.9, 0.95, 0.95) * uLight, a); }`,
  });
  const wake = new THREE.Points(wg, wmat);
  wake.frustumCulled = false;
  scene.add(wake);
  let wi = 0, spawnT = 0;
  const addFoam = (x, y, z) => { wpos[wi * 3] = x; wpos[wi * 3 + 1] = y; wpos[wi * 3 + 2] = z; wage[wi] = 0; wi = (wi + 1) % MAX; };

  const spray = particles(scene, T, 500, 0xdfe8ea);
  const smoke = particles(scene, T, 160, 0x55585c);

  // ---- State ----
  const z0 = 18;
  const st = { x: riverX(z0) - 6, z: z0, heading: 0, speed: 0, turn: 0, roll: 0, pitch: 0, y: 0, rpm: 0.25, bilge: 0, slosh: { x: 0, z: 0, vx: 0, vz: 0 }, lastPitch: 0 };
  const fwd = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  let sprayT = 0, smokeT = 0;

  function update(dt, t, input, env) {
    // Throttle / reverse / steer (the long-tail swings to steer)
    const throttle = input.forward - input.back * 0.4;
    const target = input.forward * 8.5 - input.back * 3;
    st.speed += (target - st.speed) * Math.min(1, dt * (input.forward || input.back ? 0.55 : 0.3));
    const turnTarget = (input.left - input.right) * (0.35 + Math.min(Math.abs(st.speed), 6) * 0.09) * Math.sign(st.speed || 1);
    st.turn += (turnTarget - st.turn) * Math.min(1, dt * 3);
    st.heading += st.turn * dt;
    st.rpm += (0.22 + Math.abs(throttle) * 0.78 - st.rpm) * Math.min(1, dt * 2);

    fwd.set(Math.sin(st.heading), 0, Math.cos(st.heading));
    const dir = riverDir(st.z);
    const current = 0.35 + env.wind * 0.5;
    st.x += (fwd.x * st.speed + dir.x * current + wind.uWindDir.value.x * env.wind * 0.6) * dt;
    st.z += (fwd.z * st.speed + dir.z * current + wind.uWindDir.value.y * env.wind * 0.6) * dt;

    // Stay in water deep enough to float: feel the river bed ahead and around, and slide off banks and sandbars
    const DRAFT = -0.45;
    const probe = (ax, az) => heightAt(st.x + ax, st.z + az);
    const hC0 = probe(0, 0), hBow = probe(fwd.x * 3.6, fwd.z * 3.6), hStern = probe(-fwd.x * 3.4, -fwd.z * 3.4);
    const worst = Math.max(hC0, hBow, hStern);
    if (worst > DRAFT) {
      // Push down the slope of the bed (toward deeper water)
      const e = 1.5;
      const gx = probe(e, 0) - probe(-e, 0), gz = probe(0, e) - probe(0, -e), gl = Math.hypot(gx, gz) || 1;
      const push = Math.min(3, (worst - DRAFT) * 4) * dt * 4;
      st.x -= (gx / gl) * push; st.z -= (gz / gl) * push;
      if (hBow > DRAFT && st.speed > 0) st.speed *= 1 - Math.min(1, dt * 3);
      if (hStern > DRAFT && st.speed < 0) st.speed *= 1 - Math.min(1, dt * 3);
    }

    // Ride the waves
    const A = env.wave;
    const hC = waveHeight(st.x, st.z, t, A);
    const hB = waveHeight(st.x + fwd.x * 3, st.z + fwd.z * 3, t, A), hS = waveHeight(st.x - fwd.x * 3, st.z - fwd.z * 3, t, A);
    const hP = waveHeight(st.x - fwd.z * 1, st.z + fwd.x * 1, t, A), hR = waveHeight(st.x + fwd.z * 1, st.z - fwd.x * 1, t, A);
    st.y += (hC - 0.05 - st.y) * Math.min(1, dt * 4);
    const pitch = Math.atan2(hS - hB, 6) * 0.8, roll = Math.atan2(hP - hR, 2) * 0.6 - st.turn * Math.abs(st.speed) * 0.02;
    st.pitch += (pitch - st.pitch) * Math.min(1, dt * 3);
    st.roll += (roll + Math.sin(t * 1.3) * 0.015 * (0.3 + A) - st.roll) * Math.min(1, dt * 3);
    const pitchRate = (st.pitch - st.lastPitch) / Math.max(dt, 1e-4); st.lastPitch = st.pitch;

    boat.position.set(st.x, st.y, st.z);
    boat.rotation.y = st.heading;
    body.rotation.set(st.pitch, 0, st.roll);

    // Engine: shake, swing the tail to steer, spin the propeller
    engine.position.set(Math.sin(t * 61) * 0.006 * st.rpm, Math.sin(t * 47) * 0.008 * st.rpm, 0);
    pivot.rotation.y = -st.turn * 0.9;
    prop.rotation.z += dt * (8 + st.rpm * 60) * Math.sign(st.speed || 1);
    flywheel.rotation.x += dt * (6 + st.rpm * 40);
    // Boatman: seated, right hand back on the tiller, leaning into turns
    pose(boatman, "sit", t, 0);
    boatman.arms[0].rotation.set(0.25, 0, -0.35 - st.turn * 0.4);
    boatman.spine.rotation.z = -st.roll * 0.6 + st.turn * 0.15;

    lanternMat.emissiveIntensity = env.night * 3;
    light.intensity = env.night * 7;
    body.updateMatrixWorld(true);

    // ---- Exhaust smoke: more and darker puffs with throttle ----
    smokeT += dt * (2 + st.rpm * 10);
    exhaustTip.getWorldPosition(tmp);
    while (smokeT > 1) {
      smokeT -= 1;
      smoke.spawn(tmp.x, tmp.y, tmp.z, (Math.random() - 0.5) * 0.3 + wind.uWindDir.value.x * (0.5 + env.wind * 3), 0.8 + Math.random() * 0.4, (Math.random() - 0.5) * 0.3 + wind.uWindDir.value.y * (0.5 + env.wind * 3), 2.5, 0.12);
    }
    for (let i = 0; i < smoke.max; i++) {
      if (smoke.life[i] < 0) continue;
      smoke.age[i] += dt;
      const k = smoke.age[i] / smoke.life[i];
      if (k >= 1) { smoke.life[i] = -1; smoke.alpha[i] = 0; continue; }
      for (let a = 0; a < 3; a++) smoke.pos[i * 3 + a] += smoke.vel[i * 3 + a] * dt;
      smoke.vel[i * 3 + 1] *= 1 - dt * 0.6;
      smoke.size[i] = 0.12 + k * 0.9;
      smoke.alpha[i] = (1 - k) * (0.25 + st.rpm * 0.3) * (1 - env.rain * 0.5);
    }
    smoke.commit();
    smoke.mat.uniforms.uLight.value = env.light;

    // ---- Spray off the bow: from speed into waves, and big bursts when the bow slams down ----
    const rough = A * (0.08 + Math.min(Math.abs(st.speed), 9) / 9);
    const slam = Math.max(0, -pitchRate) * A * 4;
    sprayT += dt * (rough * 40 + slam * 120 + (A > 0.9 ? 3 : 0));
    let intake = 0;
    while (sprayT > 1) {
      sprayT -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      tmp2.set(side * 0.55, 0.1, 3.0 + Math.random() * 0.6).applyMatrix4(body.matrixWorld);
      const out = 1.2 + Math.random() * 2.2, up = 1.6 + Math.random() * 2.8 * (0.4 + A);
      const sx = fwd.z * side * out * -1 + fwd.x * st.speed * 0.5, sz = -fwd.x * side * out * -1 + fwd.z * st.speed * 0.5;
      spray.spawn(tmp2.x, tmp2.y, tmp2.z, sx, up, sz, 1.4, 0.05 + Math.random() * 0.08);
      // Some of it lands in the boat
      if (A > 0.35 && Math.random() < 0.12 * A) intake += 1;
    }
    for (let i = 0; i < spray.max; i++) {
      if (spray.life[i] < 0) continue;
      spray.age[i] += dt;
      spray.vel[i * 3 + 1] -= 9.8 * dt;
      for (let a = 0; a < 3; a++) spray.pos[i * 3 + a] += spray.vel[i * 3 + a] * dt;
      const k = spray.age[i] / spray.life[i];
      if (k >= 1 || spray.pos[i * 3 + 1] < waveHeight(spray.pos[i * 3], spray.pos[i * 3 + 2], t, A) - 0.05) { spray.life[i] = -1; spray.alpha[i] = 0; continue; }
      spray.alpha[i] = 0.75 * (1 - k);
      spray.size[i] += dt * 0.08;
    }
    spray.commit();
    spray.mat.uniforms.uLight.value = env.light;

    // ---- Bilge water: rain and spray come in; it drains (the boatman bails) when it's calm ----
    const fill = env.rain * 0.006 + intake * 0.0015 + (Math.abs(st.roll) > 0.18 ? 0.01 * dt * 60 * A : 0) * dt;
    st.bilge = Math.max(0, Math.min(0.22, st.bilge + fill * (env.rain > 0 || intake ? 1 : 0) * dt * (intake && !env.rain ? 60 : 1)
      + intake * 0.0012 - (env.rain < 0.1 ? 0.004 * dt : 0)));
    bilge.visible = st.bilge > 0.008;
    if (bilge.visible) {
      // Keep the surface level with the world while the hull rocks, with a little slosh
      const sl = st.slosh;
      sl.vx += (-st.pitch - sl.x) * dt * 18 - sl.vx * dt * 2.5; sl.vz += (-st.roll - sl.z) * dt * 18 - sl.vz * dt * 2.5;
      sl.x += sl.vx * dt; sl.z += sl.vz * dt;
      bilge.rotation.set(sl.x * 0.85, 0, sl.z * 0.85);
      bilge.position.y = st.bilge;
      bilgeMat.normalScale.setScalar(0.2 + env.rain * 0.5);
      bilgeNormal.offset.set(Math.sin(t * 0.3) * 0.05 + sl.z * 0.3, t * 0.04 + sl.x * 0.3);
    }

    // ---- Wake from the stern, and churned water behind the propeller ----
    spawnT += dt * (Math.min(Math.abs(st.speed), 9) * 2.2 + st.rpm * 3);
    while (spawnT > 1) {
      spawnT -= 1;
      for (const side of [-1, 1]) addFoam(st.x - fwd.x * 3.6 + fwd.z * side * 0.5, hC + 0.06, st.z - fwd.z * 3.6 - fwd.x * side * 0.5);
      propTip.getWorldPosition(tmp);
      addFoam(tmp.x + (Math.random() - 0.5) * 0.3, hC + 0.06, tmp.z + (Math.random() - 0.5) * 0.3);
    }
    for (let i = 0; i < MAX; i++) {
      if (wage[i] > 5) continue;
      wage[i] += dt;
      wpos[i * 3 + 1] = waveHeight(wpos[i * 3], wpos[i * 3 + 2], t, A) + 0.06;
    }
    wg.attributes.position.needsUpdate = true;
    wg.attributes.aAge.needsUpdate = true;
    wmat.uniforms.uLight.value = env.light;
  }

  return { group: boat, body, eye, state: st, update, forward: fwd };
}
