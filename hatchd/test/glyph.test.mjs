// The app's own icon (hatchd/src/glyph.mjs, iconart.mjs): parsing, sanitizing, glyph or
// full icon, the small-size advice, the normalized paths and PNGs the phone draws, the preview.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ART, ADVICE, fullMetrics, iconMode, loadRenderer, renderSquare, sanitize } from '../src/iconart.mjs';
import { renderIcon, measure, parseGlyph, parsePathData, refreshGlyph, refreshStaleGlyphs, toD, iconStyle, glyphFit, tileColors, hueOf, ICON_STYLE, FIT } from '../src/glyph.mjs';

const drop = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 21.5c-3.6 0-6.5-2.9-6.5-6.5 0-4.2 6.5-11.5 6.5-11.5s6.5 7.3 6.5 11.5c0 3.6-2.9 6.5-6.5 6.5z"/></svg>';

test('path data: relative, shorthand, quadratic and arc commands become absolute M L C Z', () => {
  const segs = parsePathData('m2 2h4v4h-4z M10 10q2 -4 4 0t4 0 a2 2 0 01 2 2');
  expect(segs.every((s) => 'MLCZ'.includes(s.type))).toBe(true);
  expect(segs[0]).toEqual({ type: 'M', pts: [2, 2] });
  expect(segs[1]).toEqual({ type: 'L', pts: [6, 2] });
  const last = segs.at(-1);
  expect(last.type).toBe('C');
  expect(last.pts.slice(4).map((v) => +v.toFixed(3))).toEqual([20, 12]);
  expect(toD(parseGlyph('<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16"/></svg>')[0].segs)).toBe('M4 4L20 4L20 20L4 20Z');
});

test('a bold, simple glyph passes; viewBoxes other than 24 are scaled', () => {
  expect(measure(parseGlyph(drop)).notes).toEqual([]);
  const big = drop.replace('0 0 24 24', '0 0 48 48').replace(/d="[^"]*"/, 'd="M24 43c-7.2 0-13-5.8-13-13 0-8.4 13-23 13-23s13 14.6 13 23c0 7.2-5.8 13-13 13z"');
  const m = measure(parseGlyph(big));
  expect(m.notes).toEqual([]);
  expect(m.coverage).toBeGreaterThan(0.15);
});

test('hairlines, heavy blocks and edge-touching glyphs get a note Claude can act on', () => {
  const thin = measure(parseGlyph('<svg viewBox="0 0 24 24"><path d="M4 4h16v0.4H4zM4 8h16v0.4H4zM4 12h16v0.4H4zM4 16h16v0.4H4z"/></svg>'));
  expect(thin.notes.join(' ')).toMatch(/fine detail/);
  const heavy = measure(parseGlyph('<svg viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22"/></svg>'));
  expect(heavy.notes.join(' ')).toMatch(/heavy/);
  const edge = measure(parseGlyph('<svg viewBox="0 0 24 24"><circle cx="4" cy="12" r="4.5"/><circle cx="16" cy="12" r="5"/></svg>'));
  expect(edge.notes.join(' ')).toMatch(/edge/);
});

test('the native glyph is only filled shapes; anything else is marked for the mask path', () => {
  const err = (svg) => { try { parseGlyph(svg); } catch (e) { return e; } return null; };
  expect(err('<svg viewBox="0 0 24 24"><path d="M2 2L22 22" stroke="black" stroke-width="2"/></svg>').native).toBe(true);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><path d="M2 2L22 22" stroke="black" stroke-width="2"/></svg>')).toThrow(/strokes/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><text>A</text></svg>')).toThrow(/<text>/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><g transform="scale(2)"><path d="M2 2h4v4z"/></g></svg>')).toThrow(/transform/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 12"><path d="M2 2h4v4z"/></svg>')).toThrow(/square/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><path d="M2 2 L"/></svg>')).toThrow(/does not parse/);
});

test('refreshGlyph writes glyph.json with the sha1 of icon.svg and a PNG preview; removes them with icon.svg', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  const dir = path.join(root, 'apps', 'plants');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ color: '#3F8A4E' }));
  expect(await refreshGlyph(dir, root)).toBeNull();
  fs.writeFileSync(path.join(dir, 'icon.svg'), drop);
  const r = await refreshGlyph(dir, root);
  expect(r.ok).toBe(true);
  expect(r.mode).toBe('glyph');
  const j = JSON.parse(fs.readFileSync(path.join(dir, '.hatch', 'glyph.json'), 'utf8'));
  expect(j.src).toMatch(/^[0-9a-f]{40}$/);
  expect(j.paths[0].d).toMatch(/^M[\d. -]+(?:[LCZ][\d. -]*)+$/);
  const png = fs.readFileSync(path.join(dir, '.hatch', 'icon.png'));
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  fs.rmSync(path.join(dir, 'icon.svg'));
  expect(await refreshGlyph(dir, root)).toBeNull();
  expect(fs.existsSync(path.join(dir, '.hatch', 'glyph.json'))).toBe(false);
});

test('icon style comes from home/ui.json icons, clamped, a lens by default', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  expect(iconStyle(root)).toEqual({ style: 'lens', gradient: 0.6, depth: 0.5, glyphs: true });
  fs.mkdirSync(path.join(root, 'apps', 'home'), { recursive: true });
  fs.writeFileSync(path.join(root, 'apps', 'home', 'ui.json'), JSON.stringify({ icons: { style: 'flat', gradient: 4, glyphs: false } }));
  expect(iconStyle(root)).toEqual({ style: 'flat', gradient: 1, depth: 0.5, glyphs: false });
});

test('optical size: a small off-centre glyph and a large centred one land at the same size, centred', () => {
  const small = glyphFit(parseGlyph('<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/></svg>'));
  const big = glyphFit(parseGlyph('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>'));
  expect(small.k * 6).toBeCloseTo(FIT.area, 5);
  expect(big.k * 18).toBeCloseTo(FIT.area, 5);
  expect([small.cx, small.cy]).toEqual([6, 6]);
  // A long thin mark is held to the longest side.
  const bar = glyphFit(parseGlyph('<svg viewBox="0 0 24 24"><rect x="2" y="10" width="20" height="4"/></svg>'));
  expect(bar.k * 20).toBeCloseTo(FIT.max, 5);
});

test('house tile: two tones, lighter at the top left, hue turned, mark tint pale, dark mode a little lower', () => {
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (const hex of ['#2E9E62', '#D9433B', '#3A7CA5', '#7A5AF8']) {
    const k = tileColors(hex, ICON_STYLE);
    expect(lum(k.from)).toBeGreaterThan(lum(k.to) + 30);
    expect(Math.abs(hueOf('#' + k.from.map((v) => v.toString(16).padStart(2, '0')).join('')) - hueOf('#' + k.to.map((v) => v.toString(16).padStart(2, '0')).join('')))).toBeGreaterThan(10);
    expect(lum(k.glyphBottom)).toBeGreaterThan(200);
    expect(lum(tileColors(hex, ICON_STYLE, true).from)).toBeLessThan(lum(k.from));
  }
});

test('lens: its own colour, lighter where light leaves it, a white mark, and a little of what is behind it', () => {
  const size = 120;
  const px = renderIcon(parseGlyph('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>'), '#3A7CA5', ICON_STYLE, size);
  const at = (x, y) => [...px.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
  const [r, g, b, a] = at(60, 60);
  expect(Math.min(r, g, b)).toBeGreaterThan(235);
  expect(a).toBe(255);
  const low = at(98, 98), high = at(22, 22), side = at(20, 60);
  expect(low[1]).toBeGreaterThan(high[1] + 20);
  expect(side[2]).toBeGreaterThan(side[0]);
  expect(side[3]).toBeLessThan(245);
  expect(at(0, 0)[3]).toBe(0);
});

test('refreshStaleGlyphs checks built-in apps that arrived without glyph.json, once', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  const appsDir = path.join(root, 'apps');
  for (const id of ['chores', 'plain']) fs.mkdirSync(path.join(appsDir, id), { recursive: true });
  fs.writeFileSync(path.join(appsDir, 'chores', 'icon.svg'), drop);
  expect(await refreshStaleGlyphs(appsDir, root)).toEqual(['chores']);
  expect(JSON.parse(fs.readFileSync(path.join(appsDir, 'chores', '.hatch', 'glyph.json'), 'utf8')).ok).toBe(true);
  expect(await refreshStaleGlyphs(appsDir, root)).toEqual([]);
  fs.writeFileSync(path.join(appsDir, 'chores', 'icon.svg'), drop.replace('6.5 6.5', '6 6'));
  expect(await refreshStaleGlyphs(appsDir, root)).toEqual(['chores']);
});

test('the shipped icon.svg files pass the checks', async () => {
  const repo = path.resolve(import.meta.dir, '../..');
  for (const f of ['apps-default/automations', 'apps-default/swapshop', 'examples/trip-split', 'examples/chores', 'examples/shopping-list', 'examples/group-chat']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-shipped-'));
    const dir = path.join(root, 'apps', 'x');
    fs.mkdirSync(dir, { recursive: true });
    for (const n of ['icon.svg', 'app.json']) fs.copyFileSync(path.join(repo, f, n), path.join(dir, n));
    const r = await refreshGlyph(dir, root);
    expect([f, r.ok, r.problems, r.notes]).toEqual([f, true, [], []]);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---- free icons (owner 2026-12-11): anything renders, only the unsafe or unrenderable is refused ----

const app = (color = '#D9433B') => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-icon-'));
  const dir = path.join(root, 'apps', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ color }));
  const run = async (svg, look) => {
    fs.writeFileSync(path.join(dir, 'icon.svg'), svg);
    return refreshGlyph(dir, root, look);
  };
  const hatch = (f) => path.join(dir, '.hatch', f);
  return { root, dir, run, hatch };
};
const pngSize = (file) => { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const full = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#ffb36b"/><stop offset="1" stop-color="#e8553e"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="50" cy="54" r="26" fill="#fff"/></svg>';

test('sanitize refuses what cannot render or reaches outside the file', () => {
  const hard = (svg) => { try { sanitize(svg); } catch (e) { return e.hard && e.message; } return null; };
  expect(hard('<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>')).toMatch(/script/);
  expect(hard('<svg viewBox="0 0 24 24"><image href="data:image/png;base64,AAAA" width="4" height="4"/></svg>')).toMatch(/image/);
  expect(hard('<svg viewBox="0 0 24 24"><use href="other.svg#a"/></svg>')).toMatch(/outside/);
  expect(hard('<svg viewBox="0 0 24 24"><use xlink:href="https://x.test/a.svg#b"/></svg>')).toMatch(/outside/);
  expect(hard('<svg viewBox="0 0 24 24"><rect width="4" height="4" fill="url(https://x.test/p.svg#g)"/></svg>')).toMatch(/outside/);
  expect(hard('<svg viewBox="0 0 24 24"><style>@import url(#a);</style></svg>')).toMatch(/import/);
  expect(hard('<!DOCTYPE svg [<!ENTITY a "b">]><svg viewBox="0 0 24 24"/>')).toMatch(/DOCTYPE/);
  expect(hard('<svg viewBox="0 0 24 24">' + '<rect width="1" height="1"/>'.repeat(9000) + '</svg>')).toMatch(/KB/);
  expect(hard('<html/>')).toMatch(/no <svg>/);
  expect(hard(full)).toBeNull();
  expect(hard('<svg viewBox="0 0 24 24"><use href="#a"/><rect id="a" fill="url(#g)"/></svg>')).toBeNull();
});

test('sanitize strips foreignObject, event handlers and outside links, and says so', () => {
  const { svg, removed } = sanitize('<svg viewBox="0 0 24 24" onload="x()"><a href="https://x.test"><rect width="4" height="4" onclick="y()"/></a><foreignObject width="4" height="4"><div>hi</div></foreignObject></svg>');
  expect(svg).not.toMatch(/onload|onclick|foreignObject|https:/);
  expect(svg).toMatch(/<a><rect width="4" height="4"\/><\/a>/);
  expect(removed.sort()).toEqual(['<foreignObject>', 'a link', 'event handlers']);
});

test('the file decides glyph or full: no colours is a glyph, own colours make it the whole icon', () => {
  expect(iconMode(drop)).toBe('glyph');
  expect(iconMode('<svg><path d="M0 0h4v4z" fill="currentColor"/><circle r="2" fill="none" stroke="currentColor"/></svg>')).toBe('glyph');
  expect(iconMode('<svg><path d="M0 0h4v4z" fill="#fff"/><path d="M0 0h4v4z" fill="white"/></svg>')).toBe('glyph');
  expect(iconMode('<svg><path d="M0 0h4v4z" fill="#000" fill-rule="evenodd" stroke-width="2"/></svg>')).toBe('glyph');
  expect(iconMode('<svg><rect fill="#000"/><rect fill="#fff"/></svg>')).toBe('full');
  expect(iconMode('<svg><rect fill="#e63946"/></svg>')).toBe('full');
  expect(iconMode('<svg><style>.a{fill:#2a9d8f}</style><rect class="a"/></svg>')).toBe('full');
  expect(iconMode(full)).toBe('full');
});

test('a full icon is rasterized to a 512 px PNG for the phone and a masked 192 px preview, with no notes when it reads well', async () => {
  const a = app();
  const r = await a.run(full);
  expect(r).toMatchObject({ mode: 'full', ok: true, problems: [], notes: [], image: 'icon-full.png' });
  expect(pngSize(a.hatch('icon-full.png'))).toEqual([ART.fullPx, ART.fullPx]);
  expect(pngSize(a.hatch('icon.png'))).toEqual([192, 192]);
  const j = JSON.parse(fs.readFileSync(a.hatch('glyph.json'), 'utf8'));
  expect(j).toMatchObject({ mode: 'full', ok: true, image: 'icon-full.png' });
  expect(j.metrics).toBeUndefined();
  // Back to a glyph: the full picture goes, so the phone never shows a stale one.
  await a.run(drop);
  expect(fs.existsSync(a.hatch('icon-full.png'))).toBe(false);
  expect(JSON.parse(fs.readFileSync(a.hatch('glyph.json'), 'utf8')).mode).toBe('glyph');
});

test('the pixels are the SVG: gradient top and bottom, white subject in the middle, opaque corners', async () => {
  expect(await loadRenderer()).toBe(true);
  const { rgba } = renderSquare(full, 100);
  const px = (x, y) => Array.from(rgba.subarray((y * 100 + x) * 4, (y * 100 + x) * 4 + 4));
  expect(px(50, 54)).toEqual([255, 255, 255, 255]);
  expect(px(2, 2)[3]).toBe(255);
  expect(px(2, 2)[1]).toBeGreaterThan(px(2, 97)[1] + 40); // #ffb36b at the top, #e8553e at the bottom
  // A wide viewBox is centred in the square with clear sides.
  const wide = renderSquare('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#123456"/></svg>', 100);
  expect(wide.square).toBe(false);
  expect(wide.rgba[(10 * 100 + 50) * 4 + 3]).toBe(0);
  expect(wide.rgba[(50 * 100 + 50) * 4 + 3]).toBe(255);
});

test('a glyph with strokes, text or transforms is drawn through a mask instead of refused', async () => {
  const a = app();
  const r = await a.run('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="13" r="7" fill="none" stroke="currentColor" stroke-width="2.6"/><g transform="rotate(20 12 12)"><rect x="10" y="3" width="4" height="3"/></g></svg>');
  expect(r).toMatchObject({ mode: 'glyph', ok: true, mask: 'glyph-mask.png' });
  expect(r.paths).toBeUndefined();
  expect(r.bounds[0]).toBeGreaterThan(2);
  expect(r.bounds[2]).toBeLessThan(22);
  expect(pngSize(a.hatch('glyph-mask.png'))).toEqual([ART.maskPx, ART.maskPx]);
  expect(fs.existsSync(a.hatch('icon.png'))).toBe(true);
  // Back to plain shapes: native paths, and the mask goes.
  const r2 = await a.run(drop);
  expect(r2.paths.length).toBe(1);
  expect(fs.existsSync(a.hatch('glyph-mask.png'))).toBe(false);
});

test('only an icon that cannot be drawn fails; it keeps the previous pictures out', async () => {
  const a = app();
  await a.run(full);
  for (const [svg, why] of [
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="5"</svg>', /does not parse/],
    ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>x()</script><rect width="5" height="5"/></svg>', /script/],
  ]) {
    const r = await a.run(svg);
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toMatch(why);
    expect(fs.existsSync(a.hatch('icon-full.png'))).toBe(false);
    expect(JSON.parse(fs.readFileSync(a.hatch('glyph.json'), 'utf8')).ok).toBe(false);
  }
});

test('advice, not refusal: a hard-to-read full icon is drawn and gets notes Claude can act on', async () => {
  const a = app();
  const seeThrough = await a.run('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="56" r="26" fill="#d62828"/><rect x="48" y="22" width="5" height="14" fill="#5d4037"/></svg>');
  expect(seeThrough.ok).toBe(true);
  expect(seeThrough.notes.join(' ')).toMatch(/see-through/);
  const text = await a.run('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#2a9d8f"/><text x="50" y="56" font-size="12" text-anchor="middle" fill="#fff">Grocery list</text></svg>');
  expect(text.ok).toBe(true);
  expect(text.notes.join(' ')).toMatch(/too small to read at 48 px/);
  expect(text.notes.join(' ')).toMatch(/11 letters/);
  const corners = fullMetrics(renderSquare('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#22223b"/><circle cx="8" cy="8" r="12" fill="#fff"/><circle cx="92" cy="92" r="12" fill="#fff"/></svg>', 192).rgba, 192);
  expect(corners.corners).toBeGreaterThan(ADVICE.corners);
});

test('the shipped samples: every good full icon passes, every weak one trips a note', async () => {
  const dir = path.resolve(import.meta.dir, '../../research/premium/free-icons/samples');
  const a = app();
  for (const f of fs.readdirSync(path.join(dir, 'full'))) expect([f, (await a.run(fs.readFileSync(path.join(dir, 'full', f), 'utf8'))).notes]).toEqual([f, []]);
  for (const f of fs.readdirSync(path.join(dir, 'weak'))) expect((await a.run(fs.readFileSync(path.join(dir, 'weak', f), 'utf8'))).notes.length).toBeGreaterThan(0);
});

test('built-in apps ship their checked icon in the APK (app/plugins/shippedIcons.js)', async () => {
  const { shipIcon, ASSET_HATCH } = await import('../../app/plugins/shippedIcons.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-ship-icon-'));
  try {
    const svg = fs.readFileSync(path.join(import.meta.dir, '../../apps-default/swapshop/icon.svg'));
    fs.writeFileSync(path.join(dir, 'icon.svg'), svg);
    fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ name: 'Swapshop', color: '#D4573B' }));
    const r = await shipIcon(dir);
    expect(r.ok).toBe(true);
    // Shipped as hatch-dot/ (the APK drops dot folders); DefaultApps.kt copies it to .hatch/.
    expect(fs.existsSync(path.join(dir, '.hatch'))).toBe(false);
    const j = JSON.parse(fs.readFileSync(path.join(dir, ASSET_HATCH, 'glyph.json'), 'utf8'));
    // AppIcon.kt only draws it while src is the sha1 of the icon.svg bytes.
    expect(j.src).toBe(require('node:crypto').createHash('sha1').update(svg).digest('hex'));
    // Only what the phone draws from: the JSON and the picture it names, no preview.
    const pictures = [j.image, j.mask, j.lens?.mask].filter(Boolean);
    expect(Boolean(pictures.length || j.paths?.length)).toBe(true);
    expect(fs.readdirSync(path.join(dir, ASSET_HATCH)).sort()).toEqual(['glyph.json', ...pictures].sort());
    expect(await shipIcon(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-ship-none-')))).toBe(null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a full icon becomes a round lens: its strongest colour, its sign in white; a picture without a sign stays one', async () => {
  const icon = (id, dir = 'examples') => fs.readFileSync(path.join(import.meta.dir, '../..', dir, id, 'icon.svg'), 'utf8');
  const a = app();
  const lens = async (svg) => (await a.run(svg, 'lens')).lens;
  // A white ground: the colour comes from the sign.
  expect(hueOf((await lens(icon('trip-split'))).color)).toBeCloseTo(hueOf('#00C47A'), -1);
  expect(hueOf((await lens(icon('shopping-list'))).color)).toBeCloseTo(hueOf('#12B76A'), -1);
  // A coloured one keeps its own.
  expect((await lens(icon('chores'))).color).toBe('#ffbe0b');
  expect((await lens(icon('automations', 'apps-default'))).color).toBe('#5b4bff');
  expect(fs.existsSync(a.hatch('lens-mask.png'))).toBe(true);
  // Black on white has no colour: the app's own is used.
  const plain = await lens('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><circle cx="50" cy="50" r="20" fill="#111"/></svg>');
  expect(plain).toMatchObject({ mask: 'lens-mask.png', color: null });
  // So is a pale tint, and a gradient is a ground.
  expect(hueOf((await lens(fs.readFileSync(path.join(import.meta.dir, '../../research/premium/free-icons/samples/full/plants.svg'), 'utf8'))).color)).toBeCloseTo(hueOf('#3f9a45'), -1.4);
  expect(await lens(full)).not.toBe(null);
  // Stripes all over: no ground, no sign.
  const stripes = Array.from({ length: 10 }, (_, i) => `<rect x="${i * 10}" width="10" height="100" fill="${['#e02020', '#20a040', '#2040e0', '#e0c020'][i % 4]}"/>`).join('');
  expect(await lens(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${stripes}</svg>`)).toBe(null);
  expect(fs.existsSync(a.hatch('lens-mask.png'))).toBe(false);
});

test('an icon from before there were lenses becomes one once; the drawing stays, and one step brings it back', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  const apps = path.join(root, 'apps');
  const json = (id) => path.join(apps, id, '.hatch', 'glyph.json');
  const now = (id) => JSON.parse(fs.readFileSync(json(id), 'utf8'));
  for (const id of ['asked', 'sun']) {
    fs.mkdirSync(path.join(apps, id), { recursive: true });
    fs.writeFileSync(path.join(apps, id, 'icon.svg'), full);
    await refreshGlyph(path.join(apps, id), root);
    // Drawn now, in colours of its own: as it was drawn.
    const { lens, ...old } = now(id);
    expect(lens).toBe(null);
    fs.writeFileSync(json(id), JSON.stringify(old));
  }
  expect((await refreshStaleGlyphs(apps, root, async (id) => id === 'asked')).sort()).toEqual(['asked', 'sun']);
  expect(now('asked').lens).toBe(null);
  expect(now('sun').lens).toMatchObject({ mask: 'lens-mask.png' });
  expect(fs.readFileSync(path.join(apps, 'sun', 'icon.svg'), 'utf8')).toBe(full);
  expect(await refreshStaleGlyphs(apps, root, async () => false)).toEqual([]);
  // The next change of the app keeps it, a new drawing is a new drawing, and Undo finds the lens again.
  const sun = path.join(apps, 'sun');
  expect((await refreshGlyph(sun, root)).lens).not.toBe(null);
  fs.writeFileSync(path.join(sun, 'icon.svg'), full + '\n');
  expect((await refreshGlyph(sun, root)).lens).toBe(null);
  fs.writeFileSync(path.join(sun, 'icon.svg'), full);
  expect((await refreshGlyph(sun, root)).lens).not.toBe(null);
  expect((await refreshGlyph(sun, root, 'own')).lens).toBe(null);
  expect((await refreshGlyph(sun, root)).lens).toBe(null);
});
