import * as THREE from 'three';

// ---------- seeded random ----------
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed) {
  let a = typeof seed === 'string' ? hashStr(seed) : seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- cheap smooth 3D noise (value noise) ----------
const P = new Uint8Array(512);
{ const r = rng(1337); const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
function grad(h, x, y, z) {
  const u = (h & 15) < 8 ? x : y, v = (h & 15) < 4 ? y : ((h & 15) === 12 || (h & 15) === 14 ? x : z);
  return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
}
export function noise3(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  return lerp(lerp(lerp(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u),
                   lerp(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
              lerp(lerp(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u),
                   lerp(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v), w);
}

// ---------- colour helpers ----------
export function col(hex) { return new THREE.Color(hex); }
export function luminance(hex) { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
export function brightest(palette) { return [...palette].sort((a, b) => luminance(b) - luminance(a))[0]; }
export function darkest(palette) { return [...palette].sort((a, b) => luminance(a) - luminance(b))[0]; }
export function vivid(palette) {
  // most saturated colour
  return [...palette].sort((a, b) => {
    const ha = {}, hb = {}; new THREE.Color(a).getHSL(ha); new THREE.Color(b).getHSL(hb);
    return (hb.s * (1 - Math.abs(hb.l - 0.5))) - (ha.s * (1 - Math.abs(ha.l - 0.5)));
  })[0];
}

// ---------- canvas text → texture ----------
export function textTexture(text, { font = '600 48px Georgia, serif', color = '#fff', bg = null, maxWidth = 900, pad = 24, lineHeight = 1.2, border = null } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = font;
  const words = String(text).split(/\s+/);
  const lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  const size = parseInt(font.match(/(\d+)px/)[1], 10);
  const lh = size * lineHeight;
  const w = Math.min(maxWidth, Math.max(...lines.map(l => ctx.measureText(l).width))) + pad * 2;
  const h = lines.length * lh + pad * 2;
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  if (border) { g.strokeStyle = border; g.lineWidth = 6; g.strokeRect(3, 3, c.width - 6, c.height - 6); }
  g.font = font; g.fillStyle = color; g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, pad, pad + i * lh + (lh - size) / 2));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: c.width / c.height };
}

export function textSprite(text, opts = {}, height = 1) {
  const { tex, aspect } = textTexture(text, opts);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: opts.opacity ?? 1 });
  const s = new THREE.Sprite(mat);
  s.scale.set(height * aspect, height, 1);
  return s;
}

export function fibonacciDirs(n, seed = 0) {
  const out = []; const r = rng(seed + 7);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / Math.max(1, n - 1)) * 2 * 0.85 - 0.075;
    const rad = Math.sqrt(1 - y * y);
    const th = golden * i + r() * 0.4;
    out.push(new THREE.Vector3(Math.cos(th) * rad, y, Math.sin(th) * rad).normalize());
  }
  return out;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
