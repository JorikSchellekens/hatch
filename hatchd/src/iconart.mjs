// Free icons (DESIGN 8, owner 2026-12-11: "shouldn't they be able to draw anything?").
// icon.svg can be any SVG. This module makes it safe and turns it into pixels:
//
//   sanitize(text)   the hard checks (the only things that refuse an icon: it cannot
//                    render, or it reaches outside the file) and the security strip
//   iconMode(svg)    "glyph" (one ink, no colours: Hatch's tile draws it) or "full"
//                    (colours or gradients: the SVG is the whole icon)
//   renderSquare     RGBA of the SVG fitted into an n x n square, by resvg (WebAssembly)
//   fullAdvice       notes for Claude on how a full icon reads at 48 px (never a refusal)
//
// Why resvg in hatchd and not an SVG engine on the phone: hatchd already has to see
// the icon (the 192 px preview Claude reads, the 48 px advice), so it renders once and
// the phone only draws a PNG with the system's icon mask. One renderer means the
// preview is exactly what the phone shows. resvg is a complete static-SVG renderer
// (gradients, strokes, transforms, clip paths, masks, filters, text) with no file or
// network access in its WebAssembly build. The .wasm (2.4 MB) ships next to hatchd.js
// (app/plugins/withHatchEngine.js) and loads on the first icon that needs it.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Resvg, initWasm } from '@resvg/resvg-wasm';

export const ART = {
  /** Larger than any icon needs; past this it is not a drawing. */
  maxBytes: 200_000,
  /** The full icon as the phone gets it (downscaled there to every size it needs). */
  fullPx: 512,
  /** The glyph mask (24-unit box), when the glyph needs resvg (strokes, transforms, text). */
  maskPx: 256,
};

// ---- the renderer --------------------------------------------------------------

let ready = null;
let loadError = null;

function wasmFile() {
  const c = [process.env.HATCH_RESVG_WASM];
  // Next to the one-file build (assets/engine-v2/hatchd/resvg.wasm on the phone).
  if (process.argv[1]) c.push(path.join(path.dirname(process.argv[1]), 'resvg.wasm'));
  try {
    // Not a literal, so the bundler leaves it alone (no build-machine path in hatchd.js).
    c.push(createRequire(import.meta.url).resolve(['@resvg', 'resvg-wasm', 'index_bg.wasm'].join('/')));
  } catch {}
  return c.find((f) => f && fs.existsSync(f)) || null;
}

/** Loads resvg once. Resolves true when it can render; never throws. */
export function loadRenderer() {
  ready ||= (async () => {
    const file = wasmFile();
    if (!file) {
      loadError = 'resvg.wasm not found';
      return false;
    }
    try {
      await initWasm(fs.readFileSync(file));
      return true;
    } catch (e) {
      if (/already initialized/i.test(String(e?.message || e))) return true;
      loadError = String(e?.message || e);
      return false;
    }
  })();
  return ready;
}
export const rendererError = () => loadError;

// Fonts for <text>: the phone's own Roboto, else whatever the dev machine has. Read
// only when an icon has text. [file, family]
const FONTS = [
  ['/system/fonts/Roboto-Regular.ttf', 'Roboto'],
  ['/system/fonts/RobotoStatic-Regular.ttf', 'Roboto'],
  ['/System/Library/Fonts/Supplemental/Arial.ttf', 'Arial'],
  ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', 'Arial'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'DejaVu Sans'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'DejaVu Sans'],
];
let fonts = null;
function fontOptions() {
  if (!fonts) {
    const found = FONTS.filter(([f]) => fs.existsSync(f));
    const family = found[0]?.[1] || 'sans-serif';
    fonts = {
      loadSystemFonts: false,
      fontBuffers: found.map(([f]) => new Uint8Array(fs.readFileSync(f))),
      defaultFontFamily: family,
      sansSerifFamily: family,
      serifFamily: family,
      monospaceFamily: family,
      cursiveFamily: family,
      fantasyFamily: family,
    };
  }
  return fonts;
}

/**
 * RGBA (straight alpha) of `svg` fitted into an n x n square and centred. A
 * non-square viewBox keeps its shape (`square` says so). Needs loadRenderer().
 * Throws with resvg's reason when the SVG does not parse.
 */
export function renderSquare(svg, n) {
  const opts = { font: /<text\b/i.test(svg) ? fontOptions() : { loadSystemFonts: false }, shapeRendering: 2, textRendering: 1 };
  const probe = new Resvg(svg, opts);
  const w0 = probe.width, h0 = probe.height;
  probe.free();
  if (!(w0 > 0 && h0 > 0)) throw new Error('it has no size (give the <svg> a viewBox)');
  const r = new Resvg(svg, { ...opts, fitTo: w0 >= h0 ? { mode: 'width', value: n } : { mode: 'height', value: n } });
  const img = r.render();
  const { width: w, height: h } = img;
  const src = img.pixels;
  const out = new Uint8Array(n * n * 4);
  const ox = Math.floor((n - w) / 2), oy = Math.floor((n - h) / 2);
  for (let y = 0; y < h; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= n) continue;
    for (let x = 0; x < w; x++) {
      const tx = x + ox;
      if (tx < 0 || tx >= n) continue;
      const s = (y * w + x) * 4, t = (ty * n + tx) * 4;
      // resvg gives premultiplied alpha; PNG wants straight.
      const a = src[s + 3];
      out[t + 3] = a;
      if (a) for (let k = 0; k < 3; k++) out[t + k] = Math.min(255, Math.round((src[s + k] * 255) / a));
    }
  }
  img.free();
  r.free();
  return { rgba: out, square: Math.abs(w0 - h0) < 1e-6 * Math.max(w0, h0) };
}

/** Throws resvg's reason when the SVG is not well-formed (needs loadRenderer()). */
export function parses(svg) {
  try {
    new Resvg(svg, { font: { loadSystemFonts: false } }).free();
  } catch (e) {
    throw Object.assign(new Error(`icon.svg does not parse: ${String(e?.message || e).replace(/^Error: /, '')}`), { hard: true });
  }
}

// ---- the hard checks and the security strip ------------------------------------

const fail = (msg) => Object.assign(new Error(msg), { hard: true });

/**
 * The only reasons an icon.svg is refused: it cannot render, or it reaches outside
 * the file. Returns {svg, removed}: the SVG with scripts' cousins taken out
 * (foreignObject, event handlers, outside links on <a>), and what was taken.
 */
export function sanitize(text) {
  let s = String(text).replace(/^﻿/, '');
  if (Buffer.byteLength(s) > ART.maxBytes) throw fail(`icon.svg is ${Math.round(Buffer.byteLength(s) / 1000)} KB; an icon is never more than ${ART.maxBytes / 1000} KB: simplify it`);
  if (!/<svg[\s>]/i.test(s)) throw fail('icon.svg has no <svg> element');
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw fail('icon.svg has a DOCTYPE or ENTITY: remove it');
  if (/<script[\s>/]/i.test(s)) throw fail('icon.svg has a <script>: icons never run code, remove it');
  if (/<image[\s>/]/i.test(s)) throw fail('icon.svg has an <image>: draw the icon with shapes, gradients and text, not pictures');
  if (/@import/i.test(s)) throw fail('icon.svg imports a style sheet: keep every style inside the file');
  if (/javascript:/i.test(s)) throw fail('icon.svg has a javascript: link: remove it');
  const removed = [];
  // <a href="https://...">: a link, not a picture. Its outside link goes; its contents stay.
  s = s.replace(/(<a\b[^>]*?)\s(?:xlink:)?href\s*=\s*("[^"]*"|'[^']*')/gi, (m, head, v) => {
    if (/^["']\s*#/.test(v)) return m;
    removed.push('a link');
    return head;
  });
  for (const m of s.matchAll(/\s(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const v = (m[2] ?? m[3]).trim();
    if (!v.startsWith('#')) throw fail(`icon.svg points outside itself (href="${v.slice(0, 40)}"): everything must be inside the file`);
  }
  for (const m of s.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
    if (!m[2].trim().startsWith('#')) throw fail(`icon.svg points outside itself (url(${m[2].slice(0, 40)})): everything must be inside the file`);
  }
  const before = s;
  s = s.replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>|<foreignObject\b[^>]*\/>/gi, '');
  if (s !== before) removed.push('<foreignObject>');
  const b2 = s;
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  if (s !== b2) removed.push('event handlers');
  return { svg: s, removed };
}

// ---- glyph or full icon ----------------------------------------------------------

const NAMED = { white: '#ffffff', black: '#000000', '#fff': '#ffffff', '#000': '#000000' };
const NO_PAINT = new Set(['', 'none', 'currentcolor', 'transparent', 'inherit']);

/**
 * "full" when the SVG has its own colours: a gradient or pattern, two or more
 * paints, or one paint that is not plain black or white. Otherwise "glyph": one
 * ink that Hatch draws on the app's tile. The file decides, so the icon can never
 * disagree with a flag somewhere else.
 */
export function iconMode(svg) {
  if (/<(linearGradient|radialGradient|pattern)\b/i.test(svg)) return 'full';
  const paints = new Set();
  for (const m of svg.matchAll(/(?<![\w-])(fill|stroke|stop-color|flood-color|color)\s*(?:=\s*("([^"]*)"|'([^']*)')|:\s*([^;"'}]+))/gi)) {
    const v = (m[3] ?? m[4] ?? m[5] ?? '').trim().toLowerCase();
    if (NO_PAINT.has(v)) continue;
    paints.add(NAMED[v] || v.replace(/\s+/g, ''));
  }
  if (paints.size >= 2) return 'full';
  if (paints.size === 1 && !['#ffffff', '#000000'].includes([...paints][0])) return 'full';
  return 'glyph';
}

// ---- advice for a full icon (never a refusal) --------------------------------------

/** Squircle coverage of pixel (x, y) in an n x n icon, the same shape as the preview tile. */
export function squircle(x, y, n) {
  const u = (2 * (x + 0.5)) / n - 1, v = (2 * (y + 0.5)) / n - 1;
  return Math.max(0, Math.min(1, (1 - (u ** 4 + v ** 4) ** 0.25) * n * 0.5));
}

const circle = (x, y, n) => Math.max(0, Math.min(1, (1 - Math.hypot((2 * (x + 0.5)) / n - 1, (2 * (y + 0.5)) / n - 1)) * n * 0.5 + 0.5));

/** RGBA cut to the icon's shape, round or squircle (for the preview Claude reads). */
export function maskShape(rgba, n, round) {
  const out = Uint8Array.from(rgba);
  const cover = round ? circle : squircle;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[(y * n + x) * 4 + 3] = Math.round(rgba[(y * n + x) * 4 + 3] * cover(x, y, n));
  return out;
}

/**
 * Thresholds, set between the samples in research/premium/free-icons (calibrate.mjs
 * prints the numbers): 6 good full icons pass with no note and 6 weak ones each
 * trip their own. Good icons measured: see-through 0, fine detail 0.03 to 0.08,
 * tone spread 10.6 to 21, corners 0; weak ones: 0.77, 0.50 to 0.56, 1.2 to 3.2,
 * 0.67. Twelve icons is a small set: these are advice, so a miss costs a note.
 */
export const ADVICE = {
  /** Share of the icon square that is see-through. */
  seeThrough: 0.1,
  /** Share of the picture's tonal variation finer than a 48 px pixel. */
  fineDetail: 0.3,
  /** Standard deviation of lightness (L*, 0..100) at 48 px. */
  flat: 6,
  /** Share of the edges (shapes, not smooth gradients) in the corners a round mask cuts. */
  corners: 0.2,
  /** Text height (font-size) as a share of the icon. */
  textSize: 0.2,
  /** Letters that still read at 48 px. */
  textChars: 4,
};

const lstar = (r, g, b) => {
  const l = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const y = 0.2126 * l(r) + 0.7152 * l(g) + 0.0722 * l(b);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
};

/** L* of an RGBA image over mid grey (what a see-through part shows on an average wallpaper). */
function lightness(rgba, n) {
  const L = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const a = rgba[k * 4 + 3] / 255;
    const c = [0, 1, 2].map((i) => rgba[k * 4 + i] * a + 128 * (1 - a));
    L[k] = lstar(c[0], c[1], c[2]);
  }
  return L;
}

/** The numbers behind the notes, for the calibration and the tests. */
export function fullMetrics(rgba, n, svg = '') {
  let inside = 0, clear = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const m = squircle(x, y, n);
    inside += m;
    clear += m * (1 - rgba[(y * n + x) * 4 + 3] / 255);
  }
  const L = lightness(rgba, n);
  const f = n / 48;
  // Down to 48 px (box average): what the home screen keeps.
  const lo = new Float32Array(48 * 48);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) lo[Math.floor(y / f) * 48 + Math.floor(x / f)] += L[y * n + x] / (f * f);
  let mean = 0;
  for (const v of L) mean += v / L.length;
  let total = 0, lost = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = L[y * n + x];
    total += (v - mean) ** 2;
    lost += (v - lo[Math.floor(y / f) * 48 + Math.floor(x / f)]) ** 2;
  }
  let lm = 0;
  for (const v of lo) lm += v / lo.length;
  let lv = 0;
  for (const v of lo) lv += (v - lm) ** 2 / lo.length;
  // Edges at 48 px: strong steps only (a smooth gradient changes < 4 L* per pixel).
  let edges = 0, cornerEdges = 0;
  for (let y = 1; y < 47; y++) for (let x = 1; x < 47; x++) {
    const g = Math.hypot(lo[y * 48 + x + 1] - lo[y * 48 + x - 1], lo[(y + 1) * 48 + x] - lo[(y - 1) * 48 + x]) / 2;
    if (g < 4) continue;
    edges += g;
    if (Math.hypot(x + 0.5 - 24, y + 0.5 - 24) > 24 * 0.92) cornerEdges += g;
  }
  // Text: the smallest font-size against the viewBox height, and how many letters.
  let textSize = null, textChars = 0;
  if (/<text\b/i.test(svg)) {
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([-\d.]+)[\s,]+([-\d.]+)/i.exec(svg);
    const h = vb ? Math.max(+vb[1], +vb[2]) : 24;
    for (const m of svg.matchAll(/font-size\s*(?:=\s*["']|:\s*)([\d.]+)/gi)) textSize = Math.min(textSize ?? Infinity, +m[1] / h);
    for (const m of svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)) textChars += m[1].replace(/<[^>]*>/g, '').replace(/\s+/g, '').length;
    textSize ??= 16 / h; // SVG's default font-size
  }
  return {
    seeThrough: clear / inside,
    fineDetail: total ? lost / total : 0,
    flat: Math.sqrt(lv),
    corners: edges ? cornerEdges / edges : 0,
    textSize,
    textChars,
  };
}

/** Plain notes for Claude: how the icon will read at home-screen size, and what to do. */
export function fullAdvice(rgba, n, svg) {
  const m = fullMetrics(rgba, n, svg);
  const pct = (v) => `${Math.round(v * 100)} %`;
  const notes = [];
  if (m.seeThrough > ADVICE.seeThrough) notes.push(`${pct(m.seeThrough)} of the icon square is see-through, so the wallpaper shows through it: fill the whole square with a background`);
  if (m.fineDetail > ADVICE.fineDetail) notes.push(`hard to read at home-screen size (48 px): ${pct(m.fineDetail)} of its detail is finer than a pixel there (thin lines, small parts): use fewer, bigger shapes`);
  if (m.flat < ADVICE.flat) notes.push('at 48 px it is nearly one flat tone: give the subject a much lighter or darker colour than its background');
  if (m.corners > ADVICE.corners) notes.push(`${pct(m.corners)} of its shapes sit in the corners, which phones with round icons cut off: keep the subject inside the middle circle`);
  if (m.textSize != null && m.textSize < ADVICE.textSize) notes.push(`its text is ${pct(m.textSize)} of the icon's height, too small to read at 48 px: make letters at least ${pct(ADVICE.textSize)} tall, or drop the text`);
  if (m.textChars > ADVICE.textChars) notes.push(`${m.textChars} letters will not read at 48 px: use one to ${ADVICE.textChars} letters, or none`);
  return { notes, metrics: m };
}
