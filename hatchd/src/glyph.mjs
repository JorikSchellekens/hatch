// An app's own icon (SPEC 6.1, DESIGN 8): Claude draws `icon.svg` in the app folder.
// It can be anything (owner 2026-12-11). The file decides the kind (iconart.mjs iconMode):
//
//   glyph  one ink, no colours (the default, the easy path): Hatch draws it in white
//          on a lens of the app's colour, sized and centred for it
//   full   its own colours or gradients: a round picture, as it was drawn. One from before
//          there were lenses is shown as one (iconLook); icon.svg itself is never changed
//
// hatchd checks it after every turn and writes the result for the phone:
//
//   .hatch/glyph.json      {src, mode, ok, problems, notes, ...}
//                          glyph: paths:[{d, opacity, evenOdd}] (drawn natively), or
//                                 mask + bounds when it needs resvg (strokes, text, ...)
//                          full:  image (icon-full.png)
//   .hatch/glyph-mask.png  the glyph as white on clear, 256 px for its 24-unit box
//   .hatch/icon-full.png   a full icon at 512 px
//                          and lens-mask.png + bounds + lens (its colour) when it has a ground
//                          with a sign on it (iconlens.mjs): then it is a lens like the rest
//   .hatch/icon.png        a 192 px preview of the icon as the phone draws it, for Claude
//
// `d` is normalized to absolute M, L, C and Z in 24-unit space, so the native side
// (AppIcon.kt) needs no SVG parser. `src` is the sha1 of icon.svg: the phone only
// draws the icon while it matches, so an Undo that brings back an older icon.svg
// never shows a stale one. Only an icon that cannot render (iconart.mjs sanitize:
// does not parse, scripts, pictures, links outside the file, over 200 KB) is not
// drawn: the icon falls back to app.json `icon` (a Material Symbol), then the
// first letter. Everything else (coverage, small-size legibility, corners) is a
// note for Claude, and the icon is drawn as it is.
//
// "Validated at small size": a glyph is rasterized at 96 px, then averaged down to
// 24 px (about its size on the home screen at 1x). Notes when it covers too little
// or too much of its box, or most of its ink lands in pixels less than half
// covered (hairlines and fine detail). A full icon is judged at 48 px (fullAdvice).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { readInside } from '../bundler/inside.mjs';
import { fromLab, gam, lin, toLab } from './iconcolour.mjs';
import { signOf } from './iconlens.mjs';
import { ART, fullAdvice, iconMode, loadRenderer, maskShape, parses, renderSquare, rendererError, sanitize } from './iconart.mjs';

/** Advice for a glyph, never a refusal. */
export const LIMITS = {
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
const native = (msg) => Object.assign(new Error(msg), { native: true });

/**
 * icon.svg text to normalized shapes in 24-unit space, for the phone to draw
 * natively. Throws when the glyph needs more than plain filled shapes
 * (`e.native`: then resvg draws it as a mask instead) or draws nothing.
 */
export function parseGlyph(svg) {
  const text = String(svg);
  const root = /<svg\b[^>]*>/i.exec(text);
  if (!root) throw new Error('icon.svg has no <svg> element');
  const vb = (attr(root[0], 'viewBox') || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || vb[2] <= 0 || Math.abs(vb[2] - vb[3]) > 1e-6) throw native('icon.svg needs a square viewBox, like "0 0 24 24"');
  const scale = 24 / vb[2];
  const body = text.slice(root.index + root[0].length);
  const banned = /<(image|text|use|foreignObject|script|style|filter|mask|clipPath|pattern|linearGradient|radialGradient|polygon|polyline|line)\b/i.exec(body);
  if (banned) throw native(`icon.svg uses <${banned[1]}>: use only <path>, <circle>, <ellipse> and <rect>, filled (no strokes, gradients or text)`);
  if (/\btransform\s*=/.test(body)) throw native('icon.svg uses transform: write the coordinates directly');
  if (/\bstroke\s*=\s*["'](?!none)/i.test(body) || /stroke-width/i.test(body)) throw native('icon.svg uses strokes: draw filled shapes (outline a line by drawing it as a thin filled shape)');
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
      throw native(`icon.svg path data does not parse: ${e.message}`);
    }
    const tx = (v, k) => (v - vb[k]) * scale;
    const out = segs.map((s) => ({ type: s.type, pts: s.pts.map((v, j) => +tx(v, j % 2).toFixed(3)) }));
    shapes.push({ segs: out, opacity, evenOdd });
  }
  if (!shapes.length) throw native('icon.svg draws nothing (no filled <path>, <circle>, <ellipse> or <rect>)');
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

/** The glyph's advice: coverage, bounds and small-size legibility (notes, never refusals). */
export function measure(shapes) {
  const m = measureCoverage(rasterize(shapes, 96));
  if (shapes.length > LIMITS.maxShapes) m.notes.push(`it has ${shapes.length} separate shapes; a glyph reads best with 2 to 4 bold ones`);
  return m;
}

/** As measure, from a 96 x 96 coverage map (0..1) of the 24-unit box. */
export function measureCoverage(hi) {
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
  const notes = [];
  if (coverage < LIMITS.coverage[0]) notes.push(`the glyph is faint at icon size (it fills ${Math.round(coverage * 100)} % of its box; aim for 15 to 45 %): make the shapes bolder or bigger`);
  if (coverage > LIMITS.coverage[1]) notes.push(`the glyph is heavy (it fills ${Math.round(coverage * 100)} % of its box; aim for 15 to 45 %): leave more open space, or make it a full icon`);
  if (bounds && (bounds[0] < LIMITS.safe[0] || bounds[1] < LIMITS.safe[0] || bounds[2] > LIMITS.safe[1] || bounds[3] > LIMITS.safe[1])) notes.push('the glyph touches the edge of its 24 x 24 box: keep it inside 2..22');
  if (legible < LIMITS.legible) notes.push(`hard to read at home-screen size: only ${Math.round(legible * 100)} % of it survives at 24 px (fine detail, thin lines): use fewer, thicker parts, nothing thinner than 2 units`);
  return { coverage: +coverage.toFixed(3), legible: +legible.toFixed(3), bounds, notes };
}

// ---- the icon in the house style (preview PNG) ---------------------------------

/** Icon style defaults; home/ui.json `icons` overrides them (SPEC 3.4, app/src/ui/hatchUi.ts). */
export const ICON_STYLE = { style: 'lens', gradient: 0.6, depth: 0.5, glyphs: true };

export function iconStyle(root) {
  let o = {};
  try {
    o = JSON.parse(fs.readFileSync(path.join(root, 'apps', 'home', 'ui.json'), 'utf8'))?.icons || {};
  } catch {}
  const c = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
  return {
    style: ['tile', 'flat'].includes(o.style) ? o.style : ICON_STYLE.style,
    gradient: c(o.gradient, ICON_STYLE.gradient),
    depth: c(o.depth, ICON_STYLE.depth),
    glyphs: typeof o.glyphs === 'boolean' ? o.glyphs : ICON_STYLE.glyphs,
  };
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
  return fitBounds(x0, y0, x1, y1);
}

/** glyphFit for a bounding box in glyph units (a mask glyph's ink bounds). */
export function fitBounds(x0, y0, x1, y1) {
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

/** A mask glyph's coverage placed at `fit` in an icon of `size` px (bilinear). */
function placeMask(mask, m, fit, size) {
  const out = new Float32Array(size * size);
  const per = m / 24; // mask px per glyph unit
  const at = (x, y) => (x < 0 || y < 0 || x >= m || y >= m ? 0 : mask[y * m + x]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const gx = (fit.cx + (x + 0.5 - size / 2) / (fit.k * size)) * per - 0.5;
    const gy = (fit.cy + (y + 0.5 - size / 2) / (fit.k * size)) * per - 0.5;
    const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    out[y * size + x] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  }
  return out;
}

/**
 * RGBA pixels of the icon at `size` (light mode), for the preview: the
 * same recipe as AppIcon.kt. `mark` is the glyph's shapes, or {mask, m, bounds}
 * (an m x m coverage map of the 24-unit box and its ink bounds).
 */
export function renderIcon(mark, hex, st, size = 192) {
  const glyph = placeMark(mark, size);
  return st.style === 'lens' ? renderLens(glyph, hex, st, size) : renderTile(glyph, hex, st, size);
}

/** The mark's coverage in the icon, at its optical size. */
function placeMark(mark, size) {
  if (Array.isArray(mark)) {
    const fit = glyphFit(mark);
    // The glyph in icon space (24 units = the icon), fitted and centred.
    const s24 = fit.k * 24;
    const placed = mark.map((sh) => ({ ...sh, segs: sh.segs.map((g) => ({ type: g.type, pts: g.pts.map((v, i) => 12 + (v - (i % 2 ? fit.cy : fit.cx)) * s24) })) }));
    return rasterize(placed, size);
  }
  return placeMask(mark.mask, mark.m, fitBounds(...mark.bounds), size);
}

/** The app's colour, held where a white mark reads on it. The same as AppIcon.kt lensColor. */
export const lensColor = (hex) => tone(hex, Math.min(60, Math.max(34, toLab(rgbOf(hex))[0])), 84);

/** A round lens of coloured glass: the same numbers as LensIcon.kt. */
function renderLens(mark, hex, st, size) {
  const hue = lensColor(hex).map(lin);
  const soft = blur(mark, size, size * 0.03);
  const drop = Math.round(size * 0.027);
  const lit = st.depth / 0.5, fall = (0.3 * st.gradient) / 0.6;
  const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (2 * (x + 0.5)) / size - 1, v = (2 * (y + 0.5)) / size - 1;
    const r = Math.hypot(u, v) || 1e-6;
    const cover = Math.min(1, Math.max(0, (1 - r) * size * 0.5 + 0.5));
    if (!cover) continue;
    const i = y * size + x, d = Math.max(0, (1 - r) * 30), gx = u / r, gy = v / r;
    const down = Math.max(0, (0.45 * gx + gy) / 1.0966), up = Math.max(0, (-0.45 * gx - gy) / 1.0966), far = Math.hypot(u, v);
    const own = 0.72 - 0.42 * Math.min(1, Math.max(0, 1 - d / 11)) ** 9;
    const rim = 1 - smooth(0, 1.15, d), inner = 1 - smooth(0, 0.9, Math.abs(d - 2.6));
    const spot = Math.exp(-((((u + 0.22) * 30) / 17) ** 2 + (((v + 0.6) * 30) / 8.5) ** 2) / 2) * 0.085 * lit;
    const shade = y >= drop ? soft[i - drop * size] : 0;
    const c = hue.map((h) => {
      let q = h * (1.08 + fall * v) * (own + (1 - own) * 0.83);
      q += (h * 0.75 + 0.05) * down * down * smooth(0.35, 0.98, far) * 0.8 * lit;
      q *= 1 - Math.min(0.4, 0.2 * lit) * up * smooth(0.5, 1, far);
      q = mix((q + spot) * (1 - 0.3 * Math.min(1.5, lit) * shade * (1 - mark[i])), 1.35, mark[i]);
      q = mix(q, 1, rim * (0.08 + 0.62 * up * up + 0.34 * down * down));
      return mix(q, 1, inner * 0.16 * (down * down + 0.4 * up * up));
    });
    const dim = 1 / (1 + Math.max(0, Math.max(...c) - 0.8) * 0.8);
    c.forEach((q, j) => (px[i * 4 + j] = Math.round(gam(Math.min(1, Math.max(0, q * dim))) * 255)));
    px[i * 4 + 3] = Math.round(cover * (1 - 0.22 * (1 - own) * (1 - mark[i]) * (1 - rim * 0.5)) * 255);
  }
  return px;
}

function renderTile(glyph, hex, st, size) {
  const k = tileColors(hex, st);
  const d = st.depth;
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

/** Coverage (0..1) from the alpha of an n x n RGBA image. */
const alphaOf = (rgba, n) => {
  const a = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) a[k] = rgba[k * 4 + 3] / 255;
  return a;
};

/** Ink bounds in glyph units (24 across) of an n x n coverage map, or null. */
function inkBounds(cov, n) {
  let x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let k = 0; k < cov.length; k++) if (cov[k] > 0.02) {
    const x = k % n, y = Math.floor(k / n);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const u = 24 / n;
  return x1 < 0 ? null : [x0 * u, y0 * u, (x1 + 1) * u, (y1 + 1) * u].map((v) => +v.toFixed(3));
}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
/**
 * How this phone shows a drawing in colours of its own: 'lens' (taken apart, iconlens.mjs) or
 * 'own', as it was drawn. Kept by drawing in .hatch/icon-look.json, so it follows Undo, is
 * never part of the app and reaches nobody it is shared with. `set` says it anew.
 */
function iconLook(hatch, src, set) {
  const file = path.join(hatch, 'icon-look.json');
  const looks = readJson(file) ?? {};
  const now = readJson(path.join(hatch, 'glyph.json'));
  // A built-in app comes with its lens and without this file (app/plugins/shippedIcons.js).
  const look = set ?? looks[src] ?? (now?.src === src && now.lens ? 'lens' : null);
  if (look && looks[src] !== look) {
    try {
      fs.mkdirSync(hatch, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...looks, [src]: look }));
    } catch {}
  }
  return look ?? 'own';
}

const HATCH_FILES = ['glyph.json', 'icon.png', 'glyph-mask.png', 'icon-full.png', 'lens-mask.png'];

/** A coverage map as white on clear. */
const whitePng = (cov, n) => {
  const px = new Uint8Array(n * n * 4).fill(255);
  for (let k = 0; k < cov.length; k++) px[k * 4 + 3] = Math.round(cov[k] * 255);
  return png(px, n, n);
};

/**
 * The icon from icon.svg text: {result, files} where files maps a .hatch/ name to
 * PNG bytes (null: remove it). Throws only for an icon that cannot be drawn.
 */
async function buildIcon(text, color, st, asLens) {
  const { svg, removed } = sanitize(text);
  const notes = removed.length ? [`Hatch removed ${removed.join(', ')} from icon.svg (icons are only a picture)`] : [];
  const mode = iconMode(svg);
  const files = { 'glyph-mask.png': null, 'icon-full.png': null, 'lens-mask.png': null };
  const canRender = await loadRenderer();
  if (canRender) parses(svg);
  const needRenderer = () => {
    if (!canRender) throw Object.assign(new Error(`Hatch cannot draw this kind of icon on this phone yet (${rendererError()}): draw a glyph from plain filled shapes`), { hard: true });
  };
  if (mode === 'full') {
    needRenderer();
    let big, small;
    try {
      big = renderSquare(svg, ART.fullPx);
      small = renderSquare(svg, 192);
    } catch (e) {
      throw Object.assign(new Error(`icon.svg does not render: ${e?.message || e}`), { hard: true });
    }
    const advice = fullAdvice(small.rgba, 192, svg);
    if (!big.square) advice.notes.push('its viewBox is not square, so Hatch centres it with empty sides: make the viewBox square');
    files['icon-full.png'] = png(big.rgba, ART.fullPx, ART.fullPx);
    const sign = asLens ? signOf(renderSquare(svg, ART.maskPx).rgba, ART.maskPx) : null;
    const bounds = sign && inkBounds(sign.cov, ART.maskPx);
    if (bounds) files['lens-mask.png'] = whitePng(sign.cov, ART.maskPx);
    const lens = bounds ? { mask: 'lens-mask.png', bounds, color: sign.colour } : null;
    const round = st.style === 'lens';
    files['icon.png'] = png(round && lens ? renderIcon({ mask: sign.cov, m: ART.maskPx, bounds }, sign.colour ?? color, st, 192) : maskShape(small.rgba, 192, round), 192, 192);
    return { result: { mode, ok: true, problems: [], notes: [...notes, ...advice.notes], image: 'icon-full.png', lens, metrics: advice.metrics }, files };
  }
  // A glyph: plain filled shapes are drawn natively, anything else as a mask.
  let shapes = null;
  try {
    shapes = parseGlyph(svg);
  } catch (e) {
    if (!e.native) throw Object.assign(e, { hard: true });
  }
  if (shapes) {
    const m = measure(shapes);
    files['icon.png'] = png(renderIcon(shapes, color, st, 192), 192, 192);
    return { result: { mode, ok: true, problems: [], notes: [...notes, ...m.notes], coverage: m.coverage, legible: m.legible, paths: shapes.map((x) => ({ d: toD(x.segs), opacity: x.opacity, evenOdd: x.evenOdd })) }, files };
  }
  needRenderer();
  let mask, hi;
  try {
    mask = renderSquare(svg, ART.maskPx);
    hi = renderSquare(svg, 96);
  } catch (e) {
    throw Object.assign(new Error(`icon.svg does not render: ${e?.message || e}`), { hard: true });
  }
  const cov = alphaOf(mask.rgba, ART.maskPx);
  const bounds = inkBounds(cov, ART.maskPx);
  if (!bounds) throw Object.assign(new Error('icon.svg draws nothing'), { hard: true });
  const m = measureCoverage(alphaOf(hi.rgba, 96));
  files['glyph-mask.png'] = whitePng(cov, ART.maskPx);
  files['icon.png'] = png(renderIcon({ mask: cov, m: ART.maskPx, bounds }, color, st, 192), 192, 192);
  return { result: { mode, ok: true, problems: [], notes: [...notes, ...m.notes], coverage: m.coverage, legible: m.legible, mask: 'glyph-mask.png', bounds }, files };
}

/**
 * Checks <appDir>/icon.svg and writes .hatch/glyph.json and the PNGs. Resolves
 * null when the app has no icon.svg (and removes stale results), else
 * {mode, ok, problems, notes, preview, ...}: `problems` (it cannot be drawn, the
 * icon falls back to the symbol) and `notes` (advice; the icon is drawn as it is).
 * Never throws.
 */
export async function refreshGlyph(appDir, root, look = null) {
  const pngFile = path.join(appDir, 'icon.png');
  const svgFile = path.join(appDir, 'icon.svg');
  const hatch = path.join(appDir, '.hatch');
  if (fs.existsSync(pngFile)) {
    let bytes;
    try {
      bytes = readInside(appDir, pngFile);
    } catch (e) {
      return { mode: 'full', ok: false, problems: [String(e?.message || e)], notes: [] };
    }
    const src = crypto.createHash('sha1').update(bytes).digest('hex');
    const result = { src, mode: 'full', ok: true, problems: [], notes: [], image: 'icon-full.png', lens: null };
    try {
      fs.mkdirSync(hatch, { recursive: true });
      fs.writeFileSync(path.join(hatch, 'icon-full.png.tmp'), bytes);
      fs.renameSync(path.join(hatch, 'icon-full.png.tmp'), path.join(hatch, 'icon-full.png'));
      fs.writeFileSync(path.join(hatch, 'icon.png.tmp'), bytes);
      fs.renameSync(path.join(hatch, 'icon.png.tmp'), path.join(hatch, 'icon.png'));
      for (const f of ['glyph-mask.png', 'lens-mask.png']) fs.rmSync(path.join(hatch, f), { force: true });
      fs.writeFileSync(path.join(hatch, 'glyph.json.tmp'), JSON.stringify(result));
      fs.renameSync(path.join(hatch, 'glyph.json.tmp'), path.join(hatch, 'glyph.json'));
      result.preview = path.join(hatch, 'icon.png');
    } catch {}
    return result;
  }
  if (!fs.existsSync(svgFile)) {
    for (const f of HATCH_FILES) fs.rmSync(path.join(hatch, f), { force: true });
    return null;
  }
  let text = '';
  let refused = null;
  try {
    text = readInside(appDir, svgFile).toString('utf8');
  } catch (e) {
    refused = Object.assign(new Error(e.outside ? e.message : `icon.svg cannot be read (${e.code || 'not a file'})`), { hard: true });
  }
  const src = crypto.createHash('sha1').update(text).digest('hex');
  let result;
  let files = { 'icon.png': null, 'glyph-mask.png': null, 'icon-full.png': null, 'lens-mask.png': null };
  try {
    if (refused) throw refused;
    let color = null;
    try { color = JSON.parse(fs.readFileSync(path.join(appDir, 'app.json'), 'utf8')).color; } catch {}
    const built = await buildIcon(text, color, iconStyle(root ?? path.dirname(path.dirname(appDir))), iconLook(hatch, src, look) === 'lens');
    result = { src, ...built.result };
    files = { ...files, ...built.files };
  } catch (e) {
    result = { src, mode: null, ok: false, problems: [String(e?.message || e)], notes: [] };
  }
  try {
    fs.mkdirSync(hatch, { recursive: true });
    // The pictures first, the JSON that names them last: the phone never reads a
    // glyph.json whose files are not there yet.
    for (const [name, bytes] of Object.entries(files)) {
      const f = path.join(hatch, name);
      if (bytes) {
        fs.writeFileSync(f + '.tmp', bytes);
        fs.renameSync(f + '.tmp', f);
      } else fs.rmSync(f, { force: true });
    }
    const { metrics: _m, ...stored } = result;
    fs.writeFileSync(path.join(hatch, 'glyph.json.tmp'), JSON.stringify(stored));
    fs.renameSync(path.join(hatch, 'glyph.json.tmp'), path.join(hatch, 'glyph.json'));
    if (files['icon.png']) result.preview = path.join(hatch, 'icon.png');
  } catch {}
  return result;
}

/**
 * Every app whose icon.png or icon.svg has no up-to-date .hatch/glyph.json gets
 * one (built-in apps arrive from the APK without .hatch/, and an icon can change
 * outside a turn of its own). Cheap when nothing changed: one sha1 per icon.
 * Icons from before there were lenses become one, once, unless `asked(id)`: the person had a
 * say in the icon. Returns the ids it refreshed.
 */
export async function refreshStaleGlyphs(appsDir, root, asked = async () => true) {
  const done = [];
  let names = [];
  try { names = fs.readdirSync(appsDir); } catch {}
  for (const id of names) {
    const dir = path.join(appsDir, id);
    const png = path.join(dir, 'icon.png');
    const svg = path.join(dir, 'icon.svg');
    const file = fs.existsSync(png) ? png : fs.existsSync(svg) ? svg : null;
    if (!file) continue;
    try {
      const src = crypto.createHash('sha1').update(readInside(dir, file)).digest('hex');
      const cur = readJson(path.join(dir, '.hatch', 'glyph.json'));
      const before = cur?.src === src && cur.mode === 'full' && cur.ok && cur.lens === undefined;
      if (cur?.src === src && !before) continue;
      await refreshGlyph(dir, root, before && file === svg ? ((await asked(id)) ? 'own' : 'lens') : null);
      done.push(id);
    } catch {}
  }
  return done;
}
