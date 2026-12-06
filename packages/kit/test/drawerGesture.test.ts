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

// ---- pull down at the top closes the open drawer (drawerPull.ts) ----------
// Owner, 2026-12-06: "on the launcher swiping down when it's scrolled to the
// top should start closing it". Models apps-default/home/drawer.tsx: the list
// scrolls with the finger until it is at its top; the pan takes over from
// there (PULL_START) and the drawer follows; release goes through home's
// settleAfterDrag(false, ...).
import { velocityTracker } from '../src/velocity';
import { PULL_NEVER, PULL_START, pullAnchor, pullVerdict } from '../../../apps-default/home/drawerPull';

type Pull = {
  /** How far the list is scrolled down when the finger goes down, dp. */
  scroll: number;
  /** Finger path: downward distance in px (negative = up) at the end of each leg, and the leg's ms. */
  legs: { px: number; ms: number }[];
  /** Finger held still this long before moving. */
  holdMs?: number;
  hz?: number;
};

function pull(g: Pull, H: number): { result: 'open' | 'closed'; pulled: boolean; scroll: number; minP: number } {
  const hz = g.hz ?? 120;
  const step = 1000 / hz;
  const y0 = dp(1200);
  let scroll = g.scroll;
  let y = y0;
  let anchor = y0;
  let moved = 0;
  let pulling = false;
  let failed = false;
  let from = 0;
  let p = 1;
  let minP = 1;
  const vel = velocityTracker();
  const t0 = 0;
  let t = t0;
  vel.reset({ nativeEvent: { pageY: y, timestamp: t } });
  t += g.holdMs ?? 0;
  for (const leg of g.legs) {
    const start = y;
    const target = start + dp(leg.px);
    const n = Math.max(1, Math.round(leg.ms / step));
    for (let i = 1; i <= n; i++) {
      t += step;
      const ny = start + ((target - start) * i) / n;
      const d = ny - y;
      y = ny;
      vel.add({ nativeEvent: { pageY: y, timestamp: t } });
      moved = Math.max(moved, Math.abs(y - y0));
      if (pulling) {
        p = 1 - dragProgress(Math.max(0, y - from), H);
        minP = Math.min(minP, p);
        continue;
      }
      // The list scrolls with the finger (finger down = toward the top).
      if (!failed) {
        scroll = Math.max(0, scroll - d);
        anchor = pullAnchor(scroll, y, anchor);
        const v = pullVerdict(scroll, y, anchor, moved, t - t0);
        if (v === PULL_START) {
          pulling = true;
          from = y;
        } else if (v === PULL_NEVER) failed = true;
      } else scroll = Math.max(0, scroll - d);
    }
  }
  if (!pulling) return { result: 'open', pulled: false, scroll, minP };
  const dist = Math.max(0, y - from);
  const open = settleAfterDrag(false, dragProgress(dist, H), vel.velocity());
  return { result: open ? 'open' : 'closed', pulled: true, scroll, minP };
}

describe('pull down on the drawer list', () => {
  for (const H of HEIGHTS) {
    describe(`window ${H.toFixed(0)} dp`, () => {
      test('at the top, a drag down follows the finger and closes', () => {
        for (const px of [250, 300, 400, 600])
          for (const ms of [250, 400, 700]) {
            const r = pull({ scroll: 0, legs: [{ px, ms }] }, H);
            expect({ px, ms, pulled: r.pulled, result: r.result }).toEqual({ px, ms, pulled: true, result: 'closed' });
            expect(r.minP).toBeLessThan(0.6); // it followed the finger on the way
          }
      });

      test('scrolled down, a drag down scrolls the list and does not close', () => {
        for (const px of [300, 600])
          for (const ms of [150, 400]) {
            const r = pull({ scroll: 2000, legs: [{ px, ms }] }, H);
            expect({ px, ms, pulled: r.pulled, result: r.result }).toEqual({ px, ms, pulled: false, result: 'open' });
            expect(r.scroll).toBeCloseTo(2000 - dp(px), 3);
          }
      });

      test('a flick down at the top (150 to 300 px in 40 to 80 ms) closes', () => {
        for (const px of [150, 200, 300])
          for (const ms of [40, 60, 80]) {
            const r = pull({ scroll: 0, legs: [{ px, ms }] }, H);
            expect({ px, ms, result: r.result }).toEqual({ px, ms, result: 'closed' });
          }
      });
    });
  }

  const H = HEIGHTS[0];
  test('a list a little scrolled reaches its top, then the same swipe closes', () => {
    const r = pull({ scroll: 40, legs: [{ px: 700, ms: 450 }] }, H);
    expect(r.pulled).toBe(true);
    expect(r.result).toBe('closed');
  });

  test('a short slow nudge at the top springs back open', () => {
    expect(pull({ scroll: 0, legs: [{ px: 60, ms: 600 }] }, H).result).toBe('open');
  });

  test('pulling down and back up at the top stays open', () => {
    expect(pull({ scroll: 0, legs: [{ px: 300, ms: 300 }, { px: -280, ms: 400 }] }, H).result).toBe('open');
  });

  test('a long-press (an icon picked up to drag out) never becomes a pull', () => {
    const r = pull({ scroll: 0, holdMs: 500, legs: [{ px: 400, ms: 300 }] }, H);
    expect(r.pulled).toBe(false);
  });

  test('scrolling up at the top is the list, not a pull', () => {
    expect(pull({ scroll: 0, legs: [{ px: -400, ms: 300 }] }, H).pulled).toBe(false);
  });
});
