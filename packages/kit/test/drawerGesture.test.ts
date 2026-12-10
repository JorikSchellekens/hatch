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
import { PULL_NEVER, PULL_START, PULL_TOP, pullAnchor, pullVerdict } from '../../../apps-default/home/drawerPull';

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

// ---- every open starts at the top of the list (drawer.tsx + justClosed) ----
// Owner, 2026-12-06 (build 101): open the drawer, scroll down, press Home,
// open it again: it opened part way down the list. drawer.tsx runs justClosed
// on every progress change (useAnimatedReaction: current and previous value)
// and, when it says so, scrolls the list to 0 and sets scrollY to 0. This
// models that list through mount, opens, scrolls and closes.
import { justClosed } from '../../../apps-default/home/drawerPull';

function drawerList() {
  const s = { scroll: 0, scrollY: 0, resets: 0, prev: null as number | null };
  const progress = (p: number) => {
    if (justClosed(p, s.prev)) {
      s.scroll = 0;
      s.scrollY = 0;
      s.resets++;
    }
    s.prev = p;
  };
  /** A spring from `a` to `b` in frames, ending exactly on b (overshootClamping). */
  const spring = (a: number, b: number, frames = 20) => {
    for (let i = 1; i <= frames; i++) progress(a + (b - a) * (1 - Math.pow(1 - i / frames, 3)));
  };
  const scrollTo = (y: number) => {
    s.scroll = y;
    s.scrollY = y;
  };
  return { s, progress, spring, scrollTo };
}

describe('the drawer opens at the top of the list', () => {
  test('first mount: closed, list at the top, nothing scrolled', () => {
    const d = drawerList();
    d.progress(0); // the reaction's first run on mount: no previous value
    expect(d.s.resets).toBe(0);
    expect(d.s.scroll).toBe(0);
    expect(justClosed(0, null)).toBe(false);
  });

  test('scrolled down, closed (Home, back, pull), opened again: at the top', () => {
    const d = drawerList();
    d.progress(0);
    d.spring(0, 1);
    d.scrollTo(900);
    d.spring(1, 0);
    expect(d.s.resets).toBe(1);
    d.spring(0, 1);
    expect(d.s.scroll).toBe(0);
    expect(d.s.scrollY).toBe(0);
  });

  test('the list resets only once the drawer is off screen, never while it is visible', () => {
    const d = drawerList();
    d.progress(0);
    d.spring(0, 1);
    d.scrollTo(900);
    // A close that is caught and opened again before it finishes: no jump.
    d.spring(1, 0.3);
    d.spring(0.3, 1);
    expect(d.s.resets).toBe(0);
    expect(d.s.scroll).toBe(900);
  });

  test('the notification-shade path (progress set straight to 0) resets too', () => {
    const d = drawerList();
    d.progress(0);
    d.spring(0, 1);
    d.scrollTo(400);
    d.progress(0);
    expect(d.s.resets).toBe(1);
    expect(d.s.scrollY).toBe(0);
  });

  for (const H of HEIGHTS)
    test(`window ${H.toFixed(0)} dp: after reopening, a pull at the new top closes`, () => {
      const d = drawerList();
      d.progress(0);
      d.spring(0, 1);
      d.scrollTo(900);
      d.spring(1, 0);
      d.spring(0, 1);
      expect(pull({ scroll: d.s.scrollY, legs: [{ px: 400, ms: 300 }] }, H).result).toBe('closed');
    });
});

// ---- scrolled list, one long drag down: scroll to the top, then close ------
// Owner, 2026-12-06 (build 101): "I scroll down, then scroll up to close".
// The manager's repro: adb input swipe 540 700 540 2000 900 on a list
// scrolled well down. The list must scroll all the way to its top first, and
// only then may the same drag pull the drawer.
describe('scroll up to the top, keep going, the drawer closes', () => {
  for (const H of HEIGHTS)
    describe(`window ${H.toFixed(0)} dp`, () => {
      test('the manager repro (1300 px down in 900 ms): list reaches the top, then the drawer closes', () => {
        for (const scroll of [100, 200, 300])
          for (const hz of [60, 120]) {
            const r = pull({ scroll, legs: [{ px: 1300, ms: 900 }], hz }, H);
            expect(r.scroll).toBeLessThanOrEqual(PULL_TOP);
            expect(r.pulled).toBe(true);
            expect(r.result).toBe('closed');
          }
      });

      test('a list scrolled further than the drag only scrolls: the drawer never moves', () => {
        const r = pull({ scroll: dp(1300) + 200, legs: [{ px: 1300, ms: 900 }] }, H);
        expect(r.pulled).toBe(false);
        expect(r.minP).toBe(1);
        expect(r.result).toBe('open');
      });

      test('a slow drag that reaches the top and goes on a quarter screen closes', () => {
        const r = pull({ scroll: 150, legs: [{ px: dp(150) * DENSITY + 0.25 * H * DENSITY + 40, ms: 2500 }] }, H);
        expect(r.scroll).toBeLessThanOrEqual(PULL_TOP);
        expect(r.result).toBe('closed');
      });
    });
});

// ---- fling, then drag down while the JS thread is still behind -------------
// Manager's build 101 repro: fling the list down, about 1 s later drag down
// (adb input swipe 540 700 540 2000 900): the list barely moved and snapped
// back, and the drawer did not close. While the list renders rows during a
// fling the JS thread can be behind, so the JS onScroll offset build 101 read
// could still say "at the top" with the list far down. drawer.tsx now also
// reads the offset on the UI thread and decides with listOffset(ui, js).
import { listOffset } from '../../../apps-default/home/drawerPull';

/**
 * One drag down on a list at `scroll` dp (UI thread, exact), with the JS
 * offset stuck at `jsStuck` for the first `jsLagMs`, then following. Returns
 * the list offset when the pull started (null: no pull) and where the list
 * ended.
 */
function dragAfterFling(o: { scroll: number; jsStuck: number; jsLagMs: number; px: number; ms: number; readJsOnly?: boolean }) {
  const hz = 120;
  const step = 1000 / hz;
  const y0 = dp(700);
  let ui = o.scroll;
  let js = o.jsStuck;
  let y = y0;
  let anchor = y0;
  let moved = 0;
  const n = Math.round(o.ms / step);
  for (let i = 1; i <= n; i++) {
    const t = i * step;
    const ny = y0 + (dp(o.px) * i) / n;
    ui = Math.max(0, ui - (ny - y));
    y = ny;
    if (t >= o.jsLagMs) js = ui;
    moved = Math.max(moved, y - y0);
    const at = o.readJsOnly ? js : listOffset(ui, js);
    anchor = pullAnchor(at, y, anchor);
    const v = pullVerdict(at, y, anchor, moved, t);
    if (v === PULL_START) return { pulledAt: ui, end: ui };
    if (v === PULL_NEVER) return { pulledAt: null, end: ui };
  }
  return { pulledAt: null as number | null, end: ui };
}

describe('fling, then drag down: the list scrolls, the drawer waits for the top', () => {
  test('JS offset stuck at 0 for 1 s: no pull while the list is scrolled', () => {
    for (const scroll of [300, 600, 1200]) {
      const r = dragAfterFling({ scroll, jsStuck: 0, jsLagMs: 1000, px: 1300, ms: 900 });
      if (r.pulledAt !== null) expect(r.pulledAt).toBeLessThanOrEqual(PULL_TOP);
    }
  });

  test('the same drag on a list less than a drag away: scrolls to the top, then pulls', () => {
    const r = dragAfterFling({ scroll: 200, jsStuck: 0, jsLagMs: 1000, px: 1300, ms: 900 });
    expect(r.pulledAt).not.toBeNull();
    expect(r.pulledAt!).toBeLessThanOrEqual(PULL_TOP);
  });

  test('JS offset behind the other way (still high at the top): the pull only starts later, never early', () => {
    const r = dragAfterFling({ scroll: 200, jsStuck: 400, jsLagMs: 300, px: 1300, ms: 900 });
    expect(r.pulledAt).not.toBeNull();
    expect(r.pulledAt!).toBeLessThanOrEqual(PULL_TOP);
  });

  test('build 101 (JS offset only) would have pulled on a scrolled list: the bug', () => {
    const r = dragAfterFling({ scroll: 600, jsStuck: 0, jsLagMs: 1000, px: 1300, ms: 900, readJsOnly: true });
    expect(r.pulledAt).not.toBeNull();
    expect(r.pulledAt!).toBeGreaterThan(PULL_TOP);
  });
});

// ---- the A-Z letter scrubber (apps-default/home/letterScrub.ts) ----------
// Build 107 on the S22 Ultra: adb taps on "S" (bounds [1013,1547][1080,1581])
// and "M" ([1013,1067][1080,1101]) and a slide from M to S all left the list at
// the top. The scrubber was measured once at layout, while the drawer sat one
// window height lower (translateY), so every touch read as the first letter.
import { estimatedOffset, letterIndexAt, scrubTouch, sectionFor } from '../../../apps-default/home/letterScrub';

/** Letter centres in a strip laid out like drawer.tsx (justifyContent space-between, 15 dp lines). */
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

  test('the adb taps on M and S pick M and S, wherever the drawer has slid to', () => {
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

  test('a letter goes to its section; a fallback scroll when the rows are not laid out yet', () => {
    expect(sectionFor(LETTERS, 'S')).toBe(14);
    expect(sectionFor(LETTERS, 'Q')).toBe(-1);
    expect(estimatedOffset(40, 90)).toBe(3600);
    expect(estimatedOffset(0, 90)).toBe(0);
    expect(estimatedOffset(12, 0)).toBe(0);
  });
});

// ---- the drawer list fills unless told to wait (apps-default/home/drawer.tsx prepared) ----
// Built-in updates merge home per file, so a customised index.tsx from before
// `prepared` reaches the new drawer.tsx without passing it: that drawer must fill.
import { listFilled } from '../../../apps-default/home/drawerPull';

describe('drawer prepared', () => {
  test('an index.tsx that never passes prepared gets a filled list', () => {
    expect(listFilled(undefined)).toBe(true);
  });
  test('shipped home: empty until prepared, then filled', () => {
    expect(listFilled(false)).toBe(false);
    expect(listFilled(true)).toBe(true);
  });
});
