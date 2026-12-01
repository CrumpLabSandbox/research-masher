// Each topic gets a voice built from its style.sound DNA. Voices fade in
// as you fly close to that topic's limb. The body hums underneath.
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export class MasherAudio {
  constructor() { this.ctx = null; this.voices = []; this.enabled = false; }

  start(apps) {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain(); this.master.gain.value = 0.0;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    // a cheap reverb: feedback delay network
    this.verb = ctx.createGain(); this.verb.gain.value = 0.35;
    const d1 = ctx.createDelay(1), d2 = ctx.createDelay(1), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    d1.delayTime.value = 0.137; d2.delayTime.value = 0.291; fb.gain.value = 0.55; lp.type = 'lowpass'; lp.frequency.value = 2200;
    this.verb.connect(d1); d1.connect(d2); d2.connect(lp); lp.connect(fb); fb.connect(d1); lp.connect(this.master);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // body drone
    const body = ctx.createGain(); body.gain.value = 0.05; body.connect(this.master); body.connect(this.verb);
    [41.2, 61.7, 82.4].forEach((f, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * (1 + i * 0.003); o.connect(body); o.start(); });
    this.bodyGain = body;

    this.voices = apps.map(app => this.voice(app));
    this.enabled = true;
    this.master.gain.setTargetAtTime(0.9, ctx.currentTime, 1.5);
  }

  voice(app) {
    const ctx = this.ctx, s = app.style.sound || {};
    const f0 = Math.max(30, Math.min(880, s.baseFreqHz || 110));
    const out = ctx.createGain(); out.gain.value = 0;
    const pan = ctx.createStereoPanner();
    out.connect(pan); pan.connect(this.master); pan.connect(this.verb);
    const gate = ctx.createGain(); gate.gain.value = 1; gate.connect(out);
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass';
    filt.frequency.value = 300 + (1 - (app.rough ?? 0.5)) * 2500; filt.Q.value = 2 + (app.glow ?? 0.3) * 6;
    filt.connect(gate);
    const wave = ['sine', 'triangle', 'sawtooth', 'square'].includes(s.waveform) ? s.waveform : 'triangle';
    const o1 = ctx.createOscillator(); o1.type = wave; o1.frequency.value = f0;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f0 * 1.5 * 1.004;
    const g2 = ctx.createGain(); g2.gain.value = 0.4;
    o1.connect(filt); o2.connect(g2).connect(filt);
    // slow filter wobble at the topic's speed
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + (app.style.speed ?? 0.5) * 0.6;
    const lfoG = ctx.createGain(); lfoG.gain.value = filt.frequency.value * 0.5; lfo.connect(lfoG).connect(filt.frequency);
    o1.start(); o2.start(); lfo.start();
    // noise layer
    const nsrc = ctx.createBufferSource(); nsrc.buffer = this.noiseBuf; nsrc.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = f0 * 8; nf.Q.value = 0.8;
    const ng = ctx.createGain(); ng.gain.value = (s.noise ?? 0.3) * 0.5;
    nsrc.connect(nf).connect(ng).connect(gate); nsrc.start();

    // rhythm
    const bpm = Math.max(20, Math.min(240, s.tempoBpm || 60));
    const beat = 60 / bpm;
    const rhythm = s.rhythm || 'steady';
    if (rhythm === 'pulsing') {
      const l = ctx.createOscillator(); l.frequency.value = 1 / beat; const lg = ctx.createGain(); lg.gain.value = 0.5;
      gate.gain.value = 0.5; l.connect(lg).connect(gate.gain); l.start();
    } else if (rhythm === 'sparse' || rhythm === 'chaotic') {
      gate.gain.value = 0.15;
      const tick = () => {
        if (!this.ctx) return;
        const t = ctx.currentTime;
        if (rhythm === 'chaotic' || Math.random() < 0.45) {
          const peak = rhythm === 'chaotic' ? Math.random() : 0.9;
          gate.gain.cancelScheduledValues(t);
          gate.gain.setTargetAtTime(peak, t, 0.01);
          gate.gain.setTargetAtTime(0.12, t + beat * (rhythm === 'chaotic' ? Math.random() * 0.5 : 0.4), beat * 0.2);
        }
        setTimeout(tick, beat * 1000 * (rhythm === 'chaotic' ? 0.25 + Math.random() : 1));
      };
      tick();
    }
    return { app, out, pan, f0 };
  }

  // proximity mixing and stereo placement
  update(camera, focusApp) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const v of this.voices) {
      const mid = v.app.pointAt(0.6);
      const d = camera.position.distanceTo(mid);
      let g = Math.pow(Math.max(0, 1 - d / 75), 2) * 0.22 + 0.012;
      if (focusApp === v.app) g *= 1.8;
      v.out.gain.setTargetAtTime(g, t, 0.3);
      const p = mid.clone().project(camera);
      v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, p.x)), t, 0.2);
    }
  }

  blip(app, k = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const v = this.voices.find(x => x.app === app);
    let f = (v ? v.f0 : 220); while (f < 220) f *= 2;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f * Math.pow(2, PENTA[Math.abs(k) % PENTA.length] / 12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.5);
    o.connect(g); g.connect(this.master); g.connect(this.verb); o.start(t); o.stop(t + 0.6);
  }

  // play a dataset as a pentatonic arpeggio
  sonify(app, values) {
    if (!this.ctx || !values.length) return;
    const ctx = this.ctx;
    const min = Math.min(...values), max = Math.max(...values);
    const v = this.voices.find(x => x.app === app);
    let f = v ? v.f0 : 220; while (f < 180) f *= 2;
    values.slice(0, 24).forEach((val, i) => {
      const t = ctx.currentTime + i * 0.14;
      const step = PENTA[Math.round(((val - min) / (max - min || 1)) * (PENTA.length - 1))];
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f * Math.pow(2, step / 12);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.1, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
      o.connect(g); g.connect(this.master); g.connect(this.verb); o.start(t); o.stop(t + 0.4);
    });
  }

  setMuted(m) { if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.2); }
}
