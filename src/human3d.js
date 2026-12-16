// People from the Blender model: a skinned body plus clothing pieces on one skeleton.
// The game's pose code still thinks in simple joints (spine, shoulders, hips, a "drop" for sitting);
// applyPose() turns those into bone rotations: for each bone, local = restParent⁻¹ · E · restBone,
// where E is the joint rotation expressed in the character's own axes.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { A, pbr } from "./assets.js";

const PIECES = ["body", "shirt", "kurta", "uniform", "trousers", "vest", "blouse", "lungi", "saree", "gamchha", "sandals", "hair_short", "hair_long", "cap", "hat", "headband"];
const BONES = ["hips", "spine", "chest", "neck", "head", "upperarm_L", "forearm_L", "hand_L", "thigh_L", "shin_L", "foot_L", "upperarm_R", "forearm_R", "hand_R", "thigh_R", "shin_R", "foot_R"];
const SKIN = [0x8a5a3c, 0x7a4e32, 0x9a6844, 0x6a4228, 0xa47450, 0x5e3a24];
const SHIRT = [0xe8e4d8, 0xd8dce8, 0x3a6a8a, 0xb8442e, 0x4a7a4a, 0xc8a040, 0x8a5a9a, 0xf0f0ea, 0x2a4a6a];
const LUNGI = [0x2a3a6a, 0x4a2a2a, 0x2a5a4a, 0x5a4a2a, 0x3a3a4a, 0x6a2a3a, 0x24485a];
const SAREE = [0xc0283a, 0x2a8a6a, 0xe8a020, 0x7a2a8a, 0x2a5ab0, 0xd85a2a, 0x1a7a8a, 0xb02a6a];

let base = null, rest = null;
function prepare() {
  const g = A.gltf.human;
  base = g.scene;
  base.updateMatrixWorld(true);
  // Every person shares these geometries: never dispose them with a chunk
  base.traverse((o) => { if (o.isMesh) o.geometry.userData.shared = true; });
  A.gltf.props?.scene.traverse((o) => { if (o.isMesh) o.geometry.userData.shared = true; });
  rest = {};
  const inv = new THREE.Quaternion();
  for (const name of BONES) {
    const b = base.getObjectByName(name);
    if (!b) continue;
    const w = new THREE.Quaternion(); b.getWorldQuaternion(w);
    const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw);
    rest[name] = { world: w, parentInv: pw.clone().invert(), pos: b.position.clone() };
  }
  return inv;
}

const matCache = new Map();
function mat(key, make) { if (!matCache.has(key)) matCache.set(key, make()); return matCache.get(key); }
const plain = (c, rough = 0.8, metal = 0) => mat(`p${c}|${rough}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal }));
const clothMat = (c) => mat(`c${c}`, () => { const m = pbr("cloth", { key: String(c) }).clone(); m.color.setHex(c); m.normalScale.set(0.6, 0.6); return m; });
const skinMat = (c) => mat(`s${c}`, () => { const m = pbr("skin", { key: String(c) }).clone(); m.color.setHex(c); m.roughness = 0.75; m.normalScale.set(0.3, 0.3); return m; });

export const hasHumanModel = () => !!A.gltf.human;

export function makeHuman(r, { female = false, kid = false, hat = false, prop = null, hostile = false, police = null } = {}) {
  if (!base) prepare();
  const pick = (a) => a[Math.floor(r() * a.length)];
  const skin = pick(SKIN);
  // Outfit
  const show = new Set(["body"]);
  let top = pick(SHIRT), lower = pick(LUNGI), saree = pick(SAREE);
  if (police) {
    show.add("uniform"); show.add("trousers"); show.add("vest"); show.add("cap"); show.add("hair_short");
    top = police === "coastguard" ? 0xeeeeea : 0x2c4a7e; lower = 0x1c2436;
  } else if (hostile) {
    show.add(r() < 0.5 ? "shirt" : "kurta"); show.add(r() < 0.5 ? "trousers" : "lungi"); show.add("headband"); show.add("hair_short");
    top = pick([0x23272b, 0x2e3328, 0x3a2622, 0x1e2a22]); lower = pick([0x1e1e22, 0x2a2420]);
  } else if (female) {
    show.add("blouse"); show.add("saree"); show.add("hair_long");
    top = saree;
  } else if (kid) {
    show.add("shirt"); show.add("trousers"); show.add("hair_short"); lower = pick([0x3a3a48, 0x2a3a6a, 0x5a4a2a]);
  } else {
    show.add(r() < 0.6 ? "shirt" : "kurta"); show.add("lungi"); show.add("hair_short");
    if (r() < 0.35) show.add("gamchha");
    if (r() < 0.5) show.add("sandals");
  }
  if (hat && !police) { show.add("hat"); }
  const root = new THREE.Group();
  const model = cloneSkinned(base);
  root.add(model);
  const scale = (kid ? 0.62 : 0.97) * (0.95 + r() * 0.1) * (female ? 0.95 : 1);
  model.scale.setScalar(scale);
  const pieceOf = (o) => { for (let n = o; n; n = n.parent) if (PIECES.includes(n.name)) return n.name; return null; };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const piece = pieceOf(o);
    o.visible = show.has(piece);
    o.castShadow = true; o.receiveShadow = true;
    const mn = o.material.name;
    let m;
    if (mn === "skin") m = skinMat(skin);
    else if (mn === "cloth_top") m = clothMat(top);
    else if (mn === "cloth_bottom") m = clothMat(lower);
    else if (mn === "cloth_saree") m = clothMat(saree);
    else if (mn === "hair") m = plain(0x0d0b0a, 0.45);
    else if (mn === "eye") m = plain(0xd8d4cc, 0.25);
    else if (mn === "iris") m = plain(0x0c0806, 0.15);
    else if (mn === "lips") m = plain(0x5a2a22, 0.55);
    else if (mn === "vest") m = plain(police === "coastguard" ? 0xe0541e : 0x15181c, 0.7);
    else if (mn === "cap") m = plain(police === "coastguard" ? 0x1c2436 : 0x1a2a4a, 0.6);
    else if (mn === "visor") m = plain(0x050505, 0.25);
    else if (mn === "straw_hat") m = mat("hat", () => { const x = pbr("weave", { key: "hat" }).clone(); x.side = THREE.DoubleSide; return x; });
    else if (mn === "headband") m = plain(0xb81e16, 0.8);
    else if (mn === "gamchha") m = clothMat(pick([0xb02a2a, 0x2a6a3a, 0xc85a1a]));
    else if (mn === "belt" || mn === "sandal") m = plain(0x1a120c, 0.6);
    else m = o.material;
    o.material = m;
  });
  const bones = {};
  for (const n of BONES) bones[n] = model.getObjectByName(n);
  // Proxy joints: the pose code sets these, applyPose() writes them to the bones
  const p = {
    root, model, bones, kid, skinned: true, scale,
    body: new THREE.Object3D(), spine: new THREE.Object3D(),
    arms: [new THREE.Object3D(), new THREE.Object3D()], legs: [new THREE.Object3D(), new THREE.Object3D()],
    elbows: [0, 0], knees: [0, 0], head: new THREE.Object3D(),
  };
  p.body.scale.setScalar(scale);
  // Things held in the right hand: a holder that sits level with the character at rest
  const hand = new THREE.Object3D();
  if (bones.hand_R) { bones.hand_R.add(hand); hand.quaternion.copy(rest.hand_R.world).invert(); hand.scale.setScalar(1); }
  p.hand = hand;
  const propsScene = A.gltf.props?.scene;
  const addProp = (name, rot) => { const src = propsScene?.getObjectByName(name); if (!src) return null; const c = src.clone(); c.position.set(0, 0, 0); c.rotation.set(...rot); c.traverse((o) => { if (o.isMesh) o.castShadow = true; }); hand.add(c); return c; };
  if (prop === "rifle") {
    addProp("prop_rifle", [Math.PI / 2, 0, 0]);
    p.muzzle = new THREE.Object3D(); p.muzzle.position.set(0, -0.82, 0.03); hand.add(p.muzzle);
  }
  if (prop === "rod") { const rod = addProp("prop_rod", [Math.PI / 2, 0, 0]); if (rod) rod.rotation.x = Math.PI / 2 - 1.2; }
  if (prop === "broom") addProp("prop_broom", [Math.PI / 2 + 0.35, 0, 0]);
  if (prop === "grenade") { p.held = addProp("prop_grenade", [0, 0, 0]); if (p.held) p.held.position.y = -0.06; }
  if (prop === "stick") addProp("prop_broom", [Math.PI / 2, 0, 0]);
  return p;
}

const e = new THREE.Euler(), q = new THREE.Quaternion();
function setBone(b, name, euler) {
  if (!b) return;
  const R = rest[name];
  if (euler) q.setFromEuler(euler); else q.identity();
  b.quaternion.copy(R.parentInv).multiply(q).multiply(R.world);
}
export function applyPose(p) {
  const B = p.bones;
  setBone(B.spine, "spine", p.spine.rotation);
  setBone(B.chest, "chest", null);
  setBone(B.neck, "neck", null);
  setBone(B.head, "head", p.head.rotation);
  // arms[0] is the character's right arm (on -x)
  setBone(B.upperarm_R, "upperarm_R", p.arms[0].rotation);
  setBone(B.upperarm_L, "upperarm_L", p.arms[1].rotation);
  setBone(B.forearm_R, "forearm_R", e.set(p.elbows[0], 0, 0));
  setBone(B.forearm_L, "forearm_L", e.set(p.elbows[1], 0, 0));
  setBone(B.hand_R, "hand_R", null); setBone(B.hand_L, "hand_L", null);
  setBone(B.thigh_R, "thigh_R", e.set(p.legs[0].rotation.x, 0, p.legs[0].rotation.z));
  setBone(B.thigh_L, "thigh_L", e.set(p.legs[1].rotation.x, 0, p.legs[1].rotation.z));
  setBone(B.shin_R, "shin_R", e.set(p.knees[0], 0, 0));
  setBone(B.shin_L, "shin_L", e.set(p.knees[1], 0, 0));
  setBone(B.foot_R, "foot_R", e.set(-Math.min(p.knees[0], 0.6) * 0.3 - p.legs[0].rotation.x * 0.15, 0, 0));
  setBone(B.foot_L, "foot_L", e.set(-Math.min(p.knees[1], 0.6) * 0.3 - p.legs[1].rotation.x * 0.15, 0, 0));
  // Sitting: lower the hips
  if (B.hips) B.hips.position.y = rest.hips.pos.y + p.body.position.y / p.scale;
}
