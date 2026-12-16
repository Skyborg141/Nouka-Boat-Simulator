// Game data: the boats you can buy, their upgrades, the delivery levels, and save files.
import { rng } from "../noise.js";

// ---------------------------------------------------------------- Boats
// speed: top speed in m/s · accel: how fast it gets there · handling: turning
// hull: hit points · armor: share of damage it shrugs off · cargo: reward multiplier
export const BOATS = [
  { id: "dingi", name: "Dingi Nouka", price: 0, desc: "Your family's wooden engine boat. Reliable, nothing fancy.",
    speed: 8.5, accel: 1, handling: 1, hull: 100, armor: 0, cargo: 1, look: { canopy: "chhoi" } },
  { id: "sampan", name: "Sampan", price: 350, desc: "Light and nimble with a low canopy. Turns on a coin, but can't take many hits.",
    speed: 9.8, accel: 1.3, handling: 1.35, hull: 85, armor: 0, cargo: 0.9, look: { len: 0.9, beam: 0.92, paint: 0xd29a6a, canopy: "low" } },
  { id: "panshi", name: "Panshi", price: 900, desc: "Big cargo boat with a long canopy. Slow to turn, sturdy, pays well.",
    speed: 8.2, accel: 0.8, handling: 0.8, hull: 170, armor: 0.1, cargo: 1.5, look: { len: 1.35, beam: 1.3, paint: 0x9a7a5a, canopy: "long" } },
  { id: "balam", name: "Balam", price: 1800, desc: "Long racing hull painted in river colours. Fast and tough.",
    speed: 10.8, accel: 1.1, handling: 1.05, hull: 150, armor: 0.15, cargo: 1.2, look: { len: 1.45, beam: 1.05, paint: 0x9cc4f0, canopy: "chhoi", bands: [0xe0b030, 0xc0302a] } },
  { id: "trawler", name: "River Trawler", price: 3500, desc: "Steel-plated work boat with a wheelhouse. Shrugs off bullets.",
    speed: 8.8, accel: 0.75, handling: 0.75, hull: 280, armor: 0.35, cargo: 1.7, look: { len: 1.55, beam: 1.5, paint: 0x8cc8a8, cabin: true } },
  { id: "speedboat", name: "Speedboat", price: 6000, desc: "Fibreglass hull and an outboard. Outruns anything on the river.",
    speed: 15, accel: 1.8, handling: 1.45, hull: 120, armor: 0.05, cargo: 1.1, look: { len: 1.0, beam: 1.15, paint: 0xf2f2ee, gloss: true, screen: true, outboard: true } },
];
export const boatById = (id) => BOATS.find((b) => b.id === id) || BOATS[0];

// Three upgrade tracks per boat, 3 levels each
export const UPGRADES = [
  { key: "engine", name: "Engine", desc: "+7% top speed, +10% acceleration per level" },
  { key: "hull", name: "Hull", desc: "+18% hull strength per level" },
  { key: "armor", name: "Armour", desc: "+6% damage blocked per level" },
];
export const upgradeCost = (boat, level) => Math.round((Math.max(boat.price, 300) * [0.3, 0.6, 1.0][level]) / 10) * 10; // cost of the next level
export function boatStats(id, upg = {}) {
  const b = boatById(id), e = upg.engine || 0, h = upg.hull || 0, a = upg.armor || 0;
  return {
    id, name: b.name, look: b.look, cargo: b.cargo,
    speed: b.speed * (1 + 0.07 * e), accel: b.accel * (1 + 0.1 * e), handling: b.handling,
    hull: Math.round(b.hull * (1 + 0.18 * h)), armor: Math.min(0.6, b.armor + 0.06 * a),
  };
}

// ---------------------------------------------------------------- Levels
const PLACES = ["Shonapur", "Kalibari", "Madhabpur", "Haripur", "Tetulia", "Mohonganj", "Char Kukri", "Bhairab", "Nodirpar", "Chandpur",
  "Goalondo", "Aricha", "Daulatdia", "Sirajganj", "Bhola", "Hatiya", "Kuakata", "Barishal", "Jhalokathi", "Mongla"];
// The story: you run contraband down the river for the gangs upstream
export const CARGO = [
  { name: "taped bricks of hash", kind: "brick", color: 0xa8865a },
  { name: "bags of pills", kind: "sack", color: 0xdfe3e6 },
  { name: "bales of hemp", kind: "bale", color: 0x6f8040 },
  { name: "crates of smuggled guns", kind: "crate", color: 0x6a6f5a },
  { name: "barrels of bootleg liquor", kind: "barrel", color: 0x7a4a2a },
  { name: "packets of powder", kind: "brick", color: 0x3c4038 },
]
const WEATHER_PLAN = ["sunny", "cloudy", "monsoon", "fog", "storm", "monsoon", "storm"];
export const RANKS = [[1, "Errand Runner"], [3, "Courier"], [6, "Smuggler"], [10, "River Boss"], [15, "Kingpin of the Padma"]];
export const rankOf = (level) => RANKS.filter(([l]) => level >= l).pop()[1];

export const levelDistance = (n) => Math.round(Math.min(900 + (n - 1) * 320, 5200) / 50) * 50;
// Each level starts where the last delivery ended: the journey goes on downstream
export function levelStart(n) {
  let z = 18;
  for (let k = 1; k < n; k++) z += levelDistance(k) + 60;
  return z;
}

export function levelDef(n) {
  const r = rng(n * 977 + 3);
  const dist = levelDistance(n), start = levelStart(n);
  let weather = n <= WEATHER_PLAN.length ? WEATHER_PLAN[n - 1] : ["sunny", "cloudy", "fog", "monsoon", "storm", "storm"][Math.floor(r() * 6)];
  // From level 3 the weather may turn half-way
  let change = null;
  if (n >= 3 && r() < 0.55) change = { at: 0.35 + r() * 0.3, to: n >= 6 && r() < 0.5 ? "storm" : ["cloudy", "monsoon", "fog", "storm"][Math.floor(r() * 4)] };
  const cargo = CARGO[(n - 1) % CARGO.length];
  const km = dist / 1000;
  return {
    n, start, dist, dest: start + dist, km,
    place: PLACES[(n - 1) % PLACES.length] + (n > PLACES.length ? ` ${Math.ceil(n / PLACES.length)}` : "") + " Ghat",
    cargo, qty: 10 + n * 3, weather, change,
    hazards: {
      crocs: Math.round(Math.min(9, 1.6 + n * 0.6) * km),
      police: n >= 2 ? Math.max(1, Math.round(Math.min(3.2, 0.6 + n * 0.25) * km)) : 0,
      grenades: n >= 4 ? Math.round(Math.min(3, 0.4 + (n - 4) * 0.25) * km) : 0,
      coins: Math.round(km * 9),
    },
    dmg: { rifle: Math.min(14, 7 + n * 0.5), grenade: Math.min(40, 24 + n), bite: Math.min(26, 14 + n * 0.6), tornado: Math.min(26, 15 + n * 0.5) },
    aimTime: Math.max(0.85, 1.55 - n * 0.05),
    crocSpeed: Math.min(8.6, 6.2 + n * 0.18),
    policeSpeed: Math.min(10, 5.8 + n * 0.3),
    reward: Math.round((60 + n * 30 + km * 40) / 10) * 10,
    par: Math.round(dist / 5.5),
    side: n % 2 ? -1 : 1,
    seed: n * 7919 + 11,
  };
}

// ---------------------------------------------------------------- Save files
const KEY = "nouka.save.";
export const SLOTS = 3;
export function newProfile() {
  return {
    v: 1, level: 1, best: 0, coins: 0, owned: ["dingi"], boat: "dingi", upg: { dingi: { engine: 0, hull: 0, armor: 0 } },
    stats: { delivered: 0, earned: 0, sank: 0, km: 0, bites: 0, hits: 0 }, playTime: 0, created: Date.now(),
  };
}
function store() { try { return window.localStorage; } catch { return null; } }
export function writeSlot(slot, profile) {
  const s = store(); if (!s) return false;
  try { s.setItem(KEY + slot, JSON.stringify({ ...profile, savedAt: Date.now() })); return true; } catch { return false; }
}
export function readSlot(slot) {
  const s = store(); if (!s) return null;
  try { const p = JSON.parse(s.getItem(KEY + slot)); return valid(p) ? p : null; } catch { return null; }
}
export function deleteSlot(slot) { try { store()?.removeItem(KEY + slot); } catch { /* ignore */ } }
export function valid(p) {
  return p && p.v === 1 && Number.isFinite(p.level) && Number.isFinite(p.coins) && Array.isArray(p.owned) && typeof p.boat === "string";
}
// Save files can also be downloaded and loaded on another device
export function exportProfile(profile) {
  const blob = new Blob([JSON.stringify({ ...profile, savedAt: Date.now() }, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `nouka-save-level-${profile.level}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function importProfile(file) {
  return file.text().then((t) => { const p = JSON.parse(t); if (!valid(p)) throw new Error("Not a Nouka save file"); return p; });
}
