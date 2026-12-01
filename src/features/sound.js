// Sound features. All start only after Enter (startAudio) and run through
// the quiet fx bus, so the M key mutes them with everything else.
//   theremin-glide  vibrato sine whose pitch glides with camera distance to the limb
//   sonar-ping      a soft ping + echo when you hover this topic's findings
//   bloop-sweep     a rare, minute-long rising tone from far away, with a faint ring (environment)
import { THREE, col, spineAt, pickable, limbNearness, tone, fxBus, panOf, clamp } from './kit.js';

// ------------------------------------------------------------------
// theremin-glide
// ------------------------------------------------------------------
export function thereminGlide(app, p, ctx) {
  const near = p.near ?? 8, far = p.far ?? 140;
  const lo = p.lowHz ?? 196, hi = p.highHz ?? 784, vib = p.vibratoHz ?? 5.6, max = p.gain ?? 0.022;
  let osc = null, lfoG = null, g = null, pan = null;
  const P = new THREE.Vector3();
  return {
    startAudio(audio) {
      const ac = audio.ctx, bus = fxBus(audio); if (!bus || osc) return;
      osc = ac.createOscillator(); osc.type = 'sine'; osc.frequency.value = lo;
      const lfo = ac.createOscillator(); lfo.frequency.value = vib;
      lfoG = ac.createGain(); lfoG.gain.value = lo * 0.012;
      lfo.connect(lfoG).connect(osc.frequency);
      g = ac.createGain(); g.gain.value = 0;
      pan = ac.createStereoPanner();
      osc.connect(g).connect(pan).connect(bus);
      osc.start(); lfo.start();
    },
    update(time, dt, camera) {
      if (!osc) return;
      const t = ctx.audio.ctx.currentTime;
      spineAt(app, 0.6, P);
      const x = clamp((camera.position.distanceTo(P) - near) / (far - near), 0, 1);
      const f = hi * Math.pow(lo / hi, x); // flying closer bends the note upward
      osc.frequency.setTargetAtTime(f, t, 0.35);
      lfoG.gain.setTargetAtTime(f * 0.012, t, 0.3);
      // swells in slow phrases rather than a constant tone
      const phrase = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 0.31), 2);
      g.gain.setTargetAtTime(max * phrase * (0.15 + 0.85 * (1 - x) * (1 - x)), t, 0.4);
      pan.pan.setTargetAtTime(panOf(camera, P), t, 0.2);
    },
  };
}

// ------------------------------------------------------------------
// sonar-ping
// ------------------------------------------------------------------
export function sonarPing(app, p, ctx) {
  let last = -1;
  const f = p.freq ?? 1250, gain = p.gain ?? 0.035;
  ctx.on('hover', t => {
    if (!ctx.audio?.ctx) return;
    if (p.scope !== 'all' && t.app !== app) return;
    const now = ctx.audio.ctx.currentTime; if (now - last < 0.25) return; last = now;
    tone(ctx.audio, { freq: f, to: f * 0.98, dur: 0.9, gain, attack: 0.004 });
    tone(ctx.audio, { freq: f, to: f * 0.98, dur: 0.7, gain: gain * 0.3, attack: 0.004, when: 0.38 }); // the echo
  });
  return {};
}

// ------------------------------------------------------------------
// bloop-sweep (environment)
// ------------------------------------------------------------------
export function bloopSweep(app, p, ctx) {
  const first = p.first ?? 45, every = p.every ?? 200, dur = p.duration ?? 60;
  const fromHz = p.fromHz ?? 70, toHz = p.toHz ?? 230, gain = p.gain ?? 0.03, pan = p.pan ?? -0.75;
  const dir = new THREE.Vector3(...(p.direction || [-1, -0.25, -0.6])).normalize();
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96), new THREE.MeshBasicMaterial({ color: col(p.color || '#2EF2E0'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  ring.position.copy(dir).multiplyScalar(p.distance ?? 160); ring.visible = false;
  ctx.scene.add(ring);
  pickable(ctx, ring, null, p.basedOn, p.label || 'the bloop');
  let nextAt = null, startedAt = -1e9;
  function play(audio) {
    const ac = audio.ctx, bus = fxBus(audio), t = ac.currentTime;
    const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), g2 = ac.createGain(), lp = ac.createBiquadFilter(), pn = ac.createStereoPanner();
    o.type = 'sine'; o2.type = 'sine';
    o.frequency.setValueAtTime(fromHz, t); o.frequency.exponentialRampToValueAtTime(toHz, t + dur);
    o2.frequency.setValueAtTime(fromHz * 2.01, t); o2.frequency.exponentialRampToValueAtTime(toHz * 2.01, t + dur);
    g2.gain.value = 0.25;
    lp.type = 'lowpass'; lp.frequency.value = 700; pn.pan.value = pan;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 8); g.gain.setValueAtTime(gain, t + dur - 10); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(lp); o2.connect(g2).connect(lp); lp.connect(g).connect(pn).connect(bus);
    o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
  }
  return {
    startAudio(audio) { nextAt = audio.ctx.currentTime + first; },
    update(time, dt, camera) {
      const audio = ctx.audio;
      if (nextAt !== null && audio?.ctx && audio.ctx.currentTime > nextAt) {
        nextAt = audio.ctx.currentTime + every; startedAt = time; play(audio);
      }
      const u = (time - startedAt) / dur;
      ring.visible = u >= 0 && u <= 1;
      if (ring.visible) {
        ring.scale.setScalar(6 + u * 70);
        ring.material.opacity = 0.45 * Math.min(1, u * 8) * Math.min(1, (1 - u) * 5);
        ring.lookAt(camera.position);
      }
    },
  };
}
