import * as THREE from 'three';
import { noise3, rng, col, vivid } from './util.js';
import { dotTexture } from './nodes.js';

const UP = new THREE.Vector3(0, 1, 0);
export const BODY_R = 6;

// ---------------------------------------------------------------
// Deformable tube: a ring of vertices around a moving spine.
// ---------------------------------------------------------------
export class TubeMesh {
  constructor(M, R, material, colorAt) {
    this.M = M; this.R = R;
    const n = M * (R + 1);
    const pos = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const idx = [];
    for (let i = 0; i < M - 1; i++) for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j, b = a + R + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    for (let i = 0; i < M; i++) {
      const c = colorAt(i / (M - 1));
      for (let j = 0; j <= R; j++) { const k = (i * (R + 1) + j) * 3; colors[k] = c.r; colors[k + 1] = c.g; colors[k + 2] = c.b; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setIndex(idx);
    this.geometry = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.T = Array.from({ length: M }, () => new THREE.Vector3());
    this.N = Array.from({ length: M }, () => new THREE.Vector3());
    this.B = Array.from({ length: M }, () => new THREE.Vector3());
  }
  // parallel-transport frames
  frames(sp) {
    const { M, T, N, B } = this;
    for (let i = 0; i < M; i++) {
      const a = sp[Math.max(0, i - 1)], b = sp[Math.min(M - 1, i + 1)];
      T[i].subVectors(b, a);
      if (T[i].lengthSq() < 1e-10) T[i].copy(i ? T[i - 1] : UP); // guard degenerate segments
      T[i].normalize();
    }
    N[0].crossVectors(T[0], Math.abs(T[0].y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    B[0].crossVectors(T[0], N[0]);
    for (let i = 1; i < M; i++) {
      B[i].crossVectors(T[i], N[i - 1]);
      if (B[i].lengthSq() < 1e-8) B[i].copy(B[i - 1]);
      B[i].normalize();
      N[i].crossVectors(B[i], T[i]).normalize();
    }
  }
  update(sp, radius, cross = null) {
    this.frames(sp);
    const { M, R, N, B } = this;
    const p = this.geometry.attributes.position.array;
    for (let i = 0; i < M; i++) {
      const t = i / (M - 1);
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * Math.PI * 2;
        let cx = Math.cos(a), cy = Math.sin(a);
        if (cross) { const c = cross(t, a); cx *= c[0]; cy *= c[1]; }
        const r = radius(t, a);
        const k = (i * (R + 1) + j) * 3;
        p[k] = sp[i].x + (N[i].x * cx + B[i].x * cy) * r;
        p[k + 1] = sp[i].y + (N[i].y * cx + B[i].y * cy) * r;
        p[k + 2] = sp[i].z + (N[i].z * cx + B[i].z * cy) * r;
      }
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

function paletteRamp(palette) {
  const cols = palette.map(col);
  return t => {
    const x = t * (cols.length - 1), i = Math.floor(x), f = x - i;
    return cols[Math.min(i, cols.length - 1)].clone().lerp(cols[Math.min(i + 1, cols.length - 1)], f);
  };
}

const METAL_WORDS = /chrome|steel|metal|iron|copper|brass|aluminium|aluminum|nickel|tin|silver|gold/i;

// ---------------------------------------------------------------
// One appendage per topic. Its shape, motion and material come
// from the topic's style DNA.
// ---------------------------------------------------------------
export class Appendage {
  constructor(spec, dir, index) {
    this.spec = spec;
    const s = this.style = spec.style || {};
    this.dir = dir.clone();
    this.index = index;
    this.rand = rng(spec.slug);
    this.u = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    this.v = new THREE.Vector3().crossVectors(dir, this.u).normalize();
    this.M = 72;
    const nF = (spec.findings || []).length;
    this.L = 24 + Math.min(18, nF * 0.6);
    this.bendA = (this.rand() - 0.5) * 2;
    this.bendB = (this.rand() - 0.5) * 2;
    this.speed = 0.25 + (s.speed ?? 0.5) * 1.6;
    this.rough = s.roughness ?? 0.5;
    this.glow = s.glow ?? 0.3;
    this.motion = s.motion || 'drift';
    this.primitive = s.primitive || 'tube';
    this.tempo = s.sound?.tempoBpm || 60;
    this.palette = (s.palette && s.palette.length >= 2) ? s.palette : ['#888888', '#dddddd'];
    this.accent = vivid(this.palette);
    this.spine = Array.from({ length: this.M }, () => new THREE.Vector3());
    this.group = new THREE.Group();

    const metal = METAL_WORDS.test((s.materials || []).join(' '));
    const flat = ['crystalline', 'lattice'].includes(this.primitive) || this.motion === 'stack' || this.motion === 'snap';
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.25 + this.rough * 0.7,
      metalness: metal ? 0.75 : 0.1,
      emissive: col(this.accent),
      emissiveIntensity: this.glow * 0.55,
      flatShading: flat,
      wireframe: this.primitive === 'lattice',
      side: THREE.DoubleSide,
    });
    const R = { crystalline: 5, lattice: 10, ribbon: 16, panel: 4 }[this.primitive] || 14;
    const ramp = paletteRamp(this.palette);
    this.ramp = ramp;
    this.tube = new TubeMesh(this.M, R, this.material, ramp);
    this.group.add(this.tube.mesh);

    // lattice gets a solid ghost core so it reads as a body
    if (this.primitive === 'lattice') {
      const ghost = this.material.clone(); ghost.wireframe = false; ghost.flatShading = false; ghost.side = THREE.FrontSide; ghost.transparent = true; ghost.opacity = 0.3; ghost.depthWrite = false;
      this.ghost = new TubeMesh(this.M, 8, ghost, ramp);
      this.group.add(this.ghost.mesh);
    }

    // branch motion: sprout sub-tendrils
    this.branches = [];
    if (this.motion === 'branch' || this.primitive === 'lattice') {
      const nb = 4 + Math.floor(this.rand() * 4);
      for (let b = 0; b < nb; b++) {
        const m = this.material.clone(); m.wireframe = false;
        const tb = new TubeMesh(20, 6, m, t => ramp(Math.min(1, 0.4 + t * 0.6)));
        this.group.add(tb.mesh);
        this.branches.push({ tube: tb, at: 0.25 + this.rand() * 0.6, ang: this.rand() * Math.PI * 2, len: 5 + this.rand() * 7, sp: Array.from({ length: 20 }, () => new THREE.Vector3()) });
      }
    }

    // panel primitive: comic-panel frames threaded on the spine
    this.panels = [];
    if (this.primitive === 'panel') {
      const n = 14;
      for (let k = 0; k < n; k++) {
        const w = 2.2 + this.rand() * 1.6, h = 1.6 + this.rand() * 1.4;
        const shape = new THREE.Shape();
        shape.moveTo(-w / 2, -h / 2); shape.lineTo(w / 2, -h / 2); shape.lineTo(w / 2, h / 2); shape.lineTo(-w / 2, h / 2); shape.lineTo(-w / 2, -h / 2);
        const hole = new THREE.Path();
        const bw = 0.22;
        hole.moveTo(-w / 2 + bw, -h / 2 + bw); hole.lineTo(-w / 2 + bw, h / 2 - bw); hole.lineTo(w / 2 - bw, h / 2 - bw); hole.lineTo(w / 2 - bw, -h / 2 + bw);
        shape.holes.push(hole);
        const g = new THREE.ShapeGeometry(shape);
        const m = new THREE.MeshStandardMaterial({ color: col(this.palette[k % this.palette.length]), side: THREE.DoubleSide, emissive: col(this.accent), emissiveIntensity: 0.15 });
        const mesh = new THREE.Mesh(g, m);
        this.group.add(mesh);
        this.panels.push({ mesh, t: 0.1 + (k / n) * 0.88, spin: (this.rand() - 0.5) * 0.6 });
      }
    }

    // motes: little particles clinging to / swarming around the limb
    const nm = this.motion === 'swarm' ? 700 : 220;
    const mp = new Float32Array(nm * 3), mc = new Float32Array(nm * 3);
    this.moteSeeds = [];
    for (let i = 0; i < nm; i++) {
      const c = col(this.palette[i % this.palette.length]);
      mc[i * 3] = c.r; mc[i * 3 + 1] = c.g; mc[i * 3 + 2] = c.b;
      this.moteSeeds.push([this.rand(), this.rand() * Math.PI * 2, 1 + this.rand() * (this.motion === 'swarm' ? 6 : 2.5), this.rand()]);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    mg.setAttribute('color', new THREE.BufferAttribute(mc, 3));
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: dotTexture(), size: 0.35, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.motes.frustumCulled = false;
    this.group.add(this.motes);

    this.snapState = { k: -1, from: [], to: [] };
    this._tmp = new THREE.Vector3();
  }

  // --- spine animation, by motion type ---
  computeSpine(time) {
    const { M, dir, u, v, L, spine } = this;
    // `phase` lets a scene feature (e.g. trigger-envelope) drive the motion clock; unset = time * speed
    const tt = this.phase ?? time * this.speed;
    const beat = this.tempo / 60;
    let snapK = 0, snapF = 0;
    if (this.motion === 'snap') { const x = time * beat * 0.5; snapK = Math.floor(x); snapF = Math.min(1, (x - snapK) * 6); }
    for (let i = 0; i < M; i++) {
      const t = i / (M - 1);
      const p = spine[i];
      const reach = BODY_R * 0.85 + t * L;
      p.copy(dir).multiplyScalar(reach);
      // a resting curl, unique per topic
      p.addScaledVector(u, this.bendA * Math.sin(t * Math.PI * 0.9) * t * L * 0.35);
      p.addScaledVector(v, this.bendB * Math.sin(t * Math.PI * 1.3) * t * L * 0.25);
      const amp = Math.pow(t, 1.3);
      let ou = 0, ov = 0, od = 0;
      switch (this.motion) {
        case 'ooze':
          ou = Math.sin(tt * 0.6 + t * 3) * 2.5 * amp;
          ov = noise3(t * 2, tt * 0.2, this.index) * 4 * amp;
          p.y -= t * t * 6; // sag under its own weight
          break;
        case 'stack': {
          ou = Math.sin(tt * 0.5 + t * 2) * 2 * amp; ov = Math.cos(tt * 0.4 + t * 2.5) * 2 * amp;
          break;
        }
        case 'scrawl':
          ou = Math.cos(t * 34 + tt * 2.2) * 1.4 * t + Math.sin(tt * 0.5 + t * 2) * 2 * amp;
          ov = Math.sin(t * 34 + tt * 2.2) * 1.4 * t * Math.sin(t * 5 + tt);
          break;
        case 'spin': {
          const a = tt * 2 + t * 7; ou = Math.cos(a) * 2.6 * amp; ov = Math.sin(a) * 2.6 * amp; break;
        }
        case 'coil': {
          const a = t * 22 + tt * 1.5; ou = Math.cos(a) * 2.4 * t; ov = Math.sin(a) * 2.4 * t; break;
        }
        case 'pulse':
          ou = Math.sin(tt * 0.7 + t * 2) * 2 * amp; ov = Math.cos(tt * 0.5 + t * 3) * 1.5 * amp;
          od = Math.sin(time * beat * Math.PI * 2 - t * 6) * 0.8 * t; break;
        case 'snap': {
          const r1 = rng(snapK * 977 + this.index), r2 = rng((snapK + 1) * 977 + this.index);
          const seg = Math.floor(t * 6);
          for (let s = 0; s <= seg; s++) { r1(); r2(); }
          const a = (r1() - 0.5) * 8 * amp, b = (r2() - 0.5) * 8 * amp;
          ou = a + (b - a) * snapF; ov = Math.sin(seg * 1.7 + snapK) * 2 * amp; break;
        }
        case 'swarm':
        case 'branch':
        case 'drift':
        default:
          ou = noise3(t * 1.5, tt * 0.25, this.index * 3) * 5 * amp;
          ov = noise3(t * 1.5 + 9, tt * 0.25, this.index * 3) * 5 * amp;
      }
      if (this.primitive === 'spiral') { const a = t * 16 + tt; ou += Math.cos(a) * 1.8 * t; ov += Math.sin(a) * 1.8 * t; }
      // roughness jitter
      ou += noise3(t * 9, tt, this.index) * this.rough * 0.8 * t;
      if (this.motion === 'stack') { // sideways offsets jump in blocky steps, like stacked floors and setbacks
        const q = 1.4, floor = Math.floor(t * 12) / 12;
        ou = Math.round((ou + this.bendA * floor * 3) / q) * q;
        ov = Math.round((ov + this.bendB * floor * 3) / q) * q;
      }
      p.addScaledVector(u, ou).addScaledVector(v, ov).addScaledVector(dir, od);
    }
  }

  radius(t, a, time) {
    let base = (1 - t) * 1.9 + 0.22;
    const tt = this.phase ?? time * this.speed;
    switch (this.primitive) {
      case 'blobby': base *= 1 + 0.55 * noise3(t * 7, a * 0.6, tt * 0.3) + 0.25 * Math.sin(t * 20 - tt); break;
      case 'segmented': base *= 0.6 + 0.5 * Math.pow(Math.abs(Math.sin(t * Math.PI * 20)), 0.4); break;
      case 'crystalline': base *= 1 + 0.6 * Math.abs(noise3(t * 12, Math.floor(a * 2), 1)); break;
      case 'ribbon': base *= 1.2; break;
      case 'panel': base *= 0.35; break;
      case 'spiral': base *= 0.7; break;
    }
    if (this.motion === 'pulse') base *= 1 + 0.25 * Math.sin(time * (this.tempo / 60) * Math.PI * 2 - t * 10);
    base *= 1 + this.rough * 0.25 * noise3(t * 20, a * 2, tt * 0.5);
    return Math.max(0.05, base);
  }

  update(time, camera) {
    this.computeSpine(time);
    const cross = this.primitive === 'ribbon'
      ? (t, a) => [2.6, 0.18]
      : null;
    this.tube.update(this.spine, (t, a) => this.radius(t, a, time), cross);
    if (this.ghost) this.ghost.update(this.spine, (t, a) => this.radius(t, a, time) * 0.6);

    for (const b of this.branches) {
      const P = this.pointAt(b.at), fr = this.frameAt(b.at);
      const out = fr.n.clone().multiplyScalar(Math.cos(b.ang)).addScaledVector(fr.b, Math.sin(b.ang));
      for (let i = 0; i < 20; i++) {
        const t = i / 19;
        b.sp[i].copy(P).addScaledVector(out, t * b.len).addScaledVector(this.dir, t * t * 3)
          .addScaledVector(fr.t, Math.sin(time * this.speed + t * 4 + b.ang) * t * 1.5);
      }
      b.tube.update(b.sp, t => (1 - t) * 0.45 + 0.06);
    }

    for (const pn of this.panels) {
      const P = this.pointAt(pn.t), fr = this.frameAt(pn.t);
      pn.mesh.position.copy(P);
      pn.mesh.lookAt(P.clone().add(fr.t));
      pn.mesh.rotateZ(time * pn.spin);
      const s = 1.4 - pn.t * 0.7; pn.mesh.scale.setScalar(s);
    }

    const mp = this.motes.geometry.attributes.position.array;
    const swarm = this.motion === 'swarm';
    this.moteSeeds.forEach((m, i) => {
      const [t0, a0, r0, ph] = m;
      const t = swarm ? (t0 + time * 0.02 * (0.5 + ph)) % 1 : t0;
      const P = this.pointAt(t), fr = this.frameAt(t);
      const a = a0 + time * (swarm ? 1.5 : 0.3) * (ph - 0.5);
      const r = this.radius(t, a, time) + r0 * (swarm ? 1 + 0.5 * Math.sin(time * 2 + ph * 10) : 1);
      mp[i * 3] = P.x + (fr.n.x * Math.cos(a) + fr.b.x * Math.sin(a)) * r;
      mp[i * 3 + 1] = P.y + (fr.n.y * Math.cos(a) + fr.b.y * Math.sin(a)) * r;
      mp[i * 3 + 2] = P.z + (fr.n.z * Math.cos(a) + fr.b.z * Math.sin(a)) * r;
    });
    this.motes.geometry.attributes.position.needsUpdate = true;
  }

  pointAt(t) {
    const x = Math.max(0, Math.min(1, t)) * (this.M - 1), i = Math.floor(x), f = x - i;
    const a = this.spine[i], b = this.spine[Math.min(i + 1, this.M - 1)];
    return new THREE.Vector3().lerpVectors(a, b, f);
  }
  frameAt(t) {
    const i = Math.round(Math.max(0, Math.min(1, t)) * (this.M - 1));
    return { t: this.tube.T[i], n: this.tube.N[i], b: this.tube.B[i] };
  }
  tip() { return this.spine[this.M - 1]; }
}

// ---------------------------------------------------------------
// The central body: a lumpy, breathing blob that takes colour from
// whichever limb is nearest, plus eyes that watch the camera.
// ---------------------------------------------------------------
export class Body {
  constructor(appendages, seed = 'body') {
    this.apps = appendages;
    const g = new THREE.IcosahedronGeometry(BODY_R, 5);
    this.base = g.attributes.position.array.slice();
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      tmp.fromArray(this.base, i * 3).normalize();
      let best = null, bw = -2, second = null, sw = -2;
      for (const a of appendages) { const d = tmp.dot(a.dir); if (d > bw) { second = best; sw = bw; best = a; bw = d; } else if (d > sw) { second = a; sw = d; } }
      const c1 = best ? col(best.palette[Math.floor(Math.abs(noise3(tmp.x * 3, tmp.y * 3, tmp.z * 3)) * best.palette.length * 2) % best.palette.length]) : new THREE.Color(0x888888);
      const c2 = second ? col(second.palette[0]) : c1;
      const mix = THREE.MathUtils.clamp(0.5 - (bw - sw) * 2.5, 0, 0.5);
      const c = c1.lerp(c2, mix);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry = g;
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, emissive: 0x220011, emissiveIntensity: 0.4 }));
    this.group = new THREE.Group();
    this.group.add(this.mesh);

    // eyes
    const r = rng(seed);
    this.eyes = [];
    const nEyes = appendages.length + 3 + Math.floor(r() * 4);
    for (let i = 0; i < nEyes; i++) {
      const app = appendages[i % appendages.length];
      const dir = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      if (app) dir.lerp(app.dir, 0.15 + r() * 0.15).normalize();
      // keep eyes away from limb roots
      if (appendages.some(a => a.dir.dot(dir) > 0.9)) dir.negate();
      const size = 0.45 + r() * 0.9;
      const eye = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 14), new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.2 }));
      const iris = new THREE.Mesh(new THREE.SphereGeometry(size * 0.55, 16, 10), new THREE.MeshStandardMaterial({ color: col(app ? app.accent : '#44aa88'), emissive: col(app ? app.accent : '#44aa88'), emissiveIntensity: 0.5, roughness: 0.3 }));
      iris.position.z = size * 0.62;
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(size * 0.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0x050505 }));
      pupil.position.z = size * 0.88;
      const look = new THREE.Group(); look.add(ball, iris, pupil);
      eye.add(look);
      this.group.add(eye);
      this.eyes.push({ eye, look, dir, size, blink: r() * 10 });
    }
  }
  update(time, camera) {
    const p = this.geometry.attributes.position.array, b = this.base;
    const tmp = new THREE.Vector3();
    for (let i = 0; i < p.length; i += 3) {
      tmp.set(b[i], b[i + 1], b[i + 2]);
      const nx = tmp.x / BODY_R, ny = tmp.y / BODY_R, nz = tmp.z / BODY_R;
      let d = 1 + 0.18 * noise3(nx * 1.6 + time * 0.15, ny * 1.6, nz * 1.6) + 0.04 * Math.sin(time * 1.1);
      for (const a of this.apps) { const k = nx * a.dir.x + ny * a.dir.y + nz * a.dir.z; if (k > 0.75) d += (k - 0.75) * 1.4; }
      p[i] = tmp.x * d; p[i + 1] = tmp.y * d; p[i + 2] = tmp.z * d;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
    for (const e of this.eyes) {
      const breathe = 1 + 0.04 * Math.sin(time * 1.1);
      e.eye.position.copy(e.dir).multiplyScalar(BODY_R * 1.08 * breathe);
      e.look.lookAt(camera.position);
      const bl = (time + e.blink) % 6;
      e.look.scale.y = bl < 0.12 ? 0.1 : 1;
    }
  }
}
