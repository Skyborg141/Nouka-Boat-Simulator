// Ambient sound made on the fly with Web Audio (no sound files):
// rain, wind, thunder, water lapping, crickets at night, birdsong by day and the boat's engine.
export function createAudio() {
  let ctx = null, master = null, on = true;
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
    src.connect(f).connect(gain).connect(master);
    src.start();
    return { gain, f };
  }

  function start() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = on ? 0.8 : 0;
    master.connect(ctx.destination);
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
    osc.connect(am).connect(cg).connect(master);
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
    ef.connect(chop).connect(eg).connect(master);
    eng.start(); eng2.start(); beat.start();
    g.engine = { gain: eg, eng, eng2, beat, ef };
  }

  function chirp() {
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), gg = ctx.createGain();
    const f0 = 2200 + Math.random() * 1800;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.5), t + 0.08);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.16);
    gg.gain.setValueAtTime(0, t); gg.gain.linearRampToValueAtTime(0.05, t + 0.02); gg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(gg).connect(master); o.start(t); o.stop(t + 0.2);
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
    src.connect(f).connect(gg).connect(master); src.start(t); src.stop(t + 4.2);
  }

  let chirpT = 0;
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
    g.wind.f.frequency.setTargetAtTime(250 + env.wind * 500 + Math.sin(ctx.currentTime * 0.5) * 120 * env.wind, ctx.currentTime, 0.5);
    s(g.wind, 0.05 + env.wind * 0.45);
    s(g.water, 0.08 + Math.min(Math.abs(boatSpeed), 7) * 0.03 + env.wave * 0.1);
    s(g.crickets, env.night * (1 - env.rain) * (1 - env.wind) * 0.025);
    // Birds sing on calm, dry days
    chirpT -= dt;
    const birdy = env.day * (1 - env.rain) * (1 - env.wind * 0.8);
    if (chirpT <= 0) { chirpT = 0.25 + Math.random() * 2.5; if (Math.random() < birdy * 0.7) { chirp(); if (Math.random() < 0.5) setTimeout(chirp, 120); } }
  }

  return {
    start, update, thunder,
    toggle() { on = !on; if (master) master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.1); return on; },
    get on() { return on; },
  };
}
