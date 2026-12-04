// audio.js — fully procedural WebAudio: region ambience, adaptive boss music,
// and synthesized SFX. No external assets. Initialised on first user gesture.
const REGIONS = {
  hub: { drone: 55, filt: 220, wind: 0.05 },
  fields: { drone: 49, filt: 300, wind: 0.08 },
  cathedral: { drone: 43, filt: 180, wind: 0.04 },
  woods: { drone: 41, filt: 520, wind: 0.13 },
  pale: { drone: 37, filt: 640, wind: 0.17 },
  caves: { drone: 33, filt: 140, wind: 0.03 },
  secret: { drone: 65, filt: 820, wind: 0.06 },
  boss: { drone: 36, filt: 420, wind: 0.05 },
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
  }

  init() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(this.ctx.destination);
    this._startAmbient();
    this.started = true;
    this.setRegion(this.region);
  }
  resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); }

  _startAmbient() {
    const ctx = this.ctx;
    const bus = ctx.createGain(); bus.gain.value = 0.0; bus.connect(this.master);
    bus.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 4);
    this._ambientBus = bus;

    this.regionFilter = ctx.createBiquadFilter();
    this.regionFilter.type = "lowpass"; this.regionFilter.frequency.value = 220; this.regionFilter.Q.value = 3;
    this.regionFilter.connect(bus);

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

    const noise = this._noiseBuffer(4);
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 500; bp.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.05;
    src.connect(bp); bp.connect(this.windGain); this.windGain.connect(bus); src.start();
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
    // kick
    if (this._step % 2 === 0) this._noiseHit(t, 0.09, 0.5, 2600);
    // bass ostinato
    this._bassNote(t, pattern[this._step % pattern.length], 0.22);
    // offbeat hat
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
  swing(heavy = false) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.4);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(heavy ? 400 : 900, t);
    bp.frequency.exponentialRampToValueAtTime(heavy ? 120 : 300, t + 0.25);
    const g = ctx.createGain(); this._env(g, t, heavy ? 0.5 : 0.3, 0.02, heavy ? 0.3 : 0.18);
    src.connect(bp); bp.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.5);
  }
  hit(crit = false) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(crit ? 160 : 120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const og = ctx.createGain(); this._env(og, t, crit ? 0.7 : 0.5, 0.005, 0.18);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.25);
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.2);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1800;
    const g = ctx.createGain(); this._env(g, t, 0.35, 0.003, 0.12);
    src.connect(lp); lp.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.2);
  }
  block() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [1200, 1800, 2400].forEach((f) => {
      const o = ctx.createOscillator(); o.type = "square"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t, 0.12, 0.002, 0.15);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.2);
    });
  }
  roll() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.5);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(300, t); bp.frequency.linearRampToValueAtTime(700, t + 0.3);
    const g = ctx.createGain(); this._env(g, t, 0.25, 0.05, 0.35);
    src.connect(bp); bp.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.5);
  }
  heal() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [523, 659, 784].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.06, 0.18, 0.02, 0.5);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.06); o.stop(t + 0.7);
    });
  }
  fire() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuffer(0.6);
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(900, t + 0.5); bp.Q.value = 1.5;
    const g = ctx.createGain(); this._env(g, t, 0.4, 0.03, 0.5);
    src.connect(bp); bp.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.7);
  }
  magic() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [880, 1320, 1760].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.03, 0.12, 0.01, 0.4);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.03); o.stop(t + 0.6);
    });
  }
  levelup() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [392, 523, 659, 784, 1046].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.08, 0.2, 0.02, 0.6);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.08); o.stop(t + 0.9);
    });
  }
  secret() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(1200, t + 1.2);
    const g = ctx.createGain(); this._env(g, t, 0.3, 0.2, 1.4);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 1.8);
  }
  death() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = "sawtooth";
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(30, t + 1.6);
    const g = ctx.createGain(); this._env(g, t, 0.5, 0.05, 1.8);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 600;
    o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); o.stop(t + 2);
  }
  pickup() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [660, 990].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + i * 0.08, 0.2, 0.01, 0.3);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.08); o.stop(t + 0.5);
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
    o.connect(lp); lp.connect(g); g.connect(this.master);
    o.start(t); lfo.start(t); o.stop(t + 1.6); lfo.stop(t + 1.6);
  }
}