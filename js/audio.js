// audio.js — fully procedural WebAudio: ambient drone + synthesized SFX.
// No external assets required. Initialised on first user gesture.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.started = false;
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
  }

  resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); }

  _startAmbient() {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0.0;
    bus.connect(this.master);
    bus.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 4);

    // Low drone: two detuned saws through a lowpass.
    const filt = ctx.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.value = 220;
    filt.Q.value = 3;
    filt.connect(bus);

    [55, 55.4, 82.5].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? "triangle" : "sawtooth";
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = i === 2 ? 0.12 : 0.2;
      o.connect(g); g.connect(filt); o.start();
    });

    // Slow LFO on filter for movement.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain); lfoGain.connect(filt.frequency); lfo.start();

    // Airy wind: filtered noise.
    const noise = this._noiseBuffer(4);
    const src = ctx.createBufferSource();
    src.buffer = noise; src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 500; bp.Q.value = 0.7;
    const ng = ctx.createGain(); ng.gain.value = 0.05;
    src.connect(bp); bp.connect(ng); ng.connect(bus); src.start();

    this._ambientBus = bus;
  }

  _noiseBuffer(seconds) {
    const ctx = this.ctx;
    const len = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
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
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.4);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(heavy ? 400 : 900, t);
    bp.frequency.exponentialRampToValueAtTime(heavy ? 120 : 300, t + 0.25);
    const g = ctx.createGain();
    this._env(g, t, heavy ? 0.5 : 0.3, 0.02, heavy ? 0.3 : 0.18);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.5);
  }

  hit(crit = false) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // thump
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(crit ? 160 : 120, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const og = ctx.createGain();
    this._env(og, t, crit ? 0.7 : 0.5, 0.005, 0.18);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.25);
    // crunch
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(0.2);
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