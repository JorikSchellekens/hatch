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
