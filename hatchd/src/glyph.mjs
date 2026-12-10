// An app's own icon glyph (SPEC 6.1, DESIGN 8): Claude draws `icon.svg` in the app
// folder, a 24 x 24 glyph made of paths (and circles, ellipses, rects). hatchd checks
// it here after every turn and writes the result for the phone:
//
//   .hatch/glyph.json   {src, paths:[{d, opacity, evenOdd}], ok, problems, coverage, legible}
//   .hatch/icon.png     a 192 px preview of the icon in the house style, for Claude to look at
//
// `d` is normalized to absolute M, L, C and Z in 24-unit space, so the native side
// (AppIcon.kt) needs no SVG parser. `src` is the sha1 of icon.svg: the phone only
// draws the glyph while it matches, so an Undo that brings back an older icon.svg
// never shows a stale glyph. A glyph that fails a check is not drawn: the icon
// falls back to app.json `icon` (a Material Symbol), then the first letter.
//
// "Validated at small size": the glyph is rasterized at 96 px, then averaged down to
// 24 px (about its size on the home screen at 1x). It must cover a sensible part of
// its box and most of its ink must land in pixels that are at least half covered,
// which hairlines and fine detail do not.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const LIMITS = {
  maxBytes: 12000,
  maxShapes: 16,
  /** Ink as a share of the 24 x 24 box (measured on Material Symbols: 12 % to 45 %). */
  coverage: [0.06, 0.6],
  /** Share of the ink in 24 px pixels that are at least half covered. */
  legible: 0.5,
  /** Everything inside this box (24-unit space): keeps the glyph off the tile's edge. */
  safe: [0.5, 23.5],
};

// ---- parsing -----------------------------------------------------------------

const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? (m[2] ?? m[3]) : null;
};
const num = (v, d = 0) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
};

/** Path data to a list of subpaths of absolute points and cubics: [{type:'M'|'L'|'C'|'Z', pts}]. */
export function parsePathData(d) {
  const toks = String(d).match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const out = [];
  let i = 0;
  let cmd = null;
  let x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, qx = 0, qy = 0;
  let prev = '';
  const n = () => {
    if (i >= toks.length || /[a-zA-Z]/.test(toks[i])) throw new Error('path data ends early');
    return parseFloat(toks[i++]);
  };
  const flag = () => {
    // Arc flags may be written without separators ("a1 1 0 01 2 2").
    let t = toks[i];
    if (t === undefined) throw new Error('path data ends early');
    if (t.length > 1 && (t[0] === '0' || t[0] === '1')) {
      toks[i] = t.slice(1);
      return t[0] === '1';
    }
    i++;
    return parseFloat(t) !== 0;
  };
  const C = (x1, y1, x2, y2, ex, ey) => {
    out.push({ type: 'C', pts: [x1, y1, x2, y2, ex, ey] });
    cx = x2; cy = y2; x = ex; y = ey;
  };
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    else if (!cmd) throw new Error('path data must start with a command');
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = n() + ox; y = n() + oy; sx = x; sy = y;
        out.push({ type: 'M', pts: [x, y] });
        cmd = rel ? 'l' : 'L';
        prev = 'M';
        continue;
      }
      case 'L': x = n() + ox; y = n() + oy; out.push({ type: 'L', pts: [x, y] }); break;
      case 'H': x = n() + ox; out.push({ type: 'L', pts: [x, y] }); break;
      case 'V': y = n() + oy; out.push({ type: 'L', pts: [x, y] }); break;
      case 'C': { const a = [n() + ox, n() + oy, n() + ox, n() + oy, n() + ox, n() + oy]; C(...a); prev = 'C'; continue; }
      case 'S': {
        const [rx, ry] = /[CS]/.test(prev) ? [2 * x - cx, 2 * y - cy] : [x, y];
        const a = [n() + ox, n() + oy, n() + ox, n() + oy];
        C(rx, ry, ...a); prev = 'S'; continue;
      }
      case 'Q': {
        const x1 = n() + ox, y1 = n() + oy, ex = n() + ox, ey = n() + oy;
        qx = x1; qy = y1;
        C(x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y), ex + (2 / 3) * (x1 - ex), ey + (2 / 3) * (y1 - ey), ex, ey);
        prev = 'Q'; continue;
      }
      case 'T': {
        const [x1, y1] = /[QT]/.test(prev) ? [2 * x - qx, 2 * y - qy] : [x, y];
        const ex = n() + ox, ey = n() + oy;
        qx = x1; qy = y1;
        C(x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y), ex + (2 / 3) * (x1 - ex), ey + (2 / 3) * (y1 - ey), ex, ey);
        prev = 'T'; continue;
      }
      case 'A': {
        const rx = n(), ry = n(), rot = n(), large = flag(), sweep = flag(), ex = n() + ox, ey = n() + oy;
        for (const c of arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey)) C(...c);
        prev = 'A'; continue;
      }
      case 'Z': out.push({ type: 'Z', pts: [] }); x = sx; y = sy; break;
      default: throw new Error(`unknown path command "${cmd}"`);
    }
    prev = cmd.toUpperCase();
  }
  return out;
}

/** SVG arc to cubic segments (the W3C endpoint-to-centre conversion). */
function arcToCubics(x1, y1, rx, ry, phiDeg, large, sweep, x2, y2) {
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (phiDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const l = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const num_ = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num_ / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
  if (large === sweep) co = -co;
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2));
  const out = [];
  const step = dt / segs;
  const k = (4 / 3) * Math.tan(step / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const dv = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let s = 0; s < segs; s++) {
    const a = t1 + s * step, b = a + step;
    const [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = dv(a), [dbx, dby] = dv(b);
    out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  return out;
}

const circlePath = (cx, cy, rx, ry) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
function rectPath(x, y, w, h, rx, ry) {
  rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
  if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
}

/**
 * icon.svg text to normalized shapes in 24-unit space. Throws with a plain
 * reason (shown to Claude) when the file is not a glyph Hatch can draw.
 */
export function parseGlyph(svg) {
  const text = String(svg);
  if (text.length > LIMITS.maxBytes) throw new Error(`icon.svg is ${text.length} bytes; keep it under ${LIMITS.maxBytes}`);
  const root = /<svg\b[^>]*>/i.exec(text);
  if (!root) throw new Error('icon.svg has no <svg> element');
  const vb = (attr(root[0], 'viewBox') || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || vb[2] <= 0 || Math.abs(vb[2] - vb[3]) > 1e-6) throw new Error('icon.svg needs a square viewBox, like "0 0 24 24"');
  const scale = 24 / vb[2];
  const body = text.slice(root.index + root[0].length);
  const banned = /<(image|text|use|foreignObject|script|style|filter|mask|clipPath|pattern|linearGradient|radialGradient|polygon|polyline|line)\b/i.exec(body);
  if (banned) throw new Error(`icon.svg uses <${banned[1]}>: use only <path>, <circle>, <ellipse> and <rect>, filled (no strokes, gradients or text)`);
  if (/\btransform\s*=/.test(body)) throw new Error('icon.svg uses transform: write the coordinates directly');
  if (/\bstroke\s*=\s*["'](?!none)/i.test(body) || /stroke-width/i.test(body)) throw new Error('icon.svg uses strokes: draw filled shapes (outline a line by drawing it as a thin filled shape)');
  const shapes = [];
  for (const m of body.matchAll(/<(path|circle|ellipse|rect)\b[^>]*>/gi)) {
    const tag = m[0];
    const kind = m[1].toLowerCase();
    let d;
    if (kind === 'path') d = attr(tag, 'd');
    else if (kind === 'circle') { const r = num(attr(tag, 'r')); d = circlePath(num(attr(tag, 'cx')), num(attr(tag, 'cy')), r, r); }
    else if (kind === 'ellipse') d = circlePath(num(attr(tag, 'cx')), num(attr(tag, 'cy')), num(attr(tag, 'rx')), num(attr(tag, 'ry')));
    else { const rx = attr(tag, 'rx'), ry = attr(tag, 'ry'); d = rectPath(num(attr(tag, 'x')), num(attr(tag, 'y')), num(attr(tag, 'width')), num(attr(tag, 'height')), num(rx ?? ry), num(ry ?? rx)); }
    if (!d) continue;
    const fill = attr(tag, 'fill');
    if (fill && fill.trim().toLowerCase() === 'none') continue;
    const opacity = Math.max(0.25, Math.min(1, num(attr(tag, 'opacity') ?? attr(tag, 'fill-opacity'), 1)));
    const evenOdd = (attr(tag, 'fill-rule') || attr(tag, 'clip-rule') || '').toLowerCase() === 'evenodd';
    let segs;
    try {
      segs = parsePathData(d);
    } catch (e) {
      throw new Error(`icon.svg path data does not parse: ${e.message}`);
    }
    const tx = (v, k) => (v - vb[k]) * scale;
    const out = segs.map((s) => ({ type: s.type, pts: s.pts.map((v, j) => +tx(v, j % 2).toFixed(3)) }));
    shapes.push({ segs: out, opacity, evenOdd });
  }
  if (!shapes.length) throw new Error('icon.svg draws nothing (no filled <path>, <circle>, <ellipse> or <rect>)');
  if (shapes.length > LIMITS.maxShapes) throw new Error(`icon.svg has ${shapes.length} shapes; use at most ${LIMITS.maxShapes}`);
  return shapes;
}

export const toD = (segs) => segs.map((s) => s.type + s.pts.map((v) => +v.toFixed(2)).join(' ')).join('');

// ---- rasterizing (for the checks and the preview) ----------------------------

/** Flattens shapes to polygons (in `px` per unit). */
function polygons(segs, px) {
  const polys = [];
  let cur = null;
  let x = 0, y = 0;
  for (const s of segs) {
    if (s.type === 'M') {
      if (cur && cur.length > 2) polys.push(cur);
      x = s.pts[0]; y = s.pts[1];
      cur = [[x * px, y * px]];
    } else if (s.type === 'L') {
      x = s.pts[0]; y = s.pts[1];
      (cur ||= [[x * px, y * px]]).push([x * px, y * px]);
    } else if (s.type === 'C') {
      const [x1, y1, x2, y2, ex, ey] = s.pts;
      const steps = 12;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t;
        const bx = u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex;
        const by = u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey;
        (cur ||= [[x * px, y * px]]).push([bx * px, by * px]);
      }
      x = ex; y = ey;
    } else if (s.type === 'Z') {
      if (cur && cur.length > 2) polys.push(cur);
      cur = cur ? [cur[0]] : null;
      if (cur) [x, y] = [cur[0][0] / px, cur[0][1] / px];
    }
  }
  if (cur && cur.length > 2) polys.push(cur);
  return polys;
}

/** Coverage 0..1 per pixel of an n x n raster (24 units across), 4 x 4 samples per pixel. */
export function rasterize(shapes, n) {
  const px = n / 24;
  const cov = new Float32Array(n * n);
  const S = 4;
  for (const sh of shapes) {
    const polys = polygons(sh.segs, px);
    const edges = [];
    for (const p of polys) for (let k = 0; k < p.length; k++) {
      const a = p[k], b = p[(k + 1) % p.length];
      if (a[1] !== b[1]) edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1], 1] : [b[0], b[1], a[0], a[1], -1]);
    }
    const mask = new Float32Array(n * n);
    for (let row = 0; row < n * S; row++) {
      const sy = (row + 0.5) / S;
      const xs = [];
      for (const [x0, y0, x1, y1, w] of edges) if (sy >= y0 && sy < y1) xs.push([x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0), w]);
      xs.sort((a, b) => a[0] - b[0]);
      let wind = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        wind = sh.evenOdd ? wind ^ 1 : wind + xs[k][1];
        if (!wind) continue;
        const from = Math.max(0, xs[k][0]), to = Math.min(n, xs[k + 1][0]);
        for (let col = Math.ceil(from * S - 0.5); (col + 0.5) / S < to; col++) {
          if (col < 0 || col >= n * S) continue;
          mask[Math.floor(row / S) * n + Math.floor(col / S)] += 1 / (S * S);
        }
      }
    }
    for (let k = 0; k < n * n; k++) cov[k] = Math.min(1, cov[k] + Math.min(1, mask[k]) * sh.opacity * (1 - cov[k] * 0));
  }
  for (let k = 0; k < n * n; k++) cov[k] = Math.min(1, cov[k]);
  return cov;
}

/** The checks: coverage, bounds and small-size legibility. */
export function measure(shapes) {
  const hi = rasterize(shapes, 96);
  let ink = 0;
  let minX = 96, minY = 96, maxX = -1, maxY = -1;
  for (let k = 0; k < hi.length; k++) if (hi[k] > 0.02) {
    ink += hi[k];
    const x = k % 96, y = Math.floor(k / 96);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const coverage = ink / (96 * 96);
  // Average down to 24 px.
  const lo = new Float32Array(24 * 24);
  for (let k = 0; k < hi.length; k++) lo[Math.floor(Math.floor(k / 96) / 4) * 24 + Math.floor((k % 96) / 4)] += hi[k] / 16;
  let solid = 0, all = 0;
  for (const v of lo) {
    all += v;
    if (v >= 0.5) solid += v;
  }
  const legible = all ? solid / all : 0;
  const bounds = maxX < 0 ? null : [minX / 4, minY / 4, (maxX + 1) / 4, (maxY + 1) / 4];
  const problems = [];
  if (coverage < LIMITS.coverage[0]) problems.push(`the glyph is too faint at icon size (it fills ${Math.round(coverage * 100)} % of its box; aim for 15 to 45 %): make the shapes bolder or bigger`);
  if (coverage > LIMITS.coverage[1]) problems.push(`the glyph is too heavy (it fills ${Math.round(coverage * 100)} % of its box; aim for 15 to 45 %): leave more open space`);
  if (bounds && (bounds[0] < LIMITS.safe[0] || bounds[1] < LIMITS.safe[0] || bounds[2] > LIMITS.safe[1] || bounds[3] > LIMITS.safe[1])) problems.push('the glyph touches the edge of its 24 x 24 box: keep it inside 2..22');
  if (legible < LIMITS.legible) problems.push(`too much fine detail to read at icon size (${Math.round(legible * 100)} % of it survives at 24 px; needs ${Math.round(LIMITS.legible * 100)} %): use fewer, thicker parts, nothing thinner than 2 units`);
  return { coverage: +coverage.toFixed(3), legible: +legible.toFixed(3), bounds, problems };
}

// ---- the icon in the house style (preview PNG) ---------------------------------

/** Icon style defaults; home/ui.json `icons` overrides them (SPEC 3.4, app/src/ui/hatchUi.ts). */
export const ICON_STYLE = { style: 'tile', gradient: 0.6, depth: 0.5, glyphs: true };

export function iconStyle(root) {
  let o = {};
  try {
    o = JSON.parse(fs.readFileSync(path.join(root, 'apps', 'home', 'ui.json'), 'utf8'))?.icons || {};
  } catch {}
  const c = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
  return {
    style: o.style === 'flat' ? 'flat' : 'tile',
    gradient: c(o.gradient, ICON_STYLE.gradient),
    depth: c(o.depth, ICON_STYLE.depth),
    glyphs: typeof o.glyphs === 'boolean' ? o.glyphs : ICON_STYLE.glyphs,
  };
}

// CIELAB tone, the same as AppIcon.kt.
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fi = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
function toLab([r, g, b]) {
  r = lin(r); g = lin(g); b = lin(b);
  const x = (0.41233895 * r + 0.35762064 * g + 0.18051042 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.01932141 * r + 0.11916382 * g + 0.95034478 * b) / 1.08883;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
function fromLab(l, a, b) {
  const fy = (l + 16) / 116;
  const x = fi(fy + a / 500) * 0.95047, y = fi(fy), z = fi(fy - b / 200) * 1.08883;
  const rgb = [3.2413774792 * x - 1.5376652402 * y - 0.4988163056 * z, -0.9691452513 * x + 1.8758853451 * y + 0.0415550574 * z, 0.0556434309 * x - 0.2040259135 * y + 1.0572251624 * z];
  if (rgb.some((v) => v < -1e-4 || v > 1 + 1e-4)) return null;
  return rgb.map((v) => Math.round(gam(Math.min(1, Math.max(0, v))) * 255));
}
const rgbOf = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [0x1f, 0x9e, 0x89];
};

/** CIELAB hue angle of a colour, degrees 0..360 (red about 40, yellow 100, green 140, blue 300). */
export function hueOf(hex) {
  const [, a, b] = toLab(rgbOf(hex));
  return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
}

/**
 * The colour at CIELAB lightness `t`: chroma capped at `maxChroma`, raised to
 * `minChroma` (colours that already have some, not greys), hue turned by `turn`
 * degrees, then pulled in until it fits sRGB. The same as AppIcon.kt tone().
 */
export function tone(hex, t, maxChroma = 48, minChroma = 0, turn = 0) {
  let [, a, b] = toLab(rgbOf(hex));
  const ch = Math.hypot(a, b);
  if (ch > maxChroma) { a *= maxChroma / ch; b *= maxChroma / ch; }
  else if (ch > 8 && ch < minChroma) { a *= minChroma / ch; b *= minChroma / ch; }
  if (turn) {
    const r = (turn * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    [a, b] = [a * c - b * s, a * s + b * c];
  }
  for (let k = 0; k < 40; k++) {
    const out = fromLab(t, a, b);
    if (out) return out;
    a *= 0.9; b *= 0.9;
  }
  return fromLab(t, 0, 0) || [128, 128, 128];
}

/**
 * The house tile (DESIGN 8, 2026-12-10), the same numbers as AppIcon.kt:
 * a diagonal two-tone gradient from the app colour, lighter and turned towards
 * yellow at the top left, deeper and turned away at the bottom right (tone
 * mid +- 18 x gradient, chroma 34..64), so every hue gets a lit side and a
 * shaded side. The mark is white fading to a pale tint of the hue at the
 * bottom, with a soft shadow in a deep shade of the hue. The tile looks the
 * same in light and dark mode, like any other app's icon (dark is 4 tones lower).
 */
export const TILE = { mid: 58, darkMid: 54, spread: 20, minChroma: 36, maxChroma: 66, turnFrom: 22, turnTo: -14 };
export function tileColors(hex, st, dark = false) {
  const g = st.gradient;
  const mid = dark ? TILE.darkMid : TILE.mid;
  const h = hueOf(hex);
  const dir = h > 100 && h < 330 ? -1 : 1; // the short way round to yellow, via cyan for blues
  return {
    from: tone(hex, mid + TILE.spread * g, TILE.maxChroma, TILE.minChroma, TILE.turnFrom * dir),
    to: tone(hex, mid - TILE.spread * g, TILE.maxChroma, TILE.minChroma, TILE.turnTo * dir),
    glyphTop: [255, 255, 255],
    glyphBottom: tone(hex, 92, 16),
    shadow: tone(hex, 16, 40),
  };
}

/**
 * Optical size (DESIGN 8): the mark is scaled so the square root of its
 * bounding box's area is `area` of the icon, but no side is longer than `max`,
 * and centred by its bounds. Any icon.svg, drawn small, large or off-centre,
 * lands at the same size as its neighbours. Bounds are the control points' box,
 * the same as Android's Path.computeBounds. Returns {k, cx, cy}: icon widths per
 * glyph unit and the centre in glyph units.
 */
export const FIT = { area: 0.44, max: 0.56 };
export function glyphFit(shapes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sh of shapes) for (const s of sh.segs) for (let i = 0; i < s.pts.length; i += 2) {
    x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i]);
    y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1]);
  }
  if (!Number.isFinite(x0)) return { k: 0.52 / 24, cx: 12, cy: 12 };
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  return { k: Math.min(FIT.area / Math.sqrt(w * h), FIT.max / Math.max(w, h)), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** Box blur (3 passes, about a Gaussian of radius r) of an n x n coverage map. */
function blur(src, n, r) {
  let a = Float32Array.from(src), b = new Float32Array(n * n);
  const k = Math.max(1, Math.round(r / 1.7));
  for (let pass = 0; pass < 3; pass++) {
    for (const horiz of [true, false]) {
      for (let i = 0; i < n; i++) {
        let acc = 0;
        const at = (j) => (horiz ? a[i * n + j] : a[j * n + i]);
        for (let j = -k; j <= k; j++) acc += j >= 0 && j < n ? at(j) : 0;
        for (let j = 0; j < n; j++) {
          b[horiz ? i * n + j : j * n + i] = acc / (2 * k + 1);
          const out = j - k, inn = j + k + 1;
          if (out >= 0) acc -= at(out);
          if (inn < n) acc += at(inn);
        }
      }
      [a, b] = [b, a];
    }
  }
  return a;
}

/** RGBA pixels of the icon at `size` (light mode, squircle), for the preview: the same recipe as AppIcon.kt. */
export function renderTile(shapes, hex, st, size = 192) {
  const k = tileColors(hex, st);
  const d = st.depth;
  const fit = glyphFit(shapes);
  // The glyph in icon space (24 units = the icon), fitted and centred.
  const s24 = fit.k * 24;
  const placed = shapes.map((sh) => ({ ...sh, segs: sh.segs.map((g) => ({ type: g.type, pts: g.pts.map((v, i) => 12 + (v - (i % 2 ? fit.cy : fit.cx)) * s24) })) }));
  const glyph = rasterize(placed, size);
  const shadow = d > 0 ? blur(glyph, size, size * 0.045) : null;
  const dy = Math.round(size * 0.025);
  const px = new Uint8Array(size * size * 4);
  const mix = (c, to, t) => c.map((v, i) => v + (to[i] - v) * t);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (2 * (x + 0.5)) / size - 1, v = (2 * (y + 0.5)) / size - 1;
    const a = Math.max(0, Math.min(1, (1 - (u ** 4 + v ** 4) ** 0.25) * size * 0.5));
    if (!a) continue;
    const fx = (x + 0.5) / size, fy = (y + 0.5) / size;
    // Diagonal gradient from (0.2, 0) to (0.8, 1).
    const t = Math.max(0, Math.min(1, ((fx - 0.2) * 0.6 + fy * 1) / (0.36 + 1)));
    let c = mix(k.from, k.to, t);
    if (d > 0) {
      const l = Math.max(0, 1 - Math.hypot(fx - 0.3, fy) / 0.95);
      c = mix(c, [255, 255, 255], 0.3 * d * l);
      const sh = Math.max(0, 1 - Math.hypot(fx - 0.5, fy - 1.2) / 0.75);
      c = mix(c, k.shadow, 0.3 * d * sh);
      const sy = y - dy;
      if (sy >= 0) c = mix(c, k.shadow, shadow[sy * size + x] * 0.55 * d);
    }
    const g = glyph[y * size + x];
    if (g) c = mix(c, mix(k.glyphTop, k.glyphBottom, Math.max(0, Math.min(1, (fy - 0.25) / 0.5))), g);
    const o = (y * size + x) * 4;
    px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = Math.round(a * 255);
  }
  return px;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function png(rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- per app -------------------------------------------------------------------

/**
 * Checks <appDir>/icon.svg and writes .hatch/glyph.json and .hatch/icon.png.
 * Resolves null when the app has no icon.svg (and removes stale results), else
 * {ok, problems, coverage, legible, preview}. Never throws.
 */
export function refreshGlyph(appDir, root) {
  const svgFile = path.join(appDir, 'icon.svg');
  const hatch = path.join(appDir, '.hatch');
  const out = path.join(hatch, 'glyph.json');
  const preview = path.join(hatch, 'icon.png');
  if (!fs.existsSync(svgFile)) {
    fs.rmSync(out, { force: true });
    fs.rmSync(preview, { force: true });
    return null;
  }
  const text = fs.readFileSync(svgFile, 'utf8');
  const src = crypto.createHash('sha1').update(text).digest('hex');
  let result;
  try {
    const shapes = parseGlyph(text);
    const m = measure(shapes);
    result = { src, ok: !m.problems.length, problems: m.problems, coverage: m.coverage, legible: m.legible, paths: shapes.map((s) => ({ d: toD(s.segs), opacity: s.opacity, evenOdd: s.evenOdd })) };
    try {
      let color = null;
      try { color = JSON.parse(fs.readFileSync(path.join(appDir, 'app.json'), 'utf8')).color; } catch {}
      fs.mkdirSync(hatch, { recursive: true });
      fs.writeFileSync(preview, png(renderTile(shapes, color, iconStyle(root ?? path.dirname(path.dirname(appDir))), 192), 192, 192));
      result.preview = preview;
    } catch {}
  } catch (e) {
    result = { src, ok: false, problems: [String(e?.message || e)], paths: [] };
  }
  try {
    fs.mkdirSync(hatch, { recursive: true });
    const { preview: _p, ...stored } = result;
    fs.writeFileSync(out, JSON.stringify(stored));
  } catch {}
  return result;
}

/**
 * Every app whose icon.svg has no up-to-date .hatch/glyph.json gets one (built-in
 * apps arrive from the APK without .hatch/, and an icon.svg can change outside a
 * turn of its own). Cheap when nothing changed: one sha1 per icon.svg. Returns the
 * ids it refreshed.
 */
export function refreshStaleGlyphs(appsDir, root) {
  const done = [];
  let names = [];
  try { names = fs.readdirSync(appsDir); } catch {}
  for (const id of names) {
    const dir = path.join(appsDir, id);
    const svg = path.join(dir, 'icon.svg');
    if (!fs.existsSync(svg)) continue;
    try {
      const src = crypto.createHash('sha1').update(fs.readFileSync(svg, 'utf8')).digest('hex');
      let cur = null;
      try { cur = JSON.parse(fs.readFileSync(path.join(dir, '.hatch', 'glyph.json'), 'utf8')).src; } catch {}
      if (cur === src) continue;
      refreshGlyph(dir, root);
      done.push(id);
    } catch {}
  }
  return done;
}
