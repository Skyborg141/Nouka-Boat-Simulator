// Streams the endless river: 200 m chunks of land are built ahead of the boat (a little each
// frame, so the game never stutters) and thrown away once they are far behind.
// Each chunk gets terrain, grass, rice, trees, palms, bamboo, kash, homesteads, fishing stakes,
// moored boats, villagers, cattle and egrets, depending on the kind of reach it is in.
import * as THREE from "three";
import { rng, fbm } from "./noise.js";
import {
  CHUNK, EXT, HOME, VILLAGE, biomeAt, riverX, riverHalfWidth, heightAt, fieldAt, islandAt, nearHome,
  housesForChunk, terrainChunkGen, villageCenter,
} from "./world.js";
import { plantInstances } from "./nature.js";
import { buildHamlet } from "./hamlets.js";
import { human, pose } from "./people.js";
import { makeHerd, updateHerd, egret, updateEgrets, onLand } from "./animals.js";
import { waveHeight } from "./water.js";
import { mooredBoat } from "./boat.js";

const COW_KINDS = [
  { coat: 0x7a4a26, dark: 0x2a1a10, horn: 0xd8cfb8 }, { coat: 0xd9cbb0, dark: 0x3a3028, horn: 0xe8e0cc },
  { coat: 0xeee8dc, dark: 0x5a4a40, horn: 0xd8cfb8 }, { coat: 0x3a2a22, dark: 0x140e0a, horn: 0xcfc6b0 },
];
const GOAT_KINDS = [{ coat: 0xf0eeea, dark: 0x3a3a38, horn: 0x6a6258 }, { coat: 0x2a2522, dark: 0x141210, horn: 0x5a5248 }];

export function createChunks(scene, { T, kit, houseKit, terrainMat }) {
  const chunks = new Map();
  const RANGE = 1450, KEEP = 1750, NEAR = 460;
  const stakeGeo = new THREE.CylinderGeometry(0.05, 0.08, 5, 5); stakeGeo.translate(0, -0.5, 0); stakeGeo.userData.shared = true;
  const stakeMat = new THREE.MeshStandardMaterial({ color: 0x9a8a55, roughness: 0.8 });
  const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l);

  function* gen(ci, c) {
    const z0 = ci * CHUNK, z1 = z0 + CHUNK, zc = z0 + CHUNK / 2;
    const r = rng((Math.imul(ci, 0x9e3779b1) ^ 0xc0ffee) >>> 0);
    const wc = biomeAt(zc);
    const homeChunk = z1 > -HOME && z0 < HOME;
    const terrain = yield* terrainChunkGen(ci, terrainMat);
    c.group.add(terrain);
    yield;
    const near = new THREE.Group(); // small things, drawn only when you're close
    c.near = near; c.group.add(near);
    const randZ = () => z0 + r() * CHUNK;
    const bank = (z, side, off) => riverX(z) + side * off;

    // ---- Grass ----
    const land = 1 - wc.open;
    const grass = [];
    const GN = Math.round(4600 * land);
    for (let tries = 0; grass.length < GN && tries < GN * 4; tries++) {
      if (tries % 900 === 899) yield;
      const z = randZ(), w = biomeAt(z), hw = riverHalfWidth(z), side = r() < 0.5 ? -1 : 1;
      const off = hw + 1.2 + Math.pow(r(), 1.8) * 170;
      if (off > EXT) continue;
      const x = bank(z, side, off);
      if (fbm(x * 0.05, z * 0.05, { octaves: 2, seed: 33 }) < 0.38 - w.forest * 0.15) continue;
      if (w.char > 0.5 && r() < 0.6) continue;
      if (fieldAt(x, z) || nearHome(x, z, 7)) continue;
      const y = heightAt(x, z);
      if (y < 0.3) continue;
      const sc = (0.55 + r() * 0.6) * (1 + w.forest * 0.35);
      grass.push({ x, y: y - 0.05, z, rot: r() * 6.28, scale: sc, sy: 0.7 + r() * 0.6, color: hsl(0.23 + r() * 0.06, 0.45 + r() * 0.2, 0.36 + r() * 0.14) });
    }
    if (grass.length) { const m = plantInstances(kit.grass.geo, kit.grass.mat, grass, { shadow: false }); m.layers.set(1); near.add(m); }
    yield;

    // ---- Rice in the paddy plots near the river ----
    if (wc.paddy + wc.village + wc.home + wc.char > 0.04) {
      const rice = [];
      for (let tries = 0; rice.length < 5200 && tries < 11000; tries++) {
        if (tries % 1500 === 1499) yield;
        const z = randZ(), hw = riverHalfWidth(z), side = r() < 0.5 ? -1 : 1;
        const x0 = bank(z, side, hw + 12 + r() * 240);
        const x = Math.round(x0 / 0.9) * 0.9 + (r() - 0.5) * 0.08;
        const cx = ((x / 28) % 1 + 1) % 1, cz = ((z / 22) % 1 + 1) % 1;
        if (Math.abs(cx - 0.5) > 0.46 || Math.abs(cz - 0.5) > 0.46) continue;
        if (!fieldAt(x, z)) continue;
        const sc = 0.75 + r() * 0.4;
        rice.push({ x, y: heightAt(x, z) - 0.05, z, rot: r() * 6.28, scale: sc, color: hsl(0.2 + r() * 0.04, 0.6, 0.45 + r() * 0.1) });
      }
      if (rice.length) { const m = plantInstances(kit.rice.geo, kit.rice.mat, rice, { shadow: false }); m.layers.set(1); near.add(m); }
      yield;
    }

    // ---- Trees, palms and bamboo ----
    const trees = [], palms = [], bamboo = [], bananas = [], trunks = [];
    const tryAdd = (list, x, z, gap, extra = {}) => {
      const y = heightAt(x, z);
      if (y < 0.5 || fieldAt(x, z) || nearHome(x, z, 9)) return false;
      if (list.some((s) => Math.abs(s.z - z) < gap && Math.hypot(s.x - x, s.z - z) < gap)) return false;
      if (trunks.some((s) => Math.abs(s.z - z) < 3.5 && Math.hypot(s.x - x, s.z - z) < 3.5)) return false;
      const sp = { x, y: y - 0.2, z, rot: r() * Math.PI * 2, scale: 0.8 + r() * 0.55, ...extra };
      list.push(sp); trunks.push(sp);
      return true;
    };
    const houses = housesForChunk(ci);
    // Around every homestead
    for (const h of houses) {
      if (h.small) continue;
      const fx = Math.sin(h.rot), fz = Math.cos(h.rot);
      for (let i = 0, n = 2 + Math.floor(r() * 3); i < n; i++) {
        const a = Math.PI + (r() - 0.5) * 2.6, d = 11 + r() * 11; // mostly behind the house
        tryAdd(trees, h.x + (fx * Math.cos(a) - fz * Math.sin(a)) * d, h.z + (fz * Math.cos(a) + fx * Math.sin(a)) * d, 8, { fruit: r() < 0.5 });
      }
      for (let i = 0, n = 1 + Math.floor(r() * 3); i < n; i++) { const a = r() * 6.28, d = 7 + r() * 7; tryAdd(palms, h.x + Math.cos(a) * d, h.z + Math.sin(a) * d, 5); }
      if (r() < 0.4 + wc.forest * 0.4) { const a = r() * 6.28, d = 15 + r() * 7; tryAdd(bamboo, h.x + Math.cos(a) * d, h.z + Math.sin(a) * d, 8); }
      if (kit.banana) for (let i = 0, n = Math.floor(r() * 4); i < n; i++) { const a = r() * 6.28, d = 6 + r() * 6; tryAdd(bananas, h.x + Math.cos(a) * d, h.z + Math.sin(a) * d, 2.5); }
    }
    // The ring of trees around the home courtyard
    if (ci === -1 || ci === 0) {
      const rr = rng(999), v = villageCenter();
      for (let i = 0; i < 70; i++) {
        const a = rr() * Math.PI * 2, d = 36 + rr() * 60, x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
        if (z >= z0 && z < z1) tryAdd(trees, x, z, 9, { fruit: i < 10 });
      }
      for (let i = 0; i < 40; i++) {
        const a = rr() * Math.PI * 2, d = 20 + rr() * 30, x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
        if (z >= z0 && z < z1) tryAdd(palms, x, z, 6);
      }
    }
    yield;
    // Along the banks
    const homeish = wc.home + wc.village;
    const counts = {
      tree: Math.round(homeish * 16 + wc.paddy * 5 + wc.forest * 75 + wc.char * 4),
      palm: Math.round(homeish * 11 + wc.paddy * 7 + wc.char * 2 + wc.forest * 2),
      bamboo: Math.round(homeish * 2 + wc.forest * 24),
      far: Math.round(land * 28),
    };
    for (let i = 0; i < counts.tree * 6 && trees.length < counts.tree + 12; i++) {
      const z = randZ(), side = r() < 0.6 ? -1 : 1;
      tryAdd(trees, bank(z, side, riverHalfWidth(z) + 7 + r() * (wc.forest > 0.5 ? 170 : 110)), z, wc.forest > 0.5 ? 6 : 10);
    }
    for (let i = 0; i < counts.palm * 6 && palms.length < counts.palm + 4; i++) {
      const z = randZ(), side = r() < 0.55 ? -1 : 1;
      tryAdd(palms, bank(z, side, riverHalfWidth(z) + 5 + r() * (wc.paddy > 0.5 ? 240 : 16)), z, 7);
    }
    for (let i = 0; i < counts.bamboo * 6 && bamboo.length < counts.bamboo + 1; i++) {
      const z = randZ(), side = r() < 0.5 ? -1 : 1;
      tryAdd(bamboo, bank(z, side, riverHalfWidth(z) + 6 + r() * 90), z, 9);
    }
    // Far tree lines across the fields make the horizon
    for (let i = 0; i < counts.far * 4 && trees.length < counts.tree + 12 + counts.far; i++) {
      const z = randZ(), side = r() < 0.5 ? -1 : 1, off = riverHalfWidth(z) + 240 + r() * 900;
      if (off < EXT - 20) tryAdd(trees, bank(z, side, off), z, 12, { scale: 1.2 + r() * 0.7 });
    }
    yield;
    const leafCol = (sp, h, s, l) => (sp.color = hsl(h + (r() - 0.5) * 0.05, s, l + (r() - 0.5) * 0.1));
    if (trees.length) {
      trees.forEach((sp) => kit.tree.tint ? leafCol(sp, kit.tree.tint[0], kit.tree.tint[1], kit.tree.tint[2] - wc.forest * 0.06) : leafCol(sp, 0.27, 0.5, 0.5 - wc.forest * 0.06));
      c.group.add(plantInstances(kit.tree.wood, kit.tree.woodMat, trees.map((s) => ({ ...s, color: null }))));
      c.group.add(plantInstances(kit.tree.leaves, kit.tree.leafMat, trees, { depth: kit.tree.depth }));
      const fruit = [];
      for (const s of trees.filter((t) => t.fruit)) for (let j = 0; j < 14; j++) {
        const a = r() * 6.28, rr = (2.6 + r() * 1.2) * s.scale;
        fruit.push({ x: s.x + Math.cos(a) * rr, y: s.y + 0.2 + (5.6 + r() * 1.8) * s.scale, z: s.z + Math.sin(a) * rr, rot: 0, scale: 1 });
      }
      if (fruit.length) near.add(plantInstances(kit.fruit.geo, kit.fruit.mat, fruit));
    }
    if (palms.length) {
      palms.forEach((sp) => kit.palm.tint ? leafCol(sp, ...kit.palm.tint) : leafCol(sp, 0.27, 0.5, 0.5));
      c.group.add(plantInstances(kit.palm.wood, kit.palm.woodMat, palms.map((s) => ({ ...s, color: null }))));
      c.group.add(plantInstances(kit.palm.leaves, kit.palm.leafMat, palms, { depth: kit.palm.depth }));
    }
    if (bananas.length) {
      bananas.forEach((sp) => { sp.y += 0.15; sp.scale = 0.8 + r() * 0.45; sp.color = hsl(0.22, 0.2, 0.85 + r() * 0.15); });
      c.group.add(plantInstances(kit.banana.geo, kit.banana.mat, bananas));
    }
    if (bamboo.length) {
      bamboo.forEach((sp) => { sp.scale = 0.85 + r() * 0.4; leafCol(sp, 0.21, 0.55, 0.52); });
      c.group.add(plantInstances(kit.bamboo.wood, kit.bamboo.woodMat, bamboo.map((s) => ({ ...s, color: null }))));
      c.group.add(plantInstances(kit.bamboo.leaves, kit.bamboo.leafMat, bamboo, { depth: kit.bamboo.depth }));
    }
    yield;

    // ---- Kash grass on the sandbars and at the water's edge ----
    const kash = [];
    const KN = Math.round(wc.char * 2600 + Math.max(0, land - wc.char) * 45);
    for (let tries = 0; kash.length < KN && tries < KN * 5; tries++) {
      if (tries % 1200 === 1199) yield;
      const z = randZ(), hw = riverHalfWidth(z);
      let x;
      if (wc.char > 0.2 && r() < 0.75) { x = riverX(z) + (r() - 0.5) * 2 * hw; if (islandAt(x, z) < 0.8) continue; }
      else { const off = hw + 0.5 + r() * (wc.char > 0.2 ? 18 : 5); if (off > EXT) continue; x = bank(z, r() < 0.5 ? -1 : 1, off); }
      const y = heightAt(x, z);
      if (y < 0.3 || nearHome(x, z, 6) || fieldAt(x, z)) continue;
      kash.push({ x, y: y - 0.05, z, rot: r() * 6.28, scale: 0.8 + r() * 0.5, sy: 0.85 + r() * 0.35 });
    }
    if (kash.length) { const m = plantInstances(kit.kash.geo, kit.kash.mat, kash, { shadow: false }); m.layers.set(1); near.add(m); }

    // ---- Homesteads (the home reach has its own, hand-placed village) ----
    const proc = houses.filter((h) => h.proc);
    if (proc.length) c.group.add(buildHamlet(houseKit, proc));
    yield;

    // ---- Fishing stakes in the wide water ----
    const stakes = [];
    const lines = Math.round(wc.char * 3 + wc.open * 6 + r() * 0.8);
    for (let l = 0; l < lines; l++) {
      const z = randZ(), hw = riverHalfWidth(z), x = riverX(z) + (r() - 0.5) * 2 * Math.min(hw - 12, 500);
      const a = r() * Math.PI, n = 8 + Math.floor(r() * 10);
      for (let i = 0; i < n; i++) {
        const px = x + Math.cos(a) * i * 2.6, pz = z + Math.sin(a) * i * 2.6;
        if (heightAt(px, pz) > -0.8) continue;
        stakes.push({ x: px, y: 0, z: pz, rot: r() * 6, scale: 1, sy: 0.8 + r() * 0.5 });
      }
    }
    if (stakes.length) c.group.add(plantInstances(stakeGeo, stakeMat, stakes));

    // ---- Moored fishing boats, each with a fisherman ----
    c.boats = [];
    const nb = Math.floor(wc.open * 2.4 + wc.char * 1.3 + wc.village * 0.7 + r());
    for (let i = 0; i < nb; i++) {
      for (let tries = 0; tries < 15; tries++) {
        const z = randZ(), hw = riverHalfWidth(z);
        const x = riverX(z) + (r() < 0.5 ? -1 : 1) * (wc.open > 0.5 ? 40 + r() * 500 : hw * (0.55 + r() * 0.3));
        if (heightAt(x, z) > -1.2) continue;
        const b = mooredBoat(T, r);
        b.group.position.set(x, 0, z);
        b.heading = r() * Math.PI * 2;
        const man = human(r, { hat: r() < 0.6, prop: "rod" });
        man.root.position.set(0.2, -0.05, -1.2);
        man.root.rotation.y = Math.PI / 2;
        b.body.add(man.root);
        c.group.add(b.group);
        c.boats.push({ ...b, x, z, man, ph: r() * 6 });
        break;
      }
    }
    yield;

    // ---- People, cattle and egrets (the home reach has its own) ----
    c.folk = []; c.herds = []; c.egrets = [];
    const folk = new THREE.Group(); near.add(folk); c.folkGroup = folk;
    if (!homeChunk) {
      const addPerson = (x, z, rot, kind, opts) => {
        const p = human(r, opts);
        p.root.position.set(x, heightAt(x, z), z);
        p.root.rotation.y = rot;
        folk.add(p.root);
        c.folk.push({ p, kind, rot, x, z, ph: r() * 6 });
      };
      for (const h of proc) {
        if (h.small || r() > 0.7) continue;
        const fx = Math.sin(h.rot), fz = Math.cos(h.rot), rx = Math.cos(h.rot), rz = -Math.sin(h.rot);
        const f = h.d / 2 + 3 + r() * 3, s = (r() - 0.5) * 5;
        const x = h.x + fx * f + rx * s, z = h.z + fz * f + rz * s;
        const kind = ["sweep", "sit", "idle", "bend", "sit"][Math.floor(r() * 5)];
        addPerson(x, z, r() * 6.28, kind, { female: kind === "sweep" || r() < 0.4, prop: kind === "sweep" ? "broom" : null, kid: kind === "sit" && r() < 0.3 });
      }
      // Someone fishing from the bank
      if (r() < wc.village * 0.8 + wc.paddy * 0.4 + wc.forest * 0.4 + wc.char * 0.3) {
        for (let tries = 0; tries < 10; tries++) {
          const z = randZ(), side = r() < 0.5 ? -1 : 1, x = bank(z, side, riverHalfWidth(z) + 1.3);
          const y = heightAt(x, z);
          if (y < 0.2 || y > 1.4 || nearHome(x, z, 4)) continue;
          addPerson(x, z, side < 0 ? Math.PI / 2 : -Math.PI / 2, "sitFish", { prop: "rod", hat: r() < 0.5 });
          break;
        }
      }
      // Farmers bent over the rice
      const farmers = Math.round(wc.paddy * (2 + r() * 3) + wc.village * r() * 1.5);
      for (let i = 0, tries = 0; i < farmers && tries < 60; tries++) {
        const z = randZ(), side = r() < 0.5 ? -1 : 1, x = bank(z, side, riverHalfWidth(z) + 15 + r() * 150);
        if (!fieldAt(x, z)) continue;
        addPerson(x, z, r() * 6.28, "bend", { hat: true, female: r() < 0.3 });
        i++;
      }
      // A fisherman standing at the edge of a sandbar
      if (wc.char > 0.4 && r() < 0.8) {
        for (let tries = 0; tries < 80; tries++) {
          const z = randZ(), hw = riverHalfWidth(z), x = riverX(z) + (r() - 0.5) * 2 * hw;
          const y = heightAt(x, z);
          if (y < 0.15 || y > 0.45 || islandAt(x, z) < 0.5) continue;
          addPerson(x, z, r() * 6.28, "fish", { prop: "rod", hat: true });
          break;
        }
      }
      yield;
      // Cattle and goats grazing behind the houses
      if (r() < wc.village * 0.85 + wc.paddy * 0.55 + wc.char * 0.3) {
        for (let tries = 0; tries < 30; tries++) {
          const z = randZ(), side = r() < 0.5 ? -1 : 1, x = bank(z, side, riverHalfWidth(z) + 25 + r() * 90);
          if (!onLand(x, z) || fieldAt(x, z)) continue;
          const goat = r() < 0.3;
          c.herds.push(makeHerd(folk, { count: goat ? 3 + Math.floor(r() * 3) : 2 + Math.floor(r() * 3), home: { x, z }, radius: 13, kinds: goat ? GOAT_KINDS : COW_KINDS, seed: Math.floor(r() * 1e6), goat, speed: goat ? 0.8 : 0.6 }));
          break;
        }
      }
      // Egrets in the fields and the shallows
      const ne = Math.round(wc.paddy * 6 + wc.char * 5 + wc.village * 2);
      for (let i = 0, tries = 0; i < ne && tries < 80; tries++) {
        const z = randZ(), hw = riverHalfWidth(z), x = r() < 0.5 ? bank(z, r() < 0.5 ? -1 : 1, hw + 1 + r() * 120) : riverX(z) + (r() - 0.5) * 2 * hw;
        const y = heightAt(x, z);
        if (!(fieldAt(x, z) || (y > -0.25 && y < 0.35))) continue;
        const e = egret();
        e.g.position.set(x, Math.max(y, -0.1), z);
        e.g.rotation.y = r() * 6.28;
        e.g.scale.setScalar(1.1 + r() * 0.3);
        folk.add(e.g);
        c.egrets.push({ ...e, seed: r() * 50, turn: r() * 20 });
        i++;
      }
    }
    c.done = true;
  }

  function ensure(ci) {
    if (chunks.has(ci)) return;
    const c = { ci, group: new THREE.Group(), done: false, near: null, boats: [], folk: [], herds: [], egrets: [] };
    c.gen = gen(ci, c);
    scene.add(c.group);
    chunks.set(ci, c);
  }
  function dispose(c) {
    scene.remove(c.group);
    c.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if ((o.isMesh || o.isPoints) && o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    });
  }
  const wanted = (z) => {
    const b = Math.floor(z / CHUNK), span = Math.ceil(RANGE / CHUNK), list = [b];
    for (let k = 1; k <= span; k++) list.push(b + k, b - k);
    return list;
  };

  return {
    chunks,
    // Moored fishing boats near z, for crash checks
    obstacles(z) {
      const out = [], ci = Math.floor(z / CHUNK);
      for (let k = ci - 1; k <= ci + 1; k++) {
        const c = chunks.get(k);
        if (c) for (const b of c.boats) out.push({ x: b.x, z: b.z, heading: b.group.rotation.y, half: 3.7 * b.group.scale.x, radius: 1.0 * b.group.scale.x });
      }
      return out;
    },
    // Build everything around z right away (while the loading screen is up)
    prime(z, radius = RANGE) {
      for (const ci of wanted(z)) {
        if (Math.abs((ci + 0.5) * CHUNK - z) > radius) continue;
        ensure(ci);
        const c = chunks.get(ci);
        while (!c.done) c.gen.next();
      }
    },
    update(dt, t, env, boatPos, camera, amp, budgetMs = 5) {
      const list = wanted(boatPos.z);
      list.forEach(ensure);
      // Build the nearest unfinished chunks, a few steps per frame
      const t0 = performance.now();
      for (const ci of list) {
        const c = chunks.get(ci);
        while (!c.done && performance.now() - t0 < budgetMs) {
          const s = performance.now();
          c.gen.next();
          const d = performance.now() - s; c.steps = (c.steps || 0) + 1;
          if (d > (c.maxStep || 0)) { c.maxStep = d; c.maxStepAt = c.steps; } // for profiling
        }
        if (performance.now() - t0 >= budgetMs) break;
      }
      const indoors = !(env.day > 0.32 && env.rain < 0.4);
      for (const [ci, c] of chunks) {
        const dz = Math.abs((ci + 0.5) * CHUNK - camera.position.z);
        if (dz > KEEP) { dispose(c); chunks.delete(ci); continue; }
        if (c.near) c.near.visible = dz < NEAR;
        for (const b of c.boats) {
          // Moored boats ride the waves, swinging a little on their anchor line
          const y = waveHeight(b.x, b.z, t, amp);
          b.group.position.y = y - 0.08;
          b.group.rotation.y = b.heading + Math.sin(t * 0.12 + b.ph) * 0.3;
          b.body.rotation.set(Math.sin(t * 1.1 + b.ph) * 0.04 * (0.3 + amp), 0, Math.sin(t * 0.9 + b.ph) * 0.07 * (0.3 + amp));
          if (dz < NEAR) pose(b.man, env.rain > 0.5 ? "sit" : "fish", t, b.ph);
        }
        if (!c.done || dz > NEAR) continue;
        c.folkGroup.visible = !indoors;
        if (indoors) continue;
        for (const f of c.folk) {
          const bd = Math.hypot(boatPos.x - f.x, boatPos.z - f.z);
          f.p.waving = bd < 24 && f.kind !== "bend";
          const want = f.p.waving ? Math.atan2(boatPos.x - f.x, boatPos.z - f.z) : f.rot;
          let d = ((want - f.p.root.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          f.p.root.rotation.y += d * Math.min(1, dt * 2);
          pose(f.p, f.kind, t, f.ph);
        }
        for (const h of c.herds) updateHerd(h, dt, t);
        if (c.egrets.length) updateEgrets(c.egrets, dt, t);
      }
    },
  };
}
