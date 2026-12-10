#!/usr/bin/env bun
// Before/after sheet of mini-app icons (research, not shipped).
//
//   bun research/premium/icons-2026-12-10/sheet.mjs
//
// Draws every icon in a canvas with the same calls AppIcon.kt makes (gradient
// shaders, radial light, glyph layer with SRC_IN tint, blurred alpha shadow),
// masked to a circle (the S23's adaptive icon shape), at 48 and 96 dp on a dark
// and a light wallpaper, at 3x. Colours and the glyph fit come from
// hatchd/src/glyph.mjs, the numbers the phone uses. Writes sheet-dark.png and
// sheet-light.png next to this file.
//
//   before    the old tile (vertical tone gradient, top highlight) with the
//             Material symbol most of the owner's apps show today
//   renderer  the new tile with that same symbol: what existing apps get at once
//   mark      the new tile with a custom mark (marks/<id>.svg), what new apps get
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glyphFit, parseGlyph, tileColors, toD, tone, ICON_STYLE } from '../../../hatchd/src/glyph.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const CHROME = path.join(os.homedir(), '.cache/puppeteer/chrome-headless-shell/mac_arm-158.0.8127.91/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const glyphMap = JSON.parse(fs.readFileSync(path.join(repo, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json'), 'utf8'));
const font = fs.readFileSync(path.join(repo, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialIcons.ttf')).toString('base64');
const hatchIcon = fs.readFileSync(path.join(repo, 'design/logo/current/app-icon.png')).toString('base64');

// Shipped (bundle:defaults) and typical apps. Colours of the typical ones are the
// kind Claude picks (the owner's drawer: green Budget, red Pomodoro, teal Wean Off, green Plants).
const APPS = [
  { id: 'budget', name: 'Budget', color: '#2E9E62', icon: 'account_balance_wallet' },
  { id: 'pomodoro', name: 'Pomodoro', color: '#D9433B', icon: 'timer' },
  { id: 'wean-off', name: 'Wean Off', color: '#1F8F8A', icon: 'eco' },
  { id: 'plants', name: 'Plants', color: '#3F8F4E', icon: 'spa' },
  { id: 'gym', name: 'Gym', color: '#E8622A', icon: 'fitness_center' },
  { id: 'trip-split', name: 'Trip Split', color: '#2E7D5B', icon: 'receipt_long', shipped: true },
  { id: 'automations', name: 'Automations', color: '#7A5AF8', icon: 'bolt', shipped: true },
  { id: 'chores', name: 'Chores', color: '#B07A2E', icon: 'cleaning_services', shipped: true },
  { id: 'shopping-list', name: 'Shopping List', color: '#5E8C31', icon: 'shopping_cart', shipped: true },
  { id: 'group-chat', name: 'Group Chat', color: '#3A7CA5', icon: 'forum', shipped: true },
];

const hex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const st = ICON_STYLE;

function spec(app, dark) {
  const g = st.gradient;
  const oldMid = dark ? 48 : 62;
  const k = tileColors(app.color, st, dark);
  const shapes = parseGlyph(fs.readFileSync(path.join(here, 'marks', `${app.id}.svg`), 'utf8'));
  const cp = glyphMap[app.icon.replace(/_/g, '-')];
  return {
    name: app.name,
    shipped: !!app.shipped,
    symbol: cp ? String.fromCodePoint(cp) : app.name[0],
    old: { top: hex(tone(app.color, oldMid + 12 * g, 60)), bottom: hex(tone(app.color, oldMid - 12 * g, 60)), glyph: hex(tone(app.color, 99, 8)), shadow: tone(app.color, 22, 40) },
    now: { from: hex(k.from), to: hex(k.to), glyphTop: hex(k.glyphTop), glyphBottom: hex(k.glyphBottom), shadow: k.shadow },
    mark: { paths: shapes.map((s) => ({ d: toD(s.segs), opacity: s.opacity, evenOdd: s.evenOdd })), fit: glyphFit(shapes) },
  };
}

const page = (dark) => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: MI; src: url(data:font/ttf;base64,${font}); }
body { margin: 0; padding: 24px 28px; background: ${dark ? '#17181b' : '#efece6'}; color: ${dark ? '#e8e8ea' : '#222'}; font: 13px -apple-system, Helvetica, sans-serif; }
table { border-collapse: collapse; }
td, th { padding: 6px 12px; text-align: center; vertical-align: middle; }
th { font-weight: 600; font-size: 12px; opacity: 0.7; }
td.n { text-align: left; font-weight: 600; min-width: 96px; }
.sep { border-left: 1px solid ${dark ? '#333' : '#ccc'}; }
.lbl { font-size: 11px; margin-top: 4px; opacity: 0.85; }
h1 { font-size: 16px; margin: 0 0 12px; }
</style></head><body>
<h1>Mini-app icons, ${dark ? 'dark' : 'light'} wallpaper, 48 and 96 dp at 3x, circle mask (S23)</h1>
<table id="t"><tr><th></th><th colspan="2">before: old tile + symbol</th><th colspan="2" class="sep">after: new tile, same symbol (no regeneration)</th><th colspan="2" class="sep">after: new tile + custom mark (new rules)</th></tr></table>
<p style="margin-top:18px">Reference shapes: <span id="ref"></span></p>
<script>
const DARK = ${dark};
const DEPTH = ${st.depth};
const SPECS = ${JSON.stringify(APPS.map((a) => spec(a, dark)))};
const R = 3;
const rgba = (c, a) => 'rgba(' + c.join(',') + ',' + a + ')';
function canvas(dp) { const c = document.createElement('canvas'); c.width = c.height = dp * R; c.style.width = c.style.height = dp + 'px'; return c; }
function layer(S) { const c = document.createElement('canvas'); c.width = c.height = S; return c; }
function mask(ctx, S) { ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.clip(); }

// Old AppIcon.kt tile: vertical gradient, white highlight on the top 55 %, glyph with setShadowLayer.
function drawOld(c, s) {
  const S = c.width, ctx = c.getContext('2d');
  mask(ctx, S);
  let g = ctx.createLinearGradient(0, 0, 0, S); g.addColorStop(0, s.old.top); g.addColorStop(1, s.old.bottom);
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  g = ctx.createLinearGradient(0, 0, 0, S * 0.55); g.addColorStop(0, 'rgba(255,255,255,' + 0.22 * DEPTH + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S * 0.55);
  ctx.shadowColor = rgba(s.old.shadow, 0.35 * DEPTH); ctx.shadowBlur = S * 0.03; ctx.shadowOffsetY = S * 0.016;
  ctx.fillStyle = s.old.glyph; ctx.font = (S * 0.5) + 'px MI'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(s.symbol, S / 2, S / 2);
}

// New AppIcon.kt tile (renderTile).
function drawNew(c, s, own) {
  const S = c.width, ctx = c.getContext('2d');
  mask(ctx, S);
  let g = ctx.createLinearGradient(S * 0.2, 0, S * 0.8, S); g.addColorStop(0, s.now.from); g.addColorStop(1, s.now.to);
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  g = ctx.createRadialGradient(S * 0.3, 0, 0, S * 0.3, 0, S * 0.95); g.addColorStop(0, 'rgba(255,255,255,' + 0.3 * DEPTH + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  g = ctx.createRadialGradient(S * 0.5, S * 1.2, 0, S * 0.5, S * 1.2, S * 0.75); g.addColorStop(0, rgba(s.now.shadow, 0.3 * DEPTH)); g.addColorStop(1, rgba(s.now.shadow, 0));
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // Glyph layer: white shapes, then the vertical tint SRC_IN.
  const gl = layer(S), gc = gl.getContext('2d');
  gc.fillStyle = '#fff';
  if (own) {
    const k = s.mark.fit.k * S;
    gc.translate(S / 2 - s.mark.fit.cx * k, S / 2 - s.mark.fit.cy * k); gc.scale(k, k);
    for (const p of s.mark.paths) { gc.globalAlpha = p.opacity; gc.fill(new Path2D(p.d), p.evenOdd ? 'evenodd' : 'nonzero'); }
    gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalAlpha = 1;
  } else {
    gc.font = (S * 0.5) + 'px MI'; gc.textAlign = 'center'; gc.textBaseline = 'middle'; gc.fillText(s.symbol, S / 2, S / 2);
  }
  gc.globalCompositeOperation = 'source-in';
  g = gc.createLinearGradient(0, S * 0.25, 0, S * 0.75); g.addColorStop(0, s.now.glyphTop); g.addColorStop(1, s.now.glyphBottom);
  gc.fillStyle = g; gc.fillRect(0, 0, S, S);
  // Shadow: the glyph's alpha, blurred (BlurMaskFilter radius 4.5 %), shadow colour at 55 % x depth, 2.5 % down.
  const sh = layer(S), sc = sh.getContext('2d');
  sc.filter = 'blur(' + (0.57735 * S * 0.045 + 0.5) + 'px)'; sc.drawImage(gl, 0, 0); sc.filter = 'none';
  sc.globalCompositeOperation = 'source-in'; sc.fillStyle = rgba(s.now.shadow, 1); sc.fillRect(0, 0, S, S);
  ctx.globalAlpha = 0.55 * DEPTH; ctx.drawImage(sh, 0, S * 0.025); ctx.globalAlpha = 1;
  ctx.drawImage(gl, 0, 0);
}

function cell(dp, draw, cls) {
  const td = document.createElement('td'); if (cls) td.className = cls;
  const c = canvas(dp); draw(c); td.appendChild(c); return td;
}
document.fonts.load((48 * R) + 'px MI').then(() => {
  const t = document.getElementById('t');
  for (const s of SPECS) {
    const tr = document.createElement('tr');
    const n = document.createElement('td'); n.className = 'n'; n.textContent = s.name + (s.shipped ? ' *' : ''); tr.appendChild(n);
    tr.appendChild(cell(48, (c) => drawOld(c, s)));
    tr.appendChild(cell(96, (c) => drawOld(c, s)));
    tr.appendChild(cell(48, (c) => drawNew(c, s, false), 'sep'));
    tr.appendChild(cell(96, (c) => drawNew(c, s, false)));
    tr.appendChild(cell(48, (c) => drawNew(c, s, true), 'sep'));
    tr.appendChild(cell(96, (c) => drawNew(c, s, true)));
    t.appendChild(tr);
  }
  const ref = document.getElementById('ref');
  const grey = canvas(48); const gx = grey.getContext('2d'); mask(gx, grey.width); gx.fillStyle = '#8a8a8e'; gx.fillRect(0, 0, grey.width, grey.width);
  const img = new Image(); img.src = 'data:image/png;base64,${hatchIcon}'; img.style.width = img.style.height = '48px'; img.style.borderRadius = '50%';
  for (const [el, label] of [[grey, 'flat grey disc (any plain icon)'], [img, 'Hatch (design/logo/current)']]) {
    const w = document.createElement('span'); w.style.cssText = 'display:inline-flex;align-items:center;gap:8px;margin-right:24px;vertical-align:middle';
    w.appendChild(el); w.appendChild(Object.assign(document.createElement('span'), { textContent: label })); ref.appendChild(w);
  }
  const foot = document.createElement('p'); foot.className = 'lbl'; foot.textContent = '* shipped with Hatch (bun run bundle:defaults). Others are typical apps people make.'; document.body.appendChild(foot);
});
</script></body></html>`;

for (const dark of [true, false]) {
  const name = dark ? 'dark' : 'light';
  const html = path.join(os.tmpdir(), `hatch-icons-${name}.html`);
  fs.writeFileSync(html, page(dark));
  const out = path.join(here, `sheet-${name}.png`);
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=3', '--window-size=900,1300', '--virtual-time-budget=4000', `--screenshot=${out}`, `file://${html}`], { stdio: 'ignore', timeout: 60000 });
  console.log(out);
}
