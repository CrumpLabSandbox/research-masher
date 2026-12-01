// Skin: features that live on, or recolour, the limb surface.
//   chromatophore-skin  pigment discs that dilate in travelling waves
//   window-bands        lit square windows + rub rails along a segmented limb
//   repaint-bands       recolours the limb from a uniform base to candy murals
//   absorb-redden       opened findings from other topics get swallowed; limb reddens
//   periodic-flash      the limb (and faintly the body) flashes on a fixed period
//   ridge-plot          a stacked ridge-line plot hovering beside the limb
import { noise3 } from '../util.js';
import { THREE, col, rng, spineAt, surfaceAt, basisMatrix, pickable, unpick, hdr, nearness, limbNearness, tone, noise, panOf, clamp, smooth } from './kit.js';

const V = () => new THREE.Vector3();

// ------------------------------------------------------------------
// chromatophore-skin
// ------------------------------------------------------------------
export function chromatophoreSkin(app, p, ctx) {
  const n = Math.min(600, p.count ?? 320);
  const from = p.from ?? 0.06, to = p.to ?? 0.97;
  const r = rng(app.spec.slug + 'chroma');
  const cols = (p.colors || [app.palette[4], app.palette[5], app.palette[1]]).map(c => col(c));
  const mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 12), new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), n);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const ribbon = app.primitive === 'ribbon';
  const discs = [];
  for (let i = 0; i < n; i++) {
    // on a ribbon, keep to the two broad faces
    const a = ribbon ? (r() < 0.5 ? 0 : Math.PI) + Math.PI * (0.18 + r() * 0.64) : r() * Math.PI * 2;
    discs.push({ t: from + r() * (to - from), a, s: 0.6 + r() * 0.7, ph: r() * 6.28 });
    mesh.setColorAt(i, cols[i % cols.length]);
  }
  app.group.add(mesh);
  pickable(ctx, mesh, app, p.basedOn, p.label || 'chromatophores');
  const waves = [];
  const waveSpeed = p.waveSpeed ?? 0.3;
  ctx.on('blue-light', e => { if (e.app === app) { waves.push(e.time); if (waves.length > 4) waves.shift(); } });
  const P = V(), N = V(), T = V(), m = new THREE.Matrix4();
  return {
    update(time, dt, camera) {
      const near = limbNearness(app, camera, 45);
      const fronts = waves.map(t0 => 1 - (time - t0) * waveSpeed).filter(f => f > -0.2);
      for (let i = 0; i < n; i++) {
        const d = discs[i];
        surfaceAt(app, d.t, d.a, time, 0.02, P, N);
        T.copy(app.frameAt(d.t).t);
        // ambient ripple, stronger when the camera (a "blue light") comes close, plus waves from the lure
        let dil = 0.25 + (0.2 + 0.35 * near) * (0.5 + 0.5 * Math.sin(d.t * 38 - time * (1 + near * 2) + d.ph * 0.4));
        for (const f of fronts) { const x = (d.t - f) / 0.06; dil += Math.exp(-x * x) * 0.9; }
        const rr = Math.min(1.2, app.radius(d.t, d.a, time));
        const s = d.s * (0.06 + 0.2 * clamp(dil, 0, 1.3)) * (0.4 + 0.6 * rr);
        basisMatrix(m, P, T, N, s, s, 1);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// ------------------------------------------------------------------
// window-bands
// ------------------------------------------------------------------
export function windowBands(app, p, ctx) {
  const bays = p.bays ?? 20, per = p.perBay ?? 2;
  const from = p.from ?? 0.04, to = p.to ?? 0.9;
  const sides = p.sides || [Math.PI / 2, -Math.PI / 2];
  const lit = hdr(p.litColor || '#ffcf7a', p.litBoost ?? 1.6), dark = col(p.darkColor || '#20242a');
  const litFrac = p.litFraction ?? 0.75;
  const list = [];
  for (let k = 0; k < bays; k++) {
    const t0 = k / bays; if (t0 < from || t0 > to) continue;
    for (const a of sides) for (let w = 0; w < per; w++) list.push({ t: (k + 0.32 + (per > 1 ? w / (per - 1) : 0.5) * 0.36) / bays, a, k });
  }
  const r = rng(app.spec.slug + 'win');
  const win = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), list.length);
  win.instanceMatrix.setUsage(THREE.DynamicDrawUsage); win.frustumCulled = false;
  const on = list.map(() => r() < litFrac);
  list.forEach((_, i) => win.setColorAt(i, on[i] ? lit : dark));
  // rub rails: two dark strips per side per bay, just below the windows
  const railList = [];
  for (let k = 0; k < bays; k++) { const t0 = k / bays; if (t0 < from || t0 > to) continue; for (const a of sides) for (const off of [0.5, 0.7]) railList.push({ t: (k + 0.5) / bays, a: a + Math.sign(a || 1) * off }); }
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: col(p.railColor || '#141414'), roughness: 0.6 }), railList.length);
  rails.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rails.frustumCulled = false;
  app.group.add(win, rails);
  pickable(ctx, win, app, p.basedOn, p.label || 'bus-bay windows');
  const bayLen = app.L / bays;
  const P = V(), N = V(), T = V(), m = new THREE.Matrix4();
  let flick = 0;
  return {
    update(time, dt, camera) {
      // windows switch on/off now and then, like people moving around inside
      if ((flick += dt) > 0.4) {
        flick = 0;
        const i = Math.floor(r() * list.length); on[i] = r() < litFrac;
        win.setColorAt(i, on[i] ? lit : dark); win.instanceColor.needsUpdate = true;
      }
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        surfaceAt(app, w.t, w.a, time, 0.03, P, N);
        T.copy(app.frameAt(w.t).t);
        const rr = app.radius(w.t, w.a, time);
        basisMatrix(m, P, T, N, Math.min(bayLen * 0.3, rr * 0.55), Math.min(0.7, rr * 0.5), 1);
        win.setMatrixAt(i, m);
      }
      win.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < railList.length; i++) {
        const w = railList[i];
        surfaceAt(app, w.t, w.a, time, 0.02, P, N);
        T.copy(app.frameAt(w.t).t);
        const rr = app.radius(w.t, w.a, time);
        basisMatrix(m, P, T, N, bayLen * 0.85, Math.max(0.05, rr * 0.07), 0.08);
        rails.setMatrixAt(i, m);
      }
      rails.instanceMatrix.needsUpdate = true;
    },
  };
}

// ------------------------------------------------------------------
// repaint-bands (writes the limb's vertex colours)
// ------------------------------------------------------------------
export function repaintBands(app, p, ctx) {
  const attr = app.tube.geometry.attributes.color;
  const { M, R } = app.tube;
  const base = col(p.base || app.palette[0]);
  const murals = (p.colors || app.palette.slice(1)).map(c => col(c));
  const from = p.from ?? 0.4, to = p.to ?? 0.7, bands = p.bands ?? 14;
  const creep = p.creep ?? 0.12; // how far the mutation front wanders over time
  const c = new THREE.Color();
  function paint(shift) {
    const arr = attr.array;
    for (let i = 0; i < M; i++) {
      const t = i / (M - 1);
      const mix = smooth(from - shift, to - shift, t);
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * Math.PI * 2;
        const idx = ((Math.floor(t * bands + 1.6 * Math.sin(a * 2 + t * 21)) % murals.length) + murals.length) % murals.length;
        c.copy(base).lerp(murals[idx], mix);
        const k = (i * (R + 1) + j) * 3;
        arr[k] = c.r; arr[k + 1] = c.g; arr[k + 2] = c.b;
      }
    }
    attr.needsUpdate = true;
  }
  paint(0);
  let acc = 0;
  return {
    update(time, dt) {
      if (!creep || (acc += dt) < 1) return;
      acc = 0; paint(creep * (0.5 + 0.5 * Math.sin(time * 0.05)));
    },
  };
}

// ------------------------------------------------------------------
// absorb-redden
// ------------------------------------------------------------------
export function absorbRedden(app, p, ctx) {
  const attr = app.tube.geometry.attributes.color;
  const orig = attr.array.slice();
  const red = col(p.color || '#c2213a');
  const fullAt = p.fullAt ?? 10, max = p.max ?? 12, dur = p.duration ?? 2.4;
  const r = rng(app.spec.slug + 'absorb');
  const eaten = [];
  let total = 0, pending = [];
  ctx.on('open', ({ finding, app: src }) => {
    if (!src || src === app) return;
    const node = ctx.nodeIndex.get(finding.id);
    if (!node || eaten.some(e => e.id === finding.id)) return;
    pending.push({ id: finding.id, title: finding.title, src, from: node.g.getWorldPosition(V()) });
  });
  function redden() {
    const k = Math.min(1, total / fullAt) * 0.85;
    const arr = attr.array, c = new THREE.Color();
    for (let i = 0; i < arr.length; i += 3) {
      c.setRGB(orig[i], orig[i + 1], orig[i + 2]).lerp(red, k);
      arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b;
    }
    attr.needsUpdate = true;
  }
  const P = V(), N = V(), Q = V();
  return {
    update(time, dt, camera) {
      for (const e of pending) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ color: col(e.src.accent), emissive: col(e.src.accent), emissiveIntensity: 0.9, roughness: 0.25 }));
        m.position.copy(e.from);
        app.group.add(m);
        pickable(ctx, m, app, p.basedOn, p.label || 'swallowed', `swallowed: ${e.title}`);
        eaten.push({ ...e, m, born: time, t: 0.3 + r() * 0.6, a: r() * Math.PI * 2, landed: false });
        if (eaten.length > max) { const old = eaten.shift(); app.group.remove(old.m); unpick(ctx, old.m); old.m.geometry.dispose(); old.m.material.dispose(); }
      }
      pending = [];
      for (const e of eaten) {
        const u = clamp((time - e.born) / dur, 0, 1), s = u * u * (3 - 2 * u);
        surfaceAt(app, e.t, e.a, time, 0, P, N);
        const rr = app.radius(e.t, e.a, time);
        P.addScaledVector(N, -rr * 0.3 + Math.sin(time * 1.3 + e.a) * 0.08); // half sunk, slowly bobbing
        Q.copy(e.from).lerp(P, s); Q.y += Math.sin(Math.PI * u) * 5;
        e.m.position.copy(Q);
        e.m.scale.setScalar(1 - 0.35 * s);
        if (u >= 1 && !e.landed) {
          e.landed = true; total++; redden();
          if (ctx.audio?.ctx) {
            const g = 0.012 + 0.04 * nearness(camera, P, 60), pan = panOf(camera, P);
            noise(ctx.audio, { filter: 'lowpass', freq: 700, to: 120, q: 4, dur: 0.4, gain: g, pan });
            tone(ctx.audio, { freq: 160, to: 55, dur: 0.35, gain: g * 0.8, pan });
          }
        }
      }
    },
  };
}

// ------------------------------------------------------------------
// periodic-flash
// ------------------------------------------------------------------
export function periodicFlash(app, p, ctx) {
  const period = p.period ?? 1.3373;
  const amount = p.amount ?? 1.1, decay = p.decay ?? 7, bodyAmount = p.bodyAmount ?? 0.18;
  const mats = [app.material, ...app.branches.map(b => b.tube.mesh.material)];
  const base = mats.map(m => m.emissiveIntensity);
  const bodyMat = ctx.body?.mesh.material, bodyBase = bodyMat?.emissiveIntensity ?? 0;
  let lastK = -1;
  app.fx ??= {};
  return {
    update(time, dt, camera) {
      const x = time % period, k = Math.floor(time / period);
      const f = Math.exp(-x * decay);
      app.fx.flash = f;
      mats.forEach((m, i) => { m.emissiveIntensity = base[i] + amount * f; });
      if (bodyMat) bodyMat.emissiveIntensity = bodyBase + bodyAmount * f;
      if (k !== lastK) {
        lastK = k;
        if (p.click !== false && ctx.audio?.ctx) {
          const g = 0.004 + 0.03 * limbNearness(app, camera, 60);
          noise(ctx.audio, { filter: 'highpass', freq: 3500, q: 0.7, dur: 0.035, gain: g, attack: 0.001 });
          tone(ctx.audio, { freq: 1100, to: 700, dur: 0.05, gain: g * 0.5, attack: 0.001 });
        }
      }
    },
  };
}

// ------------------------------------------------------------------
// ridge-plot
// ------------------------------------------------------------------
export function ridgePlot(app, p, ctx) {
  const lines = p.lines ?? 22, pts = p.points ?? 72, W = p.width ?? 6, H = p.height ?? 5.4;
  const t = p.t ?? 0.5, offset = p.offset ?? 7, ang = p.angle ?? 1.2;
  const g = new THREE.Group();
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.15, H * 1.35), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }));
  back.position.set(0, H * 0.55, -0.05); // centred on the stack of ridges (local y 0..H)
  const pos = new Float32Array(lines * (pts - 1) * 2 * 3);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: hdr(p.color || '#f4f0e0', 1.1), transparent: true, opacity: 0.95 }));
  seg.frustumCulled = false;
  g.add(back, seg);
  ctx.scene.add(g);
  pickable(ctx, back, app, p.basedOn, p.label || 'pulse plot');
  const src = (lines, i, x, time) => {
    // the central quarter carries the pulse; the edges are near-flat noise
    const env = Math.exp(-Math.pow(x / (W * 0.16), 2));
    const n1 = Math.max(0, noise3(x * 1.6, i * 0.71, time * 0.15) + 0.35) + 0.5 * Math.max(0, noise3(x * 3.4 + 7, i * 1.3, time * 0.2));
    return env * n1 * 1.3 + 0.03 * noise3(x * 6, i * 2.1, 3);
  };
  const P = V(), N = V();
  return {
    update(time, dt, camera) {
      surfaceAt(app, t, ang, time, offset, P, N);
      g.position.copy(P);
      g.quaternion.copy(camera.quaternion);
      g.visible = camera.position.distanceTo(P) > 4;
      if (!g.visible) return;
      const flash = app.fx?.flash ?? 0;
      const scroll = time * (p.scroll ?? 1.5);
      let k = 0;
      for (let i = 0; i < lines; i++) {
        const row = i - Math.floor(scroll);
        const y0 = H - (i + (scroll % 1)) * (H / lines);
        let px = -W / 2, py = y0 + src(lines, row, px, time) * (0.9 + 0.6 * flash);
        for (let j = 1; j < pts; j++) {
          const x = -W / 2 + (j / (pts - 1)) * W;
          const y = y0 + src(lines, row, x, time) * (0.9 + 0.6 * flash);
          pos[k++] = px; pos[k++] = py; pos[k++] = 0; pos[k++] = x; pos[k++] = y; pos[k++] = 0;
          px = x; py = y;
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
