// The glass (app/src/glass): the shader compiles in Skia itself, the wallpaper lies where Android
// puts it, and phones that cannot have glass get the solid bar.
import { expect, test } from 'bun:test';
import path from 'node:path';
import { FROST } from '../../glass/shader';
import { COPIES } from '../../glass/materials';
import { copyBytes, copySizes, frostTint, fullTint, lightOf, lumaIn, wallpaperFrame, wallpaperTravel, wantsLight, whyNoGlass, restFor } from '../../glass/place';
import { standsOn } from '../../sheet/motion';
import { NEW_PACE, counts, opened, solidFor, type Pace } from '../../glass/pace';

const screen = { width: 412, height: 892 };

const UNIFORMS = ['S', 'dpr', 'shift', 'A', 'Aq', 'D', 'M', 'Mq', 'focus', 'full', 'bare', 'light', 'tint', 'touch', 'sel', 'selR', 'lamp', 'deep', 'run', 'lens', 'look', 'body', 'shine'];

test('the shader compiles in Skia and takes exactly the values Glass.tsx sends', async () => {
  const bin = path.dirname(require.resolve('canvaskit-wasm/bin/canvaskit.js'));
  const kit = await require('canvaskit-wasm/bin/canvaskit.js')({ locateFile: (f: string) => path.join(bin, f) });
  let why = '';
  const effect = kit.RuntimeEffect.Make(FROST, (e: string) => (why = e));
  expect(why).toBe('');
  expect(Array.from({ length: effect.getUniformCount() }, (_, i) => effect.getUniformName(i))).toEqual(UNIFORMS);
  expect(COPIES.length).toBe(FROST.match(/uniform shader/g)!.length);
});

test('a picture the shape of the screen lies on it exactly, or enlarged about its middle', () => {
  const picture = { width: 1236, height: 2676 };
  expect(wallpaperFrame({ picture, screen, offset: 0.5, zoom: 1 })).toEqual({ x: 0, y: 0, width: 412, height: 892 });
  const f = wallpaperFrame({ picture, screen, offset: 0, zoom: 1.1 });
  expect(f.x).toBeCloseTo(-20.6);
  expect(f.y).toBeCloseTo(-44.6);
});

test('a wide picture slides with the pages, by all its spare width and no more', () => {
  const o = { picture: { width: 2000, height: 1784 }, screen, zoom: 1 };
  expect(wallpaperFrame({ ...o, offset: 0 }).x).toBeCloseTo(0);
  expect(wallpaperFrame({ ...o, offset: 1 }).x).toBeCloseTo(412 - 1000);
  expect(wallpaperTravel({ ...o, offset: 0 })).toBeCloseTo(588);
  expect(wallpaperFrame({ ...o, offset: 7 }).x).toBeCloseTo(412 - 1000);
});

test('a short picture fills the width and is cut evenly above and below', () => {
  const f = wallpaperFrame({ picture: { width: 412, height: 1092 }, screen, offset: 0.3, zoom: 1 });
  expect(f).toMatchObject({ y: -100, width: 412, height: 1092 });
  expect(f.x).toBeCloseTo(0);
});

test('the copies stay small', () => {
  const frost = COPIES;
  expect(copySizes(frost, 412, 892, 3)[0]).toEqual({ width: 824, height: 1784 });
  expect(copyBytes(frost, 412, 892, 3)).toBe((824 * 1784 + 412 * 892 + 206 * 446 * 2 + 103 * 223 * 2) * 4);
  expect(copySizes(frost, 412, 892, 1.5)[0].width).toBe(618);
});

test('glass only where it can be honest', () => {
  const ok = { material: 'frost', highContrast: false, sdk: 34, lowRam: false, picture: 'still' as const, slow: false };
  expect(whyNoGlass(ok)).toBe(null);
  expect(whyNoGlass({ ...ok, material: 'solid' })).toBe('off');
  expect(whyNoGlass({ ...ok, highContrast: true })).toBe('contrast');
  expect(whyNoGlass({ ...ok, picture: 'live' })).toBe('live');
  expect(whyNoGlass({ ...ok, picture: 'noAccess' })).toBe('noAccess');
  expect(whyNoGlass({ ...ok, sdk: 28 })).toBe('old');
  expect(whyNoGlass({ ...ok, slow: true })).toBe('slow');
});

const MIN = 60_000;
const slowAt = (p: Pace, ...minutes: number[]) => minutes.reduce((q, m) => opened(q, { frames: 30, late: 15, at: T + m * MIN }), p);
const T = 1_800_000_000_000;

test('home is copied again soon while its icons arrive, and seldom when it never rests', () => {
  // The first copy took 973 ms on an emulator and held empty places; the next one came 39 s later.
  expect(restFor(1, 973)).toBeLessThan(2000);
  expect(restFor(2, 100)).toBe(400);
  expect(restFor(50, 100)).toBe(4000);
});

test('the field waits where the keyboard stood last time, and not for ever', () => {
  const tap = { kb: 0, typing: true, seen: false, late: false, last: 336 };
  expect(standsOn({ ...tap, typing: false })).toBe(0);
  expect(standsOn(tap)).toBe(336);
  expect(standsOn({ ...tap, kb: 300, seen: true })).toBe(300);
  // It went away, or never came.
  expect(standsOn({ ...tap, seen: true })).toBe(0);
  expect(standsOn({ ...tap, late: true })).toBe(0);
});

test('nothing counts while Hatch itself is busy', () => {
  const calm = { started: 10 * MIN, startup: false, working: false };
  expect(counts(calm)).toBe(true);
  expect(counts({ ...calm, started: 4 * MIN })).toBe(false);
  expect(counts({ ...calm, startup: true })).toBe(false);
  expect(counts({ ...calm, working: true })).toBe(false);
});

test('solid after three slow openings in a row that are not one burst', () => {
  expect(solidFor(slowAt(NEW_PACE, 0, 6), T + 6 * MIN)).toBe(0);
  expect(solidFor(slowAt(NEW_PACE, 0, 1, 2, 3, 4), T + 4 * MIN)).toBe(0);
  expect(solidFor(slowAt(NEW_PACE, 0, 6, 12), T + 12 * MIN)).toBe(30 * MIN);
  const good = opened(slowAt(NEW_PACE, 0, 6), { frames: 30, late: 2, at: T + 8 * MIN });
  expect(solidFor(slowAt(good, 12, 18), T + 18 * MIN)).toBe(0);
  // A few frames say nothing either way.
  expect(opened(NEW_PACE, { frames: 5, late: 5, at: T })).toBe(NEW_PACE);
});

test('glass comes back, and later each time it was slow again', () => {
  const one = slowAt(NEW_PACE, 0, 6, 12);
  expect(solidFor(one, T + 42 * MIN)).toBe(0);
  const two = slowAt(one, 50, 56, 62);
  expect(two.until - (T + 62 * MIN)).toBe(240 * MIN);
  const three = slowAt(two, 310, 316, 322);
  expect(three.until - (T + 322 * MIN)).toBe(1440 * MIN);
  const four = slowAt(three, 1800, 1806, 1812);
  expect(four.until - (T + 1812 * MIN)).toBe(1440 * MIN);
  // A day of good glass: the next time it starts small again.
  const later = slowAt(one, 42 + 1441, 42 + 1447, 42 + 1453);
  expect(later.until - later.lastSlow).toBe(30 * MIN);
});

test('a clock that was put back does not keep it solid', () => {
  expect(solidFor(slowAt(NEW_PACE, 0, 6, 12), T - 3 * 1440 * MIN)).toBe(0);
});

test('more tint over a bright picture in the dark theme, over a dark one in the light theme', () => {
  expect(frostTint({ lo: 0.6, hi: 0.9 }, false, false)).toBeGreaterThan(frostTint({ lo: 0, hi: 0.06 }, false, false));
  expect(frostTint({ lo: 0, hi: 0.1 }, true, false)).toBeGreaterThanOrEqual(frostTint({ lo: 0.8, hi: 1 }, true, false));
  // Black behind dark glass, white behind light glass: the least there is.
  expect(frostTint({ lo: 0, hi: 0 }, false, false)).toBe(0.24);
  expect(frostTint({ lo: 1, hi: 1 }, true, true)).toBe(0.52);
  const half = Uint8Array.from([0, 0, 0, 255, 255, 255, 255, 255]);
  expect(lumaIn(half, 2, 1, { x: 1, y: 0, width: 1, height: 1 }).lo).toBeCloseTo(1);
});

test('at Full: only as much tint as the names need, so a dark picture stays deep', () => {
  expect(fullTint({ lo: 0, hi: 0.01 }, false)).toBe(0.34);
  expect(fullTint({ lo: 0.8, hi: 1 }, true)).toBe(0.34);
  for (const hi of [0.1, 0.3, 0.6, 1]) {
    const k = fullTint({ lo: 0, hi }, false);
    expect(1.05 / (hi * (1 - k) + 0.014 * k + 0.05)).toBeGreaterThan(6);
  }
  for (const lo of [0, 0.2, 0.5]) {
    const k = fullTint({ lo, hi: 1 }, true);
    expect((lo * (1 - k) + 0.86 * k + 0.05) / 0.054).toBeGreaterThan(7);
  }
});

test('the light takes the strongest colour of the picture, also when most of it is grey', () => {
  const px = (r: number, g: number, b: number, n: number) => Array.from({ length: n }, () => [r, g, b, 255]).flat();
  const { lamp, deep } = lightOf(Uint8Array.from([...px(120, 120, 120, 90), ...px(230, 120, 60, 10)]), false);
  expect(lamp[0]).toBeCloseTo(1);
  expect(lamp[2]).toBeLessThan(0.2);
  expect(Math.max(...deep)).toBeLessThan(0.03);
  expect(lightOf(Uint8Array.from(px(0, 0, 0, 4)), false).lamp.every(Number.isFinite)).toBe(true);
});

test('light glass on a bright picture, dark glass on any other', () => {
  expect(wantsLight(Uint8Array.from([235, 235, 235, 255]))).toBe(true);
  expect(wantsLight(Uint8Array.from([120, 130, 140, 255]))).toBe(false);
});
