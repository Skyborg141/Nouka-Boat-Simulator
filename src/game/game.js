// The game layer: title menu, delivery levels, coins, the boatyard, saving and loading.
// main.js runs the world; this decides what you're doing in it.
import * as THREE from "three";
import { BOATS, UPGRADES, boatById, boatStats, upgradeCost, levelDef, rankOf, newProfile, writeSlot, readSlot, deleteSlot, exportProfile, importProfile, SLOTS } from "./data.js";
import { createHazards } from "./hazards.js";
import { riverX, riverHalfWidth, heightAt } from "../world.js";
import { WEATHERS } from "../atmosphere.js";

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function createGame({ scene, T, boat, atmo, audio, teleport, setWeatherUI, showWeatherBar, setCam, chunks, graphics }) {
  const GFX_LABEL = { low: "Low", medium: "Medium", high: "High" };
  const gfxBtn = () => btn("gfx", `🎨 Graphics: ${GFX_LABEL[graphics.get()]}`, "ghost");
  const hazards = createHazards(scene, { T, audio });
  let profile = readSlot("auto");
  let mode = "title";           // title · brief · play · free · pause · result · sunk · quit
  let paused = false, pauseFrom = null;
  let level = null, run = null; // the level being played and how it's going
  let shakeAmt = 0, hurtAmt = 0;
  const menu = $("menu"), panel = $("menu-panel");

  // ---------------------------------------------------------------- Menus
  function show(html, cls = "") {
    panel.className = "panel glass " + cls;
    panel.innerHTML = html;
    menu.classList.add("show");
    panel.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", (e) => { audio.start(); audio.sfx("click"); act(b.dataset.act, b.dataset, e); }));
  }
  function hide() { menu.classList.remove("show"); }
  const btn = (act, label, extra = "", data = "") => `<button class="mbtn ${extra}" data-act="${act}" ${data}>${label}</button>`;
  const coinsTag = () => (profile ? `<span class="coins">🪙 ${fmt(profile.coins)}</span>` : "");

  function title() {
    mode = "title"; paused = false; level = null;
    $("dock-marker").classList.remove("show");
    hazards.clear(); boat.setCargo(null);
    $("game-hud").classList.remove("show");
    showWeatherBar(false);
    setCam("orbit", true);
    const has = !!profile;
    show(`
      <div class="logo">🛶</div>
      <h1>Nouka: Boat Simulator</h1>
      <p class="sub">${has ? `${esc(rankOf(profile.level))} · Level ${profile.level} · 🪙 ${fmt(profile.coins)} · ${esc(boatById(profile.boat).name)}` : "You run contraband down Bengal's endless river for the gangs upstream. Outrun the police and coast guard, and dodge rival gangs, crocodiles and tornadoes."}</p>
      <div class="stack">
        ${btn("play", has ? `▶ Continue · Level ${profile.level}` : "▶ Play", "primary")}
        ${has ? btn("new", "✦ New game") : ""}
        ${btn("free", "🌊 Free roam")}
        ${btn("yard", "⚓ Boatyard")}
        ${btn("load", "📂 Load game")}
        ${has ? btn("save", "💾 Save game") : ""}
        ${gfxBtn()}
        ${btn("quit", "⏻ Quit game", "ghost")}
      </div>`, "title");
  }

  function brief(n) {
    if (!profile) profile = newProfile();
    mode = "brief";
    const d = levelDef(n), st = boatStats(profile.boat, profile.upg[profile.boat]);
    const w = WEATHERS[d.weather], ch = d.change ? WEATHERS[d.change.to] : null;
    const pay = Math.round(d.reward * st.cargo);
    const tags = [
      d.hazards.police && `🚨 ${d.hazards.police} police / coast guard boats`,
      d.hazards.grenades && `💣 ${d.hazards.grenades} rival gang grenadiers`,
      d.hazards.crocs && `🐊 ${d.hazards.crocs} crocodiles`,
      (d.weather === "storm" || d.change?.to === "storm") && "🌪 tornadoes in the storm",
    ].filter(Boolean);
    show(`
      <div class="eyebrow">Level ${n} · ${esc(rankOf(n))}</div>
      <h2>Run the goods to ${esc(d.place)}</h2>
      <p class="sub">${n === 1 ? "Your first job for the gang upstream. " : ""}Smuggle ${d.qty} ${esc(d.cargo.name)} ${(d.km).toFixed(1)} km downstream. Your buyer is waiting at the ghat: stop inside the golden ring to hand over the goods.</p>
      <div class="facts">
        <div><b>Weather</b><span>${w.icon} ${w.label}${ch && ch !== w ? ` → may turn ${ch.icon} ${ch.label}` : ""}</span></div>
        <div><b>Dangers</b><span>${tags.length ? tags.join(" · ") : "a quiet stretch… mostly"}</span></div>
        <div><b>Payment</b><span>🪙 ${fmt(pay)}${st.cargo !== 1 ? ` (×${st.cargo} cargo)` : ""} + bonus for a fast, clean run</span></div>
        <div><b>Your boat</b><span>${esc(st.name)} · hull ${st.hull} · ${(st.speed * 1.94).toFixed(0)} kn</span></div>
      </div>
      <div class="row">${btn("start", "▶ Start", "primary", `data-n="${n}"`)}${btn("yard", "⚓ Boatyard")}${btn("title", "Back", "ghost")}</div>`);
  }

  function startLevel(n) {
    level = levelDef(n);
    const st = boatStats(profile.boat, profile.upg[profile.boat]);
    boat.setSpec(st);
    const x = waterAt(level.start, -4);
    boat.reset(x, level.start, 0);
    boat.setCargo(level.cargo.kind, 8, level.cargo.color);
    teleport(level.start);
    atmo.setWeather(level.weather); Object.assign(atmo.env.cur, WEATHERS[level.weather]); setWeatherUI(level.weather);
    hazards.setup(level);
    run = { t: 0, coins: 0, unload: 0, changed: false, sunkT: 0, hits: 0 };
    mode = "play"; paused = false;
    hide();
    showWeatherBar(false);
    setCam("chase", true);
    $("game-hud").classList.add("show");
    toast(`Level ${n}: run the goods to ${level.place}`);
  }

  function startFree() {
    if (!profile) profile = newProfile();
    level = null; run = null;
    hazards.clear();
    boat.setSpec(boatStats(profile.boat, profile.upg[profile.boat]));
    boat.setCargo(null);
    if (boat.state.dead) boat.reset(waterAt(boat.state.z, -4), boat.state.z, 0);
    else Object.assign(boat.state, { hull: boat.state.maxHull });
    mode = "free"; paused = false;
    hide();
    showWeatherBar(true);
    setCam("chase", true);
    $("game-hud").classList.remove("show");
  }

  function waterAt(z, lat) {
    for (let i = 0; i < 20; i++) { const x = riverX(z) + lat - i * Math.sign(lat || 1) * 0.5; if (heightAt(x, z) < -1.2) return x; }
    return riverX(z);
  }

  function deliver() {
    const st = boatStats(profile.boat, profile.upg[profile.boat]);
    const base = Math.round(level.reward * st.cargo);
    const hullPct = boat.state.hull / boat.state.maxHull;
    const hullBonus = Math.round(base * 0.5 * hullPct);
    const fast = run.t <= level.par ? Math.round(base * 0.25) : 0;
    const total = base + hullBonus + fast;
    profile.coins += total;
    profile.stats.delivered++; profile.stats.earned += total + run.coins; profile.stats.km += level.km;
    const first = level.n >= profile.level;
    profile.level = Math.max(profile.level, level.n + 1);
    profile.best = Math.max(profile.best, level.n);
    writeSlot("auto", profile);
    boat.setCargo(null);
    audio.sfx("deliver");
    mode = "result";
    $("game-hud").classList.remove("show"); $("dock-marker").classList.remove("show");
    show(`
      <div class="eyebrow">Level ${level.n} complete</div>
      <h2>Drop made at ${esc(level.place)}!</h2>
      <div class="bill">
        <div><span>Payment for the goods${st.cargo !== 1 ? ` (×${st.cargo} cargo)` : ""}</span><b>🪙 ${fmt(base)}</b></div>
        <div><span>Hull bonus (${Math.round(hullPct * 100)}% intact)</span><b>🪙 ${fmt(hullBonus)}</b></div>
        <div><span>Speed bonus ${fast ? `(under ${Math.round(level.par)} s)` : `(beat ${Math.round(level.par)} s next time)`}</span><b>🪙 ${fmt(fast)}</b></div>
        <div><span>Coins picked up on the way</span><b>🪙 ${fmt(run.coins)}</b></div>
        <div class="tot"><span>Total earned</span><b>🪙 ${fmt(total + run.coins)}</b></div>
      </div>
      <p class="sub">${first && rankOf(level.n + 1) !== rankOf(level.n) ? `Promoted to <b>${esc(rankOf(level.n + 1))}</b>! ` : ""}You have 🪙 ${fmt(profile.coins)}. Progress autosaved.</p>
      <div class="row">${btn("next", `▶ Level ${level.n + 1}`, "primary")}${btn("yard", "⚓ Boatyard")}${btn("save", "💾 Save")}${btn("title", "Menu", "ghost")}</div>`);
  }

  function sunk() {
    profile.stats.sank++;
    writeSlot("auto", profile);
    mode = "sunk";
    $("game-hud").classList.remove("show"); $("dock-marker").classList.remove("show");
    show(`
      <div class="eyebrow">Level ${level.n}</div>
      <h2>Your boat sank</h2>
      <p class="sub">The goods are at the bottom of the river, but the ${fmt(run.coins)} coins you picked up are safe. Tip: a tougher boat or a hull upgrade helps, and so does not ramming the banks. Watch for the red lines and rings.</p>
      <div class="row">${btn("retry", "↻ Retry", "primary")}${btn("yard", "⚓ Boatyard")}${btn("title", "Menu", "ghost")}</div>`);
  }

  function pause() {
    if (!["play", "free"].includes(mode)) return;
    pauseFrom = mode; mode = "pause"; paused = true;
    $("dock-marker").classList.remove("show");
    show(`
      <h2>Paused</h2>
      <div class="stack">
        ${btn("resume", "▶ Resume", "primary")}
        ${btn("save", "💾 Save game")}
        ${btn("load", "📂 Load game")}
        ${pauseFrom === "play" ? btn("retry", "↻ Restart level") : ""}
        ${btn("title", "☰ Main menu")}
        ${gfxBtn()}
        ${btn("quit", "⏻ Quit game", "ghost")}
      </div>`);
  }
  function resume() { mode = pauseFrom || "free"; paused = false; hide(); }

  // ---- Boatyard: buy boats, pick one, upgrade it ----
  let yardBack = "title";
  function yard(back) {
    if (!profile) profile = newProfile();
    if (back) yardBack = back;
    const prevMode = mode;
    if (prevMode !== "yard") yardBack = back || (["result", "sunk", "brief"].includes(prevMode) ? prevMode : "title");
    mode = "yard";
    const maxOf = { speed: 15, handling: 1.5, hull: 300, armor: 0.6, cargo: 1.7 };
    const bar = (label, v, max, txt) => `<div class="stat"><span>${label}</span><i><em style="width:${Math.min(100, (v / max) * 100)}%"></em></i><b>${txt}</b></div>`;
    const cards = BOATS.map((b) => {
      const own = profile.owned.includes(b.id), sel = profile.boat === b.id;
      const s = boatStats(b.id, profile.upg[b.id] || {});
      const action = sel ? `<span class="badge">Sailing</span>` : own ? btn("select", "Sail this boat", "small", `data-id="${b.id}"`)
        : btn("buy", `Buy · 🪙 ${fmt(b.price)}`, `small ${profile.coins >= b.price ? "primary" : "off"}`, `data-id="${b.id}"`);
      let upg = "";
      if (own) {
        const u = profile.upg[b.id] || (profile.upg[b.id] = { engine: 0, hull: 0, armor: 0 });
        upg = `<div class="upg">${UPGRADES.map((g) => {
          const lv = u[g.key], cost = lv < 3 ? upgradeCost(b, lv) : 0;
          return `<div title="${esc(g.desc)}"><span>${g.name}</span><i>${[0, 1, 2].map((k) => `<em class="${k < lv ? "on" : ""}"></em>`).join("")}</i>${lv < 3 ? btn("upg", `+ 🪙 ${fmt(cost)}`, `tiny ${profile.coins >= cost ? "" : "off"}`, `data-id="${b.id}" data-k="${g.key}"`) : "<b>max</b>"}</div>`;
        }).join("")}</div>`;
      }
      return `<div class="boat ${sel ? "sel" : ""}">
        <div class="bh"><h3>${esc(b.name)}</h3>${action}</div>
        <p>${esc(b.desc)}</p>
        ${bar("Speed", s.speed, maxOf.speed, `${(s.speed * 1.94).toFixed(0)} kn`)}
        ${bar("Handling", s.handling, maxOf.handling, s.handling.toFixed(2))}
        ${bar("Hull", s.hull, maxOf.hull, s.hull)}
        ${bar("Armour", s.armor, maxOf.armor, `${Math.round(s.armor * 100)}%`)}
        ${bar("Cargo pay", b.cargo, maxOf.cargo, `×${b.cargo}`)}
        ${upg}
      </div>`;
    }).join("");
    show(`<div class="yardhead"><h2>⚓ Boatyard</h2>${coinsTag()}</div>
      <div class="boats">${cards}</div>
      <div class="row">${btn("yardback", yardBack === "brief" || yardBack === "result" || yardBack === "sunk" ? "← Back" : "← Menu", "primary")}</div>`, "wide");
    previewBoat();
  }
  function previewBoat() { if (mode === "yard" || mode === "title") { boat.setSpec(boatStats(profile.boat, profile.upg[profile.boat])); } }

  // ---- Save / load slots ----
  // A slot waiting for "are you sure?" before it's deleted
  let confirmDel = null;
  function slotRow(id, label, info, kind, p) {
    if (p && confirmDel === String(id)) {
      const name = id === "auto" ? "the autosave" : `slot ${id}`;
      return `<div class="slot confirm"><div class="sn">${label}</div><div class="si"><b>Delete ${name}?</b><small>This save will be gone for good.</small></div>${btn("delyes", "Delete", "small danger", `data-slot="${id}"`)}${btn("delno", "Cancel", "small ghost")}</div>`;
    }
    const act = kind === "save"
      ? (id === "auto" ? "" : btn("dosave", p ? "Overwrite" : "Save here", "small primary", `data-slot="${id}"`))
      : p ? btn("doload", "Load", "small primary", `data-slot="${id}"`) : "";
    const del = p ? btn("del", "Delete", "small del", `data-slot="${id}"`) : "";
    return `<div class="slot"><div class="sn">${label}</div><div class="si">${info}</div>${act || "<span></span>"}${del || "<span></span>"}</div>`;
  }
  function slots(kind) {
    // Re-drawing the same menu (after saving or deleting) keeps where Back returns to
    const from = mode === kind ? slotsFrom : mode;
    mode = kind;
    const rows = [];
    for (let i = 1; i <= SLOTS; i++) {
      const p = readSlot(i);
      const info = p ? `<b>Level ${p.level}</b> · ${esc(rankOf(p.level))} · 🪙 ${fmt(p.coins)} · ${esc(boatById(p.boat).name)}<small>${new Date(p.savedAt || p.created).toLocaleString()}</small>` : `<span class="empty">Empty slot</span>`;
      rows.push(slotRow(i, i, info, kind, p));
    }
    const auto = readSlot("auto");
    if (auto) rows.unshift(slotRow("auto", "A", `<b>Autosave · Level ${auto.level}</b> · 🪙 ${fmt(auto.coins)} · ${esc(boatById(auto.boat).name)}<small>${new Date(auto.savedAt || auto.created).toLocaleString()}</small>`, kind, auto));
    show(`<h2>${kind === "save" ? "💾 Save game" : "📂 Load game"}</h2>
      <p class="sub">${kind === "save" ? "Saves your level, coins, boats and upgrades in this browser." : "Pick a save to continue from."}</p>
      <div class="slots">${rows.join("")}</div>
      <div class="row">
        ${kind === "save" ? btn("export", "⬇ Download save file") : `<label class="mbtn">⬆ Load from file<input type="file" id="import" accept=".json,application/json" hidden></label>`}
        ${btn("slotback", "← Back", "ghost", `data-from="${from}"`)}
      </div>`);
    slotsFrom = from;
    const inp = $("import");
    if (inp) inp.onchange = () => { const f = inp.files[0]; if (f) importProfile(f).then((p) => { profile = p; writeSlot("auto", p); toast("Save file loaded"); title(); }).catch(() => toast("That isn't a Nouka save file")); };
  }
  let slotsFrom = "title";
  function backFromSlots() {
    if (slotsFrom === "pause") { mode = "pause"; pause2(); }
    else if (slotsFrom === "result") { mode = "result"; title(); }
    else title();
  }
  function pause2() { mode = pauseFrom; pause(); }

  function quit() {
    if (profile) writeSlot("auto", profile);
    mode = "quit"; paused = true;
    hazards.clear();
    $("game-hud").classList.remove("show");
    show(`<div class="logo">🛶</div><h2>Thanks for playing</h2>
      <p class="sub">Your progress is in the autosave. You can close this tab now.</p>
      <div class="row">${btn("title", "Back to the menu", "primary")}</div>`, "title");
    try { window.close(); } catch { /* browsers only let scripts close windows they opened */ }
  }

  function act(a, d) {
    switch (a) {
      case "play": brief(profile ? profile.level : 1); break;
      case "new":
        if (d.confirm !== "1" && profile && profile.level > 1) { const b = panel.querySelector('[data-act="new"]'); b.dataset.confirm = "1"; b.textContent = "Start over? Click again (save first to keep progress)"; return; }
        profile = newProfile(); brief(1); break;
      case "start": startLevel(Number(d.n)); break;
      case "next": brief(profile.level); break;
      case "retry": startLevel(level.n); break;
      case "free": startFree(); break;
      case "yard": yard(); break;
      case "yardback": if (yardBack === "brief") brief(profile.level); else if (yardBack === "result" || yardBack === "sunk") brief(yardBack === "sunk" && level ? level.n : profile.level); else title(); break;
      case "buy": { const b = boatById(d.id); if (profile.coins < b.price) { toast(`You need 🪙 ${fmt(b.price - profile.coins)} more`); return; }
        profile.coins -= b.price; profile.owned.push(b.id); profile.boat = b.id; profile.upg[b.id] = { engine: 0, hull: 0, armor: 0 }; audio.sfx("buy"); writeSlot("auto", profile); yard(); break; }
      case "select": profile.boat = d.id; writeSlot("auto", profile); yard(); break;
      case "upg": { const b = boatById(d.id), u = profile.upg[b.id], cost = upgradeCost(b, u[d.k]);
        if (profile.coins < cost) { toast(`You need 🪙 ${fmt(cost - profile.coins)} more`); return; }
        profile.coins -= cost; u[d.k]++; audio.sfx("buy"); writeSlot("auto", profile); yard(); break; }
      case "save": if (!profile) profile = newProfile(); confirmDel = null; slots("save"); break;
      case "load": confirmDel = null; slots("load"); break;
      case "dosave": confirmDel = null; if (writeSlot(d.slot, profile)) { toast(`Saved to slot ${d.slot}`); slots("save"); } else toast("Couldn't save: this browser is blocking storage"); break;
      case "doload": { const p = readSlot(d.slot); if (p) { profile = p; writeSlot("auto", p); toast(d.slot === "auto" ? "Autosave loaded" : `Loaded slot ${d.slot}`); title(); } break; }
      // Delete asks first: the row turns into "Delete slot N?  [Delete] [Cancel]"
      case "del": confirmDel = String(d.slot); slots(mode === "save" ? "save" : "load"); break;
      case "delno": confirmDel = null; slots(mode === "save" ? "save" : "load"); break;
      case "delyes": {
        deleteSlot(d.slot); confirmDel = null;
        toast(d.slot === "auto" ? "Autosave deleted" : `Slot ${d.slot} deleted`);
        slots(mode === "save" ? "save" : "load"); break; }
      case "export": exportProfile(profile); break;
      case "slotback": backFromSlots(); break;
      case "resume": resume(); break;
      case "title": title(); break;
      case "quit": quit(); break;
      case "gfx": {
        const order = ["low", "medium", "high"], next = order[(order.indexOf(graphics.get()) + 1) % 3];
        graphics.set(next); toast(`Graphics: ${GFX_LABEL[next]}`);
        if (mode === "pause") { mode = pauseFrom; pause(); } else title();
        break;
      }
    }
  }

  let toastT = null;
  function toast(text) {
    const el = $("toast");
    el.textContent = text; el.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // ---------------------------------------------------------------- Crashes
  // Closest points between two segments in the water plane (stern-to-bow lines of two boats)
  function segSeg(ax, az, bx, bz, cx, cz, dx, dz) {
    const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz;
    const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz, d = ux * wx + uz * wz, e = vx * wx + vz * wz;
    const D = a * c - b * b;
    let sN, sD = D, tN, tD = D;
    if (D < 1e-6) { sN = 0; sD = 1; tN = e; tD = c; } else { sN = b * e - c * d; tN = a * e - b * d; if (sN < 0) { sN = 0; tN = e; tD = c; } else if (sN > sD) { sN = sD; tN = e + b; tD = c; } }
    if (tN < 0) { tN = 0; sN = Math.min(Math.max(-d, 0), a); sD = a; } else if (tN > tD) { tN = tD; sN = Math.min(Math.max(b - d, 0), a); sD = a; }
    const sc = Math.abs(sN) < 1e-9 ? 0 : sN / sD, tc = Math.abs(tN) < 1e-9 ? 0 : tN / tD;
    return [ax + sc * ux, az + sc * uz, cx + tc * vx, cz + tc * vz];
  }
  // Boats can't pass through each other: push apart, bounce, and hurt on hard hits (land rams come from the boat itself)
  function collide(hurts) {
    const st = boat.state, f = boat.forward, P = boat.size;
    const obs = [...hazards.obstacles(), ...(chunks ? chunks.obstacles(st.z) : [])];
    for (const o of obs) {
      if (Math.abs(o.z - st.z) > 20 || Math.abs(o.x - st.x) > 20) continue;
      const ox = Math.sin(o.heading), oz = Math.cos(o.heading);
      const [px, pz, qx, qz] = segSeg(st.x - f.x * P.half, st.z - f.z * P.half, st.x + f.x * P.half, st.z + f.z * P.half,
        o.x - ox * o.half, o.z - oz * o.half, o.x + ox * o.half, o.z + oz * o.half);
      let nx = px - qx, nz = pz - qz;
      const d = Math.hypot(nx, nz), R = P.radius + o.radius;
      if (d >= R) continue;
      if (d > 1e-6) { nx /= d; nz /= d; } else { nx = -f.x; nz = -f.z; }
      const overlap = R - d, share = o.ref ? 0.6 : 1;
      st.x += nx * overlap * share; st.z += nz * overlap * share;
      if (o.ref) { o.ref.x -= nx * overlap * 0.4; o.ref.z -= nz * overlap * 0.4; }
      const vx = f.x * st.speed + st.ext.x - (o.vx || 0), vz = f.z * st.speed + st.ext.z - (o.vz || 0);
      const closing = -(vx * nx + vz * nz);
      if (closing <= 0) continue;
      const into = -(f.x * nx + f.z * nz);
      st.speed *= into > 0.3 ? -0.25 : 0.6;
      st.ext.x += nx * closing * 0.7; st.ext.z += nz * closing * 0.7;
      st.spin += (Math.random() - 0.5) * closing * 0.15;
      if (o.ref) { o.ref.bump.x -= nx * closing * 0.6; o.ref.bump.z -= nz * closing * 0.6; }
      if (closing > 1.6 && st.crashCD <= 0) { st.crash = Math.max(st.crash || 0, closing); st.crashCD = 0.6; st.crashAt = { x: (px + qx) / 2, z: (pz + qz) / 2 }; }
    }
    // Any crash this frame (into a boat, the bank or a sandbar)
    if (st.crash > 0) {
      const v = st.crash, at = st.crashAt || { x: st.x + f.x * P.half, z: st.z + f.z * P.half };
      audio.sfx("crash", Math.min(1.2, 0.3 + v / 8));
      hazards.debris(at.x, 0.6, at.z, Math.round(6 + v * 2));
      shakeAmt = Math.max(shakeAmt, Math.min(0.9, 0.15 + v * 0.06));
      if (hurts) {
        const got = boat.damage((v - 1.6) * 4.2);
        hurtAmt = Math.min(1, hurtAmt + 0.25 + got * 0.02);
        if (got > 1) toast(`Crash! −${Math.round(got)} hull`);
        if (boat.state.dead && run.sunkT === 0) { run.sunkT = 0.001; audio.sfx("sink"); }
      }
      st.crash = 0; st.crashAt = null;
    }
  }

  // ---------------------------------------------------------------- Playing a level
  const proj = new THREE.Vector3();
  function update(dt, t, { env, amp, camera }) {
    if (profile && (mode === "play" || mode === "free")) profile.playTime += dt;
    const playing = mode === "play" && level;
    const res = hazards.update(dt, t, {
      boat, env, amp, camera, active: playing && !paused,
      stormy: atmo.env.weather === "storm" && env.wind > 0.55,
      hit: (amount, kind, continuous) => {
        const got = boat.damage(amount);
        hurtAmt = Math.min(1, hurtAmt + (continuous ? got * 0.08 : 0.35 + got * 0.02));
        shakeAmt = Math.max(shakeAmt, continuous ? 0.25 : Math.min(0.8, 0.2 + got * 0.03));
        if (!continuous) { run.hits++; profile.stats.hits++; if (kind === "bite") profile.stats.bites++; }
        if (boat.state.dead && run.sunkT === 0) { run.sunkT = 0.001; audio.sfx("sink"); toast("You're sinking!"); }
      },
      coin: (n) => { profile.coins += n; run.coins += n; },
      shake: (a) => { shakeAmt = Math.max(shakeAmt, a); },
    });
    if (dt > 0) collide(mode === "play" && !boat.state.dead);
    hurtAmt = Math.max(0, hurtAmt - dt * 1.6);
    shakeAmt = Math.max(0, shakeAmt - dt * 1.8);
    $("hurt").style.opacity = hurtAmt.toFixed(3);
    if (!playing) return;

    const st = boat.state;
    run.t += dt;
    if (run.sunkT > 0) { run.sunkT += dt; if (run.sunkT > 3.5) sunk(); }
    // The weather turns part-way through some levels
    const prog = Math.max(0, Math.min(1, (st.z - level.start) / level.dist));
    if (level.change && !run.changed && prog > level.change.at) { run.changed = true; atmo.setWeather(level.change.to); setWeatherUI(level.change.to); toast(`The weather is turning: ${WEATHERS[level.change.to].label}`); }
    // Unloading at the ghat: stop inside the ring
    const dock = hazards.dock;
    let note = res.warn;
    if (dock && !st.dead) {
      const d = Math.hypot(st.x - dock.x, st.z - dock.z);
      if (d < 7.6) {
        if (Math.abs(st.speed) < 3) { run.unload += dt / 1.6; note = `📦 Unloading… ${Math.round(Math.min(1, run.unload) * 100)}%`; if (run.unload >= 1) { deliver(); return; } }
        else { run.unload = Math.max(0, run.unload - dt); note = note || "🛑 Slow down to unload (S to brake)"; }
      } else run.unload = 0;
      // Marker over the ghat on screen
      proj.set(dock.x, 7, dock.z).project(camera);
      const mk = $("dock-marker"), behind = proj.z > 1;
      let sx = (proj.x * 0.5 + 0.5) * innerWidth, sy = (-proj.y * 0.5 + 0.5) * innerHeight;
      if (behind) { sx = innerWidth - sx; sy = innerHeight - 40; }
      sx = Math.max(60, Math.min(innerWidth - 60, sx)); sy = Math.max(110, Math.min(innerHeight - 90, sy));
      mk.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
      mk.textContent = `${behind ? "↩" : "▼"} ${level.place} · ${d > 1000 ? (d / 1000).toFixed(2) + " km" : Math.round(d) + " m"}`;
      mk.classList.toggle("show", !st.dead);
    }
    // HUD
    const hp = st.hull / st.maxHull;
    $("gh-level").textContent = `Level ${level.n} · ${level.place}`;
    $("gh-coins").textContent = `🪙 ${fmt(profile.coins)}`;
    $("gh-hull").style.width = `${Math.max(0, hp * 100)}%`;
    $("gh-hull").className = hp < 0.3 ? "low" : hp < 0.6 ? "mid" : "";
    $("gh-hulltxt").textContent = `Hull ${Math.ceil(st.hull)} / ${st.maxHull}`;
    $("gh-goal").textContent = `${level.qty} ${level.cargo.name} · ${Math.max(0, (level.dest - st.z) / 1000).toFixed(2)} km to go · ${Math.floor(run.t / 60)}:${String(Math.floor(run.t % 60)).padStart(2, "0")}`;
    const w = $("gh-warn");
    w.textContent = note || "";
    w.classList.toggle("show", !!note);
    w.classList.toggle("danger", !!res.warn && note === res.warn);
  }

  function setPausedKey() { if (mode === "pause") resume(); else if (mode === "play" || mode === "free") pause(); else if (mode === "yard" || mode === "save" || mode === "load") act(mode === "yard" ? "yardback" : "slotback", {}); }
  $("btn-pause").onclick = () => { audio.start(); setPausedKey(); };

  return {
    title, update, hazards, pause: setPausedKey, toast,
    start(n) { if (!profile) profile = newProfile(); startLevel(n); },
    free() { startFree(); },
    previewSpec(id) { boat.setSpec(boatStats(id, {})); }, // for screenshots
    get mode() { return mode; },
    // Simulation stops while a menu covers a level or free roam
    get frozen() { return paused || mode === "quit" || (["brief", "result", "sunk", "yard", "save", "load"].includes(mode) && level !== null && mode !== "brief"); },
    // A menu screen is up (title, pause, boatyard, save/load, results…)
    get menuOpen() { return menu.classList.contains("show"); },
    get canSteer() { return (mode === "play" || mode === "free") && !paused; },
    get weatherFree() { return mode === "free"; },
    get shake() { return shakeAmt; },
    get hazards() { return hazards; },
    get profile() { return profile; },
  };
}
