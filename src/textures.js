// Every texture is painted in code at startup (no image files to download).
import * as THREE from "three";
import { fbm, noise2, rng, clamp } from "./noise.js";

function canvas(size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c;
}

function toTexture(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// Fill a canvas pixel by pixel: fn(u, v) → [r, g, b, a?] in 0..255
function paint(size, fn) {
  const c = canvas(size);
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = fn(x / size, y / size, x, y);
      const i = (y * size + x) * 4;
      d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = p.length > 3 ? p[3] : 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export function makeTextures() {
  const T = {};

  // ---- Grass: tiling greens with blade strokes ----
  {
    const S = 512, P = 8;
    const c = paint(S, (u, v) => {
      const n = fbm(u * P, v * P, { octaves: 5, seed: 3, period: P });
      const m = fbm(u * P * 4, v * P * 4, { octaves: 3, seed: 9, period: P * 4 });
      const base = mix([52, 92, 28], [104, 140, 44], n);
      return mix(base, [70, 110, 30], m * 0.5).map((x) => clamp(x * (0.85 + m * 0.3), 0, 255));
    });
    const ctx = c.getContext("2d");
    const r = rng(11);
    for (let i = 0; i < 9000; i++) {
      const x = r() * S, y = r() * S, len = 3 + r() * 9, ang = -Math.PI / 2 + (r() - 0.5) * 0.9;
      const g = 90 + r() * 90;
      ctx.strokeStyle = `rgba(${40 + r() * 50},${g},${20 + r() * 30},${0.35 + r() * 0.4})`;
      ctx.lineWidth = 0.6 + r() * 0.9;
      for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {
        ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.lineTo(x + ox + Math.cos(ang) * len, y + oy + Math.sin(ang) * len); ctx.stroke();
      }
    }
    T.grass = toTexture(c);
  }

  // ---- River bank mud / silt ----
  {
    const S = 512, P = 6;
    const c = paint(S, (u, v) => {
      const n = fbm(u * P, v * P, { octaves: 5, seed: 21, period: P });
      const w = fbm(u * P * 5, v * P * 5, { octaves: 2, seed: 4, period: P * 5 });
      const pebble = noise2(u * 64, v * 64, 7, 64) > 0.82 ? 0.25 : 0;
      return mix([92, 70, 46], [150, 120, 82], n).map((x) => clamp(x * (0.8 + w * 0.35) + pebble * 60, 0, 255));
    });
    T.mud = toTexture(c);
  }

  // ---- Tree bark ----
  {
    const S = 256;
    const c = paint(S, (u, v) => {
      const streak = fbm(u * 18, v * 3, { octaves: 4, seed: 31, period: 0 });
      const n = fbm(u * 6, v * 6, { octaves: 4, seed: 32 });
      const k = 0.55 + streak * 0.6 + n * 0.2;
      return [clamp(78 * k, 0, 255), clamp(58 * k, 0, 255), clamp(40 * k, 0, 255)];
    });
    T.bark = toTexture(c);
  }

  // ---- Leaf cluster (alpha) for broadleaf trees ----
  {
    const S = 512;
    const c = canvas(S);
    const ctx = c.getContext("2d");
    const r = rng(41);
    for (let i = 0; i < 230; i++) {
      const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * S * 0.42;
      const x = S / 2 + Math.cos(a) * rad, y = S / 2 + Math.sin(a) * rad;
      const L = 18 + r() * 26, W = L * (0.38 + r() * 0.12);
      const g = 70 + r() * 90, shade = 0.6 + (1 - rad / (S * 0.42)) * 0.5;
      ctx.save(); ctx.translate(x, y); ctx.rotate(r() * Math.PI * 2);
      ctx.fillStyle = `rgb(${(20 + r() * 40) * shade},${g * shade},${(15 + r() * 25) * shade})`;
      ctx.beginPath(); ctx.ellipse(0, 0, L / 2, W / 2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(200,230,150,${0.25 * shade})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-L / 2, 0); ctx.lineTo(L / 2, 0); ctx.stroke();
      ctx.restore();
    }
    T.leaves = toTexture(c, { repeat: false });
  }

  // ---- Palm frond (alpha): rib along the middle with leaflets ----
  {
    const S = 512;
    const c = canvas(S);
    const ctx = c.getContext("2d");
    const r = rng(51);
    ctx.strokeStyle = "rgb(120,110,50)"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
    for (let i = 0; i < 60; i++) {
      const x = 20 + (i / 60) * (S - 30);
      const len = Math.sin((i / 60) * Math.PI) * S * 0.45 + 20;
      for (const side of [-1, 1]) {
        ctx.strokeStyle = `rgb(${40 + r() * 30},${100 + r() * 60},${30 + r() * 20})`;
        ctx.lineWidth = 3 + r() * 2;
        ctx.beginPath(); ctx.moveTo(x, S / 2);
        ctx.quadraticCurveTo(x + len * 0.25, S / 2 + side * len * 0.5, x + len * 0.35, S / 2 + side * len * 0.95);
        ctx.stroke();
      }
    }
    T.frond = toTexture(c, { repeat: false });
  }

  // ---- Corrugated tin roof (with rust) + matching bump map ----
  {
    const S = 256;
    const rust = (u, v) => fbm(u * 5, v * 5, { octaves: 4, seed: 61, period: 5 });
    const c = paint(S, (u, v) => {
      const ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 16);
      const k = rust(u, v);
      const metal = mix([120, 126, 130], [170, 176, 180], ridge);
      return k > 0.55 ? mix(metal, [130, 72, 40], clamp((k - 0.55) * 4, 0, 0.85)) : metal;
    });
    T.tin = toTexture(c);
    const b = paint(S, (u) => { const ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 16); const g = ridge * 255; return [g, g, g]; });
    T.tinBump = toTexture(b, { srgb: false });
  }

  // ---- Mud-plaster wall ----
  {
    const S = 256, P = 4;
    const c = paint(S, (u, v) => {
      const n = fbm(u * P, v * P, { octaves: 5, seed: 71, period: P });
      const crack = Math.abs(fbm(u * P * 3, v * P * 3, { octaves: 3, seed: 72, period: P * 3 }) - 0.5) < 0.012 ? 0.75 : 1;
      return mix([168, 128, 90], [205, 170, 125], n).map((x) => x * crack);
    });
    T.wall = toTexture(c);
  }

  // ---- Wooden planks (boat, jetty, door) ----
  {
    const S = 256;
    const c = paint(S, (u, v) => {
      const plank = Math.floor(v * 8);
      const grain = fbm(u * 3 + plank * 7.1, v * 40, { octaves: 3, seed: 81 });
      const tone = 0.75 + noise2(plank * 3.3, 0.5, 82) * 0.4;
      const gap = (v * 8) % 1 < 0.06 ? 0.45 : 1;
      return [112 * tone * (0.8 + grain * 0.4) * gap, 76 * tone * (0.8 + grain * 0.4) * gap, 44 * tone * (0.8 + grain * 0.4) * gap];
    });
    T.wood = toTexture(c);
  }

  // ---- Woven bamboo mat (boat canopy, fences) ----
  {
    const S = 256, N = 16;
    const c = paint(S, (u, v) => {
      const cu = Math.floor(u * N), cv = Math.floor(v * N);
      const over = (cu + cv) % 2 === 0;
      const t = over ? (u * N) % 1 : (v * N) % 1;
      const shade = 0.75 + 0.25 * Math.sin(t * Math.PI);
      const n = noise2(u * 80, v * 80, 91, 80) * 0.15;
      const base = over ? [196, 160, 96] : [168, 130, 72];
      return base.map((x) => clamp(x * (shade + n), 0, 255));
    });
    T.mat = toTexture(c);
  }

  // ---- Straw (haystack) ----
  {
    const S = 256;
    const c = paint(S, (u, v) => { const n = fbm(u * 4, v * 4, { octaves: 3, seed: 95, period: 4 }); return mix([170, 130, 50], [220, 184, 90], n); });
    const ctx = c.getContext("2d"); const r = rng(96);
    for (let i = 0; i < 2500; i++) {
      ctx.strokeStyle = `rgba(${200 + r() * 55},${160 + r() * 60},${60 + r() * 40},.6)`; ctx.lineWidth = 1;
      const x = r() * S, y = r() * S, a = (r() - 0.5) * 1.2 + Math.PI / 2, l = 6 + r() * 14;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    T.straw = toTexture(c);
  }

  // ---- Water detail normal map (tiling, from noise slopes) ----
  {
    const S = 256, P = 8;
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = fbm((x / S) * P, (y / S) * P, { octaves: 4, seed: 101, period: P });
    const data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const l = h[y * S + ((x - 1 + S) % S)], r = h[y * S + ((x + 1) % S)];
      const d = h[((y - 1 + S) % S) * S + x], u = h[((y + 1) % S) * S + x];
      let nx = (l - r) * 6, ny = (d - u) * 6, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      const i = (y * S + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255; data[i + 1] = (ny * 0.5 + 0.5) * 255; data[i + 2] = (nz * 0.5 + 0.5) * 255; data[i + 3] = 255;
    }
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    T.waterNormal = t;
  }
  {
    // Tiling cloud cover, used to drift cloud shadows across the land and water
    const S = 256, P = 4;
    const data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const v = fbm((x / S) * P, (y / S) * P, { octaves: 5, seed: 333, period: P });
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(255, v * 255)); data[i + 3] = 255;
    }
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    T.clouds = t;
  }

  // ---- Soft round sprite (glows, fireflies, foam) ----
  {
    const S = 64;
    const c = canvas(S); const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    T.dot = toTexture(c, { repeat: false });
  }

  return T;
}
