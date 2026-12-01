// Particles: emitters and weather. Every pool is capped and reused.
//   spark-emitter    spinning discs on the limb throwing additive spark streaks with gravity
//   particle-weather slow falling motes through the whole scene (environment)
//   meteor-streaks   streaks that fall onto a limb and leave quivering jelly puddles
//   cavitation-snap  an occasional double flash + double click beside the limb
import { THREE, col, rng, dotTexture, spineAt, surfaceAt, basisMatrix, pickable, hdr, nearness, limbNearness, tone, noise, panOf, fxBus, clamp } from './kit.js';
import { BODY_R } from '../creature.js';

const V = () => new THREE.Vector3();
const FAR = -1e4; // parked particles sit far below the scene, outside the camera's far plane

// ------------------------------------------------------------------
// spark-emitter
// ------------------------------------------------------------------
export function sparkEmitter(app, p, ctx) {
  const at = p.at || [0.42, 0.6];
  const discR = p.discRadius ?? 0.9;
  const max = Math.min(900, p.max ?? 520);
  const rate = p.rate ?? 160;
  const cols = (p.colors || ['#fff1b0', '#ffb347', '#ff7a1a']).map(c => hdr(c, 2.2));
  const discs = at.map((t, i) => {
    const root = new THREE.Group(); root.matrixAutoUpdate = false;
    const spin = new THREE.Mesh(new THREE.CylinderGeometry(discR, discR, 0.1, 28).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: col(p.discColor || '#3a3633'), roughness: 0.95, metalness: 0.3, emissive: col(app.accent), emissiveIntensity: 0.08 }));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(discR * 0.22, discR * 0.22, 0.16, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.3 }));
    root.add(spin, hub); app.group.add(root);
    pickable(ctx, spin, app, p.basedOn, p.label || 'grinding disc');
    return { root, spin, t, a: (p.angle ?? 0) + i * 2.4, m: new THREE.Matrix4() };
  });
  const pos = new Float32Array(max * 6), colr = new Float32Array(max * 6).fill(0);
  pos.fill(FAR);
  const vel = new Float32Array(max * 3), life = new Float32Array(max), life0 = new Float32Array(max);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  lines.frustumCulled = false; ctx.scene.add(lines);
  const dots = new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: true, size: p.sparkSize ?? 0.14, map: dotTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  dots.frustumCulled = false; ctx.scene.add(dots);
  let acc = 0, next = 0, hiss = null;
  const P = V(), N = V(), T = V(), U = V(), m = new THREE.Matrix4(), rim = V(), tan = V();
  return {
    update(time, dt, camera) {
      const rpm01 = app.fx?.rpm01 ?? 0.7, rpm = app.fx?.rpm ?? 2;
      for (const d of discs) {
        surfaceAt(app, d.t, d.a, time, 0.15 + discR, P, N);
        T.copy(app.frameAt(d.t).t);
        basisMatrix(m, P, N, T); // disc face looks along the limb, so sparks fan out sideways
        d.root.matrix.copy(m); d.root.matrixWorldNeedsUpdate = true;
        d.spin.rotation.z -= dt * rpm * 14;
        d.m.copy(m);
      }
      // emission ramps with RPM; nothing at idle
      const emitting = clamp((rpm01 - 0.35) / 0.65, 0, 1);
      acc += dt * rate * emitting;
      while (acc > 1) {
        acc -= 1;
        const d = discs[Math.floor(Math.random() * discs.length)];
        const k = next++ % max;
        // leave the rim at the outer edge, tangent to the spin
        const th = -0.3 + (Math.random() - 0.5) * 0.5;
        rim.set(Math.cos(th) * discR, Math.sin(th) * discR, 0).applyMatrix4(d.m);
        tan.set(Math.sin(th), -Math.cos(th), (Math.random() - 0.5) * 0.5).transformDirection(d.m);
        const sp = 7 + Math.random() * 9;
        vel[k * 3] = tan.x * sp; vel[k * 3 + 1] = tan.y * sp + 1.5; vel[k * 3 + 2] = tan.z * sp;
        pos[k * 6] = pos[k * 6 + 3] = rim.x; pos[k * 6 + 1] = pos[k * 6 + 4] = rim.y; pos[k * 6 + 2] = pos[k * 6 + 5] = rim.z;
        life[k] = life0[k] = 0.35 + Math.random() * 0.55;
        const c = cols[k % cols.length];
        colr[k * 6] = c.r; colr[k * 6 + 1] = c.g; colr[k * 6 + 2] = c.b;
      }
      for (let k = 0; k < max; k++) {
        if (life[k] <= 0) continue;
        life[k] -= dt;
        const o = k * 6;
        if (life[k] <= 0) { for (let j = 0; j < 6; j++) pos[o + j] = FAR; continue; }
        vel[k * 3 + 1] -= 14 * dt;
        pos[o] += vel[k * 3] * dt; pos[o + 1] += vel[k * 3 + 1] * dt; pos[o + 2] += vel[k * 3 + 2] * dt;
        const tl = p.tail ?? 0.05;
        pos[o + 3] = pos[o] - vel[k * 3] * tl; pos[o + 4] = pos[o + 1] - vel[k * 3 + 1] * tl; pos[o + 5] = pos[o + 2] - vel[k * 3 + 2] * tl;
        const f = life[k] / life0[k];
        // head stays hot, tail cools
        colr[o + 3] = colr[o] * 0.15 * f; colr[o + 4] = colr[o + 1] * 0.1 * f; colr[o + 5] = 0;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
      if (hiss) hiss.gain.setTargetAtTime((0.002 + 0.035 * limbNearness(app, camera, 60, at[0])) * emitting, ctx.audio.ctx.currentTime, 0.05);
    },
    startAudio(audio) {
      if (p.sound === false || hiss || !audio.noiseBuf) return;
      const ac = audio.ctx, src = ac.createBufferSource(); src.buffer = audio.noiseBuf; src.loop = true;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3800;
      hiss = ac.createGain(); hiss.gain.value = 0;
      src.connect(hp).connect(hiss).connect(fxBus(audio)); src.start();
    },
  };
}

// ------------------------------------------------------------------
// particle-weather (environment)
// ------------------------------------------------------------------
export function particleWeather(app, p, ctx) {
  const n = Math.min(4000, p.count ?? 1400);
  const R = p.radius ?? 110, H = p.height ?? 130, fall = p.fall ?? 0.7, sway = p.sway ?? 0.4;
  const dir = p.rise ? 1 : -1;
  const r = rng('weather' + (p.basedOn || ''));
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R;
    pos[i * 3] = Math.cos(a) * d; pos[i * 3 + 1] = (r() - 0.5) * H; pos[i * 3 + 2] = Math.sin(a) * d; seed[i] = r();
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: col(p.color || '#dfeff5'), size: p.size ?? 0.35, map: dotTexture(), transparent: true, opacity: p.opacity ?? 0.6, depthWrite: false, blending: p.additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  pts.frustumCulled = false; ctx.scene.add(pts);
  return {
    update(time, dt) {
      for (let i = 0; i < n; i++) {
        const s = seed[i], k = i * 3;
        pos[k + 1] += dir * fall * dt * (0.5 + s);
        pos[k] += Math.sin(time * 0.3 + s * 40) * sway * dt;
        pos[k + 2] += Math.cos(time * 0.27 + s * 31) * sway * dt;
        if (pos[k + 1] < -H / 2) pos[k + 1] += H; else if (pos[k + 1] > H / 2) pos[k + 1] -= H;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// ------------------------------------------------------------------
// meteor-streaks (environment, optionally aimed at one limb)
// ------------------------------------------------------------------
export function meteorStreaks(app, p, ctx) {
  const rate = p.rate ?? 0.22;
  const cols = (p.colors || ['#9be22d', '#d8ff4a', '#2fd6c8', '#4b1d7a']).map(c => hdr(c, 2));
  const NS = 6, maxP = Math.min(30, p.maxPuddles ?? 14), plife = p.puddleLife ?? 12, travel = p.travel ?? 1.4;
  const spos = new Float32Array(NS * 6).fill(FAR), scol = new Float32Array(NS * 6);
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3));
  sgeo.setAttribute('color', new THREE.BufferAttribute(scol, 3));
  const streaks = new THREE.LineSegments(sgeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  streaks.frustumCulled = false; ctx.scene.add(streaks);
  const heads = Array.from({ length: NS }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.visible = false; s.scale.setScalar(1.6); ctx.scene.add(s); return s; });
  const pud = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshStandardMaterial({ color: col(p.jellyColor || '#9be22d'), emissive: col(p.jellyColor || '#9be22d'), emissiveIntensity: 0.55, roughness: 0.08, transparent: true, opacity: 0.72, depthWrite: false }), maxP);
  pud.instanceMatrix.setUsage(THREE.DynamicDrawUsage); pud.frustumCulled = false;
  ctx.scene.add(pud);
  pickable(ctx, pud, app, p.basedOn, p.label || 'star jelly');
  const meteors = [], puddles = [];
  let nextAt = 3, ns = 0;
  const P = V(), N = V(), T = V(), S = V(), H = V(), m = new THREE.Matrix4();
  const target = (t, a, time, out, nrm) => {
    if (app) return surfaceAt(app, t, a, time, 0, out, nrm);
    nrm.set(Math.cos(a) * Math.sin(t * 3), Math.cos(t * 3), Math.sin(a) * Math.sin(t * 3)).normalize();
    return out.copy(nrm).multiplyScalar(BODY_R * 1.05);
  };
  return {
    update(time, dt, camera) {
      if (time > nextAt && meteors.length < NS) {
        nextAt = time + (0.5 + Math.random()) / rate;
        const from = new THREE.Vector3(Math.random() - 0.5, 0.6 + Math.random() * 0.4, Math.random() - 0.5).normalize().multiplyScalar(90);
        meteors.push({ slot: ns++ % NS, from, born: time, t: 0.2 + Math.random() * 0.75, a: Math.random() * Math.PI * 2, c: cols[Math.floor(Math.random() * cols.length)] });
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const me = meteors[i], o = me.slot * 6;
        const u = (time - me.born) / travel;
        target(me.t, me.a, time, P, N);
        if (u >= 1) {
          for (let j = 0; j < 6; j++) spos[o + j] = FAR;
          heads[me.slot].visible = false;
          meteors.splice(i, 1);
          puddles.push({ t: me.t, a: me.a, born: time, s: 0.5 + Math.random() * 0.5 });
          if (puddles.length > maxP) puddles.shift();
          if (ctx.audio?.ctx) {
            const g = 0.035 * nearness(camera, P, 60);
            noise(ctx.audio, { filter: 'lowpass', freq: 900, to: 150, q: 6, dur: 0.45, gain: g, pan: panOf(camera, P) });
          }
          continue;
        }
        S.copy(me.from).add(P); // start relative to the moving target
        H.lerpVectors(S, P, u * u);
        const tailU = Math.max(0, u - 0.18);
        T.lerpVectors(S, P, tailU * tailU);
        spos[o] = H.x; spos[o + 1] = H.y; spos[o + 2] = H.z; spos[o + 3] = T.x; spos[o + 4] = T.y; spos[o + 5] = T.z;
        scol[o] = me.c.r; scol[o + 1] = me.c.g; scol[o + 2] = me.c.b; scol[o + 3] = scol[o + 4] = scol[o + 5] = 0;
        heads[me.slot].visible = true; heads[me.slot].position.copy(H); heads[me.slot].material.color.copy(me.c);
      }
      sgeo.attributes.position.needsUpdate = true; sgeo.attributes.color.needsUpdate = true;
      for (let i = 0; i < maxP; i++) {
        const pd = puddles[i];
        if (!pd) { m.makeScale(0, 0, 0); pud.setMatrixAt(i, m); continue; }
        const age = time - pd.born;
        if (age > plife) { puddles.splice(i, 1); i--; continue; }
        target(pd.t, pd.a, time, P, N);
        T.copy(app ? app.frameAt(pd.t).t : UPX);
        const grow = clamp(age / 0.25, 0, 1), fade = clamp((plife - age) / (plife * 0.3), 0, 1);
        const quiver = 1 + 0.18 * Math.sin(age * 16 + i) * Math.exp(-age * 0.4);
        const s = pd.s * grow * fade;
        basisMatrix(m, P, T, N, s * quiver, s / quiver, s * 0.3);
        pud.setMatrixAt(i, m);
      }
      pud.instanceMatrix.needsUpdate = true;
    },
  };
}
const UPX = new THREE.Vector3(1, 0, 0);

// ------------------------------------------------------------------
// cavitation-snap
// ------------------------------------------------------------------
export function cavitationSnap(app, p, ctx) {
  const minGap = p.minGap ?? 9, maxGap = p.maxGap ?? 22;
  const mk = (c) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: hdr(c, 3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.visible = false; ctx.scene.add(s); return s; };
  const strike = mk(p.color || app.palette[2] || '#2EF2E0'), glow = mk(p.flashColor || '#ffffff');
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: col(p.flashColor || '#C9F6FF'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.visible = false; ctx.scene.add(ring);
  let nextAt = 6 + Math.random() * 6, at = -10;
  const P = V(), N = V();
  return {
    update(time, dt, camera) {
      if (time > nextAt) {
        nextAt = time + minGap + Math.random() * (maxGap - minGap); at = time;
        surfaceAt(app, 0.3 + Math.random() * 0.6, Math.random() * Math.PI * 2, time, 1.6, P, N);
        strike.position.copy(P); glow.position.copy(P); ring.position.copy(P);
        if (ctx.audio?.ctx) {
          const g = 0.012 + 0.05 * nearness(camera, P, 60), pan = panOf(camera, P);
          noise(ctx.audio, { filter: 'bandpass', freq: 3200, q: 1.5, dur: 0.03, gain: g, attack: 0.001, pan });              // the strike
          noise(ctx.audio, { filter: 'bandpass', freq: 5200, q: 1.5, dur: 0.025, gain: g * 0.7, attack: 0.001, when: 0.07, pan }); // the bubble collapse: hit number two
        }
      }
      const u = time - at;
      strike.visible = u >= 0 && u < 0.12; if (strike.visible) strike.scale.setScalar(2.2 * (1 - u / 0.12));
      glow.visible = u >= 0.07 && u < 0.17; if (glow.visible) glow.scale.setScalar(1.2 * (1 - (u - 0.07) / 0.1));
      ring.visible = u >= 0.07 && u < 0.6;
      if (ring.visible) { const k = (u - 0.07) / 0.53; ring.scale.setScalar(0.3 + k * 3.5); ring.material.opacity = 0.6 * (1 - k); ring.quaternion.copy(camera.quaternion); }
    },
  };
}
