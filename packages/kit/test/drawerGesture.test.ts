// The home drawer gesture against thumb cases on the owner's S22 Ultra
// (1080 x 2316 px, density 2.8125: 400 px is about 142 dp). Touch events go
// through the kit's swipeArea (packages/kit/src/swipeArea.ts) the way React
// Native's responder system delivers them, then through home's release rule
// (apps-default/home/index.tsx onSwipeUp + drawerMotion.ts).
import { describe, expect, test } from 'bun:test';
import { swipeArea } from '../src/swipeArea';
import {
  DRAWER_FLICK,
  DRAWER_FULL_DRAG,
  DRAWER_SNAP,
  dragProgress,
  progressVelocity,
  settleAfterDrag,
  settleOpen,
} from '../../../apps-default/home/drawerMotion';

const DENSITY = 2.8125;
const dp = (px: number) => px / DENSITY;
/** Window heights to try: the full screen, and one without the navigation bar. */
const HEIGHTS = [dp(2316), dp(2316) - 48];

type Start = 'gap' | 'icon' | 'button';
type Gesture = {
  /** Start, px from the top (1900: the gap above the dock). */
  y: number;
  /** Upward distance, px. */
  px: number;
  ms: number;
  /** linear: adb input swipe; easeOut: a thumb that slows down before lifting. */
  shape?: 'linear' | 'easeOut';
  /** Finger held still this long before lifting. */
  holdMs?: number;
  /** Sideways drift over the whole gesture (a thumb's arc), px. */
  driftPx?: number;
  start?: Start;
  /** Touch samples per second. */
  hz?: number;
};

/**
 * Runs one gesture. 'gap': nothing under the finger wants the touch, so the
 * swipe area gets it at the start. 'icon' / 'button': a child (an ItemCell not
 * in a long-press, a Pressable) holds it and gives it up when asked. Returns
 * what home does on release.
 */
function run(g: Gesture, H: number): { result: 'open' | 'closed' | 'shade' | 'nothing'; dy: number; vy: number } {
  let ended: { dy: number; vy: number } | null = null;
  const area = swipeArea(() => (phase, dy, vy) => {
    if (phase === 'end') ended = { dy, vy };
  });
  const hz = g.hz ?? 120;
  const step = 1000 / hz;
  const x0 = dp(540);
  const y0 = dp(g.y);
  const ev = (t: number, f: number) => ({
    nativeEvent: { pageX: x0 + dp(g.driftPx ?? 0) * f, pageY: y0 - dp(g.px) * f, timestamp: t, touches: [{}] },
  });
  const shapeAt = (t: number) => {
    const u = Math.min(1, t / g.ms);
    return g.shape === 'easeOut' ? 1 - (1 - u) * (1 - u) : u;
  };
  const start = ev(0, 0);
  area.onTouchStart(start);
  let ours = false;
  if ((g.start ?? 'gap') === 'gap') {
    ours = area.onStartShouldSetResponder();
    area.onResponderGrant(start);
  }
  const end = g.ms + (g.holdMs ?? 0);
  let t = 0;
  for (t = step; t < end; t += step) {
    const e = ev(t, shapeAt(t));
    if (!ours && area.onMoveShouldSetResponder(e)) {
      ours = true; // the child agreed to terminate
      area.onResponderGrant(e);
    }
    if (ours) area.onResponderMove(e);
    area.onTouchMove(e);
  }
  const up = ev(end, 1);
  if (ours) area.onResponderRelease(up);
  if (!ended) return { result: 'nothing', dy: 0, vy: 0 };
  const { dy, vy } = ended as { dy: number; vy: number };
  // apps-default/home/index.tsx onSwipeUp, 'end'.
  if (dy > 0 && (dy > 80 || vy > 800)) return { result: 'shade', dy, vy };
  const p = dragProgress(Math.max(0, -dy), H);
  return { result: settleAfterDrag(true, p, vy) ? 'open' : 'closed', dy, vy };
}

const STARTS: Start[] = ['gap', 'icon', 'button'];
// 1900: the gap above the dock; 1200: middle of the grid; 2050: the dock.
const PLACES = [1900, 1200, 2050];

describe('thumb cases that must open the drawer', () => {
  for (const H of HEIGHTS) {
    describe(`window ${H.toFixed(0)} dp`, () => {
      test('flicks of 250 to 400 px, 80 to 300 ms, from anywhere, straight or slowing down', () => {
        for (const px of [250, 300, 350, 400])
          for (const ms of [80, 150, 250, 300])
            for (const shape of ['linear', 'easeOut'] as const)
              for (const start of STARTS)
                for (const y of PLACES) {
                  const r = run({ y, px, ms, shape, start }, H);
                  expect({ px, ms, shape, start, y, result: r.result }).toEqual({ px, ms, shape, start, y, result: 'open' });
                }
      });

      test('slow drags of 300 to 600 px (600 to 700 ms), also when the finger stops before lifting', () => {
        for (const px of [300, 400, 500, 600])
          for (const ms of [600, 700])
            for (const holdMs of [0, 300])
              for (const start of STARTS) {
                const r = run({ y: 1900, px, ms, holdMs, start }, H);
                expect({ px, ms, holdMs, start, result: r.result }).toEqual({ px, ms, holdMs, start, result: 'open' });
              }
      });

      test('a very slow 400 px drag (1000 and 2000 ms) from empty space', () => {
        for (const ms of [1000, 2000]) expect(run({ y: 1700, px: 400, ms, start: 'gap' }, H).result).toBe('open');
      });

      test("a thumb's arc (60 px sideways over a 400 px swipe) still opens", () => {
        for (const start of STARTS) expect(run({ y: 1900, px: 400, ms: 250, driftPx: 60, start }, H).result).toBe('open');
      });

      test('at 60 Hz touch sampling too', () => {
        for (const ms of [100, 250, 700]) expect(run({ y: 1900, px: 300, ms, hz: 60, start: 'icon' }, H).result).toBe('open');
      });
    });
  }
});

describe('what must not open it', () => {
  const H = HEIGHTS[0];
  test('a tap, and a short slow nudge', () => {
    expect(run({ y: 1200, px: 0, ms: 80, start: 'gap' }, H).result).toBe('nothing');
    expect(run({ y: 1200, px: 100, ms: 600, start: 'gap' }, H).result).toBe('closed');
  });
  test('a sideways page swipe is not taken from the page', () => {
    // 400 px sideways, 20 px up: never vertical, so the swipe area never asks for it.
    const area = swipeArea(() => undefined);
    area.onTouchStart({ nativeEvent: { pageX: 100, pageY: 400, timestamp: 0 } });
    expect(area.onMoveShouldSetResponder({ nativeEvent: { pageX: 100 + dp(400), pageY: 400 - dp(20), timestamp: 100 } })).toBe(false);
  });
  test('a swipe down opens the notification shade, not the drawer', () => {
    expect(run({ y: 600, px: -300, ms: 200, start: 'icon' }, H).result).toBe('shade');
  });
  test('two fingers are left alone', () => {
    const area = swipeArea(() => undefined);
    area.onTouchStart({ nativeEvent: { pageX: 100, pageY: 400, timestamp: 0, touches: [{}, {}] } });
    expect(area.onMoveShouldSetResponder({ nativeEvent: { pageX: 100, pageY: 300, timestamp: 50, touches: [{}, {}] } })).toBe(false);
  });
});

describe('drawerMotion numbers', () => {
  const H = HEIGHTS[0];
  test('opens by position past DRAWER_SNAP: about 74 dp (209 px) of drag', () => {
    const full = DRAWER_FULL_DRAG * H;
    const x = 1 - Math.sqrt(1 - DRAWER_SNAP);
    expect(x * full).toBeGreaterThan(70);
    expect(x * full).toBeLessThan(dp(250));
    expect(settleAfterDrag(true, dragProgress(dp(250), H), 0)).toBe(true);
    expect(settleAfterDrag(true, dragProgress(dp(180), H), 0)).toBe(false);
  });
  test('a flick decides on its own, both ways', () => {
    expect(settleAfterDrag(true, 0.05, -DRAWER_FLICK)).toBe(true);
    expect(settleAfterDrag(true, 0.95, DRAWER_FLICK)).toBe(false);
  });
  test('closing needs the same short pull as opening', () => {
    expect(settleAfterDrag(false, dragProgress(dp(250), H), 0)).toBe(false);
    expect(settleAfterDrag(false, dragProgress(dp(150), H), 0)).toBe(true);
  });
  test('settleOpen (older callers) agrees with the open threshold', () => {
    expect(settleOpen(DRAWER_SNAP + 0.01, 0)).toBe(true);
    expect(settleOpen(DRAWER_SNAP - 0.01, 0)).toBe(false);
  });
  test('the spring starts at the finger speed, upward', () => {
    expect(progressVelocity(dp(100), -1000, H)).toBeGreaterThan(0);
  });
});
