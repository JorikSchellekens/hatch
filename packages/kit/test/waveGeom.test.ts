// The wave must have room to draw at every size the bar and sheet use it.
// Regression: the idle pill's 28 dp mark drew nothing (16 dp inset on each
// side left 1 dp), so "Ask Hatch" sat 18 dp right of the pill centre next to
// an empty slot (owner report, build 92).
import { expect, test } from 'bun:test';
import { tokens } from '../src/tokens';
import { waveDrawWidth, waveInsetX, waveSampleStep } from '../src/waveGeom';

// Sizes used in app/src/bar (HatchBar idle mark, Sheet marks).
const MARKS = [28, 16];

test('small marks keep three quarters of their width to draw in', () => {
  for (const w of MARKS) {
    expect(waveDrawWidth(w)).toBeCloseTo(w * 0.75, 5);
    expect(waveDrawWidth(w) / waveSampleStep(w)).toBeGreaterThanOrEqual(12);
  }
});

test('full size waves keep the token inset and step', () => {
  for (const w of [168, 360, 380]) {
    expect(waveInsetX(w)).toBe(tokens.wave.insetX);
    expect(waveSampleStep(w)).toBe(tokens.wave.sampleStep);
  }
});

test('the home idle pill fits its mark and label with even sides', () => {
  const B = tokens.bar;
  const mark = 28;
  const gap = tokens.space.sm;
  // "Ask Hatch" measured on the S22 Ultra: 149 px at density 2.8125 = 53 dp.
  const label = 149 / 2.8125;
  const side = (B.idleWidthHome - (mark + gap + label)) / 2;
  expect(side).toBeGreaterThanOrEqual(tokens.space.lg);
  expect(mark + B.idleHeight / 2).toBeLessThanOrEqual(B.idleWidthApp);
});

// The idle mark (build 94): drawn on install, blank by the next look at home.
// A still path in a shared value only reached the canvas once; any re-record
// (resume, home reload, ui.json load) showed the empty JS-side value.
import fs from 'node:fs';
import path from 'node:path';
import { waveMarkStrokes } from '../src/waveGeom';

test('the mark is three strokes inside its box that never touch', () => {
  for (const [w, h] of [[28, 20], [24, 16]]) {
    const s = waveMarkStrokes(w, h);
    expect(s.length).toBe(3);
    for (const k of s) {
      expect(k.d.split(' L').length).toBeGreaterThanOrEqual(9);
      expect(k.top).toBeGreaterThanOrEqual(0);
      expect(k.bottom).toBeLessThanOrEqual(h);
      for (const m of k.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(0);
        expect(Number(m[1])).toBeLessThanOrEqual(w);
      }
    }
    expect(s[0].bottom).toBeLessThan(s[1].top);
    expect(s[1].bottom).toBeLessThan(s[2].top);
  }
});

test('every render and remount draws the same mark', () => {
  const a = waveMarkStrokes(28, 20);
  for (let i = 0; i < 5; i++) expect(waveMarkStrokes(28, 20)).toEqual(a);
});

test('the mark draws from plain props, never a shared value or the clock', () => {
  const root = path.join(import.meta.dir, '..', '..', '..');
  const mark = fs.readFileSync(path.join(root, 'packages/kit/src/waveMark.tsx'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  expect(mark).not.toMatch(/react-native-reanimated|useSharedValue|usePathValue|useDerivedValue|useClock/);
  // The small mark in an app.
  expect(fs.readFileSync(path.join(root, 'app/src/bar/HatchBar.tsx'), 'utf8')).toContain('<WaveMark');
  // The field has the same mark, and no wave that moves by itself (sheet/Field.tsx).
  const field = fs.readFileSync(path.join(root, 'app/src/sheet/Field.tsx'), 'utf8');
  expect(field).toContain('<WaveMark');
  expect(field).not.toMatch(/<Wave\b/);
});
