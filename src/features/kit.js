// Shared helpers for scene features: sampling the limb surface without
// allocating, building orientation matrices, wiring pickables to findings,
// and a few quiet Web Audio one-shots.
import * as THREE from 'three';
import { col, rng } from '../util.js';
import { dotTexture } from '../nodes.js';

export { THREE, col, rng, dotTexture };

const clamp01 = t => Math.max(0, Math.min(1, t));
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a || 1e-6)); return t * t * (3 - 2 * t); };
export const UP = new THREE.Vector3(0, 1, 0);

// spine point at t (0 root .. 1 tip), written into out
export function spineAt(app, t, out) {
  const x = clamp01(t) * (app.M - 1), i = Math.floor(x), f = x - i;
  return out.lerpVectors(app.spine[i], app.spine[Math.min(i + 1, app.M - 1)], f);
}

// cross-section stretch used by Appendage.update (ribbon is a flat ellipse)
export function crossOf(app) { return app.primitive === 'ribbon' ? [2.6, 0.18] : [1, 1]; }

// point on the limb surface at (t, angle a), plus its outward normal
export function surfaceAt(app, t, a, time, lift, outP, outN) {
  const fr = app.frameAt(t);
  spineAt(app, t, outP);
  const [sx, sy] = crossOf(app);
  const r = app.radius(t, a, time);
  const ca = Math.cos(a), sa = Math.sin(a);
  outP.addScaledVector(fr.n, ca * sx * r).addScaledVector(fr.b, sa * sy * r);
  let nx = ca / sx, ny = sa / sy; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
  outN.copy(fr.n).multiplyScalar(nx).addScaledVector(fr.b, ny);
  if (outN.lengthSq() < 1e-8) outN.copy(app.dir); else outN.normalize();
  if (lift) outP.addScaledVector(outN, lift);
  return outP;
}

// matrix whose local X follows `along`, local Z follows `normal`, scaled and placed at pos
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _s = new THREE.Vector3();
export function basisMatrix(m, pos, along, normal, sx = 1, sy = 1, sz = 1) {
  _z.copy(normal); if (_z.lengthSq() < 1e-10) _z.set(0, 0, 1); _z.normalize();
  _y.crossVectors(_z, along);
  if (_y.lengthSq() < 1e-10) { _y.set(0, 1, 0).cross(_z); if (_y.lengthSq() < 1e-10) _y.set(1, 0, 0).cross(_z); }
  _y.normalize();
  _x.crossVectors(_y, _z);
  m.makeBasis(_x, _y, _z);
  m.scale(_s.set(sx || 1e-4, sy || 1e-4, sz || 1e-4));
  m.setPosition(pos);
  return m;
}

// the radial direction around the spine closest to world-up at t (for roofs and racks)
export function upAngle(app, t) {
  const fr = app.frameAt(t);
  const d = UP.dot(fr.t);
  const ux = UP.x - fr.t.x * d, uy = UP.y - fr.t.y * d, uz = UP.z - fr.t.z * d;
  if (ux * ux + uy * uy + uz * uz < 1e-6) return 0;
  return Math.atan2(ux * fr.b.x + uy * fr.b.y + uz * fr.b.z, ux * fr.n.x + uy * fr.n.y + uz * fr.n.z);
}

// make an object open a finding card when clicked; the tooltip names the feature
export function pickable(ctx, obj, app, findingId, feature, label) {
  const hit = ctx.finding(findingId, app);
  if (!hit) return obj;
  obj.userData.target = { type: 'finding', finding: hit.f, app: hit.app, feature, label };
  if (obj.isInstancedMesh) {
    obj.userData.noHoverScale = true;
    // instances move every frame; a big sphere keeps the raycaster from culling stale bounds
    obj.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  }
  ctx.pickables.push(obj);
  return obj;
}
export function unpick(ctx, obj) { const i = ctx.pickables.indexOf(obj); if (i >= 0) ctx.pickables.splice(i, 1); }

// palette colour, scaled (values > 1 push it over the bloom threshold)
export function hdr(hex, k = 1) { return col(hex).multiplyScalar(k); }

// 0..1 loudness/visibility falloff with camera distance
const _p = new THREE.Vector3();
export function nearness(camera, p, range) { return Math.pow(Math.max(0, 1 - camera.position.distanceTo(p) / range), 2); }
export function limbNearness(app, camera, range = 70, t = 0.6) { return nearness(camera, spineAt(app, t, _p), range); }

// ---------------- audio one-shots (all routed into a quiet fx bus) ----------------
export function fxBus(audio) {
  if (!audio?.ctx) return null;
  if (!audio._fxBus) {
    const ctx = audio.ctx, g = ctx.createGain(); g.gain.value = 1;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    g.connect(audio.master); g.connect(wet); wet.connect(audio.verb);
    audio._fxBus = g;
  }
  return audio._fxBus;
}
function panned(ctx, bus, pan) {
  if (!pan) return bus;
  const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(bus); return p;
}
export function tone(audio, { freq = 440, to = null, type = 'sine', dur = 0.3, gain = 0.03, attack = 0.005, pan = 0, when = 0 } = {}) {
  const bus = fxBus(audio); if (!bus || gain <= 0.0005) return;
  const ctx = audio.ctx, t = ctx.currentTime + when;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(panned(ctx, bus, pan)); o.start(t); o.stop(t + dur + 0.05);
}
export function noise(audio, { freq = 2000, to = null, q = 1, filter = 'bandpass', dur = 0.2, gain = 0.03, attack = 0.004, pan = 0, when = 0 } = {}) {
  const bus = fxBus(audio); if (!bus || !audio.noiseBuf || gain <= 0.0005) return;
  const ctx = audio.ctx, t = ctx.currentTime + when;
  const src = ctx.createBufferSource(); src.buffer = audio.noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = filter; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(panned(ctx, bus, pan));
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
}
// stereo position of a world point as seen by the camera
const _q = new THREE.Vector3();
export function panOf(camera, p) { _q.copy(p).project(camera); return isFinite(_q.x) ? clamp(_q.x, -1, 1) : 0; }
