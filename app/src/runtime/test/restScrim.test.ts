// The resting line's backdrop (app/src/bar/restScrim.ts). Owner report, build
// 108: the bare line crossed Deep Focus's empty state text like strikethrough.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { tokens } from '../../../../packages/kit/src/tokens';
import { hatchBarInset } from '../../../../packages/kit/src/barInset';
import { REST_SCRIM_FADE, restScrim, withAlpha } from '../../bar/restScrim';
import { UI_DEFAULTS } from '../../ui/hatchUi';

const R = tokens.wave.resting;

for (const nav of [0, 16, 24, 48]) {
  test(`nav inset ${nav}: the backdrop is solid behind the whole line and exactly the bar reserve tall`, () => {
    const s = restScrim(nav, UI_DEFAULTS.bar.restScrim)!;
    expect(s.height).toBe(hatchBarInset(nav, false));
    // The line's canvas, measured from the screen bottom.
    const lineBottom = nav + R.gapAboveNavInset;
    const lineTop = lineBottom + R.canvas.height;
    expect(lineTop).toBeLessThanOrEqual(s.height);
    // Where the backdrop reaches full strength, as dp from the screen bottom.
    const solid = s.stops.find((p) => p.alpha === UI_DEFAULTS.bar.restScrim)!;
    const solidFromBottom = s.height * (1 - solid.at);
    expect(solidFromBottom).toBeGreaterThanOrEqual(lineTop - 1e-9);
    // Solid from there to the screen bottom; clear at the top.
    expect(s.stops[0]).toEqual({ at: 0, alpha: 0 });
    expect(s.stops[s.stops.length - 1]).toEqual({ at: 1, alpha: UI_DEFAULTS.bar.restScrim });
  });
}

test('stops run top to bottom and never get lighter towards the line', () => {
  const s = restScrim(24, 0.92)!;
  for (let i = 1; i < s.stops.length; i++) {
    expect(s.stops[i].at).toBeGreaterThanOrEqual(s.stops[i - 1].at);
    expect(s.stops[i].alpha).toBeGreaterThanOrEqual(s.stops[i - 1].alpha);
  }
  expect(REST_SCRIM_FADE).toBeGreaterThan(0);
});

test('ui.json strength: 0 is no backdrop, out of range is clamped', () => {
  expect(restScrim(24, 0)).toBeNull();
  expect(restScrim(24, 5)!.stops.at(-1)!.alpha).toBe(1);
  expect(restScrim(24, -1)).toBeNull();
});

test('withAlpha', () => {
  expect(withAlpha('#112233', 0)).toBe('#11223300');
  expect(withAlpha('#112233', 1)).toBe('#112233ff');
  expect(withAlpha('#112233', 0.5)).toBe('#11223380');
});

test('HatchBar draws the backdrop under the line, never taking touches, fading with the line', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../../bar/HatchBar.tsx'), 'utf8');
  const scrim = src.indexOf('styles.scrim');
  const line = src.indexOf('<RestingLine');
  expect(scrim).toBeGreaterThan(0);
  expect(line).toBeGreaterThan(scrim);
  const block = src.slice(src.lastIndexOf('<Animated.View', scrim), scrim + 120);
  expect(block).toContain('pointerEvents="none"');
  expect(block).toContain('lineRest');
  expect(src).toContain('restScrim(insets.bottom, ui.bar.restScrim)');
});
