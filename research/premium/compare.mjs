#!/usr/bin/env node
// Builds research/premium/compare/index.html: the same five requests made before
// and after the premium work, side by side (screens, icons, build time).
//
//   node research/premium/compare.mjs <beforeCheckout>
//
// Re-renders every app with the renderer of its own checkout (so "before" apps
// use the kit they were made for), then writes JPEGs and the page. Icons are
// drawn in the page with the same recipe as AppIcon.kt (flat before, house tile
// after; the app's own glyph when hatchd's check passed).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROMPTS } from './prompts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const beforeCheckout = path.resolve(process.argv[2] || '/tmp/hatch-before');
const runs = path.join(here, 'runs');
const outDir = path.join(here, 'compare');
const img = path.join(outDir, 'img');
fs.mkdirSync(img, { recursive: true });
const { tone, parseGlyph } = await import(path.join(here, '../../hatchd/src/glyph.mjs'));
const glyphMap = JSON.parse(fs.readFileSync(path.join(here, '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json'), 'utf8'));
fs.copyFileSync(path.join(here, '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialIcons.ttf'), path.join(outDir, 'MaterialIcons.ttf'));

const renderers = {
  before: await import(path.join(beforeCheckout, 'research/premium/render/render.mjs')),
  after: await import(path.join(here, 'render/render.mjs')),
};

const jpeg = (src, dest, h) => execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '72', ...(h ? ['--resampleHeight', String(h)] : ['-Z', '892']), src, '--out', dest], { stdio: 'ignore' });
const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

function iconHtml(side, r, size) {
  const m = r.manifest || {};
  const color = m.color || '#1F9E89';
  const cp = glyphMap[String(m.icon || '').trim().toLowerCase().replace(/_/g, '-')];
  const letter = (m.name || '?').trim().slice(0, 1).toUpperCase();
  const radius = size * 0.3;
  if (side === 'before') {
    const bg = hex(tone(color, 90)), fg = hex(tone(color, 30));
    const inner = cp ? `<span class="mi" style="font-size:${size * 0.5}px;color:${fg}">${String.fromCodePoint(cp)}</span>` : `<span style="font-size:${size * 0.62}px;font-weight:600;color:${fg}">${letter}</span>`;
    return `<div class="icon" style="width:${size}px;height:${size}px;border-radius:${radius}px;background:${bg}">${inner}</div>`;
  }
  const g = 0.6, d = 0.5;
  const top = hex(tone(color, 62 + 12 * g, 60)), bottom = hex(tone(color, 62 - 12 * g, 60)), fg = hex(tone(color, 99, 8)), sh = tone(color, 22, 40);
  const shadow = `drop-shadow(0 ${size * 0.016}px ${size * 0.03}px rgba(${sh.join(',')},${0.35 * d}))`;
  let inner;
  const gj = r.glyph;
  if (gj?.ok) {
    const paths = gj.paths.map((p) => `<path d="${p.d}" fill="${fg}" fill-opacity="${p.opacity}"${p.evenOdd ? ' fill-rule="evenodd"' : ''}/>`).join('');
    inner = `<svg viewBox="0 0 24 24" width="${size * 0.52}" height="${size * 0.52}" style="filter:${shadow}">${paths}</svg>`;
  } else if (cp) inner = `<span class="mi" style="font-size:${size * 0.5}px;color:${fg};filter:${shadow}">${String.fromCodePoint(cp)}</span>`;
  else inner = `<span style="font-size:${size * 0.62}px;font-weight:600;color:${fg}">${letter}</span>`;
  return `<div class="icon" style="width:${size}px;height:${size}px;border-radius:${radius}px;background:linear-gradient(${top},${bottom})"><div class="hl" style="background:linear-gradient(rgba(255,255,255,${0.22 * d}),rgba(255,255,255,0) 55%)"></div>${inner}</div>`;
}

const data = [];
for (let n = 0; n < PROMPTS.length; n++) {
  const row = { n, text: PROMPTS[n] };
  for (const side of ['before', 'after']) {
    const dir = path.join(runs, side, String(n));
    if (!fs.existsSync(path.join(dir, 'result.json'))) continue;
    const r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'));
    try {
      r.glyph = JSON.parse(fs.readFileSync(path.join(dir, 'app', '.hatch', 'glyph.json'), 'utf8'));
    } catch {
      // A run copied before glyph.json existed: check icon.svg here.
      try {
        const svg = fs.readFileSync(path.join(dir, 'app', 'icon.svg'), 'utf8');
        const { measure, toD } = await import(path.join(here, '../../hatchd/src/glyph.mjs'));
        const shapes = parseGlyph(svg);
        const mm = measure(shapes);
        r.glyph = { ok: !mm.problems.length, problems: mm.problems, coverage: mm.coverage, legible: mm.legible, paths: shapes.map((s) => ({ d: toD(s.segs), opacity: s.opacity, evenOdd: s.evenOdd })) };
      } catch {}
    }
    if (!r.timing) {
      // Runs made before gen.mjs kept the timing: hatchd's own log lines.
      const log = fs.existsSync(path.join(runs, side, 'hatchd.log')) ? fs.readFileSync(path.join(runs, side, 'hatchd.log'), 'utf8') : '';
      const m = new RegExp(`look-over ${r.appId}: (.+), (\\d+) ms`).exec(log);
      if (m) r.timing = { reviewed: m[1], reviewMs: Number(m[2]) };
    }
    const shotsDir = path.join(dir, 'final');
    const rep = await renderers[side].render(path.join(dir, 'app'), shotsDir, { taps: 3 });
    r.shots = [];
    rep.shots.forEach((s, k) => {
      const name = `${side}-${n}-${k}.jpg`;
      jpeg(s.file, path.join(img, name));
      r.shots.push({ file: `img/${name}`, what: s.what });
    });
    if (rep.full) {
      const name = `${side}-${n}-full.jpg`;
      jpeg(rep.full, path.join(img, name), 1400);
      r.full = `img/${name}`;
    }
    r.renderErrors = rep.errors.map((e) => e.error.slice(0, 200));
    row[side] = r;
  }
  data.push(row);
}
await renderers.before.closeBrowser();
await renderers.after.closeBrowser();

const sec = (ms) => (ms == null ? '-' : `${Math.round(ms / 1000)} s`);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const bMs = data.map((d) => d.before?.ms).filter(Number.isFinite);
const aMs = data.map((d) => d.after?.ms).filter(Number.isFinite);
const rMs = data.map((d) => d.after?.timing?.reviewMs).filter(Number.isFinite);
fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify(data.map((d) => ({ n: d.n, text: d.text, before: d.before && { ms: d.before.ms, model: d.before.model, rounds: d.before.rounds, manifest: d.before.manifest }, after: d.after && { ms: d.after.ms, model: d.after.model, rounds: d.after.rounds, manifest: d.after.manifest, timing: d.after.timing, glyph: d.after.glyph && { ok: d.after.glyph.ok, coverage: d.after.glyph.coverage, legible: d.after.glyph.legible, problems: d.after.glyph.problems } } })), null, 1));

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const side = (label, r, s) => {
  if (!r) return `<div class="col"><h3>${label}</h3><p class="muted">not run</p></div>`;
  const m = r.manifest || {};
  const t = r.timing || {};
  const facts = [
    `made in <b>${sec(r.ms)}</b>`,
    s === 'after' && t.reviewMs != null ? `look-over ${sec(t.reviewMs)} (${esc(t.reviewed)})` : null,
    r.rounds ? `${r.rounds} fix round${r.rounds > 1 ? 's' : ''}` : null,
    (r.model || []).join(', '),
    s === 'after' && r.glyph ? (r.glyph.ok ? `own glyph, covers ${Math.round(r.glyph.coverage * 100)} %` : `glyph fell back: ${esc((r.glyph.problems || [])[0] || '')}`) : null,
  ].filter(Boolean);
  return `<div class="col">
  <h3>${label}</h3>
  <div class="iconrow">${iconHtml(s, r, 96)}${iconHtml(s, r, 56)}${iconHtml(s, r, 32)}<div><div class="name">${esc(m.name)}</div><div class="muted small">${facts.join(' · ')}</div></div></div>
  <div class="shots">${r.shots.map((x) => `<figure><img src="${x.file}" loading="lazy"><figcaption>${esc(x.what)}</figcaption></figure>`).join('')}</div>
  ${r.full ? `<details><summary>Whole opening screen</summary><img class="full" src="${r.full}" loading="lazy"></details>` : ''}
  ${r.renderErrors?.length ? `<p class="small warn">Renderer: ${esc(r.renderErrors.join(' | '))}</p>` : ''}
</div>`;
};

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hatch: premium by default, before and after</title>
<style>
@font-face{font-family:MI;src:url(MaterialIcons.ttf)}
:root{--bg:#f4f5f2;--fg:#1b1d1b;--muted:#5f6560;--card:#fff;--line:#dfe3de}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Roboto,sans-serif}
main{max-width:1500px;margin:0 auto;padding:32px 24px 80px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:19px;margin:40px 0 12px}h3{margin:0 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.muted{color:var(--muted)}.small{font-size:13px}.warn{color:#9a5b00}
table{border-collapse:collapse;background:var(--card);border-radius:12px;overflow:hidden;font-size:14px}
td,th{padding:8px 14px;border-bottom:1px solid var(--line);text-align:left}th{font-weight:600;background:#eef0ec}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.col{background:var(--card);border-radius:16px;padding:18px;min-width:0}
.iconrow{display:flex;align-items:center;gap:14px;margin-bottom:14px}
.icon{position:relative;display:flex;align-items:center;justify-content:center;flex:none;overflow:hidden}
.icon .hl{position:absolute;inset:0}.icon svg,.icon span{position:relative}
.mi{font-family:MI;line-height:1}
.name{font-weight:600}
.shots{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px}
figure{margin:0;flex:none;width:206px}figure img{width:206px;border-radius:12px;border:1px solid var(--line);display:block}
figcaption{font-size:12px;color:var(--muted);margin-top:4px}
img.full{width:260px;border-radius:12px;border:1px solid var(--line);margin-top:8px}
details summary{cursor:pointer;color:var(--muted);font-size:13px;margin-top:10px}
.note{background:var(--card);border-radius:12px;padding:14px 18px;max-width:900px}
@media (max-width:900px){.pair{grid-template-columns:1fr}}
</style></head><body><main>
<h1>Premium by default: before and after</h1>
<p class="muted">The same five requests, made by hatchd off the phone with real Claude (the Mac's sign-in), ${esc(new Date().toISOString().slice(0, 10))}.
Before: main at the start of this work. After: the new design guide and turn prompt, the look-over pass, the premium kit components and the house icon tile.</p>

<table><tr><th>Request</th><th>Before</th><th>After</th><th>Of which look-over</th><th>Model</th></tr>
${data.map((d) => `<tr><td>${esc(d.text)}</td><td>${sec(d.before?.ms)}</td><td>${sec(d.after?.ms)}</td><td>${sec(d.after?.timing?.reviewMs)} ${d.after?.timing?.reviewed ? `(${esc(d.after.timing.reviewed)})` : ''}</td><td class="small">${esc((d.after?.model || d.before?.model || []).join(', '))}</td></tr>`).join('')}
<tr><th>Average</th><th>${sec(avg(bMs))}</th><th>${sec(avg(aMs))}</th><th>${sec(avg(rMs))}</th><th></th></tr></table>

<p class="note small"><b>How the pictures were made.</b> Off the phone: each app is bundled with react-native-web and opened in headless Chrome at 412 x 892 dp (light mode, the fallback jade seed colour instead of wallpaper colours), then the renderer taps tabs or main buttons the way the phone's self-test does. Motion is frozen and Skia draws nothing, so judge layout, type, colour and copy here, motion on the phone. Icons are drawn in this page with the same recipe as AppIcon.kt, at 96, 56 and 32 px; the phone uses its own adaptive icon shape.</p>

${data.map((d) => `<h2>${d.n + 1}. "${esc(d.text)}"</h2><div class="pair">${side('Before', d.before, 'before')}${side('After', d.after, 'after')}</div>`).join('\n')}
</main></body></html>`;
fs.writeFileSync(path.join(outDir, 'index.html'), html);
console.log(`wrote ${path.join(outDir, 'index.html')}`);
