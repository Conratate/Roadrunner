// Synthesised sound: a 125cc four-stroke single (one power pulse every two revs),
// intake/exhaust roar under load, wind, tyre scrub, and landing thuds.
// No recordings: this is an approximation built from oscillators and filtered noise.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // Engine: a narrow pulse train (the "thump") rich in harmonics.
    const N = 40, re = new Float32Array(N), im = new Float32Array(N), duty = 0.18;
    for (let k = 1; k < N; k++) { re[k] = (Math.sin(Math.PI * k * duty) / k) * Math.exp(-k * 0.06); im[k] = 0; }
    const wave = ctx.createPeriodicWave(re, im);
    this.osc = ctx.createOscillator(); this.osc.setPeriodicWave(wave);
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'sawtooth';
    // Uneven firing: a slow wobble on pitch makes idle lumpy like a real single.
    const lfo = ctx.createOscillator(); lfo.frequency.value = 6.3;
    this.lfoGain = ctx.createGain(); this.lfoGain.gain.value = 1.5;
    lfo.connect(this.lfoGain); this.lfoGain.connect(this.osc.frequency); this.lfoGain.connect(this.osc2.frequency);
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.2); }
    shaper.curve = curve;
    this.eFilter = ctx.createBiquadFilter(); this.eFilter.type = 'lowpass'; this.eFilter.Q.value = 2.5;
    this.body = ctx.createBiquadFilter(); this.body.type = 'peaking'; this.body.frequency.value = 140; this.body.gain.value = 6; this.body.Q.value = 1;
    this.eGain = ctx.createGain(); this.eGain.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    this.osc.connect(shaper); this.osc2.connect(g2).connect(shaper);
    shaper.connect(this.eFilter).connect(this.body).connect(this.eGain).connect(this.master);

    // Noise source shared by intake roar, wind and tyre scrub.
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = (type, f, q) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(flt).connect(g).connect(this.master);
      src.start();
      return { flt, g };
    };
    this.intake = noise('bandpass', 300, 1.2);
    this.wind = noise('lowpass', 500, 0.5);
    this.scrub = noise('bandpass', 900, 0.8);
    this.noiseBuf = buf;

    this.osc.start(); this.osc2.start(); lfo.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  update({ rpm, throttle, speed, slip, dirt, running, redline }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.03;
    const fire = rpm / 120; // power strokes per second for a four-stroke single
    this.osc.frequency.setTargetAtTime(fire, t, k);
    this.osc2.frequency.setTargetAtTime(fire * 0.5, t, k);
    this.lfoGain.gain.setTargetAtTime(rpm < 2200 ? 2.2 : 0.4, t, 0.2);
    const load = running ? 0.35 + 0.65 * throttle : 0;
    this.eFilter.frequency.setTargetAtTime(300 + rpm * 0.18 + throttle * 1400, t, k);
    this.eGain.gain.setTargetAtTime(running ? 0.22 + 0.3 * load : 0, t, 0.05);
    this.intake.flt.frequency.setTargetAtTime(180 + rpm * 0.12, t, k);
    this.intake.g.gain.setTargetAtTime(running ? throttle * 0.12 * (rpm / redline) : 0, t, 0.05);
    this.wind.flt.frequency.setTargetAtTime(300 + speed * 40, t, 0.1);
    this.wind.g.gain.setTargetAtTime(Math.min(0.35, speed * speed * 0.0006), t, 0.1);
    this.scrub.flt.frequency.setTargetAtTime(dirt > 0.5 ? 650 : 1200, t, 0.05);
    this.scrub.g.gain.setTargetAtTime(Math.min(0.3, slip * speed * 0.05), t, 0.04);
  }

  thud(strength) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(1, strength), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.4);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.25);
    const og = ctx.createGain(); og.gain.setValueAtTime(Math.min(0.8, strength * 0.8), t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.32);
  }
}
