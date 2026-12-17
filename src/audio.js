import { gust } from "./windfield.js";
// Ambient sound made on the fly with Web Audio (no sound files):
// rain, wind, thunder, water lapping, crickets at night, birdsong by day and the boat's engine.
export function createAudio() {
  let ctx = null, master = null, on = true;
  // Two channels: the game world (engine, weather, river, animals, guns…) and the menus (button
  // clicks). The world channel fades out while a menu is open.
  let world = null, worldOn = true;
  const g = {};
  let noiseBuf = null, brownBuf = null;

  function noise(seconds, brown = false) {
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }
  function loop(buf, filterType, freq, q = 0.7) {
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(f).connect(gain).connect(world);
    src.start();
    return { gain, f };
  }

  function start() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = on ? 0.8 : 0;
    master.connect(ctx.destination);
    world = ctx.createGain(); world.gain.value = worldOn ? 1 : 0;
    world.connect(master);
    noiseBuf = noise(3); brownBuf = noise(4, true);
    g.rain = loop(noiseBuf, "bandpass", 2400, 0.5);
    g.rainLow = loop(brownBuf, "lowpass", 600);
    g.wind = loop(brownBuf, "lowpass", 380, 1.2);
    g.water = loop(brownBuf, "bandpass", 420, 1.5);
    // Crickets: a high tone chirping on and off
    const osc = ctx.createOscillator(); osc.frequency.value = 4300;
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 28; const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
    lfo.connect(lfoG).connect(am.gain);
    const cg = ctx.createGain(); cg.gain.value = 0;
    osc.connect(am).connect(cg).connect(world);
    osc.start(); lfo.start();
    g.crickets = { gain: cg, am };
    // Diesel long-tail engine: a buzzy low tone, chopped into putt-putt beats that speed up with the throttle
    const eng = ctx.createOscillator(); eng.type = "sawtooth"; eng.frequency.value = 46;
    const eng2 = ctx.createOscillator(); eng2.type = "square"; eng2.frequency.value = 23;
    const e2g = ctx.createGain(); e2g.gain.value = 0.35;
    const ef = ctx.createBiquadFilter(); ef.type = "lowpass"; ef.frequency.value = 320; ef.Q.value = 2;
    const chop = ctx.createGain(); chop.gain.value = 0.55;
    const beat = ctx.createOscillator(); beat.type = "square"; beat.frequency.value = 6;
    const beatG = ctx.createGain(); beatG.gain.value = 0.45;
    beat.connect(beatG).connect(chop.gain);
    const eg = ctx.createGain(); eg.gain.value = 0;
    eng.connect(ef); eng2.connect(e2g).connect(ef);
    ef.connect(chop).connect(eg).connect(world);
    eng.start(); eng2.start(); beat.start();
    g.engine = { gain: eg, eng, eng2, beat, ef };
    // Tornado: a deep roaring wind loop, silent until one is near
    g.tornado = loop(brownBuf, "bandpass", 160, 0.8);
    // Police siren: a two-tone wail, silent until a patrol boat is chasing you
    const sir = ctx.createOscillator(); sir.type = "sawtooth"; sir.frequency.value = 760;
    const two = ctx.createOscillator(); two.type = "square"; two.frequency.value = 0.9;
    const twoG = ctx.createGain(); twoG.gain.value = 140;
    two.connect(twoG).connect(sir.frequency);
    const sf = ctx.createBiquadFilter(); sf.type = "bandpass"; sf.frequency.value = 1100; sf.Q.value = 0.8;
    const sg = ctx.createGain(); sg.gain.value = 0;
    sir.connect(sf).connect(sg).connect(world);
    sir.start(); two.start();
    g.siren = { gain: sg };
  }

  // One-off sound effects for the game: gunfire, explosions, bites, coins…
  function burst(dur, type, freq, q, vol, at = 0, buf = noiseBuf) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    const gg = ctx.createGain(); gg.gain.setValueAtTime(vol, t); gg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(gg).connect(world); src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    return f;
  }
  function tone(freq, dur, type = "sine", vol = 0.2, at = 0, to = null, bus = world) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const gg = ctx.createGain(); gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(vol, t + 0.01); gg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gg).connect(bus); o.start(t); o.stop(t + dur + 0.05);
  }
  function sfx(kind, vol = 1) {
    if (!ctx || !on || vol < 0.02) return;
    vol = Math.min(vol, 1.2);
    switch (kind) {
      case "shot": burst(0.35, "highpass", 700, 0.5, 0.9 * vol); burst(0.18, "lowpass", 300, 1, 1.0 * vol, 0, brownBuf); break;
      case "whiz": { const f = burst(0.22, "bandpass", 3200, 4, 0.5 * vol); f.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + 0.22); break; }
      case "boom": { const f = burst(1.8, "lowpass", 900, 0.7, 1.6 * vol, 0, brownBuf); f.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + 1.6); tone(70, 0.9, "sine", 0.7 * vol, 0, 28); burst(0.9, "bandpass", 700, 0.6, 0.35 * vol, 0.05); break; }
      case "splash": burst(0.5, "lowpass", 1100, 0.8, 0.5 * vol); break;
      case "hit": burst(0.12, "bandpass", 1700, 2, 1.0 * vol); burst(0.25, "lowpass", 420, 1, 0.8 * vol, 0, brownBuf); tone(180, 0.12, "square", 0.08 * vol); break;
      case "bite": burst(0.06, "bandpass", 2400, 3, 1.0 * vol); burst(0.06, "bandpass", 2000, 3, 1.0 * vol, 0.1); tone(75, 0.45, "sawtooth", 0.25 * vol, 0.02, 55); break;
      case "coin": tone(1320, 0.12, "triangle", 0.18 * vol); tone(1760, 0.22, "triangle", 0.18 * vol, 0.07); break;
      case "deliver": [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, "triangle", 0.2 * vol, i * 0.11, null, master)); break;
      case "sink": tone(220, 1.8, "sawtooth", 0.12 * vol, 0, 55); burst(2.2, "lowpass", 500, 0.7, 0.6 * vol, 0, brownBuf); break;
      case "warn": tone(880, 0.09, "square", 0.06 * vol); tone(880, 0.09, "square", 0.06 * vol, 0.14); break;
      case "crash": burst(0.5, "lowpass", 380, 1, 1.4 * vol, 0, brownBuf); burst(0.22, "bandpass", 1300, 1.5, 1.0 * vol, 0.01); burst(0.15, "bandpass", 2600, 2, 0.6 * vol, 0.05); tone(60, 0.35, "sine", 0.6 * vol, 0, 35); break;
      // Menu sounds go straight to the master channel, so they still play while the world is silent
      case "click": tone(700, 0.05, "triangle", 0.12 * vol, 0, null, master); break;
      case "buy": tone(988, 0.1, "triangle", 0.15 * vol, 0, null, master); tone(1318, 0.25, "triangle", 0.15 * vol, 0.08, null, master); break;
    }
  }

  function chirp() {
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), gg = ctx.createGain();
    const f0 = 2200 + Math.random() * 1800;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.5), t + 0.08);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.16);
    gg.gain.setValueAtTime(0, t); gg.gain.linearRampToValueAtTime(0.05, t + 0.02); gg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(gg).connect(world); o.start(t); o.stop(t + 0.2);
  }

  function thunder(distance) {
    if (!ctx) return;
    const delay = Math.min(distance / 343, 2.5);
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = brownBuf;
    const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(140, t + 3);
    const gg = ctx.createGain();
    const loud = Math.max(0.35, 1.4 - distance / 400);
    gg.gain.setValueAtTime(0, t); gg.gain.linearRampToValueAtTime(loud, t + 0.06);
    gg.gain.exponentialRampToValueAtTime(loud * 0.4, t + 0.8); gg.gain.exponentialRampToValueAtTime(0.0001, t + 4);
    src.connect(f).connect(gg).connect(world); src.start(t); src.stop(t + 4.2);
  }

  let chirpT = 0, tornadoLevel = 0, sirenLevel = 0;
  function update(dt, env, boatSpeed, rpm = 0.25) {
    if (!ctx) return;
    const now = ctx.currentTime, E = g.engine;
    E.eng.frequency.setTargetAtTime(38 + rpm * 52, now, 0.25);
    E.eng2.frequency.setTargetAtTime(19 + rpm * 26, now, 0.25);
    E.beat.frequency.setTargetAtTime(4.5 + rpm * 9, now, 0.25);
    E.ef.frequency.setTargetAtTime(220 + rpm * 520, now, 0.25);
    E.gain.gain.setTargetAtTime(0.07 + rpm * 0.16, now, 0.3);
    const s = (p, v) => p.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.4); // p.gain is a GainNode
    s(g.rain, env.rain * 0.35);
    s(g.rainLow, env.rain * 0.4);
    // Gusts and tornado winds howl louder and higher
    const gw = Math.min(1, gust.speed / 50);
    g.wind.f.frequency.setTargetAtTime(250 + env.wind * 500 + gw * 700 + Math.sin(ctx.currentTime * 0.5) * 120 * env.wind, ctx.currentTime, 0.3);
    s(g.wind, 0.05 + env.wind * 0.45 + gw * 0.55);
    s(g.water, 0.08 + Math.min(Math.abs(boatSpeed), 7) * 0.03 + env.wave * 0.1);
    s(g.crickets, env.night * (1 - env.rain) * (1 - env.wind) * 0.025);
    s(g.tornado, tornadoLevel * 1.4);
    g.siren.gain.gain.setTargetAtTime(sirenLevel * 0.09, ctx.currentTime, 0.2);
    g.tornado.f.frequency.setTargetAtTime(120 + tornadoLevel * 220 + Math.sin(ctx.currentTime * 2.3) * 40 * tornadoLevel, ctx.currentTime, 0.3);
    // Birds sing on calm, dry days
    chirpT -= dt;
    const birdy = env.day * (1 - env.rain) * (1 - env.wind * 0.8);
    if (chirpT <= 0) { chirpT = 0.25 + Math.random() * 2.5; if (Math.random() < birdy * 0.7) { chirp(); if (Math.random() < 0.5) setTimeout(chirp, 120); } }
  }

  return {
    start, update, thunder, sfx,
    set tornado(v) { tornadoLevel = v; },
    set siren(v) { sirenLevel = v; },
    toggle() { on = !on; if (master) master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.1); return on; },
    get on() { return on; },
    get worldLevel() { return world ? world.gain.value : null; },
    // Silence the game world (not the menu clicks) while a menu is open
    setWorld(v) {
      if (v === worldOn) return;
      worldOn = v;
      if (world) world.gain.setTargetAtTime(v ? 1 : 0, ctx.currentTime, 0.12);
    },
  };
}
