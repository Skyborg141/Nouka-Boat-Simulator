// Everything that's out to get you on a delivery run:
// - crocodiles lurking in the river that charge when you come close,
// - police and coast guard patrol boats that chase you with sirens on, their marksmen firing,
// - rival gang grenadiers on the banks (or on boats in open water),
// - tornadoes that touch down during storms,
// plus the coins floating on the river and the ghat you deliver to.
// Every threat is telegraphed (a red aiming line, a red ring where a grenade will land,
// a crocodile lifting its head before it charges), so a careful skipper can always dodge.
import * as THREE from "three";
import { gust, tornadoWind } from "../windfield.js";
import { A, pbr, geometryByMaterial } from "../assets.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng, clamp, lerp } from "../noise.js";
import { heightAt, riverX, riverHalfWidth } from "../world.js";
import { waveHeight } from "../water.js";
import { human, pose } from "../people.js";
import { mooredBoat, sharedHull } from "../boat.js";
import { makeWake } from "../wake.js";

const G = 9.8, BULLET = 85, CULL = 430;

// ---------------------------------------------------------------- Particle effects
function fxPool(scene, T, max, additive) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), size = new Float32Array(max), alpha = new Float32Array(max);
  const vel = new Float32Array(max * 3), life = new Float32Array(max).fill(-1), age = new Float32Array(max), grow = new Float32Array(max), grav = new Float32Array(max), a0 = new Float32Array(max);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: T.dot }, uLight: { value: 1 } },
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA;
      void main() { vC = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = aAlpha * smoothstep(0.6, 2.5, -mv.z);
        gl_PointSize = aSize * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uLight; varying vec3 vC; varying float vA;
      void main() { float a = texture2D(uMap, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC * ${additive ? "1.0" : "uLight"}, a); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  let next = 0;
  const c = new THREE.Color();
  return {
    mat,
    spawn(x, y, z, vx, vy, vz, lifeS, s0, color, { growth = 0, gravity = G, opacity = 1 } = {}) {
      const i = next; next = (next + 1) % max;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      c.set(color); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      life[i] = lifeS; age[i] = 0; size[i] = s0; grow[i] = growth; grav[i] = gravity; a0[i] = opacity; alpha[i] = opacity;
    },
    update(dt, light) {
      for (let i = 0; i < max; i++) {
        if (life[i] < 0) continue;
        age[i] += dt;
        const k = age[i] / life[i];
        if (k >= 1) { life[i] = -1; alpha[i] = 0; continue; }
        vel[i * 3 + 1] -= grav[i] * dt;
        const drag = grav[i] < 1 ? Math.exp(-dt * 1.2) : 1;
        for (let a = 0; a < 3; a++) { if (a !== 1) vel[i * 3 + a] *= drag; pos[i * 3 + a] += vel[i * 3 + a] * dt; }
        size[i] += grow[i] * dt;
        alpha[i] = a0[i] * (1 - k) * (k < 0.08 ? k / 0.08 : 1);
      }
      for (const n of ["position", "aColor", "aSize", "aAlpha"]) g.attributes[n].needsUpdate = true;
      mat.uniforms.uLight.value = light;
    },
    clear() { life.fill(-1); alpha.fill(0); g.attributes.aAlpha.needsUpdate = true; },
  };
}

// ---------------------------------------------------------------- Crocodile model
const CMAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
function part(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.scale(sx, sy, sz); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z);
  const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
  return g;
}
const cmesh = (parts) => { const m = new THREE.Mesh(mergeGeometries(parts), CMAT); m.castShadow = true; return m; };
const BACK = 0x34401f, SIDE = 0x4a5530, BELLY = 0x9c9a68;
// Baked crocodile hide: dark olive on the back, pale yellow under the belly (from the model's belly mask)
let hideMat = null;
function crocHide() {
  if (hideMat) return hideMat;
  hideMat = pbr("croc", { key: "hide" }).clone();
  hideMat.normalScale.set(1.4, 1.4);
  hideMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aBelly;\nvarying float vBelly;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBelly = aBelly.r;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vBelly;")
      .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= mix(vec3(0.27, 0.29, 0.19), vec3(1.55, 1.42, 1.05), smoothstep(0.1, 0.8, vBelly));");
  };
  hideMat.customProgramCacheKey = () => "crochide";
  return hideMat;
}
function crocodileModel(r) {
  const root = new THREE.Group();
  const s = 1.15 + r() * 0.35;
  root.scale.setScalar(s);
  const piece = (name) => {
    const g = new THREE.Group();
    for (const { geo, mat, src } of geometryByMaterial(name, "croc")) {
      if (geo.attributes.color_1) { geo.setAttribute("aBelly", geo.attributes.color_1); geo.deleteAttribute("color_1"); geo.deleteAttribute("color"); }
      const m = new THREE.Mesh(geo, mat === "croc" || mat === "croc_belly" ? crocHide() : src);
      m.castShadow = true; m.receiveShadow = true; g.add(m);
    }
    return g;
  };
  root.add(piece("croc_body"));
  const head = piece("croc_head"); head.position.set(0, 0, 0.92); root.add(head);
  const jaw = piece("croc_jaw"); head.add(jaw);
  const tail1 = piece("croc_tail1"); tail1.position.set(0, 0, -0.88); root.add(tail1);
  const tail2 = piece("croc_tail2"); tail2.position.set(0, 0, -1.22); tail1.add(tail2);
  return { root, head, jaw, tail1, tail2, scale: s };
}
function crocodile(r) {
  if (A.gltf.croc) return crocodileModel(r);
  const root = new THREE.Group();
  const s = 1.15 + r() * 0.35;
  root.scale.setScalar(s);
  const scutes = [];
  for (let i = 0; i < 9; i++) for (const x of [-0.12, 0.12]) scutes.push(part(new THREE.BoxGeometry(0.09, 0.08, 0.16), BACK, { x, y: 0.3, z: -0.8 + i * 0.2 }));
  root.add(cmesh([
    part(new THREE.SphereGeometry(1, 16, 10), SIDE, { sx: 0.55, sy: 0.3, sz: 1.05 }),
    part(new THREE.SphereGeometry(1, 14, 8), BELLY, { y: -0.08, sx: 0.5, sy: 0.24, sz: 0.95 }),
    ...scutes,
    ...[[-1, 0.55], [1, 0.55], [-1, -0.55], [1, -0.55]].map(([sx, z]) => part(new THREE.BoxGeometry(0.42, 0.1, 0.14), SIDE, { x: sx * 0.6, y: -0.12, z, ry: sx * 0.4 })),
  ]));
  // Head: upper jaw with eyes and nostrils; the lower jaw hinges open
  const head = new THREE.Group(); head.position.set(0, 0.05, 0.95); root.add(head);
  head.add(cmesh([
    part(new THREE.BoxGeometry(0.46, 0.24, 0.5), SIDE, { y: 0.04, z: 0.15 }),
    part(new THREE.BoxGeometry(0.3, 0.13, 0.95), SIDE, { y: 0.02, z: 0.82 }),
    part(new THREE.SphereGeometry(0.075, 8, 6), 0xe0c020, { x: 0.13, y: 0.2, z: 0.28 }), part(new THREE.SphereGeometry(0.075, 8, 6), 0xe0c020, { x: -0.13, y: 0.2, z: 0.28 }),
    part(new THREE.BoxGeometry(0.03, 0.1, 0.04), 0x111111, { x: 0.13, y: 0.22, z: 0.35 }), part(new THREE.BoxGeometry(0.03, 0.1, 0.04), 0x111111, { x: -0.13, y: 0.22, z: 0.35 }),
    part(new THREE.SphereGeometry(0.06, 6, 4), BACK, { x: 0.06, y: 0.09, z: 1.22 }), part(new THREE.SphereGeometry(0.06, 6, 4), BACK, { x: -0.06, y: 0.09, z: 1.22 }),
    ...[0.5, 0.75, 1.0].flatMap((z) => [-1, 1].map((x) => part(new THREE.ConeGeometry(0.025, 0.08, 4), 0xf0eee0, { x: x * 0.14, y: -0.07, z, rx: Math.PI }))),
  ]));
  const jaw = new THREE.Group(); jaw.position.set(0, -0.06, 0.2); head.add(jaw);
  jaw.add(cmesh([part(new THREE.BoxGeometry(0.28, 0.07, 1.05), BELLY, { y: -0.03, z: 0.55 })]));
  // Tail in two swinging parts
  const tail1 = new THREE.Group(); tail1.position.set(0, 0, -0.95); root.add(tail1);
  tail1.add(cmesh([part(new THREE.ConeGeometry(0.3, 1.3, 10), SIDE, { z: -0.6, rx: -Math.PI / 2, sx: 1, sz: 0.65 }), ...[0, 1, 2, 3].map((i) => part(new THREE.BoxGeometry(0.06, 0.1, 0.18), BACK, { y: 0.17 - i * 0.03, z: -0.15 - i * 0.28 }))]));
  const tail2 = new THREE.Group(); tail2.position.set(0, 0, -1.2); tail1.add(tail2);
  tail2.add(cmesh([part(new THREE.ConeGeometry(0.16, 1.1, 8), SIDE, { z: -0.5, rx: -Math.PI / 2, sz: 0.5 })]));
  return { root, head, jaw, tail1, tail2, scale: s };
}

// ---------------------------------------------------------------- Police and coast guard patrol boats
const plateTex = {};
function plate(text, bg, fg) {
  if (plateTex[text]) return plateTex[text];
  const c = document.createElement("canvas"); c.width = 512; c.height = 96;
  const x = c.getContext("2d");
  x.fillStyle = bg; x.fillRect(0, 0, 512, 96);
  x.fillStyle = fg; x.font = "bold 62px system-ui, Arial, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(text, 256, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (plateTex[text] = t);
}
const pbMats = {};
function policeBoat(T, r, kind) {
  const K = sharedHull(T);
  const cg = kind === "coastguard";
  if (!pbMats[kind]) pbMats[kind] = {
    // Painted planks: the plank seams and wear show through the paint
    hull: A.tex.planks_light ? (() => { const m = pbr("planks_light", { side: THREE.DoubleSide, key: kind }).clone(); if (cg) m.color.setRGB(1.6, 1.6, 1.55); else m.color.setRGB(0.32, 0.5, 1.05); m.roughness = 0.75; return m; })()
      : new THREE.MeshStandardMaterial({ color: cg ? 0xf0f0ec : 0x2a4c86, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide }),
    stripe: new THREE.MeshStandardMaterial({ color: cg ? 0xe0541e : 0xf2f2ee, roughness: 0.4 }),
    cabin: new THREE.MeshStandardMaterial({ color: cg ? 0xf4f4f0 : 0xe8ecf2, roughness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x18242c, roughness: 0.1, metalness: 0.5 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x5a5e62, roughness: 0.8 }),
    plate: new THREE.MeshBasicMaterial({ map: plate(cg ? "COAST GUARD" : "POLICE", cg ? "#e0541e" : "#f2f2ee", cg ? "#ffffff" : "#1d3a70"), side: THREE.DoubleSide }),
  };
  const M = pbMats[kind];
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  const add = (geo, mat, x, y, z, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; body.add(m); return m; };
  if (K.hullParts) for (const part of K.hullParts) add(part.geo, part.mat === "planks" ? M.hull : M.deck, 0, 0, 0);
  else { add(K.hullGeo, M.hull, 0, 0, 0); add(K.floorGeo, M.deck, 0, 0, 0, false); }
  const lid = add(K.lid, K.lidMat, 0, 0, 0, false); lid.renderOrder = 1;
  for (const x of [-1, 1]) {
    add(new THREE.BoxGeometry(0.04, 0.1, 3.6), M.stripe, x * 1.16, 0.32, -0.2, false);
    const pl = add(new THREE.PlaneGeometry(1.7, 0.32), M.plate, x * 1.18, 0.47, -0.3, false);
    pl.rotation.y = x * Math.PI / 2;
  }
  add(new THREE.BoxGeometry(1.4, 1.0, 1.7), M.cabin, 0, 0.9, -0.8);
  add(new THREE.BoxGeometry(1.2, 0.42, 0.05), M.glass, 0, 1.15, 0.07, false);
  for (const x of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.36, 1.2), M.glass, x * 0.71, 1.15, -0.8, false);
  add(new THREE.BoxGeometry(1.5, 0.08, 1.9), M.stripe, 0, 1.44, -0.8);
  // Light bar: red on the left, blue on the right
  add(new THREE.BoxGeometry(1.0, 0.1, 0.28), M.glass, 0, 1.53, -0.6, false);
  const red = new THREE.MeshStandardMaterial({ color: 0x400808, emissive: 0xff1a1a, emissiveIntensity: 0 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x081040, emissive: 0x2050ff, emissiveIntensity: 0 });
  add(new THREE.BoxGeometry(0.42, 0.16, 0.26), red, -0.26, 1.64, -0.6, false);
  add(new THREE.BoxGeometry(0.42, 0.16, 0.26), blue, 0.26, 1.64, -0.6, false);
  // Officer with a rifle on the fore deck
  const officer = human(r, { police: kind, prop: "rifle" });
  officer.root.position.set(0, -0.08, 1.3);
  officer.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  body.add(officer.root);
  group.scale.setScalar(1.05);
  return { group, body, red, blue, officer };
}

// ---------------------------------------------------------------- Tornado
function tornadoMesh(T) {
  const group = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 28; i++) { const y = (i / 28) * 140; prof.push(new THREE.Vector2(2.2 + 0.0021 * y * y + Math.sin(i * 1.7) * 0.4, y)); }
  const geo = new THREE.LatheGeometry(prof, 40);
  const uniforms = { uTime: { value: 0 }, uAlpha: { value: 0 }, uLight: { value: 1 } };
  const make = (scale, bright, alphaK) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uK: { value: alphaK }, uB: { value: bright } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `uniform float uTime; varying vec2 vUv; varying float vH;
        void main() { vUv = uv; vH = position.y / 140.0; vec3 p = position;
          p.xz += vec2(sin(p.y * 0.035 + uTime * 0.7), cos(p.y * 0.03 + uTime * 0.6)) * p.y * 0.07;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform float uAlpha; uniform float uLight; uniform float uK; uniform float uB; varying vec2 vUv; varying float vH;
        void main() {
          float n = 0.5 + 0.5 * sin(vUv.x * 62.8 + vH * 22.0 - uTime * 9.0);
          float n2 = 0.5 + 0.5 * sin(vUv.x * 25.1 - vH * 9.0 - uTime * 5.5 + sin(vH * 30.0));
          float a = (0.38 + 0.5 * n * n2) * smoothstep(0.0, 0.05, vH) * (1.0 - smoothstep(0.7, 1.0, vH)) * uAlpha * uK;
          vec3 c = vec3(0.3, 0.31, 0.32) * uB * (0.7 + 0.4 * n) * uLight;
          gl_FragColor = vec4(c, a);
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(scale, 1, scale);
    m.userData.mat = mat;
    group.add(m);
    return mat;
  };
  const mats = [make(1, 0.75, 1), make(1.3, 1.1, 0.55)];
  // Debris and spray whirling around the base
  const N = 420;
  const p = new Float32Array(N * 3), col = new Float32Array(N * 3), sz = new Float32Array(N), al = new Float32Array(N);
  const prm = [];
  const r = rng(55);
  for (let i = 0; i < N; i++) {
    const mist = i < 180;
    prm.push({ r: mist ? 3 + r() * 14 : 2 + r() * 10, a: r() * 6.28, y: r() * (mist ? 5 : 45), v: 0.6 + r(), mist });
    const c = mist ? [0.85, 0.88, 0.88] : r() < 0.5 ? [0.32, 0.26, 0.2] : [0.25, 0.28, 0.2];
    col.set(c, i * 3); sz[i] = mist ? 1.2 + r() * 2.2 : 0.15 + r() * 0.35; al[i] = mist ? 0.25 : 0.9;
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute("position", new THREE.BufferAttribute(p, 3));
  dg.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  dg.setAttribute("aSize", new THREE.BufferAttribute(sz, 1));
  dg.setAttribute("aAlpha", new THREE.BufferAttribute(al, 1));
  const dmat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: T.dot }, uLight: uniforms.uLight, uAlpha: uniforms.uAlpha },
    transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA;
      void main() { vC = aColor; vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * 300.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uLight; uniform float uAlpha; varying vec3 vC; varying float vA;
      void main() { float a = texture2D(uMap, gl_PointCoord).a * vA * uAlpha; if (a < 0.01) discard; gl_FragColor = vec4(vC * uLight, a); }`,
  });
  const debris = new THREE.Points(dg, dmat);
  debris.frustumCulled = false;
  group.add(debris);
  return {
    group, uniforms,
    animate(dt, t) {
      uniforms.uTime.value = t;
      for (let i = 0; i < N; i++) {
        const q = prm[i];
        q.a += ((q.mist ? 9 : 12) / q.r) * q.v * dt;
        q.y += (q.mist ? 0.6 : 5) * q.v * dt;
        if (q.y > (q.mist ? 6 : 45)) q.y = 0;
        const rr = q.r * (1 + q.y * 0.03);
        p[i * 3] = Math.cos(q.a) * rr; p[i * 3 + 1] = q.y; p[i * 3 + 2] = Math.sin(q.a) * rr;
      }
      dg.attributes.position.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- The hazard manager
export function createHazards(scene, { T, audio }) {
  const root = new THREE.Group();
  scene.add(root);
  const splash = fxPool(scene, T, 900, false), fire = fxPool(scene, T, 400, true);
  const flash = new THREE.PointLight(0xffa040, 0, 45, 2);
  scene.add(flash);
  // Shared looks
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const laserGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 5, 1, true); laserGeo.translate(0, 0.5, 0); laserGeo.rotateX(Math.PI / 2);
  const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
  const tracerGeo = new THREE.BoxGeometry(0.06, 0.06, 1.6);
  const grenadeGeo = new THREE.SphereGeometry(0.12, 8, 6), grenadeMat = new THREE.MeshStandardMaterial({ color: 0x3a4a2a, roughness: 0.6 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ringGeo = new THREE.RingGeometry(0.9, 1.25, 36).rotateX(-Math.PI / 2);
  const blastGeo = new THREE.RingGeometry(6.1, 6.5, 48).rotateX(-Math.PI / 2);
  const coinGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 22).rotateX(Math.PI / 2);
  const coinMat = new THREE.MeshStandardMaterial({ color: 0xffc533, metalness: 1, roughness: 0.22, emissive: 0x6a4200, emissiveIntensity: 0.6 });
  const MAXC = 400;
  const coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, MAXC);
  coinMesh.frustumCulled = false; coinMesh.count = 0; coinMesh.castShadow = true;
  scene.add(coinMesh);

  let L = null; // the level being played
  let crocs = [], shooters = [], police = [], coins = [], bullets = [], grenades = [], pirateBoats = [], tornado = null, dock = null;
  const beacon = new THREE.PointLight(0xff2020, 0, 40, 2); // flashing light from the nearest chasing patrol
  scene.add(beacon);
  let tornadoCD = 15;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const tw = tornadoMesh(T);
  tw.group.visible = false;
  scene.add(tw.group);

  function disposeTree(o) { o.traverse((c) => { if (c.isMesh && c.geometry && !c.geometry.userData.shared && c.geometry !== laserGeo && c.geometry !== tracerGeo && c.geometry !== grenadeGeo && c.geometry !== ringGeo && c.geometry !== blastGeo) c.geometry.dispose(); }); }
  function clear() {
    for (const c of root.children.slice()) { root.remove(c); disposeTree(c); }
    for (const u of police) { scene.remove(u.wake.mesh); u.wake.mesh.geometry.dispose(); }
    crocs = []; shooters = []; police = []; coins = []; bullets = []; grenades = []; pirateBoats = []; dock = null; tornado = null; L = null;
    coinMesh.count = 0; tw.group.visible = false; tornadoCD = 15;
    splash.clear(); fire.clear(); flash.intensity = 0; audio.tornado = 0; audio.siren = 0; beacon.intensity = 0;
  }

  // Water point near the river at z, `lat` metres from the centre line, deep enough to float in
  function waterSpot(z, lat) {
    for (let i = 0; i < 12; i++) { const x = riverX(z) + lat * (1 - i * 0.08); if (heightAt(x, z) < -1.0) return x; }
    return riverX(z);
  }
  function bankSpot(r, z, side, off0) {
    const hw = riverHalfWidth(z);
    for (let i = 0; i < 10; i++) {
      const x = riverX(z) + side * (hw + off0 + i * 1.5), y = heightAt(x, z);
      if (y > 0.35) return { x, y, z };
    }
    return null;
  }

  function addShooter(r, z, kind) {
    const hw = riverHalfWidth(z);
    const p = human(r, { hostile: true, prop: kind === "rifle" ? "rifle" : "grenade" });
    p.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const s = { p, kind, state: "idle", t: 0, cd: 1 + r() * 2, aim: new THREE.Vector3(), r, boat: null };
    let spot = null;
    if (hw < (kind === "rifle" ? 110 : 60)) {
      let side = r() < 0.5 ? -1 : 1;
      spot = bankSpot(r, z, side, kind === "rifle" ? 2 + r() * 5 : 0.8 + r() * 1.5) || bankSpot(r, z, -side, 2);
    }
    if (spot) {
      p.root.position.set(spot.x, spot.y, spot.z);
      root.add(p.root);
      Object.assign(s, { x: spot.x, z: spot.z });
    } else {
      // Dacoits out on the open water, standing in a boat
      const lat = (r() - 0.5) * 2 * Math.min(hw * 0.5, kind === "rifle" ? 70 : 32);
      const x = waterSpot(z, lat);
      const b = mooredBoat(T, r);
      b.group.position.set(x, 0, z);
      b.heading = r() * 6.28;
      p.root.position.set(0, -0.05, 0.6);
      b.body.add(p.root);
      root.add(b.group);
      pirateBoats.push({ ...b, x, z, ph: r() * 6 });
      Object.assign(s, { x, z, boat: b });
    }
    s.laser = new THREE.Mesh(laserGeo, laserMat.clone());
    s.laser.visible = false;
    root.add(s.laser);
    shooters.push(s);
  }

  // A police or coast guard patrol boat: patrols its stretch, chases you with the siren on, and its
  // officer fires when in range. Coast guard work the wide water, police the narrower river.
  function addPolice(r, z) {
    const hw = riverHalfWidth(z);
    const kind = hw > 110 ? "coastguard" : "police";
    const x = waterSpot(z, (r() - 0.5) * 2 * Math.min(hw - 10, 60));
    const pb = policeBoat(T, r, kind);
    pb.group.position.set(x, 0, z);
    root.add(pb.group);
    const s = {
      kind: "rifle", police: kind, pb, p: pb.officer, x, z, heading: r() < 0.5 ? 0 : Math.PI, speed: 0, home: { x, z }, chase: false,
      state: "idle", t: 0, cd: 1.5 + r() * 2, aim: new THREE.Vector3(), r, boat: pb, ph: r() * 6, side: r() < 0.5 ? -1 : 1, vx: 0, vz: 0, bump: { x: 0, z: 0 },
    };
    s.laser = new THREE.Mesh(laserGeo, laserMat.clone());
    s.laser.visible = false;
    root.add(s.laser);
    s.wake = makeWake(scene, T, { samples: 90, maxAge: 7 });
    shooters.push(s);
    police.push(s);
  }

  // Lay out a level: everything is placed from the level's seed, so a retry plays the same river
  function setup(def) {
    clear();
    L = def;
    const r = rng(def.seed);
    const z0 = def.start + 150, z1 = def.dest - 90, span = Math.max(50, z1 - z0);
    for (let i = 0; i < def.hazards.crocs; i++) {
      const z = z0 + r() * span, hw = riverHalfWidth(z);
      const x = waterSpot(z, (r() - 0.5) * 2 * Math.min(hw - 8, 90));
      const c = crocodile(r);
      c.root.position.set(x, -0.2, z);
      root.add(c.root);
      crocs.push({ ...c, x, z, home: { x, z }, heading: r() * 6.28, state: "lurk", t: r() * 10, cd: 0, wob: r() * 6 });
    }
    for (let i = 0; i < def.hazards.police; i++) addPolice(r, z0 + ((i + 0.2 + r() * 0.6) / def.hazards.police) * span);
    for (let i = 0; i < def.hazards.grenades; i++) addShooter(r, z0 + ((i + 0.2 + r() * 0.6) / def.hazards.grenades) * span, "grenade");
    // Coins in short lines across the route
    for (let i = 0; i < Math.ceil(def.hazards.coins / 4); i++) {
      const z = def.start + 60 + r() * (def.dist - 120), hw = riverHalfWidth(z), lat = (r() - 0.5) * 2 * Math.min(hw - 10, 35);
      for (let k = 0; k < 4 && coins.length < MAXC; k++) {
        const zz = z + k * 6, x = riverX(zz) + lat;
        // Not on top of a boat that's sitting in the water
        if (heightAt(x, zz) < -0.9 && !pirateBoats.concat(police.map((u) => u.home)).some((b) => Math.hypot(b.x - x, b.z - zz) < 9)) coins.push({ x, z: zz, ph: r() * 6, taken: false });
      }
    }
    // The ghat at the end of the run
    const hwD = riverHalfWidth(def.dest);
    const lat = hwD < 160 ? def.side * (hwD - 10) : 25;
    const dx = waterSpot(def.dest, lat);
    dock = buildDock(dx, def.dest, r);
    root.add(dock.group);
  }

  function buildDock(x, z, r) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const wood = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.8 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5, 0.35, 7), wood); deck.position.y = 0.45; deck.castShadow = deck.receiveShadow = true; group.add(deck);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 12), new THREE.MeshStandardMaterial({ color: 0x2a5a8a, roughness: 0.5, metalness: 0.4 })); d.rotation.x = Math.PI / 2; d.position.set(sx * 1.7, 0.05, sz * 2.3); group.add(d); }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 7), new THREE.MeshStandardMaterial({ color: 0xd8d0c0 })); pole.position.set(1.8, 4.1, 2.8); group.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.3, 8, 1), new THREE.MeshStandardMaterial({ color: 0xffb020, side: THREE.DoubleSide, emissive: 0x804000, emissiveIntensity: 0.4 }));
    flag.position.set(2.95, 6.8, 2.8); group.add(flag);
    // A tall glowing beacon you can see from far away, and the unloading ring on the water
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 90, 20, 1, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying float vY; void main() { gl_FragColor = vec4(1.0, 0.78, 0.3, 0.55 * (1.0 - vY) * (1.0 - vY)); }`,
    }));
    beam.position.y = 45; group.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.6, 7.4, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd040, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.y = 0.15; group.add(ring);
    const man = human(r, { hat: true });
    man.root.position.set(-1, 0.62, 0); man.root.rotation.y = x > riverX(z) ? -Math.PI / 2 : Math.PI / 2; group.add(man.root);
    return { group, x, z, flag, ring, man, beam };
  }

  // ---- helpers about the player's boat ----
  // Distance from a point to the boat's keel line (stern to bow)
  function boatDist(px, pz, B) {
    const st = B.state, f = B.forward, half = B.size.half;
    const dx = px - st.x, dz = pz - st.z;
    const t = clamp(dx * f.x + dz * f.z, -half, half);
    return Math.hypot(dx - f.x * t, dz - f.z * t);
  }
  const boatVel = (B) => ({ x: B.forward.x * B.state.speed + B.state.ext.x, z: B.forward.z * B.state.speed + B.state.ext.z });

  function explode(x, z, t, ctx) {
    const y = waveHeight(x, z, t, ctx.amp);
    for (let i = 0; i < 55; i++) { const a = Math.random() * 6.28, s = Math.random() * 3; splash.spawn(x, y, z, Math.cos(a) * s, 6 + Math.random() * 10, Math.sin(a) * s, 1.4 + Math.random() * 0.6, 0.25 + Math.random() * 0.35, 0xe8eef0, { growth: 0.6 }); }
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 5; fire.spawn(x, y + 0.6, z, Math.cos(a) * s, 2 + Math.random() * 5, Math.sin(a) * s, 0.35 + Math.random() * 0.3, 0.6 + Math.random() * 0.8, 0xff9a30, { gravity: 0, growth: 2 }); }
    for (let i = 0; i < 16; i++) splash.spawn(x + (Math.random() - 0.5) * 2, y + 1, z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.5, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 2.5, 0.8, 0x3a3a38, { gravity: 0, growth: 1.6, opacity: 0.55 });
    flash.position.set(x, y + 2, z); flash.intensity = 90;
    const B = ctx.boat, d = boatDist(x, z, B) - B.size.radius;
    const near = Math.hypot(x - ctx.camera.position.x, z - ctx.camera.position.z);
    audio.sfx("boom", 1.3 / (1 + near / 60));
    ctx.shake(Math.max(0, 1 - near / 70) * 0.9);
    const R = 6.5;
    if (d < R && !B.state.dead) {
      const k = Math.pow(1 - Math.max(0, d) / R, 0.7);
      ctx.hit(L.dmg.grenade * k, "grenade");
      const dx = B.state.x - x, dz = B.state.z - z, l = Math.hypot(dx, dz) || 1;
      B.push((dx / l) * 7 * k, (dz / l) * 7 * k, (Math.random() - 0.5) * 1.5 * k);
    }
  }

  let lastBoat = null;
  function update(dt, t, ctx) {
    const B = ctx.boat, st = B.state, light = ctx.env.light;
    lastBoat = B;
    gust.tx = gust.tz = gust.tornado = 0; // only a live tornado (below) adds its wind
    splash.update(dt, light); fire.update(dt, light);
    flash.intensity *= Math.exp(-dt * 9);
    if (!L) return { warn: null };
    const alive = !st.dead && ctx.active;
    let warn = null, urgency = 0;
    const say = (u, text) => { if (u > urgency) { urgency = u; warn = text; } };

    // ---- Crocodiles ----
    for (const c of crocs) {
      const far = Math.abs(c.z - st.z) > CULL;
      c.root.visible = !far;
      if (far) continue;
      const d = boatDist(c.x, c.z, B) - B.size.radius;
      c.t += dt; c.cd -= dt;
      let speed = 0.6, target = null;
      if (c.state === "lurk") {
        // Drift around home, turning slowly
        c.heading += Math.sin(c.t * 0.3 + c.wob) * 0.4 * dt;
        if (Math.hypot(c.x - c.home.x, c.z - c.home.z) > 30) target = c.home;
        if (alive && d < 36 && c.cd <= 0) { c.state = "stalk"; c.t = 0; }
      } else if (c.state === "stalk") {
        // Head comes up, it turns to face you… then charges
        speed = 2.2; target = st;
        say(2, "🐊 Crocodile! It's about to charge — get moving");
        if (c.t > 1.1) { c.state = "charge"; c.t = 0; audio.sfx("splash", 0.6); }
      } else if (c.state === "charge") {
        const v = boatVel(B), lead = Math.min(1.2, d / L.crocSpeed);
        target = { x: st.x + v.x * lead, z: st.z + v.z * lead };
        speed = L.crocSpeed * Math.min(1, 0.4 + c.t * 0.9);
        say(3, "🐊 Crocodile charging — outrun it or turn away!");
        if (d < 0.5 && alive) {
          ctx.hit(L.dmg.bite, "bite");
          audio.sfx("bite", 1);
          for (let i = 0; i < 25; i++) splash.spawn(c.x, 0.2, c.z, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4, 1, 0.3, 0xe0e8ea);
          B.push((st.x - c.x) * 0.6, (st.z - c.z) * 0.6, (Math.random() - 0.5) * 0.8);
          c.state = "bite"; c.t = 0;
        } else if (c.t > 6 || d > 60 || !alive) { c.state = "retreat"; c.t = 0; }
      } else if (c.state === "bite") {
        speed = 0;
        if (c.t > 0.6) { c.state = "retreat"; c.t = 0; }
      } else if (c.state === "retreat") {
        speed = 3.5; target = { x: c.x * 2 - st.x, z: c.z * 2 - st.z };
        if (c.t > 3) { c.state = "lurk"; c.cd = 6; c.home = { x: c.x, z: c.z }; }
      }
      if (target) {
        const want = Math.atan2(target.x - c.x, target.z - c.z);
        let dd = ((want - c.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        c.heading += clamp(dd, -2.4 * dt, 2.4 * dt);
      }
      const nx = c.x + Math.sin(c.heading) * speed * dt, nz = c.z + Math.cos(c.heading) * speed * dt;
      if (heightAt(nx, nz) < -0.55) { c.x = nx; c.z = nz; } else c.heading += 2 * dt;
      const sub = c.state === "lurk" ? 0.2 : c.state === "retreat" ? 0.18 : 0.04;
      c.root.position.set(c.x, waveHeight(c.x, c.z, t, ctx.amp) - sub * c.scale, c.z);
      c.root.rotation.y = c.heading;
      const swim = speed > 1 ? 9 : 2.5;
      c.tail1.rotation.y = Math.sin(c.t * swim) * (speed > 1 ? 0.45 : 0.15);
      c.tail2.rotation.y = Math.sin(c.t * swim - 1) * (speed > 1 ? 0.55 : 0.2);
      c.head.rotation.x = c.state === "stalk" ? -0.18 : 0;
      c.jaw.rotation.x = c.state === "charge" && d < 9 ? 0.55 : c.state === "bite" ? (c.t < 0.12 ? 0.55 : 0) : 0;
      if (c.state === "charge" && Math.random() < dt * 20) splash.spawn(c.x, 0.1, c.z, (Math.random() - 0.5) * 1.5, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 1.5, 0.8, 0.25, 0xe8eef0);
    }

    // ---- Moored dacoit boats bob on the waves ----
    for (const b of pirateBoats) {
      if (Math.abs(b.z - st.z) > CULL) { b.group.visible = false; continue; }
      b.group.visible = true;
      b.group.position.y = waveHeight(b.x, b.z, t, ctx.amp) - 0.08;
      b.group.rotation.y = b.heading;
      b.body.rotation.set(Math.sin(t * 1.1 + b.ph) * 0.04 * (0.3 + ctx.amp), 0, Math.sin(t * 0.9 + b.ph) * 0.07 * (0.3 + ctx.amp));
    }

    // ---- Police and coast guard: patrol, then chase with sirens and lights ----
    let siren = 0, nearest = null, nd = 1e9;
    for (const u of police) {
      const far = Math.abs(u.z - st.z) > CULL + 150;
      u.pb.group.visible = !far;
      if (far && !u.chase) { u.wake.update(dt, t, { x: u.x, z: u.z, fx: 0, fz: 1, speed: 0, half: 3.8, beam: 1.2 }, ctx.amp, light, false); continue; }
      const dx = st.x - u.x, dz = st.z - u.z, d = Math.hypot(dx, dz);
      if (!u.chase && alive && d < 150) { u.chase = true; audio.sfx("warn", 0.6); }
      if (u.chase && (d > 230 || !alive)) { u.chase = false; u.home = { x: u.x, z: u.z }; }
      let tx, tz, want;
      if (u.chase) {
        // Ride alongside you, 25-30 m off your beam, a little behind
        const f = B.forward, side = u.side;
        tx = st.x + f.z * side * 27 - f.x * 8; tz = st.z - f.x * side * 27 - f.z * 8;
        if (heightAt(tx, tz) > -1) { u.side = -side; tx = st.x - f.x * 30; tz = st.z - f.z * 30; }
        const dt2 = Math.hypot(tx - u.x, tz - u.z);
        want = Math.min(L.policeSpeed, Math.max(1.5, dt2 * 0.5));
        say(1, u.police === "coastguard" ? "🚨 Coast guard on your tail — outrun them!" : "🚨 Police on your tail — outrun them!");
        if (d < nd) { nd = d; nearest = u; }
        siren = Math.max(siren, 1 - d / 240);
      } else {
        // Slow patrol up and down its stretch
        if (Math.abs(u.z - u.home.z) > 70) u.heading = u.z > u.home.z ? Math.PI : 0;
        tx = u.x + Math.sin(u.heading) * 20; tz = u.z + Math.cos(u.heading) * 20; want = 1.6;
      }
      const wantH = Math.atan2(tx - u.x, tz - u.z);
      const dh = ((wantH - u.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const turn = clamp(dh, -1.6 * dt, 1.6 * dt);
      u.heading += turn;
      u.speed += (want - u.speed) * Math.min(1, dt * 0.8);
      let nx = u.x + Math.sin(u.heading) * u.speed * dt + u.bump.x * dt, nz = u.z + Math.cos(u.heading) * u.speed * dt + u.bump.z * dt;
      u.bump.x *= Math.exp(-dt * 2); u.bump.z *= Math.exp(-dt * 2);
      // Keep off the banks and sandbars
      if (heightAt(nx + Math.sin(u.heading) * 4, nz + Math.cos(u.heading) * 4) > -0.8) { u.heading += 2.5 * dt * (u.side || 1); u.speed *= 1 - dt; nx = u.x; nz = u.z; }
      u.vx = (nx - u.x) / Math.max(dt, 1e-4); u.vz = (nz - u.z) / Math.max(dt, 1e-4);
      u.x = nx; u.z = nz;
      u.pb.group.position.set(u.x, waveHeight(u.x, u.z, t, ctx.amp) - 0.05, u.z);
      u.pb.group.rotation.y = u.heading;
      u.wake.update(dt, t, { x: u.x, z: u.z, fx: Math.sin(u.heading), fz: Math.cos(u.heading), speed: u.speed, half: 3.8, beam: 1.2 }, ctx.amp, light);
      u.pb.body.rotation.set(-Math.min(0.12, u.speed * 0.012) + Math.sin(t * 1.2 + u.ph) * 0.03 * (0.3 + ctx.amp), 0, -turn / Math.max(dt, 1e-4) * 0.08 + Math.sin(t + u.ph) * 0.05 * (0.3 + ctx.amp));
      // Lights flash red/blue while chasing
      const on = u.chase ? 1 : 0, ph = Math.floor(t * 6) % 2;
      u.pb.red.emissiveIntensity = on * (ph ? 4 : 0.3); u.pb.blue.emissiveIntensity = on * (ph ? 0.3 : 5);
      if (u.speed > 4 && Math.random() < dt * 25) splash.spawn(u.x + Math.sin(u.heading) * 3.6, 0.3, u.z + Math.cos(u.heading) * 3.6, (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.9, 0.22, 0xe8eef0);
    }
    audio.siren = siren;
    if (nearest) {
      const ph = Math.floor(t * 6) % 2;
      beacon.position.set(nearest.x, 3, nearest.z);
      beacon.color.setHex(ph ? 0xff2020 : 0x3050ff);
      beacon.intensity = 14 * (0.4 + ctx.env.night);
    } else beacon.intensity = 0;

    // ---- Marksmen and grenadiers ----
    for (const s of shooters) {
      if (s.police) { s.x = s.pb.group.position.x; s.z = s.pb.group.position.z; }
      const far = Math.abs(s.z - st.z) > CULL;
      if (!s.boat) s.p.root.visible = !far;
      if (s.police && !s.chase && s.state === "idle") { pose(s.p, "idle", t, 0); s.laser.visible = false; continue; }
      if (far) { s.laser.visible = false; continue; }
      const wp = s.p.root.getWorldPosition(v3);
      const dist = Math.hypot(st.x - wp.x, st.z - wp.z);
      const range = s.kind === "rifle" ? (s.police ? 95 : 115) : 55;
      s.t += dt; s.cd -= dt;
      // Turn to face the boat once it's near
      if (dist < 170) {
        const yawW = Math.atan2(st.x - wp.x, st.z - wp.z) - (s.boat ? s.boat.group.rotation.y : 0);
        let dd = ((yawW - s.p.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        s.p.root.rotation.y += dd * Math.min(1, dt * 3);
      }
      s.laser.visible = false;
      if (s.kind === "rifle") {
        if (s.state === "idle") {
          pose(s.p, dist < range * 1.3 ? "aim" : "idle", t, s.r() * 0);
          if (alive && dist < range && s.cd <= 0) { s.state = "aim"; s.t = 0; audio.sfx("warn", 0.5 / (1 + dist / 80)); }
        } else if (s.state === "aim") {
          pose(s.p, "aim", t, 0);
          const lockAt = L.aimTime * 0.6;
          s.p.muzzle.getWorldPosition(v3);
          if (s.t < lockAt) {
            // Track the boat, leading it a little; in the last moments the aim is fixed — dodge now!
            const v = boatVel(B), lead = dist / BULLET + (L.aimTime - s.t);
            s.aim.set(st.x + v.x * lead, st.y + 1.0, st.z + v.z * lead);
          }
          const locked = s.t >= lockAt;
          s.laser.visible = true;
          s.laser.position.copy(v3);
          s.laser.lookAt(s.aim);
          s.laser.scale.set(1, 1, v3.distanceTo(s.aim) + 25);
          s.laser.material.opacity = locked ? 0.55 + 0.45 * Math.sin(t * 40) : 0.25;
          say(locked ? 4 : 2, locked ? "🎯 Marksman locked on — change course NOW!" : "🎯 Police marksman taking aim");
          if (!alive || dist > range * 1.25) { s.state = "idle"; s.cd = 1; }
          else if (s.t >= L.aimTime) {
            // Fire
            const dir = new THREE.Vector3().subVectors(s.aim, v3).normalize();
            dir.x += (Math.random() - 0.5) * 0.012; dir.y += (Math.random() - 0.5) * 0.008; dir.z += (Math.random() - 0.5) * 0.012; dir.normalize();
            const m = new THREE.Mesh(tracerGeo, tracerMat);
            m.position.copy(v3); m.lookAt(v3.clone().add(dir));
            root.add(m);
            bullets.push({ m, p: v3.clone(), v: dir.multiplyScalar(BULLET), life: 3, whiz: false });
            for (let i = 0; i < 8; i++) fire.spawn(v3.x, v3.y, v3.z, dir.x * 0.05 + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, dir.z * 0.05 + (Math.random() - 0.5) * 2, 0.08, 0.5, 0xffd070, { gravity: 0 });
            flash.position.copy(v3); flash.intensity = Math.max(flash.intensity, 25);
            audio.sfx("shot", 1 / (1 + Math.hypot(v3.x - ctx.camera.position.x, v3.z - ctx.camera.position.z) / 50));
            s.state = "idle"; s.cd = (s.police ? 3.2 : 2.2) + Math.random() * 1.6;
          }
        }
      } else {
        if (s.state === "idle") {
          s.p.throwK = 0;
          pose(s.p, "idle", t, 0);
          if (s.p.held) s.p.held.visible = s.cd < 1.2;
          if (alive && dist < range && s.cd <= 0) { s.state = "windup"; s.t = 0; }
        } else if (s.state === "windup") {
          s.p.throwK = Math.min(1, s.t / 0.9);
          pose(s.p, "throw", t, 0);
          say(2, "💣 Rival gang throwing a grenade!");
          if (s.t >= 0.72 && !s.thrown) {
            s.thrown = true;
            if (s.p.held) s.p.held.visible = false;
            s.p.hand.getWorldPosition(v3);
            const T0 = 1.6 + dist * 0.012, v = boatVel(B);
            const tx = st.x + v.x * T0 + (Math.random() - 0.5) * 2.5, tz = st.z + v.z * T0 + (Math.random() - 0.5) * 2.5;
            const ty = waveHeight(tx, tz, t, ctx.amp);
            const vel = new THREE.Vector3((tx - v3.x) / T0, (ty - v3.y) / T0 + 0.5 * G * T0, (tz - v3.z) / T0);
            const m = new THREE.Mesh(grenadeGeo, grenadeMat); m.position.copy(v3); m.castShadow = true; root.add(m);
            const ring = new THREE.Mesh(ringGeo, ringMat.clone()); ring.position.set(tx, ty + 0.12, tz); root.add(ring);
            const blast = new THREE.Mesh(blastGeo, ringMat.clone()); blast.material.opacity = 0.35; blast.position.copy(ring.position); root.add(blast);
            grenades.push({ m, ring, blast, p: v3.clone(), v: vel, t: 0, T: T0, tx, tz });
          }
          if (s.t >= 0.9) { s.state = "idle"; s.thrown = false; s.cd = 4 + Math.random() * 1.5; }
        }
      }
    }

    // ---- Bullets in flight ----
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.life -= dt;
      const steps = Math.ceil((BULLET * dt) / 0.8);
      let done = b.life <= 0;
      for (let k = 0; k < steps && !done; k++) {
        b.p.addScaledVector(b.v, dt / steps);
        const wy = waveHeight(b.p.x, b.p.z, t, ctx.amp);
        const d = boatDist(b.p.x, b.p.z, B);
        if (alive && d < B.size.radius * 0.95 && b.p.y > st.y - 0.5 && b.p.y < st.y + 2.4) {
          ctx.hit(L.dmg.rifle, "rifle");
          audio.sfx("hit", 0.9);
          for (let j = 0; j < 14; j++) splash.spawn(b.p.x, b.p.y, b.p.z, (Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5, 0.7, 0.12, 0x8a6a40);
          for (let j = 0; j < 8; j++) fire.spawn(b.p.x, b.p.y, b.p.z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 0.18, 0.18, 0xffc060);
          done = true;
        } else if (b.p.y < wy) {
          for (let j = 0; j < 8; j++) splash.spawn(b.p.x, wy, b.p.z, (Math.random() - 0.5) * 1.2, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 1.2, 0.7, 0.14, 0xe8eef0);
          done = true;
        } else if (!b.whiz && d < 5 && alive) { b.whiz = true; audio.sfx("whiz", 0.8); }
      }
      b.m.position.copy(b.p);
      if (done) { root.remove(b.m); bullets.splice(i, 1); }
    }

    // ---- Grenades in flight ----
    for (let i = grenades.length - 1; i >= 0; i--) {
      const g = grenades[i];
      g.t += dt;
      g.v.y -= G * dt;
      g.p.addScaledVector(g.v, dt);
      g.m.position.copy(g.p); g.m.rotation.x += dt * 9;
      const pulse = 1 + Math.sin(g.t * 18) * 0.12;
      g.ring.scale.setScalar(pulse * (1 + (g.t / g.T) * 0.6)); g.ring.position.y = waveHeight(g.tx, g.tz, t, ctx.amp) + 0.12; g.blast.position.y = g.ring.position.y;
      g.blast.material.opacity = 0.2 + 0.35 * (g.t / g.T);
      if (Math.random() < dt * 30) fire.spawn(g.p.x, g.p.y, g.p.z, 0, 0.5, 0, 0.25, 0.25, 0xff8030, { gravity: 0 });
      const d = boatDist(g.tx, g.tz, B);
      if (d < 9) say(5, "💣 GRENADE — get out of the red ring!");
      if (g.t >= g.T) {
        explode(g.tx, g.tz, t, ctx);
        for (const o of [g.m, g.ring, g.blast]) root.remove(o);
        grenades.splice(i, 1);
      }
    }

    // ---- Tornadoes (storms only) ----
    tornadoCD -= dt;
    if (!tornado && ctx.stormy && tornadoCD <= 0 && alive && st.z < L.dest - 200) {
      const f = B.forward, ahead = 220 + Math.random() * 120;
      const z = st.z + Math.max(0.5, f.z) * ahead, hw = riverHalfWidth(z);
      const lat = (Math.random() - 0.5) * 2 * Math.min(hw * 0.7, 80);
      tornado = { x: riverX(z) + lat, z, vx: -Math.sign(lat || 1) * (2 + Math.random() * 2.5), vz: -1 - Math.random() * 2, age: 0, life: 55 + Math.random() * 25, wob: Math.random() * 6 };
    }
    if (tornado) {
      const tn = tornado;
      tn.age += dt;
      const hw = riverHalfWidth(tn.z), s = tn.x - riverX(tn.z);
      if (Math.abs(s) > Math.min(hw, 140) * 0.9) tn.vx = -Math.sign(s) * Math.abs(tn.vx);
      tn.x += (tn.vx + Math.sin(tn.age * 0.4 + tn.wob) * 2.5) * dt; tn.z += tn.vz * dt;
      const fade = Math.min(1, tn.age / 6, (tn.life - tn.age) / 6) * (ctx.stormy ? 1 : Math.max(0, 1 - (tn.age - tn.life + 6) / 6));
      tw.group.visible = true;
      tw.group.position.set(tn.x, 0, tn.z);
      tw.uniforms.uAlpha.value = Math.max(0, fade);
      tw.uniforms.uLight.value = 0.55 + light * 0.6;
      tw.animate(dt, t);
      const d = Math.hypot(st.x - tn.x, st.z - tn.z);
      audio.tornado = Math.max(0, 1 - d / 320) * Math.max(0, fade);
      // Its wind reaches far beyond the funnel: the boat drifts, heels and gets shoved off course
      if (!st.dead) {
        const w = tornadoWind(st.x - tn.x, st.z - tn.z, Math.max(0, fade));
        gust.tx = w.x; gust.tz = w.z; gust.tornado = w.v;
        if (w.v > 12) ctx.shake(Math.min(0.5, (w.v - 12) / 70));
      }
      if (d < 300 && d >= 140) say(1, "🌪 A tornado is coming — the wind is picking up!");
      if (d < 140) say(d < 45 ? 4 : 1, d < 45 ? "🌪 You're in the tornado's pull — full throttle away!" : "🌪 Tornado on the river — steer clear!");
      if (d < 50 && fade > 0.3 && !st.dead) {
        const k = Math.pow(1 - d / 50, 1.5) * fade, dx = (tn.x - st.x) / (d || 1), dz = (tn.z - st.z) / (d || 1);
        const pull = 11 * k, swirl = 9 * k;
        B.push((dx * pull - dz * swirl) * 1.4 * dt, (dz * pull + dx * swirl) * 1.4 * dt, 2.2 * k * dt);
        ctx.shake(0.15 + k * 0.5);
        if (d < 13) ctx.hit(L.dmg.tornado * dt * fade, "tornado", true);
      }
      if (tn.age > tn.life) { tornado = null; tw.group.visible = false; audio.tornado = 0; tornadoCD = 25 + Math.random() * 20; }
    } else audio.tornado = 0;

    // ---- Coins ----
    let n = 0;
    for (const c of coins) {
      if (c.taken || Math.abs(c.z - st.z) > CULL) continue;
      if (alive && boatDist(c.x, c.z, B) < B.size.radius + 1.3) {
        c.taken = true;
        ctx.coin(5);
        audio.sfx("coin", 0.8);
        for (let j = 0; j < 12; j++) fire.spawn(c.x, 1, c.z, (Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.5, 0.25, 0xffd860);
        continue;
      }
      const y = waveHeight(c.x, c.z, t, ctx.amp) + 1.0 + Math.sin(t * 2 + c.ph) * 0.15;
      coinMesh.setMatrixAt(n++, m4.compose(v3.set(c.x, y, c.z), q.setFromAxisAngle(up, t * 2.5 + c.ph), one));
    }
    coinMesh.count = n;
    coinMesh.instanceMatrix.needsUpdate = true;

    // ---- The ghat ----
    if (dock) {
      dock.group.position.y = waveHeight(dock.x, dock.z, t, ctx.amp) * 0.6;
      dock.ring.material.opacity = 0.45 + 0.3 * Math.sin(t * 3);
      dock.flag.rotation.y = Math.sin(t * 2.2) * 0.25;
      dock.man.waving = Math.hypot(st.x - dock.x, st.z - dock.z) < 60;
      pose(dock.man, "idle", t, 0);
      dock.beam.visible = Math.hypot(st.x - dock.x, st.z - dock.z) > 25;
    }
    return { warn };
  }

  return {
    setup, update, clear,
    get dock() { return dock; },
    get coinsLeft() { return coins.filter((c) => !c.taken).length; },
    // Things the boat can crash into: patrol boats, gang boats and the ghat
    obstacles() {
      const out = [];
      for (const u of police) if (u.pb.group.visible) out.push({ x: u.x, z: u.z, heading: u.heading, half: 3.8, radius: 1.1, vx: u.vx, vz: u.vz, ref: u });
      for (const b of pirateBoats) if (b.group.visible) out.push({ x: b.x, z: b.z, heading: b.group.rotation.y, half: 3.7 * b.group.scale.x, radius: 1.0 * b.group.scale.x });
      if (dock) out.push({ x: dock.x, z: dock.z, heading: 0, half: 2.4, radius: 2.6 });
      return out;
    },
    // Wood splinters and spray where something hit
    debris(x, y, z, n = 20) {
      for (let j = 0; j < n; j++) splash.spawn(x, y, z, (Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6, 1, 0.14, 0x7a5a38);
      for (let j = 0; j < n; j++) splash.spawn(x, y, z, (Math.random() - 0.5) * 4, 1 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.9, 0.28, 0xe8eef0);
    },
    // Testing: put a tornado d metres ahead of the boat
    debugTornado(d = 120) { const B = lastBoat, st = B.state, f = B.forward; tornado = { x: st.x + f.x * d, z: st.z + f.z * d, vx: 0.5, vz: -1.5, age: 6, life: 90, wob: 0 }; },
    get debug() { return { crocs, shooters, police, coins, grenades, bullets, tornado, tw }; },
  };
}
