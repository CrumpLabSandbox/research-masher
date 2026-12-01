import * as THREE from 'three';
import { col, rng, textSprite, brightest, darkest } from './util.js';

const loader = new THREE.TextureLoader();
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

// ---------------------------------------------------------------
// Findings hang off each appendage on stalks. Their form depends on
// the finding kind.
// ---------------------------------------------------------------
export function buildFindingNodes(app, baseUrl, pickables) {
  const spec = app.spec;
  const r = rng(spec.slug + 'nodes');
  const findings = spec.findings || [];
  const n = findings.length;
  const density = spec.style?.density ?? 0.5;
  const pal = app.palette;
  const light = brightest(pal), dark = darkest(pal);
  const nodes = [];

  findings.forEach((f, i) => {
    const g = new THREE.Group();
    const c = col(pal[i % pal.length]);
    let pick;
    const kind = f.image ? 'image' : f.kind;
    switch (kind) {
      case 'image': pick = imageCard(g, baseUrl + f.image, app.accent); break;
      default: {
        const geoms = [new THREE.IcosahedronGeometry(0.7, 1), new THREE.OctahedronGeometry(0.8), new THREE.DodecahedronGeometry(0.75), new THREE.TorusKnotGeometry(0.45, 0.16, 48, 8)];
        const geo = f.kind === 'object' ? geoms[3] : geoms[i % 3];
        pick = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, emissive: col(app.accent), emissiveIntensity: 0.35 + app.glow * 0.5, roughness: 0.4, flatShading: true }));
        g.add(pick); break;
      }
      case 'stat': {
        const v = Math.abs(Number(f.value) || 1);
        const h = 0.8 + Math.min(6, Math.log10(v + 1) * 1.1);
        pick = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, h, 6), new THREE.MeshStandardMaterial({ color: c, emissive: col(app.accent), emissiveIntensity: 0.5, flatShading: true }));
        pick.position.y = h / 2;
        g.add(pick);
        const lbl = textSprite(`${fmt(f.value)} ${f.unit || ''}`.trim(), { font: '700 64px "Courier New", monospace', color: light, bg: hexA(dark, 0.75) }, 0.8);
        lbl.position.y = h + 0.7; g.add(lbl); g.userData.label = lbl;
        break;
      }
      case 'timeline': {
        pick = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.18, 8, 28), new THREE.MeshStandardMaterial({ color: c, emissive: col(app.accent), emissiveIntensity: 0.5 }));
        g.add(pick);
        if (f.year != null) {
          const lbl = textSprite(fmtYear(f.year), { font: '700 60px Georgia, serif', color: light }, 0.75);
          lbl.position.y = 1.4; g.add(lbl); g.userData.label = lbl;
        }
        break;
      }
      case 'quote': {
        pick = textSprite(`“${trim(f.text, 110)}”`, { font: 'italic 40px Georgia, serif', color: light, bg: hexA(dark, 0.85), maxWidth: 620, border: app.accent }, 2.4);
        g.add(pick); break;
      }
      case 'word': {
        pick = textSprite(f.title, { font: '800 90px Georgia, serif', color: light, maxWidth: 1400 }, 1.6);
        g.add(pick); break;
      }
      case 'oddity': {
        const geo = new THREE.IcosahedronGeometry(0.8, 2);
        const p = geo.attributes.position;
        for (let k = 0; k < p.count; k++) { const s = 1 + (rng(k + i)() > 0.75 ? 0.9 : 0); p.setXYZ(k, p.getX(k) * s, p.getY(k) * s, p.getZ(k) * s); }
        geo.computeVertexNormals();
        pick = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c, emissive: col(app.accent), emissiveIntensity: 0.9, flatShading: true }));
        g.add(pick); break;
      }
    }
    // title tag for most kinds
    if (!['quote', 'word'].includes(f.kind) && f.title) {
      const tag = textSprite(trim(f.title, 48), { font: '600 40px Georgia, serif', color: '#fff', bg: 'rgba(0,0,0,0.45)', maxWidth: 700 }, 0.55);
      tag.position.y = -1.3; g.add(tag); g.userData.tag = tag;
    }
    pick.userData.target = { type: 'finding', finding: f, app };
    pickables.push(pick);
    g.userData.pick = pick;

    const t = 0.12 + (n > 1 ? i / (n - 1) : 0.5) * 0.85 + (r() - 0.5) * 0.03;
    const ang = i * GOLDEN * 2 + r();
    const dist = 1.8 + r() * (2.5 + (1 - density) * 4);
    app.group.add(g);
    nodes.push({ g, f, t, ang, dist, bob: r() * 10, app });
  });

  // stalks connecting nodes to the limb
  const lp = new Float32Array(nodes.length * 6);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  const stalks = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: col(app.accent), transparent: true, opacity: 0.55 }));
  stalks.frustumCulled = false;
  app.group.add(stalks);

  return {
    nodes,
    update(time, camera) {
      nodes.forEach((nd, k) => {
        const P = app.pointAt(nd.t), fr = app.frameAt(nd.t);
        const a = nd.ang + Math.sin(time * 0.3 + nd.bob) * 0.3;
        const rr = app.radius(nd.t, a, time) + nd.dist;
        const off = fr.n.clone().multiplyScalar(Math.cos(a) * rr).addScaledVector(fr.b, Math.sin(a) * rr);
        nd.g.position.copy(P).add(off);
        nd.g.position.y += Math.sin(time * 0.8 + nd.bob) * 0.25;
        if (nd.g.userData.billboard) nd.g.quaternion.copy(camera.quaternion);
        else nd.g.rotation.y = time * 0.4 + nd.bob;
        const d = camera.position.distanceTo(nd.g.position);
        nd.g.visible = d > (nd.g.userData.billboard ? 6 : 3); // don't let a node smother the camera
        const vis = THREE.MathUtils.clamp(1.6 - d / 28, 0, 1);
        if (nd.g.userData.tag) { nd.g.userData.tag.material.opacity = vis; nd.g.userData.tag.visible = vis > 0.02; }
        lp[k * 6] = P.x; lp[k * 6 + 1] = P.y; lp[k * 6 + 2] = P.z;
        lp[k * 6 + 3] = nd.g.position.x; lp[k * 6 + 4] = nd.g.position.y; lp[k * 6 + 5] = nd.g.position.z;
      });
      lg.attributes.position.needsUpdate = true;
    },
  };
}

function imageCard(g, url, frameColor) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x333333, side: THREE.DoubleSide });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: col(frameColor), side: THREE.DoubleSide }));
  frame.position.z = -0.02;
  const H = 3.2;
  plane.scale.set(H, H, 1); frame.scale.set(H + 0.3, H + 0.3, 1);
  loader.load(url, tex => {
    tex.colorSpace = THREE.SRGBColorSpace;
    mat.map = tex; mat.color.set(0xcfcfcf); mat.needsUpdate = true; // dimmed so white paper stays under the bloom threshold
    const asp = tex.image.width / tex.image.height;
    plane.scale.set(H * asp, H, 1); frame.scale.set(H * asp + 0.3, H + 0.3, 1);
  }, undefined, () => {});
  g.add(frame, plane);
  g.userData.billboard = true;
  return plane;
}

// ---------------------------------------------------------------
// Datasets bloom near the limb tip as radial "data flowers".
// ---------------------------------------------------------------
export function buildDataFlowers(app, pickables) {
  const ds = app.spec.datasets || [];
  const flowers = ds.map((d, k) => {
    const g = new THREE.Group();
    const pts = (d.points || []).filter(p => isFinite(Number(p.value)));
    const norm = scaler(pts.map(p => Number(p.value)));
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), new THREE.MeshStandardMaterial({ color: col(app.accent), emissive: col(app.accent), emissiveIntensity: 0.8 }));
    g.add(hub);
    pts.forEach((p, i) => {
      const h = 0.4 + norm(Number(p.value)) * 5;
      const petal = new THREE.Mesh(new THREE.BoxGeometry(0.32, h, 0.32), new THREE.MeshStandardMaterial({ color: col(app.palette[i % app.palette.length]), emissive: col(app.accent), emissiveIntensity: 0.25 }));
      const a = (i / pts.length) * Math.PI * 2;
      petal.position.set(Math.cos(a) * (0.8 + h / 2), Math.sin(a) * (0.8 + h / 2), 0);
      petal.rotation.z = a - Math.PI / 2;
      g.add(petal);
      petal.userData.target = { type: 'dataset', dataset: d, app };
      pickables.push(petal);
    });
    hub.userData.target = { type: 'dataset', dataset: d, app };
    pickables.push(hub);
    const lbl = textSprite(d.title, { font: '600 40px Georgia, serif', color: '#fff', bg: 'rgba(0,0,0,0.5)', maxWidth: 700 }, 0.6);
    lbl.position.y = -1.2; g.add(lbl);
    app.group.add(g);
    return { g, t: 0.55 + (k / Math.max(1, ds.length)) * 0.45, ang: k * 2.1 + 1, spin: 0.15 + k * 0.05 };
  });
  return {
    update(time, camera) {
      for (const fl of flowers) {
        const P = app.pointAt(fl.t), fr = app.frameAt(fl.t);
        const rr = app.radius(fl.t, fl.ang, time) + 7;
        fl.g.position.copy(P).addScaledVector(fr.n, Math.cos(fl.ang) * rr).addScaledVector(fr.b, Math.sin(fl.ang) * rr);
        fl.g.quaternion.copy(camera.quaternion);
        fl.g.rotateZ(time * fl.spin);
        fl.g.visible = camera.position.distanceTo(fl.g.position) > 4;
      }
    },
  };
}

// ---------------------------------------------------------------
// Collisions: glowing bridges between findings of different topics.
// ---------------------------------------------------------------
export function buildCollisions(mash, nodeIndex, scene, pickables) {
  const out = [];
  for (const c of (mash?.collisions || [])) {
    const A = nodeIndex.get(c.a), B = nodeIndex.get(c.b);
    if (!A || !B) continue;
    const N = 48;
    const pos = new Float32Array(N * 3), colors = new Float32Array(N * 3);
    const ca = col(A.app.accent), cb = col(B.app.accent);
    for (let i = 0; i < N; i++) { const cc = ca.clone().lerp(cb, i / (N - 1)); colors.set([cc.r, cc.g, cc.b], i * 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.35 + 0.5 * (c.strength ?? 0.5), blending: THREE.AdditiveBlending, depthWrite: false }));
    line.frustumCulled = false;
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.55, 0.17, 64, 8, 2, 3), new THREE.MeshStandardMaterial({ color: ca.clone().lerp(cb, 0.5), emissive: ca.clone().lerp(cb, 0.5), emissiveIntensity: 1.1 }));
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    knot.userData.target = { type: 'collision', collision: c, A, B };
    pickables.push(knot);
    scene.add(line, knot, spark);
    out.push({ c, A, B, geo, knot, spark, N, phase: Math.random() });
  }
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3());
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  return {
    list: out,
    update(time) {
      for (const o of out) {
        o.A.g.getWorldPosition(a); o.B.g.getWorldPosition(b);
        curve.v0.copy(a); curve.v2.copy(b);
        curve.v1.copy(a).add(b).multiplyScalar(0.18);
        const p = o.geo.attributes.position.array;
        for (let i = 0; i < o.N; i++) { const q = curve.getPoint(i / (o.N - 1)); p[i * 3] = q.x; p[i * 3 + 1] = q.y; p[i * 3 + 2] = q.z; }
        o.geo.attributes.position.needsUpdate = true;
        o.knot.position.copy(curve.getPoint(0.5));
        o.knot.rotation.set(time * 0.7, time * 0.5, 0);
        o.spark.position.copy(curve.getPoint((time * 0.25 + o.phase) % 1));
      }
    },
  };
}

// ---------------------------------------------------------------
// Chimeras: hybrid ideas orbiting the body as translucent pods.
// ---------------------------------------------------------------
export function buildChimeras(mash, appsBySlug, scene, pickables) {
  const pods = (mash?.chimeras || []).map((ch, i) => {
    const g = new THREE.Group();
    const apps = (ch.topics || []).map(s => appsBySlug.get(s)).filter(Boolean);
    const c = apps.length ? apps.reduce((acc, a, k) => acc.lerp(col(a.accent), 1 / (k + 1)), col(apps[0].accent)) : new THREE.Color(0xffffff);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshPhysicalMaterial({ color: c, transparent: true, opacity: 0.28, roughness: 0.1, transmission: 0.3, emissive: c, emissiveIntensity: 0.25 }));
    g.add(shell);
    apps.forEach((a, k) => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: col(a.accent), emissive: col(a.accent), emissiveIntensity: 0.7, flatShading: true }));
      m.userData.k = k; m.userData.n = apps.length; g.add(m);
    });
    const lbl = textSprite(ch.title, { font: 'italic 700 48px Georgia, serif', color: '#fff', maxWidth: 800 }, 0.8);
    lbl.position.y = 3; g.add(lbl);
    shell.userData.target = { type: 'chimera', chimera: ch, apps };
    pickables.push(shell);
    scene.add(g);
    return { g, i, n: mash.chimeras.length };
  });
  return {
    update(time) {
      for (const p of pods) {
        const a = (p.i / p.n) * Math.PI * 2 + time * 0.05;
        const tilt = Math.sin(p.i * 1.7) * 0.6;
        p.g.position.set(Math.cos(a) * 15, Math.sin(a * 2 + p.i) * 4 + tilt * 8, Math.sin(a) * 15);
        p.g.children.forEach(m => {
          if (m.userData.n) { const aa = time + (m.userData.k / m.userData.n) * Math.PI * 2; m.position.set(Math.cos(aa) * 1, Math.sin(aa * 1.3) * 0.8, Math.sin(aa) * 1); m.rotation.x = time; }
        });
      }
    },
  };
}

// ---------------------------------------------------------------
// Ambient clutter: keyword confetti and a dust cloud.
// ---------------------------------------------------------------
export function buildClutter(apps, scene) {
  const words = [];
  apps.forEach(app => {
    const r = rng(app.spec.slug + 'kw');
    (app.style.keywords || []).forEach(k => {
      const s = textSprite(k, { font: `${r() > 0.5 ? 'italic ' : ''}700 64px Georgia, serif`, color: app.palette[Math.floor(r() * app.palette.length)], maxWidth: 1200 }, 0.8 + r() * 1.6);
      s.material.opacity = 0.55;
      const home = app.dir.clone().multiplyScalar(18 + r() * 30).add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(30));
      scene.add(s);
      words.push({ s, home, ph: r() * 10 });
    });
  });
  const n = 4000, pos = new Float32Array(n * 3), cs = new Float32Array(n * 3);
  const r = rng('dust');
  const allCols = apps.flatMap(a => a.palette).map(col);
  for (let i = 0; i < n; i++) {
    const d = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(30 + Math.pow(r(), 0.6) * 160);
    pos.set([d.x, d.y, d.z], i * 3);
    const c = allCols.length ? allCols[i % allCols.length] : new THREE.Color(0xffffff);
    cs.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  const dust = new THREE.Points(g, new THREE.PointsMaterial({ map: dotTexture(), size: 0.6, vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(dust);
  return {
    update(time, camera) {
      dust.rotation.y = time * 0.01; dust.rotation.x = Math.sin(time * 0.005) * 0.2;
      for (const w of words) {
        w.s.visible = camera.position.distanceTo(w.home) > 6;
        w.s.position.copy(w.home);
        w.s.position.x += Math.sin(time * 0.13 + w.ph) * 3;
        w.s.position.y += Math.cos(time * 0.11 + w.ph * 2) * 3;
        w.s.material.rotation = Math.sin(time * 0.2 + w.ph) * 0.3;
      }
    },
  };
}

// ---------- formatting ----------
export function fmt(v) {
  const n = Number(v);
  if (!isFinite(n)) return String(v ?? '');
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (Math.abs(n) >= 1e4) return Math.round(n).toLocaleString();
  return String(Math.round(n * 100) / 100);
}
export function fmtYear(y) {
  if (y <= -1e6) return `${fmt(-y)} years ago`.replace('M years', ' million years').replace('B years', ' billion years');
  if (y < 0) return `${-y} BCE`;
  return String(y);
}
// linear 0..1, or log when the data spans more than three orders of magnitude
export function scaler(vals) {
  const abs = vals.map(Math.abs).filter(v => v > 0);
  const max = Math.max(...abs, 1e-9), min = Math.min(...abs, max);
  if (max / min > 1000) {
    const lo = Math.log10(min) - 0.3, hi = Math.log10(max);
    const f = v => Math.abs(v) > 0 ? (Math.log10(Math.abs(v)) - lo) / (hi - lo) : 0;
    f.log = true; return f;
  }
  const f = v => Math.abs(v) / max; f.log = false; return f;
}

let _dot;
export function dotTexture() {
  if (_dot) return _dot;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (_dot = new THREE.CanvasTexture(c));
}
function trim(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function hexA(hex, a) { const c = col(hex); return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`; }
