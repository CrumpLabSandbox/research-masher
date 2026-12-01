import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Appendage, Body } from './creature.js';
import { buildFindingNodes, buildDataFlowers, buildCollisions, buildChimeras, buildClutter, fmt, fmtYear, scaler } from './nodes.js';
import { MasherAudio } from './audio.js';
import { buildFeatures, applyEnvironment } from './features/index.js';
import { fibonacciDirs, col, darkest, escapeHtml as esc } from './util.js';

const $ = s => document.querySelector(s);

// ---------------- data loading ----------------
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }

async function loadRun() {
  const index = await getJSON('runs/index.json');
  const want = new URLSearchParams(location.search).get('run');
  const runMeta = index.runs.find(r => r.id === want) || index.runs[index.runs.length - 1];
  const base = `runs/${runMeta.id}/`;
  const run = await getJSON(base + 'run.json');
  const specs = (await Promise.all(run.topics.map(slug =>
    getJSON(`${base}topics/${slug}/specimen.json`).then(s => ({ ...s, slug: s.slug || slug })).catch(() => null)))).filter(Boolean);
  const mash = await getJSON(base + 'mash.json').catch(() => null);
  // optional design pass: runs/<id>/scene.json (missing = default look)
  const sceneCfg = await getJSON(base + 'scene.json').catch(() => null);
  return { index, runMeta, run, specs, mash, base, sceneCfg };
}

// ---------------- scene ----------------
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 1200);
camera.position.set(0, 18, 78);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.06;
controls.minDistance = 2; controls.maxDistance = 260;
controls.autoRotate = true; controls.autoRotateSpeed = 0.25;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// scrub NaN/Inf pixels before bloom; otherwise one bad pixel smears into black blocks through the blur chain
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      bool bad = any(isnan(c)) || any(isinf(c)) || c.r != c.r;
      gl_FragColor = bad ? vec4(0.0, 0.0, 0.0, 1.0) : min(c, vec4(64.0)); }`,
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  applyViewOffset();
});

const audio = new MasherAudio();
const pickables = [];
let apps = [], body, updaters = [], nodeIndex = new Map(), allNodes = [], collisions, data, features = null;
const lights = [];

function build(d) {
  data = d;
  const { specs, mash, base } = d;
  // atmosphere tinted by the darkest colours of every topic
  const fogC = new THREE.Color(0x000000);
  specs.forEach(s => fogC.add(col(darkest(s.style?.palette || ['#111111']))));
  fogC.multiplyScalar(1 / Math.max(1, specs.length)).lerp(new THREE.Color(0x05030a), 0.6);
  scene.background = fogC.clone().multiplyScalar(0.6);
  scene.fog = new THREE.FogExp2(scene.background, 0.006);

  scene.add(new THREE.HemisphereLight(0xfff2e0, 0x201030, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(30, 50, 40); scene.add(key);

  const dirs = fibonacciDirs(specs.length, specs.length);
  apps = specs.map((s, i) => new Appendage(s, dirs[i], i));
  apps.forEach(a => {
    scene.add(a.group);
    const L = new THREE.PointLight(col(a.accent), 15 + a.glow * 45, 45, 1.4);
    scene.add(L); lights.push({ L, a });
  });
  body = new Body(apps, d.runMeta.id);
  scene.add(body.group);

  apps.forEach(a => {
    const fn = buildFindingNodes(a, `${base}topics/${a.spec.slug}/`, pickables);
    fn.nodes.forEach(n => { nodeIndex.set(n.f.id, n); allNodes.push(n); });
    updaters.push(fn, buildDataFlowers(a, pickables));
  });
  const appsBySlug = new Map(apps.map(a => [a.spec.slug, a]));
  collisions = buildCollisions(mash, nodeIndex, scene, pickables);
  updaters.push(collisions, buildChimeras(mash, appsBySlug, scene, pickables), buildClutter(apps, scene));

  // per-run design pass: environment overrides plus research-driven features
  if (d.sceneCfg) {
    applyEnvironment(d.sceneCfg.environment, { scene, bloom, camera, controls });
    features = buildFeatures(d.sceneCfg, { scene, apps, body, pickables, nodeIndex, audio, bloom });
    updaters.push(features);
  }
}

// ---------------- camera focus / flying ----------------
let focus = null; // { get: () => Vector3, dist, app }
function flyTo(getPos, dist = 10, app = null, viewDir = null) {
  focus = { get: getPos, dist, app, viewDir };
  controls.autoRotate = false;
}
controls.addEventListener('start', () => { focus = null; });

const keys = new Set();
addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { keys.add(k); focus = null; controls.autoRotate = false; }
  if (k === ' ') { e.preventDefault(); discover(); }
  if (k === 't') toggleTour();
  if (k === 'm') toggleMute();
  if (k === 'r') goHome();
  if (k === 'escape') closeCard();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

function flyStep(dt) {
  if (!keys.size) return;
  const sp = (keys.has('shift') ? 60 : 22) * dt;
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  const mv = new THREE.Vector3();
  if (keys.has('w') || keys.has('arrowup')) mv.add(fwd);
  if (keys.has('s') || keys.has('arrowdown')) mv.sub(fwd);
  if (keys.has('d') || keys.has('arrowright')) mv.add(right);
  if (keys.has('a') || keys.has('arrowleft')) mv.sub(right);
  if (keys.has('e')) mv.y += 1;
  if (keys.has('q')) mv.y -= 1;
  mv.multiplyScalar(sp);
  camera.position.add(mv); controls.target.add(mv);
}

// ---------------- picking ----------------
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let hovered = null, downAt = null;
canvas.addEventListener('pointermove', e => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  const tip = $('#tooltip');
  tip.style.left = Math.min(innerWidth - 290, e.clientX + 16) + 'px'; tip.style.top = (e.clientY + 16) + 'px';
});
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  if (hovered) openTarget(hovered.userData.target, hovered);
});

function pick() {
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(pickables, false).find(h => h.object.visible);
  const obj = hit ? hit.object : null;
  if (obj !== hovered) {
    if (hovered && !hovered.userData.noHoverScale) hovered.scale.multiplyScalar(1 / 1.25);
    hovered = obj;
    const tip = $('#tooltip');
    if (obj) {
      if (!obj.userData.noHoverScale) obj.scale.multiplyScalar(1.25);
      const t = obj.userData.target;
      const label = t.feature ? [t.app.spec.topic + ' · ' + t.feature, t.label || t.finding.title]
        : t.type === 'finding' ? [t.app.spec.topic + ' · ' + t.finding.kind, t.finding.title]
        : t.type === 'dataset' ? [t.app.spec.topic + ' · data', t.dataset.title]
        : t.type === 'collision' ? ['collision', t.collision.title]
        : ['chimera', t.chimera.title];
      tip.innerHTML = `<span class="k">${esc(label[0])}</span>${esc(label[1])}`;
      tip.hidden = false;
      canvas.classList.add('hovering');
      audio.blip(t.app || t.A?.app || t.apps?.[0], (t.finding?.title || '').length);
      features?.emit('hover', t);
    } else { tip.hidden = true; canvas.classList.remove('hovering'); }
  }
}

// ---------------- cards ----------------
function setAccent(hex) { $('#card').style.setProperty('--accent', hex); }
function showCard(html, accent) {
  setAccent(accent || '#ff6a2a');
  $('#card-body').innerHTML = html;
  $('#card').hidden = false;
  $('#card').scrollTop = 0;
  applyViewOffset();
}
function closeCard() { $('#card').hidden = true; applyViewOffset(); }
// keep the focused thing visible beside the card instead of under it
function applyViewOffset() {
  const open = !$('#card').hidden && innerWidth > 700;
  if (open) camera.setViewOffset(innerWidth, innerHeight, Math.min(220, innerWidth * 0.2), 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
}
$('#card-close').onclick = closeCard;

function imgMeta(spec, file) { return (spec.images || []).find(i => i.file === file); }
function chipFor(app) { return `<span class="chip"><i style="background:${app.accent}"></i>${esc(app.spec.topic)}</span>`; }

function openTarget(t, obj) {
  if (!t) return;
  if (t.type === 'finding') return openFinding(t.finding, t.app);
  if (t.type === 'dataset') return openDataset(t.dataset, t.app, obj);
  if (t.type === 'collision') return openCollision(t.collision);
  if (t.type === 'chimera') return openChimera(t.chimera, t.apps, obj);
}

function openFinding(f, app) {
  features?.emit('open', { finding: f, app });
  const n = nodeIndex.get(f.id);
  if (n) flyTo(() => n.g.getWorldPosition(new THREE.Vector3()), f.image ? 9 : 7, app);
  const im = f.image ? imgMeta(app.spec, f.image) : null;
  const related = (collisions?.list || []).filter(o => o.c.a === f.id || o.c.b === f.id);
  const html = `
    ${chipFor(app)} <span class="eyebrow">${esc(f.kind)}</span>
    <h2>${esc(f.title)}</h2>
    ${f.image ? `<img src="${esc(data.base)}topics/${esc(app.spec.slug)}/${esc(f.image)}" alt="${esc(im?.caption || f.title)}">
      ${im ? `<div class="credit">${esc(im.caption || '')} — ${esc(im.author || 'unknown')} · ${esc(im.license || '')} · <a href="${esc(im.sourceUrl)}" target="_blank" rel="noopener">source</a></div>` : ''}` : ''}
    ${f.value != null ? `<div class="big">${esc(fmt(f.value))} ${esc(f.unit || '')}</div>` : ''}
    ${f.year != null ? `<div class="big">${esc(fmtYear(f.year))}</div>` : ''}
    <p>${esc(f.text)}</p>
    ${f.source?.url ? `<div class="src">Source: <a href="${esc(f.source.url)}" target="_blank" rel="noopener">${esc(f.source.title || f.source.url)}</a></div>` : ''}
    ${related.map(o => { const other = o.c.a === f.id ? o.B : o.A; return `<div class="mini" data-col="${esc(o.c.id)}"><span class="eyebrow">collides with ${esc(other.app.spec.topic)}</span><b>${esc(o.c.title)}</b></div>`; }).join('')}
    <div class="row">
      <button data-go="prev">← limb</button><button data-go="next">limb →</button>
      <button data-go="topic">About ${esc(app.spec.topic)}</button>
    </div>`;
  showCard(html, app.accent);
  const list = (app.spec.findings || []);
  const i = list.indexOf(f);
  $('#card-body').querySelector('[data-go=next]').onclick = () => openFinding(list[(i + 1) % list.length], app);
  $('#card-body').querySelector('[data-go=prev]').onclick = () => openFinding(list[(i - 1 + list.length) % list.length], app);
  $('#card-body').querySelector('[data-go=topic]').onclick = () => openTopic(app);
  $('#card-body').querySelectorAll('[data-col]').forEach(el => el.onclick = () => openCollision(related.find(o => o.c.id === el.dataset.col).c));
}

function openDataset(d, app, obj) {
  if (obj) flyTo(() => obj.parent.getWorldPosition(new THREE.Vector3()), 14, app);
  const pts = (d.points || []).filter(p => isFinite(Number(p.value)));
  const norm = scaler(pts.map(p => Number(p.value)));
  const bh = 20, W = 360, lw = 120;
  const svg = `<svg viewBox="0 0 ${W} ${pts.length * bh + 6}" width="100%" role="img" aria-label="${esc(d.title)}">
    ${pts.map((p, i) => { const w = norm(Number(p.value)) * (W - lw - 60);
      return `<text x="${lw - 6}" y="${i * bh + 14}" text-anchor="end">${esc(String(p.label).slice(0, 20))}</text>
      <rect x="${lw}" y="${i * bh + 3}" width="${Math.max(1, w)}" height="${bh - 7}" rx="2" fill="${app.palette[i % app.palette.length]}"></rect>
      <text x="${lw + w + 5}" y="${i * bh + 14}">${esc(fmt(p.value))}</text>`; }).join('')}
  </svg>`;
  showCard(`${chipFor(app)} <span class="eyebrow">dataset${d.unit ? ' · ' + esc(d.unit) : ''}${norm.log ? ' · log scale' : ''}</span>
    <h2>${esc(d.title)}</h2>${svg}
    ${d.source?.url ? `<div class="src">Source: <a href="${esc(d.source.url)}" target="_blank" rel="noopener">${esc(d.source.title || d.source.url)}</a></div>` : ''}
    <div class="row"><button data-go="play">♪ Play the data</button></div>`, app.accent);
  const play = () => audio.sonify(app, pts.map(p => Number(p.value)));
  $('#card-body').querySelector('[data-go=play]').onclick = play;
  play();
}

function openCollision(c) {
  const o = (collisions?.list || []).find(x => x.c === c || x.c.id === c.id);
  if (!o) return;
  flyTo(() => o.knot.position.clone(), 16);
  const mini = n => `<div class="mini" data-f="${esc(n.f.id)}">${chipFor(n.app)}<b>${esc(n.f.title)}</b><span class="src">${esc((n.f.text || '').slice(0, 140))}…</span></div>`;
  showCard(`<span class="eyebrow">collision</span><h2>${esc(c.title)}</h2><p>${esc(c.text)}</p>${mini(o.A)}${mini(o.B)}
    <div class="row"><button data-go="rand">another collision →</button></div>`, o.A.app.accent);
  $('#card-body').querySelectorAll('[data-f]').forEach(el => el.onclick = () => { const n = nodeIndex.get(el.dataset.f); openFinding(n.f, n.app); });
  $('#card-body').querySelector('[data-go=rand]').onclick = () => { const l = collisions.list; openCollision(l[Math.floor(Math.random() * l.length)].c); };
}

function openChimera(ch, cApps, obj) {
  if (obj) flyTo(() => obj.getWorldPosition(new THREE.Vector3()), 9);
  showCard(`<span class="eyebrow">chimera</span><h2>${esc(ch.title)}</h2><div class="chips" style="justify-content:flex-start">${cApps.map(chipFor).join('')}</div><p>${esc(ch.text)}</p>`, cApps[0]?.accent);
}

function openTopic(app) {
  flyTo(() => app.pointAt(0.55), 38, app, app.dir.clone().multiplyScalar(0.6).add(app.u).normalize());
  const s = app.style, snd = s.sound || {};
  showCard(`${chipFor(app)}<h2>${esc(app.spec.topic)}</h2>
    <p><em>${esc(app.spec.tagline || '')}</em></p>
    ${(app.spec.summary || '').split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')}
    <span class="eyebrow">style DNA</span>
    <div class="swatches">${app.palette.map(c => `<i style="background:${c}" title="${c}"></i>`).join('')}</div>
    <dl>
      <dt>motion</dt><dd>${esc(s.motion)} — ${esc(s.motionNotes || '')}</dd>
      <dt>body</dt><dd>${esc(s.primitive)} — ${esc(s.geometryNotes || '')}</dd>
      <dt>materials</dt><dd>${esc((s.materials || []).join(', '))}</dd>
      <dt>textures</dt><dd>${esc((s.textures || []).join(', '))}</dd>
      <dt>sound</dt><dd>${esc(snd.character || '')} (${esc(snd.waveform)} at ${esc(snd.baseFreqHz)} Hz, ${esc(snd.rhythm)})</dd>
      <dt>specimens</dt><dd>${(app.spec.findings || []).length} findings · ${(app.spec.datasets || []).length} datasets · ${(app.spec.images || []).length} images</dd>
    </dl>
    <div class="row"><button data-go="first">first finding →</button></div>`, app.accent);
  $('#card-body').querySelector('[data-go=first]').onclick = () => openFinding(app.spec.findings[0], app);
}

function openCredits() {
  const items = apps.flatMap(a => (a.spec.images || []).map(im => ({ a, im })));
  showCard(`<span class="eyebrow">sources &amp; credits</span><h2>Image credits</h2>
    <p>Every image here is public domain or openly licensed. Findings link to their sources in each card.</p>
    <ul class="credits-list">${items.map(({ a, im }) => `<li><b>${esc(im.caption || im.file)}</b> — ${esc(im.author || 'unknown')} · ${esc(im.license)} · <a href="${esc(im.sourceUrl)}" target="_blank" rel="noopener">source</a> <span class="src">(${esc(a.spec.topic)})</span></li>`).join('')}</ul>`, '#bbbbbb');
}

// ---------------- discovery / tour ----------------
function discover() {
  const pool = [...allNodes.map(n => () => openFinding(n.f, n.app)), ...(collisions?.list || []).map(o => () => openCollision(o.c))];
  if (pool.length) pool[Math.floor(Math.random() * pool.length)]();
}
let tourTimer = null;
function toggleTour() {
  if (tourTimer) { clearInterval(tourTimer); tourTimer = null; } else { discover(); tourTimer = setInterval(discover, 9000); }
  document.querySelector('[data-act=tour]').classList.toggle('on', !!tourTimer);
}
let muted = false;
function toggleMute() { muted = !muted; audio.setMuted(muted); document.querySelector('[data-act=mute]').classList.toggle('on', muted); }
function goHome() { focus = null; flyTo(() => new THREE.Vector3(), 78); setTimeout(() => { focus = null; controls.autoRotate = true; }, 2500); closeCard(); }
document.querySelectorAll('#keys button').forEach(b => b.onclick = () => ({ discover, tour: toggleTour, home: goHome, mute: toggleMute, credits: openCredits })[b.dataset.act]());

// ---------------- loop ----------------
const clock = new THREE.Clock();
let pickTick = 0;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta()), time = clock.elapsedTime;
  flyStep(dt);
  if (focus) {
    const p = focus.get();
    controls.target.lerp(p, 0.08);
    const want = (focus.viewDir ? focus.viewDir.clone() : camera.position.clone().sub(p).normalize()).multiplyScalar(focus.dist).add(p);
    camera.position.lerp(want, 0.045);
  }
  controls.update();
  for (const a of apps) a.update(time, camera);
  // lights hover beside each limb, never inside it (a light touching a surface overflows the HDR buffer and bloom smears it into black blocks)
  for (const l of lights) { const fr = l.a.frameAt(0.8); l.L.position.copy(l.a.pointAt(0.8)).addScaledVector(fr.n, 6).addScaledVector(l.a.dir, 2); }
  body?.update(time, camera);
  for (const u of updaters) u.update(time, camera);
  if (++pickTick % 3 === 0 && pickables.length) pick();
  audio.update(camera, focus?.app);
  composer.render();
}

// ---------------- boot ----------------
(async function boot() {
  let d;
  try { d = await loadRun(); } catch (e) {
    $('#intro-name').textContent = 'No specimens yet';
    $('#intro-blurb').textContent = 'Run the research step to fill runs/. (' + e.message + ')';
    return;
  }
  build(d);
  const name = d.mash?.creatureName || d.run.title || d.runMeta.id;
  $('#intro-name').textContent = name;
  $('#creature-name').textContent = name;
  document.title = `${name} · Research Masher`;
  $('#intro-blurb').textContent = d.mash?.blurb || `A creature grown from ${d.specs.length} research topics.`;
  $('#intro-topics').innerHTML = apps.map(chipFor).join('');
  const sel = $('#run-select');
  sel.innerHTML = d.index.runs.map(r => `<option value="${esc(r.id)}"${r.id === d.runMeta.id ? ' selected' : ''}>${esc(r.title || r.id)}</option>`).join('');
  sel.onchange = () => { location.search = '?run=' + encodeURIComponent(sel.value); };
  $('#legend').innerHTML = apps.map((a, i) => `<button data-i="${i}" title="${esc(a.spec.tagline || '')}"><span class="sw" style="background:linear-gradient(135deg, ${a.palette.slice(0, 4).join(',')})"></span><span class="name">${esc(a.spec.topic)}</span></button>`).join('');
  $('#legend').querySelectorAll('button').forEach(b => b.onclick = () => openTopic(apps[+b.dataset.i]));
  const enter = $('#enter');
  enter.disabled = false;
  enter.onclick = () => { $('#intro').classList.add('gone'); audio.start(apps); features?.startAudio(audio); };
  frame();
})();
// debug handle for poking at the scene from the console
window.__masher = { scene, camera, controls, bloom, renderer, get apps() { return apps; }, get features() { return features; } };
