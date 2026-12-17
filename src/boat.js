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
import { makeWake } from "./wake.js";
import { A, pbr, geometryByMaterial } from "./assets.js";
import { applyPose } from "./people.js";

// Materials for the Blender boat model, by material name
function boatMaterial(name, src) {
  switch (name) {
    case "planks": return pbr("planks", { side: THREE.DoubleSide, key: "hull" });
    case "planks_light": return pbr("planks_light", { side: THREE.DoubleSide });
    case "weave": return pbr("weave", { side: THREE.DoubleSide });
    case "lamp_glass": return src;
    default: { const m = src.clone(); m.side = THREE.DoubleSide; return m; }
  }
}
// The Blender boat pieces (hull, canopy, engine_body, flywheel, shaft, prop, lantern) as a group
function modelPiece(name, override = {}) {
  const parts = A.gltf.boat ? geometryByMaterial(name, "boat") : [];
  if (!parts.length) return null;
  const g = new THREE.Group();
  for (const { geo, mat, src } of parts) {
    const m = new THREE.Mesh(geo, override[mat] || boatMaterial(mat, src));
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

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
// The shared hull pieces (also used for the police and coast guard boats)
export function sharedHull(T) { mooredBoat(T, () => 0.5); return mooredKit; }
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
      darkPlanks: (() => { const m = pbr("planks", { side: THREE.DoubleSide, key: "dark" }).clone(); m.color.setHex(0x8a8070); return m; })(),
      hullParts: A.gltf.boat ? geometryByMaterial("hull", "boat") : null,
    };
    if (A.gltf.boat) mooredKit.canopy = pbr("weave", { side: THREE.DoubleSide });
  }
  const K = mooredKit;
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  const model = modelPiece("hull", r() < 0.5 ? {} : { planks: K.darkPlanks });
  if (model) body.add(model);
  else {
    const hull = new THREE.Mesh(K.hullGeo, r() < 0.5 ? K.wood : K.dark);
    hull.castShadow = true; hull.receiveShadow = true;
    body.add(hull, new THREE.Mesh(K.floorGeo, K.wood));
  }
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
  // The hull, its floor, lid and bilge water are scaled together to make longer or wider boats
  const shell = new THREE.Group(); body.add(shell);
  const hullMat = A.gltf.boat ? pbr("planks", { side: THREE.DoubleSide, key: "player" }).clone() : new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.7, side: THREE.DoubleSide });
  const hullModel = modelPiece("hull", { planks: hullMat });
  if (hullModel) shell.add(hullModel);
  else {
    const hull = new THREE.Mesh(hullGeometry(), hullMat);
    hull.castShadow = true; hull.receiveShadow = true;
    shell.add(hull);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 5.4), woodMat);
    floor.position.y = -0.12;
    floor.receiveShadow = true;
    shell.add(floor);
  }
  const plankMap = hullMat.map;

  // Invisible lid just under the gunwale: drawn after the boat and before the river,
  // it fills the depth buffer so the river can't draw over the inside of the hull.
  const lid = new THREE.Mesh(insideShape(0.5), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  lid.renderOrder = 1;
  shell.add(lid);

  // Bilge water: rain and spray that got in. Level rises and falls; it stays level while the boat rocks.
  const bilgeNormal = T.waterNormal.clone(); bilgeNormal.wrapS = bilgeNormal.wrapT = THREE.RepeatWrapping; bilgeNormal.repeat.set(0.7, 0.7); bilgeNormal.needsUpdate = true;
  const bilgeMat = new THREE.MeshStandardMaterial({ color: 0x2e3524, roughness: 0.12, metalness: 0, envMapIntensity: 0.75, side: THREE.DoubleSide, normalMap: bilgeNormal, normalScale: new THREE.Vector2(0.35, 0.35) });
  const bilge = new THREE.Mesh(insideShape(-0.06, 0.03), bilgeMat);
  bilge.visible = false;
  shell.add(bilge);

  // Canopy, cabin, windscreen…: rebuilt for each kind of boat (see setSpec)
  const matTex = T.mat.clone(); matTex.repeat.set(3, 2); matTex.needsUpdate = true;
  const canopyMat = new THREE.MeshStandardMaterial({ map: matTex, side: THREE.DoubleSide, roughness: 0.9 });
  const deco = new THREE.Group(); body.add(deco);
  const cargo = new THREE.Group(); body.add(cargo);

  // Lantern hanging at the front of the canopy
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: 0xffb050, emissiveIntensity: 0 });
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 8), lanternMat);
  lantern.position.set(0, 1.05, 1.55);
  body.add(lantern);
  const lanternModel = modelPiece("lantern", { lamp_glass: lanternMat });
  if (lanternModel) { lantern.material = new THREE.MeshBasicMaterial({ visible: false }); lantern.add(lanternModel); lanternMat.color.setHex(0x3a2a14); }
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
  // Swap in the detailed Blender engine when it's loaded
  const engModel = modelPiece("engine_body");
  if (engModel) {
    for (const o of [block, head, tank, pipe]) o.visible = false;
    engine.add(engModel);
    const grimy = new THREE.MeshStandardMaterial({ color: 0x4a4c4e, metalness: 0.8, roughness: 0.55 });
    const fw = modelPiece("flywheel", { steel: grimy }); flywheel.geometry = new THREE.BufferGeometry(); flywheel.rotation.set(0, 0, 0); flywheel.position.x = -0.36; flywheel.add(fw);
    const sh = modelPiece("shaft", { steel: grimy }); shaft.visible = false; shaftPivot.add(sh);
    const pr = modelPiece("prop"); prop.children.filter((c) => c !== propTip).forEach((c) => prop.remove(c)); prop.add(pr);
  }
  // Outboard motor (speedboat) instead of the long-tail
  const outboard = new THREE.Group(); body.add(outboard); outboard.visible = false;
  const obCase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.55), new THREE.MeshStandardMaterial({ color: 0x1e2226, metalness: 0.3, roughness: 0.35 }));
  obCase.position.set(0, 0.55, -0.2); outboard.add(obCase);
  const obLeg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.22), dark); obLeg.position.set(0, -0.25, -0.22); outboard.add(obLeg);
  const obProp = new THREE.Group(); obProp.position.set(0, -0.85, -0.4); outboard.add(obProp);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.02), steel); b.position.y = 0.12; const a = new THREE.Group(); a.rotation.z = (i / 3) * Math.PI * 2; b.rotation.y = 0.5; a.add(b); obProp.add(a); }
  const obExhaust = new THREE.Object3D(); obExhaust.position.set(0, 0.85, -0.35); outboard.add(obExhaust);
  outboard.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  // Tiller handle reaching forward to the boatman
  const tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), dark);
  tiller.rotation.x = Math.PI / 2 - 0.25; tiller.position.set(0.32, 0.45, 0.62); engine.add(tiller);
  if (engModel) tiller.visible = false;
  engine.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // Boatman sitting in front of the engine, hand on the tiller
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.32), woodMat); seat.position.set(0, 0.32, -2.15); body.add(seat);
  const boatman = human(rng(97), { hat: true });
  boatman.root.position.set(0, 0.32 - 0.45 * 0.95, -2.15);
  body.add(boatman.root);
  const lantern0 = lantern.position.clone(), light0 = light.position.clone();
  boatman.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // Where your eyes are in first person: standing at the bow, looking ahead
  const eye = new THREE.Object3D();
  eye.position.set(0, 2.1, 2.7);
  body.add(eye);

  scene.add(boat);

  // ---- Wake: a foam ribbon spreading behind the stern ----
  const wake = makeWake(scene, T);

  const spray = particles(scene, T, 500, 0xdfe8ea);
  const smoke = particles(scene, T, 160, 0x55585c);

  // ---- State ----
  const z0 = 18;
  const st = { x: riverX(z0) - 6, z: z0, heading: 0, speed: 0, turn: 0, roll: 0, pitch: 0, y: 0, rpm: 0.25, bilge: 0, slosh: { x: 0, z: 0, vx: 0, vz: 0 }, lastPitch: 0,
    hull: 100, maxHull: 100, dead: false, sink: 0, ext: { x: 0, z: 0 }, spin: 0, hitT: 0, heel: 0, drift: { x: 0, z: 0 } };
  // The boat you're sailing: its numbers and its look (see game/data.js)
  let spec = { speed: 8.5, accel: 1, handling: 1, hull: 100, armor: 0, look: {} };
  let len = 1, beam = 1;

  function setSpec(s) {
    spec = s;
    const look = s.look || {};
    len = look.len || 1; beam = look.beam || 1;
    shell.scale.set(beam, 1, len);
    // Paint or plain wood
    if (look.gloss) { hullMat.map = null; hullMat.color.set(look.paint); hullMat.roughness = 0.28; if (hullMat.roughnessMap) { hullMat.roughnessMap = null; } }
    else { hullMat.map = A.gltf.boat ? plankMap : T.wood; hullMat.color.set(look.paint || 0xffffff); hullMat.roughness = A.gltf.boat ? 1 : 0.7; if (A.gltf.boat) hullMat.roughnessMap = hullMat.aoMap; }
    hullMat.needsUpdate = true;
    // Everything placed along the boat moves with its length
    mount.position.z = -3.05 * len; pivot.position.z = -3.1 * len;
    seat.position.z = -2.15 * len; boatman.root.position.z = -2.15 * len; seat.scale.x = beam;
    eye.position.z = 2.7 * len; eye.position.y = 2.1 + (look.cabin ? 0.6 : 0);
    lantern.position.copy(lantern0).setZ(lantern0.z * len); light.position.copy(light0).setZ(light0.z * len);
    const ob = !!look.outboard;
    pivot.visible = mount.visible = !ob; outboard.visible = ob;
    outboard.position.set(0, 0.35, -3.75 * len);
    // Rebuild the canopy / cabin / windscreen
    deco.traverse((o) => { if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose(); });
    deco.clear();
    const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; m.receiveShadow = true; deco.add(m); return m; };
    const canopy = { chhoi: [0.95, 2.8, 0.45, 0.1], low: [0.78, 2.0, 0.35, 0.2], long: [1.05, 4.4, 0.5, 0.15] }[look.canopy];
    if (canopy) {
      const [r, l, y, z] = canopy;
      const model = modelPiece("canopy");
      if (model) {
        // The Blender canopy is modelled around (0, 0.45, 0.1), 0.95 m radius and 2.8 m long
        model.position.set(0, -0.45, -0.1);
        const wrap = new THREE.Group(); wrap.add(model);
        wrap.scale.set((r / 0.95) * beam, r / 0.95, (l / 2.8) * len);
        wrap.position.set(0, y, z * len);
        deco.add(wrap);
      } else {
        const g = new THREE.CylinderGeometry(r * beam, r * beam, l * len, 20, 1, true, -Math.PI / 2, Math.PI);
        add(g, canopyMat, 0, y, z * len, -Math.PI / 2);
      }
      lantern.position.z = (z + l / 2 + 0.05) * len;
    }
    if (look.cabin) {
      const paint = new THREE.MeshStandardMaterial({ color: 0xf0ede4, roughness: 0.6 });
      const glass = new THREE.MeshStandardMaterial({ color: 0x1a2a33, roughness: 0.15, metalness: 0.4, emissive: 0xffc070, emissiveIntensity: 0 });
      add(new THREE.BoxGeometry(1.7 * beam, 1.5, 2.0), paint, 0, 1.05, -0.9 * len);
      add(new THREE.BoxGeometry(1.9 * beam, 0.1, 2.3), new THREE.MeshStandardMaterial({ color: look.paint || 0x2f6b55, roughness: 0.6 }), 0, 1.85, -0.9 * len);
      for (const x of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.45, 1.5), glass, x * 0.86 * beam, 1.35, -0.9 * len);
      add(new THREE.BoxGeometry(1.4 * beam, 0.45, 0.04), glass, 0, 1.35, -0.9 * len + 1.01).userData.glass = glass;
      add(new THREE.CylinderGeometry(0.04, 0.05, 2.6), dark, 0, 3.1, -0.9 * len);
      // Steel plates along the sides
      for (const x of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.35, 3.3 * len), steel, x * 1.06 * beam, 0.4, -0.1 * len);
      lantern.position.set(0, 2.05, -0.9 * len + 1.15);
    }
    if (look.screen) {
      add(new THREE.BoxGeometry(1.5 * beam, 0.5, 0.05), new THREE.MeshStandardMaterial({ color: 0x9fc0d0, transparent: true, opacity: 0.4, roughness: 0.05, metalness: 0.2 }), 0, 0.95, 0.6 * len, -0.45);
      add(new THREE.BoxGeometry(1.2 * beam, 0.08, 1.6), new THREE.MeshStandardMaterial({ color: 0x8a1f1f, roughness: 0.6 }), 0, 0.35, -0.6 * len); // padded seat
      for (const x of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.07, 3.4 * len), new THREE.MeshStandardMaterial({ color: look.stripe || 0xd23a2a, roughness: 0.4 }), x * 1.15 * beam, 0.5, -0.2 * len);
      lantern.position.set(0, 1.25, 0.62 * len);
    }
    if (look.bands) for (const x of [-1, 1]) for (const [c, y] of [[look.bands[0], 0.46], [look.bands[1], 0.36]]) add(new THREE.BoxGeometry(0.04, 0.07, 3.6 * len), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }), x * 1.15 * beam, y, -0.15 * len);
    setCargo(cargoKind, cargoCount);
  }

  // Cargo stacked on the front deck (just for looks)
  let cargoKind = null, cargoCount = 0;
  const cargoGeo = {
    sack: new THREE.SphereGeometry(0.28, 10, 8).scale(1, 0.62, 1.3),
    bale: new THREE.BoxGeometry(0.5, 0.36, 0.62),
    crate: new THREE.BoxGeometry(0.52, 0.4, 0.52),
    pot: new THREE.SphereGeometry(0.25, 12, 10).scale(1, 0.9, 1),
    brick: new THREE.BoxGeometry(0.46, 0.2, 0.32),
    barrel: new THREE.CylinderGeometry(0.22, 0.22, 0.55, 14),
  };
  function setCargo(kind, count = 6, color = 0xd8c79a) {
    cargoKind = kind; cargoCount = count;
    cargo.clear();
    if (!kind) return;
    const mat = new THREE.MeshStandardMaterial({ color, map: kind === "crate" || kind === "barrel" ? T.wood : kind === "bale" ? T.straw : kind === "sack" ? T.mat : null, roughness: kind === "brick" || kind === "sack" ? 0.45 : 0.85 });
    const spots = kind === "brick"
      ? [[-0.25, 0, 1.6], [0.25, 0, 1.6], [-0.25, 0, 2.0], [0.25, 0, 2.0], [-0.25, 0.2, 1.6], [0.25, 0.2, 1.6], [-0.25, 0.2, 2.0], [0.25, 0.2, 2.0], [0, 0.4, 1.8], [-0.3, 0, -1.55], [0.3, 0, -1.55]]
      : [[-0.28, 0, 1.6], [0.28, 0, 1.6], [-0.26, 0, 2.15], [0.26, 0, 2.15], [0, 0.34, 1.75], [0, 0.32, 2.2], [-0.3, 0, -1.55], [0.3, 0, -1.55]];
    for (let i = 0; i < Math.min(kind === "brick" ? count + 3 : count, spots.length); i++) {
      const [x, y, z] = spots[i];
      const m = new THREE.Mesh(cargoGeo[kind], mat);
      m.position.set(x * beam, 0.12 + y, z * len + (z > 0 && len > 1.2 ? 0.6 : 0));
      m.rotation.y = (i * 1.7) % 0.6 - 0.3;
      m.castShadow = true;
      cargo.add(m);
    }
  }

  // Take damage (armour soaks some of it); returns how much got through
  function damage(amount) {
    if (st.dead) return 0;
    const dmg = amount * (1 - (spec.armor || 0));
    st.hull = Math.max(0, st.hull - dmg);
    st.hitT = 1;
    st.roll += (Math.random() - 0.5) * Math.min(0.3, dmg * 0.012);
    st.bilge = Math.min(0.22, st.bilge + dmg * 0.0012);
    if (st.hull <= 0) { st.dead = true; st.sink = 0; }
    return dmg;
  }
  // Something shoves the boat (explosions, tornado winds)
  function push(vx, vz, spin = 0) { st.ext.x += vx; st.ext.z += vz; st.spin += spin; }
  function reset(x, z, heading = 0) {
    Object.assign(st, { x, z, heading, speed: 0, turn: 0, roll: 0, pitch: 0, rpm: 0.25, bilge: 0, hull: spec.hull, maxHull: spec.hull, dead: false, sink: 0, spin: 0, hitT: 0, heel: 0 });
    st.drift.x = st.drift.z = 0;
    st.ext.x = st.ext.z = 0; st.y = 0;
    wake.clear();
    for (const p of [spray, smoke]) { p.life.fill(-1); p.alpha.fill(0); p.commit(); }
  }
  const fwd = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  let sprayT = 0, smokeT = 0;

  function update(dt, t, input, env) {
    // Throttle / reverse / steer (the long-tail swings to steer)
    if (st.dead) input = { forward: 0, back: 0, left: 0, right: 0 };
    const throttle = st.dead ? -0.2 : input.forward - input.back * 0.4;
    const target = input.forward * spec.speed - input.back * spec.speed * 0.35;
    st.speed += (target - st.speed) * Math.min(1, dt * (input.forward || input.back ? 0.55 * spec.accel : 0.3));
    const turnTarget = (input.left - input.right) * (0.35 + Math.min(Math.abs(st.speed), 6) * 0.09) * spec.handling * Math.sign(st.speed || 1);
    st.turn += (turnTarget - st.turn) * Math.min(1, dt * 3);
    st.heading += (st.turn + st.spin) * dt;
    st.rpm += (0.22 + Math.abs(throttle) * 0.78 - st.rpm) * Math.min(1, dt * 2);

    fwd.set(Math.sin(st.heading), 0, Math.cos(st.heading));
    const dir = riverDir(st.z);
    const current = 0.35 + env.wind * 0.5;
    st.x += (fwd.x * st.speed + dir.x * current + wind.uWindDir.value.x * env.wind * 0.6) * dt;
    st.z += (fwd.z * st.speed + dir.z * current + wind.uWindDir.value.y * env.wind * 0.6) * dt;
    // ---- Wind pressure from gusts and tornadoes ----
    // The wind pushes on the hull and canopy: the boat drifts with it (bigger, heavier boats less),
    // the bow swings off downwind, a headwind slows her and a side wind heels her over.
    const G = env.gust || { x: 0, z: 0, speed: 0 };
    const lk = spec.look || {};
    const windage = (lk.canopy || lk.cabin ? 1.25 : 0.9) / Math.sqrt(len * beam);
    const dk = 0.115 * windage;
    st.drift.x += (G.x * dk - st.drift.x) * Math.min(1, dt * 0.9);
    st.drift.z += (G.z * dk - st.drift.z) * Math.min(1, dt * 0.9);
    st.x += st.drift.x * dt; st.z += st.drift.z * dt;
    const side = G.x * fwd.z - G.z * fwd.x;          // wind across the boat (+ from port)
    const head = -(G.x * fwd.x + G.z * fwd.z);       // wind on the bow
    st.heading += side * 0.0024 * windage * dt * (st.dead ? 0 : 1) * Math.min(1, G.speed / 10);
    if (head > 0) st.speed -= Math.sign(st.speed) * Math.min(Math.abs(st.speed), head * head * 0.0009 * windage * dt * 10);
    st.heel += (Math.max(-0.38, Math.min(0.38, side * 0.0075 * windage)) + Math.sin(t * 6.3) * Math.min(0.06, G.speed * 0.0012) - st.heel) * Math.min(1, dt * 2.5);
    // Shoves from explosions and tornado winds fade away
    st.x += st.ext.x * dt; st.z += st.ext.z * dt;
    const fade = Math.exp(-dt * 1.4);
    st.ext.x *= fade; st.ext.z *= fade; st.spin *= Math.exp(-dt * 2);
    st.hitT = Math.max(0, st.hitT - dt * 2);

    // Stay in water deep enough to float: feel the river bed ahead and around, and slide off banks and sandbars
    const DRAFT = -0.45;
    const probe = (ax, az) => heightAt(st.x + ax, st.z + az);
    const hC0 = probe(0, 0), hBow = probe(fwd.x * 3.6 * len, fwd.z * 3.6 * len), hStern = probe(-fwd.x * 3.4 * len, -fwd.z * 3.4 * len);
    const worst = Math.max(hC0, hBow, hStern);
    st.crashCD = Math.max(0, (st.crashCD || 0) - dt);
    if (worst > DRAFT) {
      // Push down the slope of the bed (toward deeper water)
      const e = 1.5;
      const gx = probe(e, 0) - probe(-e, 0), gz = probe(0, e) - probe(0, -e), gl = Math.hypot(gx, gz) || 1;
      // Ramming the bank or a sandbar: how fast were we going uphill? Hard hits bounce back and hurt.
      const closing = ((fwd.x * st.speed + st.ext.x) * gx + (fwd.z * st.speed + st.ext.z) * gz) / gl;
      if (closing > 1.6 && st.crashCD <= 0 && !st.dead) {
        st.crash = Math.max(st.crash || 0, closing);
        st.crashCD = 0.7;
        st.speed *= -0.3;
        st.ext.x -= (gx / gl) * closing * 0.45; st.ext.z -= (gz / gl) * closing * 0.45;
        st.roll += (Math.random() - 0.5) * 0.25; st.pitch -= 0.08;
      }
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
    st.roll += (roll + st.heel + Math.sin(t * 1.3) * 0.015 * (0.3 + A) - st.roll) * Math.min(1, dt * 3);
    const pitchRate = (st.pitch - st.lastPitch) / Math.max(dt, 1e-4); st.lastPitch = st.pitch;

    // Sinking: the hull fills, the bow rises and she goes down
    let sinkY = 0;
    if (st.dead) {
      st.sink += dt;
      sinkY = -Math.min(3.5, st.sink * st.sink * 0.22);
      st.pitch += (-0.45 - st.pitch) * Math.min(1, dt * 0.6);
      st.bilge = Math.min(0.22, st.bilge + dt * 0.05);
    }
    boat.position.set(st.x, st.y + sinkY, st.z);
    boat.rotation.y = st.heading;
    body.rotation.set(st.pitch, 0, st.roll);

    // Engine: shake, swing the tail to steer, spin the propeller
    engine.position.set(Math.sin(t * 61) * 0.006 * st.rpm, Math.sin(t * 47) * 0.008 * st.rpm, 0);
    pivot.rotation.y = -st.turn * 0.9;
    outboard.rotation.y = -st.turn * 0.6;
    obProp.rotation.z += dt * (10 + st.rpm * 90);
    prop.rotation.z += dt * (8 + st.rpm * 60) * Math.sign(st.speed || 1);
    flywheel.rotation.x += dt * (6 + st.rpm * 40);
    // Boatman: seated, right hand back on the tiller, leaning into turns
    pose(boatman, "sit", t, 0);
    boatman.arms[0].rotation.set(0.25, 0, -0.35 - st.turn * 0.4);
    boatman.spine.rotation.z = -st.roll * 0.6 + st.turn * 0.15;
    if (boatman.skinned) { boatman.elbows[0] = -0.9; applyPose(boatman); }

    lanternMat.emissiveIntensity = env.night * 3;
    light.intensity = env.night * 7;
    body.updateMatrixWorld(true);

    // ---- Exhaust smoke: more and darker puffs with throttle ----
    // A badly damaged boat trails thick black smoke
    const hurt = st.dead ? 1 : Math.max(0, 1 - st.hull / (st.maxHull * 0.4));
    smokeT += dt * (2 + st.rpm * 10 + hurt * 14) * (st.sink > 3 ? 0 : 1);
    (outboard.visible ? obExhaust : exhaustTip).getWorldPosition(tmp);
    if (hurt > 0 && Math.random() < 0.5) tmp.set(st.x + (Math.random() - 0.5), st.y + 0.6, st.z + (Math.random() - 0.5));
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
      smoke.alpha[i] = (1 - k) * (0.25 + st.rpm * 0.3 + hurt * 0.4) * (1 - env.rain * 0.5);
    }
    smoke.commit();
    smoke.mat.uniforms.uLight.value = env.light * (1 - hurt * 0.6);

    // ---- Spray off the bow: from speed into waves, and big bursts when the bow slams down ----
    const rough = A * (0.08 + Math.min(Math.abs(st.speed), 9) / 9);
    const slam = Math.max(0, -pitchRate) * A * 4;
    const gale = Math.max(0, ((env.gust && env.gust.speed) || 0) - 15);
    sprayT += dt * (rough * 40 + slam * 120 + (A > 0.9 ? 3 : 0) + gale * 2.5);
    let intake = 0;
    while (sprayT > 1) {
      sprayT -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      tmp2.set(side * 0.55 * beam, 0.1, (3.0 + Math.random() * 0.6) * len).applyMatrix4(body.matrixWorld);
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
      // Wind tears the spray away downwind
      if (env.gust) { spray.vel[i * 3] += (env.gust.x - spray.vel[i * 3]) * dt * 0.9; spray.vel[i * 3 + 2] += (env.gust.z - spray.vel[i * 3 + 2]) * dt * 0.9; }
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

    // ---- Wake ----
    wake.update(dt, t, { x: st.x, z: st.z, fx: fwd.x, fz: fwd.z, speed: st.sink > 2 ? 0 : st.speed, half: 3.6 * len, beam: 1.1 * beam }, A, env.light);
  }

  setSpec({ ...spec, look: { canopy: "chhoi" } });

  return {
    group: boat, body, eye, state: st, update, forward: fwd, setSpec, setCargo, damage, push, reset,
    get size() { return { half: 3.7 * len, radius: 1.0 * beam }; },
  };
}
