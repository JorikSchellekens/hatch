// A home that keeps a list of its own still opens it with the kit's swipeArea and jumps in it with
// LetterScroller (swipeArea.ts, letterScrub.ts). Positions are from the owner's S22 Ultra
// (1080 x 2316 px, density 2.8125).
import { describe, expect, test } from 'bun:test';
import { letterIndexAt, scrubTouch } from '../src/letterScrub';
import { swipeArea } from '../src/swipeArea';

const dp = (px: number) => px / 2.8125;
const at = (x: number, y: number, timestamp: number, fingers = 1) => ({ nativeEvent: { pageX: x, pageY: y, timestamp, touches: Array(fingers).fill({}) } });

describe('the swipe area', () => {
  test('a swipe up is reported to its end, with its distance and speed', () => {
    let end: number[] = [];
    const area = swipeArea(() => (phase, dy, vy) => void (phase === 'end' && (end = [dy, vy])));
    area.onTouchStart(at(100, 600, 0));
    let ours = false;
    for (let t = 8; t <= 160; t += 8) {
      const e = at(100, 600 - t, t);
      if (!ours && area.onMoveShouldSetResponder(e)) {
        ours = true;
        area.onResponderGrant(e);
      }
      if (ours) area.onResponderMove(e);
      area.onTouchMove(e);
    }
    area.onResponderRelease(at(100, 440, 160));
    expect(ours).toBe(true);
    expect(end[0]).toBeLessThan(-100);
    expect(end[1]).toBeLessThan(-500);
  });
  test('a sideways swipe and two fingers are left alone', () => {
    const area = swipeArea(() => undefined);
    area.onTouchStart(at(100, 400, 0));
    expect(area.onMoveShouldSetResponder(at(240, 393, 100))).toBe(false);
    area.onTouchStart(at(100, 400, 200, 2));
    expect(area.onMoveShouldSetResponder(at(100, 300, 250, 2))).toBe(false);
  });
});

/** Letter centres in a strip laid out (justifyContent space-between, 15 dp lines). */
function centres(n: number, H: number): number[] {
  const pitch = (H - 15) / (n - 1);
  return Array.from({ length: n }, (_, i) => i * pitch + 7.5);
}

// A drawer with these letters puts M and S where adb found them: pitch
// (1564 - 1084) px / 5 letters = 96 px; strip top = M centre - 9 pitches - 7.5 dp.
const LETTERS = ['#', 'A', 'B', 'C', 'D', 'F', 'G', 'H', 'K', 'M', 'N', 'O', 'P', 'R', 'S', 'T', 'W', 'Y'];
const PITCH = dp(1564 - 1084) / 5;
const STRIP_H = PITCH * (LETTERS.length - 1) + 15;
const STRIP_TOP = dp(1084) - 9 * PITCH - 7.5;

describe('the letter scrubber', () => {
  test('every letter centre picks that letter, for 7 to 27 letters and short to tall strips', () => {
    for (let n = 7; n <= 27; n++) {
      // At least n lines of 15 dp: shorter strips cannot lay out.
      for (const H of [15 * n, 300, 500, 700].filter((h) => h >= 15 * n)) {
        centres(n, H).forEach((y, i) => expect(letterIndexAt(y, H, n)).toBe(i));
      }
    }
  });

  test('above the strip is the first letter, below it the last, nothing with no letters', () => {
    expect(letterIndexAt(-40, 300, 10)).toBe(0);
    expect(letterIndexAt(900, 300, 10)).toBe(9);
    expect(letterIndexAt(10, 300, 0)).toBe(-1);
    expect(letterIndexAt(10, 0, 5)).toBe(0);
    expect(letterIndexAt(Number.NaN, 300, 5)).toBe(0);
  });

  test('the adb taps on M and S pick M and S, wherever the list has slid to', () => {
    // The gesture handler gives y in the strip's own coordinates: the page
    // y minus where the strip is now (drawer open: translateY 0).
    for (const translateY of [0, 120, 400]) {
      const top = STRIP_TOP + translateY;
      const at = (pagePx: number) => LETTERS[letterIndexAt(dp(pagePx) + translateY - top, STRIP_H, LETTERS.length)];
      expect(at(1084)).toBe('M');
      expect(at(1564)).toBe('S');
    }
  });

  test('build 107: measured with the drawer closed, every tap read as the first letter', () => {
    const closedTop = STRIP_TOP + dp(2316); // measureInWindow while translateY was the window height
    const old = (pagePx: number) => LETTERS[letterIndexAt(dp(pagePx) - closedTop, STRIP_H, LETTERS.length)];
    expect(old(1084)).toBe('#');
    expect(old(1564)).toBe('#');
  });

  test('a tap jumps once and ticks once', () => {
    const got: string[] = [];
    const touch = scrubTouch((l) => got.push(l));
    touch.move(dp(1564) - STRIP_TOP, STRIP_H, LETTERS);
    touch.move(dp(1566) - STRIP_TOP, STRIP_H, LETTERS); // a jitter on the same letter
    touch.end();
    expect(got).toEqual(['S']);
    touch.move(dp(1564) - STRIP_TOP, STRIP_H, LETTERS); // the same letter again on a new touch
    expect(got).toEqual(['S', 'S']);
  });

  test('a slide from M to S jumps through each letter between, once each, in order', () => {
    const got: string[] = [];
    const touch = scrubTouch((l) => got.push(l));
    for (let px = 1084; px <= 1564; px += 4) touch.move(dp(px) - STRIP_TOP, STRIP_H, LETTERS);
    expect(got).toEqual(['M', 'N', 'O', 'P', 'R', 'S']);
  });
});
