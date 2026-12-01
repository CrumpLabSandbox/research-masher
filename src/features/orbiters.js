// Orbiters: things that travel around or along a limb.
//   conveyor-plates      plates with toppings riding a closed helical belt (instanced)
//   chain-loop           links running round an oval guide bar, chips thrown at the nose
//   cross-section-discs  slices threaded on the limb showing pictures, one "cut" per bar
import { THREE, col, rng, dotTexture, spineAt, surfaceAt, basisMatrix, pickable, hdr, limbNearness, nearness, tone, noise, panOf, clamp } from './kit.js';

const V = () => new THREE.Vector3();
function weighted(list, r) {
  const tot = list.reduce((s, x) => s + (x.weight ?? 1), 0);
  let u = r() * tot;
  for (const x of list) { u -= (x.weight ?? 1); if (u <= 0) return x; }
  return list[list.length - 1];
}

// ------------------------------------------------------------------
// conveyor-plates
// ------------------------------------------------------------------
export function conveyorPlates(app, p, ctx) {
  const n = Math.min(80, p.count ?? 32);
  const from = p.from ?? 0.1, to = p.to ?? 0.85, turns = Math.round(p.turns ?? 5);
  const lift = p.lift ?? 0.9, speed = p.speed ?? 0.018;
  const plates = p.plates || [{ color: '#f7f4ea', weight: 5 }, { color: '#8fb339', weight: 3 }, { color: '#c8102e', weight: 2 }, { color: '#1f2a1c', weight: 1 }, { color: '#e8b04a', weight: 0.6 }];
  const toppings = p.toppings || [{ color: '#f47a3a', weight: 47 }, { color: '#c8102e', weight: 33 }, { color: '#f2a7a5', weight: 30 }];
  const r = rng(app.spec.slug + 'belt');
  const plateGeo = new THREE.CylinderGeometry(0.62, 0.48, 0.09, 22).rotateX(Math.PI / 2);
  const riceGeo = new THREE.CapsuleGeometry(0.17, 0.42, 4, 10).rotateZ(Math.PI / 2).translate(0, 0, 0.17);
  const netaGeo = new THREE.BoxGeometry(0.82, 0.4, 0.09).translate(0, 0, 0.36);
  const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; app.group.add(m); return m; };
  const plateM = mk(plateGeo, new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.2 }));
  const riceM = mk(riceGeo, new THREE.MeshStandardMaterial({ color: 0xf7f4ea, roughness: 0.9 }));
  const netaM = mk(netaGeo, new THREE.MeshStandardMaterial({ roughness: 0.25, emissive: 0x220806, emissiveIntensity: 0.4 }));
  pickable(ctx, plateM, app, p.basedOn, p.label || 'kaiten plate');
  pickable(ctx, netaM, app, p.basedOn, p.label || 'kaiten plate');
  const items = [];
  function respawn(i) {
    const it = items[i] || (items[i] = {});
    it.travel = 0; it.life = 1 + r() * ((p.maxLaps ?? 3) - 1);
    plateM.setColorAt(i, col(weighted(plates, r).color));
    netaM.setColorAt(i, col(weighted(toppings, r).color));
  }
  for (let i = 0; i < n; i++) { respawn(i); items[i].travel = r() * items[i].life; }
  // the chain belt itself: a closed polyline following the same path
  const NB = 260, bpos = new Float32Array(NB * 3);
  const bgeo = new THREE.BufferGeometry(); bgeo.setAttribute('position', new THREE.BufferAttribute(bpos, 3));
  const belt = new THREE.LineLoop(bgeo, new THREE.LineBasicMaterial({ color: col(p.beltColor || '#e8d3a9'), transparent: true, opacity: 0.7 }));
  belt.frustumCulled = false; app.group.add(belt);
  const path = s => { const u = 0.5 - 0.5 * Math.cos(2 * Math.PI * s); return [from + (to - from) * u, s * turns * 2 * Math.PI]; };
  const P = V(), N = V(), T = V(), m = new THREE.Matrix4();
  let s0 = 0, tickAt = 0;
  return {
    update(time, dt, camera) {
      s0 = (s0 + dt * speed) % 1;
      for (let i = 0; i < n; i++) {
        const it = items[i];
        it.travel += dt * speed;
        if (it.travel > it.life + 0.05) respawn(i), plateM.instanceColor.needsUpdate = netaM.instanceColor.needsUpdate = true;
        // plates that have circled too long shrink away (the RFID check), new ones pop in
        const fade = clamp((it.life + 0.05 - it.travel) / 0.05, 0, 1) * clamp(it.travel / 0.02, 0, 1);
        const [t, a] = path((i / n + s0) % 1);
        surfaceAt(app, t, a, time, lift, P, N);
        T.copy(app.frameAt(t).t);
        const sc = Math.max(1e-3, fade) * (0.75 + 0.35 * Math.min(1, app.radius(t, a, time)));
        basisMatrix(m, P, T, N, sc, sc, sc);
        plateM.setMatrixAt(i, m); riceM.setMatrixAt(i, m); netaM.setMatrixAt(i, m);
      }
      plateM.instanceMatrix.needsUpdate = riceM.instanceMatrix.needsUpdate = netaM.instanceMatrix.needsUpdate = true;
      for (let j = 0; j < NB; j++) {
        const [t, a] = path(j / NB);
        surfaceAt(app, t, a, time, lift - 0.12, P, N);
        bpos[j * 3] = P.x; bpos[j * 3 + 1] = P.y; bpos[j * 3 + 2] = P.z;
      }
      bgeo.attributes.position.needsUpdate = true;
      // a steady plastic-chain rattle on the half beat
      if (ctx.audio?.ctx && time > tickAt) {
        tickAt = time + 30 / (app.tempo || 96);
        const g = 0.018 * limbNearness(app, camera, 55);
        if (g > 0.001) noise(ctx.audio, { filter: 'bandpass', freq: 2400 + Math.random() * 800, q: 3, dur: 0.035, gain: g, attack: 0.002 });
      }
    },
  };
}

// ------------------------------------------------------------------
// chain-loop
// ------------------------------------------------------------------
export function chainLoop(app, p, ctx) {
  const t = p.t ?? 0.7, ang = p.angle ?? 0, lift = p.lift ?? 0.4;
  const L = p.barLength ?? 5, R = p.barRadius ?? 0.55, nl = p.links ?? 40;
  const per = 2 * L + 2 * Math.PI * R;
  const g = new THREE.Group(); g.matrixAutoUpdate = false;
  const shape = new THREE.Shape();
  shape.moveTo(0, -R); shape.lineTo(L, -R); shape.absarc(L, 0, R, -Math.PI / 2, Math.PI / 2, false); shape.lineTo(0, R); shape.absarc(0, 0, R, Math.PI / 2, Math.PI * 1.5, false);
  const bar = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false, curveSegments: 16 }).translate(0, 0, -0.05), new THREE.MeshStandardMaterial({ color: col(p.barColor || '#8a9199'), metalness: 0.8, roughness: 0.35 }));
  const housing = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.4, 0.9), new THREE.MeshStandardMaterial({ color: col(p.housingColor || app.palette[4] || '#ff7a1a'), roughness: 0.45, emissive: col(app.accent), emissiveIntensity: 0.1 }));
  housing.position.set(-0.4, 0, 0);
  const links = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.12, 0.16), new THREE.MeshStandardMaterial({ color: col(p.linkColor || '#2a2a2a'), metalness: 0.9, roughness: 0.3, emissive: col(app.accent), emissiveIntensity: 0.15 }), nl);
  links.instanceMatrix.setUsage(THREE.DynamicDrawUsage); links.frustumCulled = false;
  g.add(bar, housing, links);
  app.group.add(g);
  pickable(ctx, bar, app, p.basedOn, p.label || 'saw chain');
  pickable(ctx, housing, app, p.basedOn, p.label || 'saw chain');
  // sawdust chips (world space)
  const nc = Math.min(400, p.chips ?? 220);
  const cpos = new Float32Array(nc * 3).fill(-1e4), vel = new Float32Array(nc * 3), life = new Float32Array(nc);
  const cgeo = new THREE.BufferGeometry(); cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
  const chips = new THREE.Points(cgeo, new THREE.PointsMaterial({ color: col(p.chipColor || '#d9b98c'), size: 0.16, map: dotTexture(), transparent: true, depthWrite: false }));
  chips.frustumCulled = false; ctx.scene.add(chips);
  let s = 0, emitAcc = 0, ci = 0;
  const P = V(), N = V(), T = V(), U = V(), m = new THREE.Matrix4(), lm = new THREE.Matrix4(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), loc = V(), nose = V(), noseDir = V();
  function onPerim(d, out) { // stadium perimeter, returns tangent angle
    d = ((d % per) + per) % per;
    if (d < L) { out.set(d, -R, 0); return 0; }
    d -= L; if (d < Math.PI * R) { const a = -Math.PI / 2 + d / R; out.set(L + Math.cos(a) * R, Math.sin(a) * R, 0); return a + Math.PI / 2; }
    d -= Math.PI * R; if (d < L) { out.set(L - d, R, 0); return Math.PI; }
    d -= L; const a = Math.PI / 2 + d / R; out.set(Math.cos(a) * R, Math.sin(a) * R, 0); return a + Math.PI / 2;
  }
  return {
    update(time, dt, camera) {
      const rpm = app.fx?.rpm ?? 1, rpm01 = app.fx?.rpm01 ?? 0.6;
      surfaceAt(app, t, ang, time, lift, P, N);
      T.copy(app.frameAt(t).t);
      U.crossVectors(N, T);
      basisMatrix(m, P, N, U); // local X sticks out from the limb, local Z is the bar's face normal
      g.matrix.copy(m); g.matrixWorldNeedsUpdate = true;
      g.visible = camera.position.distanceTo(P) > 3;
      s += dt * rpm * (p.chainSpeed ?? 6);
      for (let i = 0; i < nl; i++) {
        const a = onPerim(s + (i / nl) * per, loc);
        q.setFromAxisAngle(Z, a);
        lm.compose(loc, q, _one); links.setMatrixAt(i, lm);
      }
      links.instanceMatrix.needsUpdate = true;
      // chips fly off the nose, more at high RPM
      nose.set(L + R, 0, 0).applyMatrix4(m);
      noseDir.set(0.6, 1, 0).transformDirection(m);
      emitAcc += dt * 90 * rpm01 * rpm01;
      while (emitAcc > 1) {
        emitAcc -= 1; const k = ci++ % nc;
        cpos[k * 3] = nose.x; cpos[k * 3 + 1] = nose.y; cpos[k * 3 + 2] = nose.z;
        const sp = 3 + Math.random() * 4;
        vel[k * 3] = noseDir.x * sp + (Math.random() - 0.5) * 2; vel[k * 3 + 1] = noseDir.y * sp + Math.random() * 2; vel[k * 3 + 2] = noseDir.z * sp + (Math.random() - 0.5) * 2;
        life[k] = 1 + Math.random() * 0.8;
      }
      for (let k = 0; k < nc; k++) {
        if (life[k] <= 0) continue;
        life[k] -= dt;
        if (life[k] <= 0) { cpos[k * 3 + 1] = -1e4; continue; }
        vel[k * 3 + 1] -= 6 * dt;
        cpos[k * 3] += vel[k * 3] * dt; cpos[k * 3 + 1] += vel[k * 3 + 1] * dt; cpos[k * 3 + 2] += vel[k * 3 + 2] * dt;
      }
      cgeo.attributes.position.needsUpdate = true;
    },
  };
}
const _one = new THREE.Vector3(1, 1, 1);

// ------------------------------------------------------------------
// cross-section-discs: kazari-maki style pictures drawn on canvas
// ------------------------------------------------------------------
const DESIGNS = {
  flower(g, P) {
    g.fillStyle = P.green; [[-30, 46], [30, 46]].forEach(([x, y]) => { g.beginPath(); g.ellipse(x, y, 26, 12, x > 0 ? -0.5 : 0.5, 0, 7); g.fill(); });
    g.fillStyle = P.pink; for (let i = 0; i < 5; i++) { const a = i * 1.2566 - 1.57; g.beginPath(); g.arc(Math.cos(a) * 30, Math.sin(a) * 30 - 8, 22, 0, 7); g.fill(); }
    g.fillStyle = P.yellow; g.beginPath(); g.arc(0, -8, 17, 0, 7); g.fill();
  },
  panda(g, P) {
    g.fillStyle = P.nori; [[-44, -40], [44, -40]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 20, 0, 7); g.fill(); });
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 4, 58, 0, 7); g.fill();
    g.fillStyle = P.nori; [[-22, -4, 0.6], [22, -4, -0.6]].forEach(([x, y, r]) => { g.beginPath(); g.ellipse(x, y, 13, 18, r, 0, 7); g.fill(); });
    g.fillStyle = '#ffffff'; [[-20, -6], [20, -6]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); });
    g.fillStyle = P.nori; g.beginPath(); g.ellipse(0, 22, 9, 6, 0, 0, 7); g.fill();
  },
  face(g, P) {
    g.fillStyle = P.skin; g.beginPath(); g.arc(0, 0, 60, 0, 7); g.fill();
    g.fillStyle = P.nori; [[-22, -12], [22, -12]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); });
    g.fillStyle = P.pink; [[-36, 12], [36, 12]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); });
    g.strokeStyle = P.red; g.lineWidth = 6; g.beginPath(); g.arc(0, 10, 22, 0.3, Math.PI - 0.3); g.stroke();
  },
  letter(g, P) { g.fillStyle = P.red; g.font = '900 120px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('S', 0, 6); },
  butterfly(g, P) {
    g.fillStyle = P.orange; [[-30, -22, 30, 26], [30, -22, 30, 26]].forEach(([x, y, a, b]) => { g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill(); });
    g.fillStyle = P.pink; [[-24, 26, 20, 18], [24, 26, 20, 18]].forEach(([x, y, a, b]) => { g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill(); });
    g.fillStyle = P.nori; g.fillRect(-5, -44, 10, 90);
  },
  blossom(g, P) {
    g.fillStyle = P.pink; for (let i = 0; i < 5; i++) { const a = i * 1.2566 - 1.57; g.beginPath(); g.ellipse(Math.cos(a) * 34, Math.sin(a) * 34, 24, 18, a, 0, 7); g.fill(); }
    g.fillStyle = P.red; for (let i = 0; i < 5; i++) { const a = i * 1.2566 - 1.57; g.beginPath(); g.arc(Math.cos(a) * 16, Math.sin(a) * 16, 4, 0, 7); g.fill(); }
    g.fillStyle = P.yellow; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
  },
  bird(g, P) {
    g.fillStyle = P.orange; g.beginPath(); g.ellipse(4, 10, 46, 34, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(-30, -24, 24, 0, 7); g.fill();
    g.fillStyle = P.green; g.beginPath(); g.ellipse(14, 4, 26, 16, -0.4, 0, 7); g.fill();
    g.fillStyle = P.yellow; g.beginPath(); g.moveTo(-54, -26); g.lineTo(-72, -20); g.lineTo(-54, -16); g.fill();
    g.fillStyle = P.nori; g.beginPath(); g.arc(-34, -28, 5, 0, 7); g.fill();
  },
};

function makiTexture(design, pal) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const P = { nori: pal.nori || '#1f2a1c', rice: '#f7f4ea', pink: '#f2a7a5', red: '#c8102e', yellow: '#e8b04a', green: '#8fb339', orange: '#f47a3a', skin: '#e8d3a9' };
  g.fillStyle = P.nori; g.fillRect(0, 0, 256, 256);
  g.fillStyle = P.rice; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.fill();
  g.save(); g.translate(128, 128); (DESIGNS[design] || DESIGNS.flower)(g, P); g.restore();
  // rice-grain speckle over everything: each picture is built from tiny sub-rolls of rice
  const r = rng(design);
  for (let i = 0; i < 900; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 110;
    g.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.2})`;
    g.beginPath(); g.ellipse(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 3.2, 1.6, r() * 3, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function crossSectionDiscs(app, p, ctx) {
  const designs = p.designs || Object.keys(DESIGNS);
  const n = p.count ?? designs.length;
  const from = p.from ?? 0.16, to = p.to ?? 0.86, k = p.scale ?? 1.3;
  const every = p.cutEvery ?? 4; // beats between knife cuts
  const beat = 60 / (app.tempo || 96);
  const side = new THREE.MeshStandardMaterial({ color: col(p.noriColor || '#1f2a1c'), roughness: 0.85 });
  const discs = [];
  for (let i = 0; i < n; i++) {
    const d = designs[i % designs.length];
    const tex = makiTexture(d, { nori: p.noriColor });
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: p.glow ?? 0.12 });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.35, 40), [side, face, face]);
    app.group.add(mesh);
    pickable(ctx, mesh, app, p.basedOn, p.label || 'maki slice', `kazari-maki slice: ${d}`);
    discs.push({ mesh, t: from + (n > 1 ? i / (n - 1) : 0.5) * (to - from), a: (p.angle ?? 0.6) + (i % 2 ? Math.PI : 0) + i * 0.35, cutAt: -10, spin: i * 0.7 });
  }
  const P = V(), N = V(), T = V(), A = V(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  const threaded = p.mode === 'threaded', size = p.size ?? 1.15, lean = p.lean ?? 0.75;
  let lastCut = -1, which = 0;
  return {
    update(time, dt, camera) {
      const kc = Math.floor(time / (beat * every));
      if (kc !== lastCut) {
        lastCut = kc;
        const d = discs[which++ % discs.length]; d.cutAt = time;
        if (ctx.audio?.ctx && p.sound !== false) {
          spineAt(app, d.t, P);
          const g = 0.04 * nearness(camera, P, 50), pan = panOf(camera, P);
          noise(ctx.audio, { filter: 'bandpass', freq: 7000, to: 2200, q: 2, dur: 0.28, gain: g * 0.8, attack: 0.03, pan }); // the long pull-cut "shhk"
          tone(ctx.audio, { freq: 820, to: 600, type: 'triangle', dur: 0.09, gain: g, attack: 0.002, when: 0.32, pan });  // wooden knock on hinoki
          tone(ctx.audio, { freq: 1640, dur: 0.05, gain: g * 0.4, attack: 0.002, when: 0.32, pan });
        }
      }
      for (const d of discs) {
        const u = clamp((time - d.cutAt) / 0.7, 0, 1);
        const pop = Math.sin(Math.PI * u); // the freshly cut slice lifts off and settles back
        T.copy(app.frameAt(d.t).t);
        let rr;
        if (threaded) {
          // a collar threaded on the spine (the picture is mostly hidden by the limb)
          spineAt(app, d.t, P); A.copy(T); P.addScaledVector(T, pop * 0.9);
          rr = Math.max(app.radius(d.t, 0, time), app.radius(d.t, Math.PI, time)) * k + 0.25;
        } else {
          // a slice leaning against the limb, face turned outward so the picture shows
          surfaceAt(app, d.t, d.a, time, 0, P, N);
          rr = size * (0.75 + 0.25 * Math.min(1, app.radius(d.t, d.a, time)));
          P.addScaledVector(N, rr * 0.55 + pop * 1.4);
          A.copy(T).multiplyScalar(1 - lean).addScaledVector(N, lean);
          if (A.lengthSq() < 1e-6) A.copy(N);
          A.normalize();
        }
        q.setFromUnitVectors(Y, A);
        qs.setFromAxisAngle(Y, d.spin + Math.sin(time * 0.2 + d.spin) * 0.2 + pop * 0.8);
        d.mesh.quaternion.copy(q).multiply(qs);
        d.mesh.position.copy(P);
        d.mesh.scale.set(rr, 1, rr);
        d.mesh.visible = camera.position.distanceTo(d.mesh.position) > 2.5;
      }
    },
  };
}
