// The nouka: a Bengali wooden river boat with a bamboo canopy and a lantern.
// Steering keeps it inside the river; it bobs and rolls on the same waves the water shader draws.
import * as THREE from "three";
import { riverX, riverHalfWidth, riverSigned, riverDir, HALF } from "./world.js";
import { waveHeight } from "./water.js";
import { wind } from "./nature.js";

function hullGeometry(L = 7.6, beam = 1.15) {
  const NS = 36, NC = 14;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;               // 0 stern → 1 bow
    const z = (t - 0.5) * L;
    const s = Math.sin(Math.PI * t);
    const w = beam * Math.pow(s, 0.55);
    const top = 0.55 + 1.1 * Math.pow(Math.abs(2 * t - 1), 3.2); // ends sweep up
    const bottom = -0.4 * Math.pow(s, 0.45);
    for (let j = 0; j <= NC; j++) {
      const a = (j / NC - 0.5) * Math.PI; // -90° .. 90°
      const x = w * Math.sin(a);
      const y = bottom + (top - bottom) * (1 - Math.cos(a));
      pos.push(x, y, z);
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

export function buildBoat(scene, T) {
  const boat = new THREE.Group();
  const body = new THREE.Group(); // rolls and pitches inside the heading group
  boat.add(body);

  const woodMat = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.7, side: THREE.DoubleSide });
  const hull = new THREE.Mesh(hullGeometry(), woodMat);
  hull.castShadow = true; hull.receiveShadow = true;
  body.add(hull);
  // Floor boards and a gunwale stripe
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 5.2), woodMat);
  floor.position.y = -0.12;
  body.add(floor);

  // Chhoi: half-cylinder bamboo canopy over the middle
  const matTex = T.mat.clone(); matTex.repeat.set(3, 2); matTex.needsUpdate = true;
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.8, 20, 1, true, -Math.PI / 2, Math.PI),
    new THREE.MeshStandardMaterial({ map: matTex, side: THREE.DoubleSide, roughness: 0.9 }));
  canopy.rotation.x = -Math.PI / 2; // arch upward
  canopy.position.set(0, 0.45, -0.4);
  canopy.castShadow = true;
  body.add(canopy);

  // Lantern hanging at the front of the canopy
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: 0xffb050, emissiveIntensity: 0 });
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 8), lanternMat);
  lantern.position.set(0, 1.05, 1.05);
  body.add(lantern);
  const light = new THREE.PointLight(0xffa850, 0, 22, 2);
  light.position.set(0, 1.0, 1.3);
  body.add(light);

  // Where your eyes are in first person: standing at the bow, looking ahead
  const eye = new THREE.Object3D();
  eye.position.set(0, 2.1, 2.7);
  body.add(eye);

  scene.add(boat);

  // ---- Wake: foam puffs left behind the stern ----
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

  // ---- State ----
  const z0 = 18;
  const st = { x: riverX(z0) - 6, z: z0, heading: 0, speed: 0, turn: 0, roll: 0, pitch: 0, y: 0 };
  const fwd = new THREE.Vector3();

  function update(dt, t, input, env) {
    // Throttle / brake / steer
    const target = input.forward * 7.5 - input.back * 2.5;
    st.speed += (target - st.speed) * Math.min(1, dt * (input.forward || input.back ? 0.6 : 0.35));
    const turnTarget = (input.left - input.right) * (0.35 + Math.min(Math.abs(st.speed), 6) * 0.09) * Math.sign(st.speed || 1);
    st.turn += (turnTarget - st.turn) * Math.min(1, dt * 3);
    st.heading += st.turn * dt;

    fwd.set(Math.sin(st.heading), 0, Math.cos(st.heading));
    const dir = riverDir(st.z);
    // Current flows downstream; wind pushes a little sideways
    const current = 0.35 + env.wind * 0.5;
    let vx = fwd.x * st.speed + dir.x * current + wind.uWindDir.value.x * env.wind * 0.6;
    let vz = fwd.z * st.speed + dir.z * current + wind.uWindDir.value.y * env.wind * 0.6;
    st.x += vx * dt; st.z += vz * dt;

    // Stay in the river: soft push back from the banks
    const hw = riverHalfWidth(st.z) - 4.5;
    const s = riverSigned(st.x, st.z);
    if (Math.abs(s) > hw) {
      const over = Math.abs(s) - hw;
      st.x -= Math.sign(s) * over * Math.min(1, dt * 6);
      st.speed *= 1 - Math.min(1, dt * 1.5);
    }
    // Upstream / downstream ends of the world: turn the boat around gently
    if (Math.abs(st.z) > HALF - 40) { st.z = Math.sign(st.z) * (HALF - 40); st.speed *= 0.9; }

    // Ride the waves: height under the hull and slope from bow/stern/sides
    const A = env.wave;
    const hC = waveHeight(st.x, st.z, t, A);
    const hB = waveHeight(st.x + fwd.x * 3, st.z + fwd.z * 3, t, A), hS = waveHeight(st.x - fwd.x * 3, st.z - fwd.z * 3, t, A);
    const hP = waveHeight(st.x - fwd.z * 1, st.z + fwd.x * 1, t, A), hR = waveHeight(st.x + fwd.z * 1, st.z - fwd.x * 1, t, A);
    st.y += (hC - 0.05 - st.y) * Math.min(1, dt * 4);
    const pitch = Math.atan2(hS - hB, 6) * 0.8, roll = Math.atan2(hP - hR, 2) * 0.6 - st.turn * Math.abs(st.speed) * 0.02;
    st.pitch += (pitch - st.pitch) * Math.min(1, dt * 3);
    st.roll += (roll + Math.sin(t * 1.3) * 0.015 * (0.3 + A) - st.roll) * Math.min(1, dt * 3);

    boat.position.set(st.x, st.y, st.z);
    boat.rotation.y = st.heading;
    body.rotation.set(st.pitch, 0, st.roll);

    // Lantern at night
    lanternMat.emissiveIntensity = env.night * 3;
    light.intensity = env.night * 7;

    // Wake
    spawnT += dt * Math.min(Math.abs(st.speed), 8) * 2.2;
    while (spawnT > 1) {
      spawnT -= 1;
      for (const side of [-1, 1]) {
        wpos[wi * 3] = st.x - fwd.x * 3.6 + fwd.z * side * 0.5; wpos[wi * 3 + 1] = hC + 0.06; wpos[wi * 3 + 2] = st.z - fwd.z * 3.6 - fwd.x * side * 0.5;
        wage[wi] = 0;
        wi = (wi + 1) % MAX;
      }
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
