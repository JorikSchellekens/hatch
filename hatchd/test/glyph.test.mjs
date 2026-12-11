// The app's own icon glyph (hatchd/src/glyph.mjs): parsing, the small-size checks,
// the normalized paths the phone draws, and the preview.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { measure, parseGlyph, parsePathData, refreshGlyph, refreshStaleGlyphs, toD, iconStyle, glyphFit, tileColors, hueOf, ICON_STYLE, FIT } from '../src/glyph.mjs';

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
  expect(measure(parseGlyph(drop)).problems).toEqual([]);
  const big = drop.replace('0 0 24 24', '0 0 48 48').replace(/d="[^"]*"/, 'd="M24 43c-7.2 0-13-5.8-13-13 0-8.4 13-23 13-23s13 14.6 13 23c0 7.2-5.8 13-13 13z"');
  const m = measure(parseGlyph(big));
  expect(m.problems).toEqual([]);
  expect(m.coverage).toBeGreaterThan(0.15);
});

test('hairlines, heavy blocks and edge-touching glyphs are refused with a reason Claude can act on', () => {
  const thin = measure(parseGlyph('<svg viewBox="0 0 24 24"><path d="M4 4h16v0.4H4zM4 8h16v0.4H4zM4 12h16v0.4H4zM4 16h16v0.4H4z"/></svg>'));
  expect(thin.problems.join(' ')).toMatch(/fine detail/);
  const heavy = measure(parseGlyph('<svg viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22"/></svg>'));
  expect(heavy.problems.join(' ')).toMatch(/too heavy/);
  const edge = measure(parseGlyph('<svg viewBox="0 0 24 24"><circle cx="4" cy="12" r="4.5"/><circle cx="16" cy="12" r="5"/></svg>'));
  expect(edge.problems.join(' ')).toMatch(/edge/);
});

test('only filled shapes: strokes, text, images and transforms are refused', () => {
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><path d="M2 2L22 22" stroke="black" stroke-width="2"/></svg>')).toThrow(/strokes/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><text>A</text></svg>')).toThrow(/<text>/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><g transform="scale(2)"><path d="M2 2h4v4z"/></g></svg>')).toThrow(/transform/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 12"><path d="M2 2h4v4z"/></svg>')).toThrow(/square/);
  expect(() => parseGlyph('<svg viewBox="0 0 24 24"><path d="M2 2 L"/></svg>')).toThrow(/does not parse/);
});

test('refreshGlyph writes glyph.json with the sha1 of icon.svg and a PNG preview; removes them with icon.svg', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  const dir = path.join(root, 'apps', 'plants');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ color: '#3F8A4E' }));
  expect(refreshGlyph(dir, root)).toBeNull();
  fs.writeFileSync(path.join(dir, 'icon.svg'), drop);
  const r = refreshGlyph(dir, root);
  expect(r.ok).toBe(true);
  const j = JSON.parse(fs.readFileSync(path.join(dir, '.hatch', 'glyph.json'), 'utf8'));
  expect(j.src).toMatch(/^[0-9a-f]{40}$/);
  expect(j.paths[0].d).toMatch(/^M[\d. -]+(?:[LCZ][\d. -]*)+$/);
  const png = fs.readFileSync(path.join(dir, '.hatch', 'icon.png'));
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  fs.rmSync(path.join(dir, 'icon.svg'));
  expect(refreshGlyph(dir, root)).toBeNull();
  expect(fs.existsSync(path.join(dir, '.hatch', 'glyph.json'))).toBe(false);
});

test('icon style comes from home/ui.json icons, clamped, tile by default', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  expect(iconStyle(root)).toEqual({ style: 'tile', gradient: 0.6, depth: 0.5, glyphs: true });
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

test('refreshStaleGlyphs checks built-in apps that arrived without glyph.json, once', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-glyph-'));
  const appsDir = path.join(root, 'apps');
  for (const id of ['chores', 'plain']) fs.mkdirSync(path.join(appsDir, id), { recursive: true });
  fs.writeFileSync(path.join(appsDir, 'chores', 'icon.svg'), drop);
  expect(refreshStaleGlyphs(appsDir, root)).toEqual(['chores']);
  expect(JSON.parse(fs.readFileSync(path.join(appsDir, 'chores', '.hatch', 'glyph.json'), 'utf8')).ok).toBe(true);
  expect(refreshStaleGlyphs(appsDir, root)).toEqual([]);
  fs.writeFileSync(path.join(appsDir, 'chores', 'icon.svg'), drop.replace('6.5 6.5', '6 6'));
  expect(refreshStaleGlyphs(appsDir, root)).toEqual(['chores']);
});

test('the shipped icon.svg files pass the checks', () => {
  const repo = path.resolve(import.meta.dir, '../..');
  for (const f of ['apps-default/automations', 'apps-default/swapshop', 'examples/trip-split', 'examples/chores', 'examples/shopping-list', 'examples/group-chat']) {
    expect([f, measure(parseGlyph(fs.readFileSync(path.join(repo, f, 'icon.svg'), 'utf8'))).problems]).toEqual([f, []]);
  }
});
