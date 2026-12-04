// audio.js — fully procedural WebAudio: rich region ambience with reverb,
// evolving pads, distant random events, adaptive boss music, and SFX.
// No external assets. Initialised on first user gesture.
const REGIONS = {
  hub:       { drone: 55, filt: 240, wind: 0.05, wet: 0.22, pad: [110, 164.8, 220],    event: 9,  bright: 0.5 },
  fields:    { drone: 49, filt: 320, wind: 0.09, wet: 0.16, pad: [98, 146.8, 196],     event: 7,  bright: 0.6 },
  cathedral: { drone: 43, filt: 190, wind: 0.04, wet: 0.5,  pad: [87.3, 130.8, 174.6], event: 8,  bright: 0.3 },
  woods:     { drone: 41, filt: 540, wind: 0.14, wet: 0.3,  pad: [82.4, 123.5, 164.8], event: 5,  bright: 0.7 },
  pale:      { drone: 37, filt: 680, wind: 0.18, wet: 0.42, pad: [73.4, 110, 146.8],   event: 5,  bright: 0.8 },
  caves:     { drone: 33, filt: 150, wind: 0.03, wet: 0.62, pad: [65.4, 98, 130.8],    event: 6,  bright: 0.2 },
  secret:    { drone: 65, filt: 860, wind: 0.06, wet: 0.55, pad: [130.8, 196, 261.6],  event: 4,  bright: 0.9 },
  boss:      { drone: 36, filt: 440, wind: 0.05, wet: 0.35, pad: [73.4, 110, 146.8],   event: 99, bright: 0.4 },
};
const BASS = {
  warden: [36, 36, 43, 36, 41, 36, 43, 46],
  king: [33, 33, 40, 33, 36, 33, 40, 45],
  seraph: [49, 52, 49, 47, 49, 52, 56, 52],
};

export class AudioEngine {
  constructor() {
    this.ctx = null; this.master = null; this.enabled = true; this.started = false;
    this.region = "hub";
    this._bossTimer = null; this._step = 0; this.bossKind = null;
    this._eventTimer = null;
    this._pads = [];
  }

  init() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(this.ctx.destination);

    // dry + reverb buses
    this.dry = this.ctx.createGain(); this.dry.gain.value = 1; this.dry.connect(this.master);
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this._impulse(3.2, 2.5);
    this.wet = this.ctx.createGain(); this.wet.gain.value = 0.22;
    this.reverb.connect(this.wet); this.wet.connect(this.master);

    this._startAmbient();
    this.started = true;
    this.setRegion(this.region);
    this._scheduleEvent();
  }
  resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); }

  _impulse(seconds, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _startAmbient() {
    const ctx = this.ctx;
    const bus = ctx.createGain(); bus.gain.value = 0.0; bus.connect(this.dry);
    bus.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 4);
    this._ambientBus = bus;

    this.regionFilter = ctx.createBiquadFilter();
    this.regionFilter.type = "lowpass"; this.regionFilter.frequency.value = 240; this.regionFilter.Q.value = 3;
    this.regionFilter.connect(bus);
    // send ambient to reverb too
    const send = ctx.createGain(); send.gain.value = 0.5;
    this.regionFilter.connect(send); send.connect(this.reverb);

    this.droneOscs = [];
    [1, 1.005, 1.5].forEach((mul, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? "triangle" : "sawtooth";
      o.frequency.value = 55 * mul;
      const g = ctx.createGain(); g.gain.value = i === 2 ? 0.12 : 0.2;
      o.connect(g); g.connect(this.regionFilter); o.start();
      this.droneOscs.push({ o, mul });
    });

    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05;
    const lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg); lg.connect(this.regionFilter.frequency); lfo.start();

    // wind layer
    const noise = this._noiseBuffer(4);
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 500; bp.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.05;
    src.connect(bp); bp.connect(this.windGain); this.windGain.connect(bus); src.start();
    // slow wind gust LFO
    const wlfo = ctx.createOscillator(); wlfo.frequency.value = 0.07;
    const wg = ctx.createGain(); wg.gain.value = 0.03; wlfo.connect(wg); wg.connect(this.windGain.gain); wlfo.start();

    // evolving pad (3 detuned oscillators through a slow filter)
    this.padFilter = ctx.createBiquadFilter(); this.padFilter.type = "lowpass";
    this.padFilter.frequency.value = 800; this.padFilter.Q.value = 1;
    this.padGain = ctx.createGain(); this.padGain.gain.value = 0.0;
    this.padFilter.connect(this.padGain); this.padGain.connect(this.dry);
    const psend = ctx.createGain(); psend.gain.value = 0.8; this.padGain.connect(psend); psend.connect(this.reverb);
    this.padGain.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 6);
    [0, 1, 2].forEach((i) => {
      const o = ctx.createOscillator(); o.type = i === 1 ? "triangle" : "sine";
      o.frequency.value = 110 * (i + 1);
      o.detune.value = (i - 1) * 6;
      const g = ctx.createGain(); g.gain.value = 0.33;
      o.connect(g); g.connect(this.padFilter); o.start();
      this._pads.push(o);
    });
    // pad shimmer
    const plfo = ctx.createOscillator(); plfo.frequency.value = 0.09;
    const pg = ctx.createGain(); pg.gain.value = 260; plfo.connect(pg); pg.connect(this.padFilter.frequency); plfo.start();
  }

  setRegion(id) {
    this.region = id;
    if (!this.ctx || !this.regionFilter) return;
    const cfg = REGIONS[id] || REGIONS.hub;
    const t = this.ctx.currentTime;
    this.regionFilter.frequency.cancelScheduledValues(t);
    this.regionFilter.frequency.linearRampToValueAtTime(cfg.filt, t + 1.5);
    this.droneOscs.forEach(({ o, mul }) => {
      o.frequency.cancelScheduledValues(t);
      o.frequency.linearRampToValueAtTime(cfg.drone * mul, t + 1.5);
    });
    this.windGain.gain.linearRampToValueAtTime(cfg.wind, t + 1.5);
    this.wet.gain.linearRampToValueAtTime(cfg.wet, t + 1.5);
    this._pads.forEach((o, i) => {
      o.frequency.cancelScheduledValues(t);
      o.frequency.linearRampToValueAtTime(cfg.pad[i % cfg.pad.length], t + 2.0);
    });
    this._regionCfg = cfg;
  }

  // ---- distant random ambience events ----
  _scheduleEvent() {
    if (this._eventTimer) clearTimeout(this._eventTimer);
    const cfg = this._regionCfg || REGIONS.hub;
    const base = cfg.event || 8;
    const wait = (base * (0.6 + Math.random() * 0.9)) * 1000;
    this._eventTimer = setTimeout(() => {
      if (this.ctx && this.enabled) this._distantEvent(cfg);
      this._scheduleEvent();
    }, wait);
  }
  _distantEvent(cfg) {
    const ctx = this.ctx, t = ctx.currentTime;
    const kind = Math.random();
    if (kind < 0.4) {
      // distant bell / chime
      const f = 220 + Math.random() * 400;
      [1, 2.01, 2.99].forEach((m, i) => {
        const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f * m;
        const g = ctx.createGain(); this._env(g, t + i * 0.02, 0.05 / (i + 1), 0.02, 2.4);
        o.connect(g); g.connect(this.reverb); g.connect(this.dry); o.start(t); o.stop(t + 3);
      });
    } else if (kind < 0.7) {
      // low creak / groan
      const o = ctx.createOscillator(); o.type = "sawtooth";
      o.frequency.setValueAtTime(60 + Math.random() * 40, t);
      o.frequency.linearRampToValueAtTime(40 + Math.random() * 30, t + 1.4);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 300;
      const g = ctx.createGain(); this._env(g, t, 0.08, 0.3, 1.6);
      o.connect(lp); lp.connect(g); g.connect(this.reverb); g.connect(this.dry); o.start(t); o.stop(t + 2.2);
    } else {
      // ember pop / fire crackle
      const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.15);
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1200 + Math.random() * 1800; bp.Q.value = 2;
      const g = ctx.createGain(); this._env(g, t, 0.06, 0.005, 0.14);
      src.connect(bp); bp.connect(g); g.connect(this.dry); g.connect(this.reverb); src.start(t); src.stop(t + 0.2);
    }
  }

  // ---- adaptive boss music ----
  startBossMusic(kind) {
    this.bossKind = kind;
    if (!this.ctx || this._bossTimer) return;
    this._step = 0;
    const bpm = kind === "seraph" ? 150 : kind === "king" ? 120 : 132;
    const interval = (60 / bpm / 2) * 1000;
    this._bossTimer = setInterval(() => this._bossStep(), interval);
  }
  stopBossMusic() { if (this._bossTimer) { clearInterval(this._bossTimer); this._bossTimer = null; } this.bossKind = null; }
  _bossStep() {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const pattern = BASS[this.bossKind] || BASS.warden;
    if (this._step % 2 === 0) this._noiseHit(t, 0.09, 0.5, 2600);
    this._bassNote(t, pattern[this._step % pattern.length], 0.22);
    if (this._step % 4 === 2) this._noiseHit(t, 0.04, 0.25, 1400);
    this._step++;
  }
  _noiseHit(t, dur, peak, freq) {
    const src = this.ctx.createBufferSource(); src.buffer = this._noiseBuffer(dur + 0.05);
    const f = this.ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8;
    const g = this.ctx.createGain(); this._env(g, t, peak, 0.005, dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur + 0.1);
  }
  _bassNote(t, freq, dur) {
    const o = this.ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = freq;
    const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 300;
    const g = this.ctx.createGain(); this._env(g, t, 0.3, 0.01, dur);
    o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.1);
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  _env(node, t0, peak, attack, decay) {
    node.gain.cancelScheduledValues(t0);
    node.gain.setValueAtTime(0.0001, t0);
    node.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  // ---- SFX ----
  _out(node, wetAmt = 0.2) {
    node.connect(this.dry);
    if (this.reverb) { const s = this.ctx.createGain(); s.gain.value = wetAmt; node.connect(s); s.connect(this.reverb); }
  }
  swing(heavy = false) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.4);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(heavy ? 400 : 900, t);
    bp.frequency.exponentialRampToValueAtTime(heavy ? 120 : 300, t + 0.25);
    const g = ctx.createGain(); this._env(g, t, heavy ? 0.5 : 0.3, 0.02, heavy ? 0.3 : 0.18);
    src.connect(bp); bp.connect(g); this._out(g, 0.15); src.start(t); src.stop(t + 0.5);
  }
  hit(crit = false) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(crit ? 160 : 120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const og = ctx.createGain(); this._env(og, t, crit ? 0.7 : 0.5, 0.005, 0.18);
    o.connect(og); this._out(og, 0.12); o.start(t); o.stop(t + 0.25);
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.2);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1800;
    const g = ctx.createGain(); this._env(g, t, 0.35, 0.003, 0.12);
    src.connect(lp); lp.connect(g); this._out(g, 0.1); src.start(t); src.stop(t + 0.2);
  }
  block() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [1200, 1800, 2400].forEach((f) => {
      const o = ctx.createOscillator(); o.type = "square"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t, 0.12, 0.002, 0.15);
      o.connect(g); this._out(g, 0.2); o.start(t); o.stop(t + 0.2);
    });
  }
  roll() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.5);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(300, t); bp.frequency.linearRampToValueAtTime(700, t + 0.3);
    const g = ctx.createGain(); this._env(g, t, 0.25, 0.05, 0.35);
    src.connect(bp); bp.connect(g); this._out(g, 0.1); src.start(t); src.stop(t + 0.5);
  }
  heal() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [523, 659, 784].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.06, 0.18, 0.02, 0.5);
      o.connect(g); this._out(g, 0.4); o.start(t + i * 0.06); o.stop(t + 0.7);
    });
  }
  fire() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.6);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(900, t + 0.5); bp.Q.value = 1.5;
    const g = ctx.createGain(); this._env(g, t, 0.4, 0.03, 0.5);
    src.connect(bp); bp.connect(g); this._out(g, 0.2); src.start(t); src.stop(t + 0.7);
  }
  magic() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [880, 1320, 1760].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.03, 0.12, 0.01, 0.4);
      o.connect(g); this._out(g, 0.5); o.start(t + i * 0.03); o.stop(t + 0.6);
    });
  }
  levelup() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [392, 523, 659, 784, 1046].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.08, 0.2, 0.02, 0.6);
      o.connect(g); this._out(g, 0.5); o.start(t + i * 0.08); o.stop(t + 0.9);
    });
  }
  secret() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(1200, t + 1.2);
    const g = ctx.createGain(); this._env(g, t, 0.3, 0.2, 1.4);
    o.connect(g); this._out(g, 0.7); o.start(t); o.stop(t + 1.8);
  }
  death() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sawtooth";
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(30, t + 1.6);
    const g = ctx.createGain(); this._env(g, t, 0.5, 0.05, 1.8);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600;
    o.connect(lp); lp.connect(g); this._out(g, 0.4); o.start(t); o.stop(t + 2);
  }
  pickup() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [660, 990].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.08, 0.2, 0.01, 0.3);
      o.connect(g); this._out(g, 0.3); o.start(t + i * 0.08); o.stop(t + 0.5);
    });
  }
  roar() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sawtooth";
    o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(50, t + 1.2);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 22;
    const lg = ctx.createGain(); lg.gain.value = 30; lfo.connect(lg); lg.connect(o.frequency);
    const g = ctx.createGain(); this._env(g, t, 0.55, 0.1, 1.4);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 400;
    o.connect(lp); lp.connect(g); this._out(g, 0.5);
    o.start(t); lfo.start(t); o.stop(t + 1.6); lfo.stop(t + 1.6);
  }
}