// Rigs: things bolted onto a limb that move on their own schedule.
//   tip-lure        a glowing bulb on a stalk at the limb tip, plus fused buds
//   flip-out-arms   octagonal signs that snap out from the side at each "stop"
//   roof-rack       cargo that piles up on top of the limb, one item per stop
//   trigger-envelope  idle -> ramp -> full -> brake -> reverse RPM cycle that
//                   drives the limb's spin, a fluted bit at the tip and a whine
import { TubeMesh } from '../creature.js';
import { THREE, col, rng, dotTexture, spineAt, surfaceAt, basisMatrix, upAngle, pickable, hdr, nearness, limbNearness, tone, noise, panOf, fxBus, clamp } from './kit.js';

const V = () => new THREE.Vector3();

// ------------------------------------------------------------------
// tip-lure
// ------------------------------------------------------------------
export function tipLure(app, p, ctx) {
  const color = col(p.color || app.accent);
  const period = p.period ?? 2.6;
  const L = p.stalk ?? 3.2;
  const stalk = new TubeMesh(16, 6, new THREE.MeshStandardMaterial({ color: col(p.stalkColor || app.palette[1]), roughness: 0.5, emissive: color, emissiveIntensity: 0.12 }), () => new THREE.Color(1, 1, 1));
  const sp = Array.from({ length: 16 }, V);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(p.size ?? 0.42, 20, 14), new THREE.MeshBasicMaterial({ color: color.clone() }));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
  app.group.add(stalk.mesh, bulb, halo);
  pickable(ctx, bulb, app, p.basedOn, p.label || 'glowing lure');

  // dwarf "males" fused onto the limb: tiny, permanent, size ratio from the finding
  const r = rng(app.spec.slug + 'buds');
  const buds = [];
  const ratio = p.budRatio ?? 0.13;
  for (let i = 0; i < (p.buds ?? 3); i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ color: col(p.budColor || app.palette[4] || app.palette[0]), roughness: 0.7, emissive: color, emissiveIntensity: 0.1 }));
    app.group.add(m);
    pickable(ctx, m, app, p.budsBasedOn || p.basedOn, 'fused male', null);
    buds.push({ m, t: 0.45 + r() * 0.4, a: r() * Math.PI * 2 });
  }

  const P = V(), N = V(), tip = V();
  let lastK = -1;
  return {
    update(time, dt, camera) {
      const fr = app.frameAt(1);
      spineAt(app, 1, tip);
      for (let i = 0; i < 16; i++) {
        const s = i / 15;
        sp[i].copy(tip).addScaledVector(fr.t, s * L * 0.55 + 0.1)
          .addScaledVector(fr.n, Math.sin(s * Math.PI * 0.85) * L * 0.55)
          .addScaledVector(fr.b, Math.sin(time * 0.7 + s * 2) * 0.25 * s);
      }
      stalk.update(sp, s => 0.12 - s * 0.07);
      const x = (time % period) / period, k = Math.floor(time / period);
      const pulse = Math.exp(-x * 4) * 0.85 + 0.15 + 0.1 * Math.sin(time * 9) * Math.exp(-x * 2);
      bulb.position.copy(sp[15]);
      bulb.material.color.copy(color).multiplyScalar(0.5 + 1.8 * pulse);
      halo.position.copy(sp[15]);
      halo.scale.setScalar(1.6 + 2.4 * pulse);
      halo.material.opacity = 0.35 + 0.5 * pulse;
      const close = camera.position.distanceTo(bulb.position) < 2.5;
      bulb.visible = halo.visible = !close;
      if (k !== lastK) { lastK = k; ctx.emit('blue-light', { app, time }); }
      for (const b of buds) {
        surfaceAt(app, b.t, b.a, time, 0, P, N);
        const s = Math.max(0.08, app.radius(b.t, b.a, time) * ratio * 2.2);
        b.m.position.copy(P).addScaledVector(N, s * 0.4);
        b.m.scale.setScalar(s);
      }
    },
  };
}

// ------------------------------------------------------------------
// shared "stop" clock for bus-like features
// ------------------------------------------------------------------
const stopPeriod = (app, p) => p.period ?? (4 * 60 / (app.tempo || 72));

function signTexture(fill, text) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const oct = (rad) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g.lineTo(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad); } g.closePath(); };
  g.fillStyle = '#ffffff'; oct(126); g.fill();
  g.fillStyle = fill; oct(114); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 5; oct(104); g.stroke();
  g.fillStyle = '#ffffff'; g.font = '900 68px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 132);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------------
// flip-out-arms
// ------------------------------------------------------------------
export function flipOutArms(app, p, ctx) {
  const at = p.at || [0.22, 0.46, 0.7];
  const side = p.angle ?? Math.PI / 2;
  const size = p.size ?? 1.2;
  const period = stopPeriod(app, p);
  const hold = p.hold ?? 0.45;
  const tex = signTexture(p.color || '#c8161e', p.text || 'STOP');
  const signMat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 0.4, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
  const barMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6, roughness: 0.4 });
  const arms = at.map((t, i) => {
    const root = new THREE.Group(); root.matrixAutoUpdate = false;
    const hinge = new THREE.Group(); root.add(hinge);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.08), barMat); bar.position.x = 0.2; hinge.add(bar);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(size, size), signMat); sign.position.x = 0.35 + size / 2; hinge.add(sign);
    const back = new THREE.Mesh(sign.geometry, signMat); back.rotation.y = Math.PI; back.position.z = -0.01; sign.add(back); // so the text reads from both sides
    app.group.add(root);
    pickable(ctx, sign, app, p.basedOn, p.label || 'stop arm');
    return { root, hinge, sign, t, lag: i * 0.025 };
  });
  const P = V(), N = V(), along = V(), m = new THREE.Matrix4();
  let lastK = -1;
  const ease = u => { const c = 2.4; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); }; // ease-out-back
  return {
    update(time, dt, camera) {
      const k = Math.floor(time / period);
      if (k !== lastK && lastK >= 0 && ctx.audio?.ctx) {
        const g = limbNearness(app, camera, 80);
        const pan = panOf(camera, spineAt(app, at[0], P));
        noise(ctx.audio, { filter: 'highpass', freq: 2600, q: 0.7, dur: 0.75, gain: 0.05 * g, attack: 0.01, pan });        // air-brake hiss
        tone(ctx.audio, { freq: 190, to: 120, type: 'square', dur: 0.05, gain: 0.025 * g, when: period * 0.08 * 0.9, pan }); // arm clack
      }
      lastK = k;
      for (const a of arms) {
        const u = ((time / period) % 1) - a.lag;
        let out;
        if (u < 0) out = 0;
        else if (u < 0.08) out = ease(u / 0.08);
        else if (u < hold) out = 1;
        else if (u < hold + 0.12) { const v = (u - hold) / 0.12; out = 1 - v * v * (3 - 2 * v); }
        else out = 0;
        surfaceAt(app, a.t, side, time, 0.05, P, N);
        along.copy(app.frameAt(a.t).t).negate();
        basisMatrix(m, P, along, N);
        a.root.matrix.copy(m); a.root.matrixWorldNeedsUpdate = true;
        a.hinge.rotation.y = -out * Math.PI / 2;
        a.sign.visible = camera.position.distanceTo(P) > 2.5;
      }
    },
  };
}

// ------------------------------------------------------------------
// roof-rack
// ------------------------------------------------------------------
export function roofRack(app, p, ctx) {
  const stations = p.stations || [0.25, 0.4, 0.55, 0.7];
  const max = p.max ?? 7;
  const period = stopPeriod(app, p);
  const colors = (p.colors || ['#8B3A1A', '#d9c39a', '#00A6D6', '#E4007C', '#7BC043', '#f4f1e8', '#141414']).map(c => col(c));
  const cap = stations.length * max;
  const box = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.1 }), cap);
  box.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  box.frustumCulled = false;
  const rack = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.8, roughness: 0.35 }), stations.length);
  rack.frustumCulled = false;
  app.group.add(box, rack);
  pickable(ctx, box, app, p.basedOn, p.label || 'roof-rack cargo');
  const r = rng(app.spec.slug + 'rack');
  let items = [], heights = stations.map(() => 0), lastK = -1, clearing = -1;
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < cap; i++) box.setColorAt(i, white);
  function add(time) {
    // put it on the lowest pile
    let s = 0; for (let i = 1; i < stations.length; i++) if (heights[i] < heights[s] - 0.01 || (Math.abs(heights[i] - heights[s]) < 0.01 && r() < 0.5)) s = i;
    const kind = r();
    const dims = kind < 0.15 ? [0.35, 0.3, 0.35] /* chicken */ : kind < 0.5 ? [0.9, 0.7, 0.5] /* crate */ : kind < 0.75 ? [0.7, 0.55, 0.45] /* sack */ : [0.8, 0.5, 0.3]; /* suitcase */
    const c = kind < 0.15 ? colors[5] : colors[Math.floor(r() * colors.length)];
    const it = { s, w: dims[0] * (0.8 + r() * 0.4), d: dims[1] * (0.8 + r() * 0.4), h: dims[2] * (0.8 + r() * 0.4), off: (r() - 0.5) * 0.5, yaw: (r() - 0.5) * 0.8, y: heights[s], born: time };
    heights[s] += it.h;
    box.setColorAt(items.length, c); box.instanceColor.needsUpdate = true;
    items.push(it);
  }
  const P = V(), N = V(), T = V(), side = V(), along = V(), nrm = V(), m = new THREE.Matrix4();
  return {
    update(time, dt, camera) {
      const k = Math.floor(time / period);
      if (k !== lastK) {
        lastK = k;
        if (items.length >= cap - 1) clearing = time;
        else if (clearing < 0) add(time);
      }
      if (clearing >= 0 && time - clearing > 1.2) { items = []; heights = stations.map(() => 0); clearing = -1; }
      const fall = clearing >= 0 ? clamp((time - clearing) / 1.2, 0, 1) : 0;
      stations.forEach((t, i) => {
        const a = upAngle(app, t);
        surfaceAt(app, t, a, time, 0.12, P, N);
        T.copy(app.frameAt(t).t);
        basisMatrix(m, P, T, N, 1.7, 1.0, 0.06);
        rack.setMatrixAt(i, m);
      });
      rack.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < cap; i++) {
        const it = items[i];
        if (!it) { m.makeScale(0, 0, 0); box.setMatrixAt(i, m); continue; }
        const t = stations[it.s];
        const a = upAngle(app, t);
        surfaceAt(app, t, a, time, 0.2, P, N);
        T.copy(app.frameAt(t).t);
        side.crossVectors(N, T);
        const pop = clamp((time - it.born) / 0.35, 0, 1);
        const lvl = it.y + it.h / 2;
        // wobble grows with height; a clearing tips the pile off sideways
        const wob = Math.sin(time * 3.1 + it.s * 2 + it.y * 3) * 0.05 * (1 + it.y * 2) + fall * fall * 1.4;
        nrm.copy(N).addScaledVector(side, wob).normalize();
        along.copy(T).multiplyScalar(Math.cos(it.yaw)).addScaledVector(side, Math.sin(it.yaw));
        P.addScaledVector(nrm, lvl + (1 - pop) * 1.5).addScaledVector(T, it.off).addScaledVector(side, fall * fall * 3);
        const sc = (1 - fall) * pop;
        basisMatrix(m, P, along, nrm, it.w * sc, it.d * sc, it.h * sc);
        box.setMatrixAt(i, m);
      }
      box.instanceMatrix.needsUpdate = true;
    },
  };
}

// ------------------------------------------------------------------
// trigger-envelope (+ fluted bit at the tip and a whine that tracks RPM)
// ------------------------------------------------------------------
function flutedBit(len, rad, flutes = 2, twist = 2.6) {
  const g = new THREE.CylinderGeometry(rad, rad * 0.06, len, 32, 40);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z); if (r < 1e-5) continue;
    const th = Math.atan2(z, x);
    const k = 0.5 + 0.5 * Math.pow(Math.abs(Math.cos((th - (y / len) * twist * Math.PI) * flutes / 2)), 0.6);
    pos.setX(i, (x / r) * r * k); pos.setZ(i, (z / r) * r * k);
  }
  g.translate(0, len / 2, 0);
  g.computeVertexNormals();
  return g;
}

export function triggerEnvelope(app, p, ctx) {
  const idle = p.idle ?? 0.3, full = p.full ?? 3.2, rev = p.reverse ?? -0.8;
  const seg = p.segments || { idle: 2.2, ramp: 1.6, full: 2.0, brake: 0.35, reverse: 0.3, rest: 0.6 };
  const cyc = seg.idle + seg.ramp + seg.full + seg.brake + seg.reverse + seg.rest;
  app.fx ??= {};
  let bit = null;
  if (p.bit !== false) {
    bit = new THREE.Mesh(flutedBit(p.bitLength ?? 3.4, p.bitRadius ?? 0.38), new THREE.MeshStandardMaterial({ color: col(p.bitColor || app.palette[6] || '#8a9199'), metalness: 0.85, roughness: 0.3, emissive: col(app.accent), emissiveIntensity: 0.05 }));
    app.group.add(bit);
    pickable(ctx, bit, app, p.basedOn, p.label || 'drill bit (RPM)');
  }
  let phase = null, spin = 0;
  let osc = null, bp = null, gain = null;
  const tip = V(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  function rpmAt(time) {
    let u = time % cyc;
    const wob = Math.sin(time * 7.3) * 0.08;
    if ((u -= seg.idle) < 0) return idle + wob;
    if ((u -= seg.ramp) < 0) { const v = 1 + u / seg.ramp; return idle + (full - idle) * v * v; }
    if ((u -= seg.full) < 0) return full + wob * 0.5;
    if ((u -= seg.brake) < 0) { const v = 1 + u / seg.brake; return full * (1 - v) * (1 - v); }
    if ((u -= seg.reverse) < 0) return rev * Math.sin((1 + u / seg.reverse) * Math.PI);
    return idle * 0.5;
  }
  return {
    update(time, dt, camera) {
      const rpm = rpmAt(time);
      if (phase === null) phase = time * app.speed;
      phase += dt * app.speed * rpm;
      app.phase = phase;
      app.fx.rpm = rpm; app.fx.rpm01 = clamp(rpm / full, 0, 1);
      if (bit) {
        const fr = app.frameAt(1);
        spineAt(app, 1, tip);
        if (fr.t.lengthSq() > 0.5) q.setFromUnitVectors(Y, fr.t);
        spin += dt * rpm * 9;
        qs.setFromAxisAngle(Y, spin);
        bit.quaternion.copy(q).multiply(qs);
        bit.position.copy(tip).addScaledVector(fr.t, -0.2);
        bit.visible = camera.position.distanceTo(bit.position) > 2.5;
      }
      if (osc) {
        const t = ctx.audio.ctx.currentTime;
        const g = limbNearness(app, camera, 70, 0.9);
        osc.frequency.setTargetAtTime(140 + app.fx.rpm01 * 820, t, 0.06);
        bp.frequency.setTargetAtTime(400 + app.fx.rpm01 * 2400, t, 0.06);
        gain.gain.setTargetAtTime((0.003 + 0.03 * g) * (0.2 + 0.8 * app.fx.rpm01), t, 0.08);
      }
    },
    startAudio(audio) {
      if (p.whine === false || osc) return;
      const ac = audio.ctx, bus = fxBus(audio); if (!bus) return;
      osc = ac.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 200;
      bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5; bp.frequency.value = 800;
      gain = ac.createGain(); gain.gain.value = 0;
      osc.connect(bp).connect(gain).connect(bus); osc.start();
    },
  };
}
