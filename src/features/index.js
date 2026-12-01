// Feature registry. A run can ship runs/<id>/scene.json naming features by
// mechanism; each one grows out of a specific finding (its `basedOn`).
// See docs/scene-schema.md for the contract and every type's params.
import * as THREE from 'three';
import { tipLure, flipOutArms, roofRack, triggerEnvelope } from './rigs.js';
import { chromatophoreSkin, windowBands, repaintBands, absorbRedden, periodicFlash, ridgePlot } from './skin.js';
import { conveyorPlates, chainLoop, crossSectionDiscs } from './orbiters.js';
import { sparkEmitter, particleWeather, meteorStreaks, cavitationSnap } from './particles.js';
import { thereminGlide, sonarPing, bloopSweep } from './sound.js';

// type -> factory(app | null, params, ctx) => { update?(time, dt, camera), startAudio?(audio) }
export const FEATURES = {
  'tip-lure': tipLure,
  'flip-out-arms': flipOutArms,
  'roof-rack': roofRack,
  'trigger-envelope': triggerEnvelope,
  'chromatophore-skin': chromatophoreSkin,
  'window-bands': windowBands,
  'repaint-bands': repaintBands,
  'absorb-redden': absorbRedden,
  'periodic-flash': periodicFlash,
  'ridge-plot': ridgePlot,
  'conveyor-plates': conveyorPlates,
  'chain-loop': chainLoop,
  'cross-section-discs': crossSectionDiscs,
  'spark-emitter': sparkEmitter,
  'particle-weather': particleWeather,
  'meteor-streaks': meteorStreaks,
  'cavitation-snap': cavitationSnap,
  'theremin-glide': thereminGlide,
  'sonar-ping': sonarPing,
  'bloop-sweep': bloopSweep,
};
// features that need a limb to hang on
const NEEDS_LIMB = new Set(['tip-lure', 'flip-out-arms', 'roof-rack', 'trigger-envelope', 'chromatophore-skin', 'window-bands', 'repaint-bands', 'absorb-redden', 'periodic-flash', 'ridge-plot', 'conveyor-plates', 'chain-loop', 'cross-section-discs', 'spark-emitter', 'cavitation-snap', 'theremin-glide', 'sonar-ping']);

// background, fog, bloom and camera start from scene.environment
export function applyEnvironment(env, { scene, bloom, camera, controls }) {
  if (!env) return;
  if (env.background) scene.background = new THREE.Color(env.background);
  if (env.fog) {
    const c = new THREE.Color(env.fog.color || env.background || scene.background);
    scene.fog = new THREE.FogExp2(c, env.fog.density ?? scene.fog?.density ?? 0.006);
  }
  if (env.bloom) {
    if (env.bloom.strength != null) bloom.strength = env.bloom.strength;
    if (env.bloom.radius != null) bloom.radius = env.bloom.radius;
    if (env.bloom.threshold != null) bloom.threshold = env.bloom.threshold;
  }
  if (env.camera?.position) camera.position.fromArray(env.camera.position);
  if (env.camera?.target) controls.target.fromArray(env.camera.target);
}

// ctx: { scene, apps, body, pickables, nodeIndex, audio, bloom }
export function buildFeatures(cfg, base) {
  const listeners = new Map();
  const appsBySlug = new Map(base.apps.map(a => [a.spec.slug, a]));
  const byId = new Map();
  base.apps.forEach(a => (a.spec.findings || []).forEach(f => byId.set(f.id, { f, app: a })));
  const ctx = {
    ...base, appsBySlug,
    finding(id, app) { const h = byId.get(id); if (!h) console.warn('[features] unknown basedOn finding', id); return h || null; },
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
    emit(name, payload) { for (const fn of listeners.get(name) || []) { try { fn(payload); } catch (e) { console.warn('[features]', name, e); } } },
  };
  const list = [];
  function add(fx, app) {
    const make = FEATURES[fx.type];
    if (!make) { console.warn('[features] unknown type', fx.type); return; }
    if (!app && NEEDS_LIMB.has(fx.type)) { console.warn('[features]', fx.type, 'needs a topic limb'); return; }
    try { const inst = make(app, fx, ctx); if (inst) list.push({ type: fx.type, inst, dead: false }); }
    catch (e) { console.warn('[features] failed to build', fx.type, e); }
  }
  for (const fx of cfg?.environment?.effects || []) add(fx, fx.target ? appsBySlug.get(fx.target) || null : null);
  for (const [slug, arr] of Object.entries(cfg?.topicFeatures || {})) {
    const app = appsBySlug.get(slug);
    if (!app) { console.warn('[features] no limb for topic', slug); continue; }
    for (const fx of arr || []) add(fx, app);
  }
  let last = null;
  return {
    count: list.length,
    emit: ctx.emit,
    update(time, camera) {
      const dt = last === null ? 0 : Math.min(0.05, Math.max(0, time - last)); last = time;
      for (const f of list) {
        if (f.dead || !f.inst.update) continue;
        // one broken feature switches itself off instead of spamming every frame
        try { f.inst.update(time, dt, camera); } catch (e) { f.dead = true; console.warn('[features] disabled', f.type, e); }
      }
    },
    startAudio(audio) {
      for (const f of list) { if (!f.dead && f.inst.startAudio) { try { f.inst.startAudio(audio); } catch (e) { console.warn('[features] audio', f.type, e); } } }
    },
  };
}
