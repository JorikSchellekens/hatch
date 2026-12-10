// Pull down to close the drawer (owner, 2026-12-06: "on the launcher swiping
// down when it's scrolled to the top should start closing it").
//
// The drawer list scrolls as usual. From the moment the list is at its top
// and the finger moves down, the drawer follows the finger (drawerMotion's
// curve), and on release it settles by flick speed, then by distance
// (settleAfterDrag). A list that is scrolled down just scrolls; if it reaches
// its top during the same swipe, the drawer starts following from there.
//
// A finger held still is a long-press (menus, dragging an icon out of the
// drawer): that touch never becomes a pull.
//
// Pure maths, so it runs as a worklet (drawer.tsx) and under `bun test`
// (packages/kit/test/drawerGesture.test.ts). Change the numbers here to make
// closing easier or harder.

/** dp the finger moves down, with the list at its top, before the drawer follows. */
export const PULL_SLOP = 8;
/** A finger held this long without moving PULL_SLOP is a long-press, never a pull (ms). */
export const PULL_LONG_PRESS_MS = 400;
/** List scroll offset (dp) that still counts as "at the top". */
export const PULL_TOP = 1;

export const PULL_WAIT = 0;
export const PULL_START = 1;
export const PULL_NEVER = 2;

/**
 * Where a pull would start from: the finger's y while the list is still
 * scrolling, and the highest point the finger reached since the list hit its
 * top (so a finger that goes up a little and then down starts from the turn).
 */
export function pullAnchor(scrollY: number, y: number, anchor: number): number {
  'worklet';
  return scrollY > PULL_TOP ? y : Math.min(anchor, y);
}

/**
 * One finger move before the drawer follows. `y` is the finger now, `anchor`
 * from pullAnchor (updated first), `moved` the largest distance the finger
 * has gone from where it went down (dp), `heldMs` the time since it went down.
 */
export function pullVerdict(scrollY: number, y: number, anchor: number, moved: number, heldMs: number): number {
  'worklet';
  if (moved < PULL_SLOP && heldMs >= PULL_LONG_PRESS_MS) return PULL_NEVER;
  if (scrollY <= PULL_TOP && y - anchor > PULL_SLOP) return PULL_START;
  return PULL_WAIT;
}

/**
 * True on the frame the drawer finishes closing (progress reached 0 from
 * above). The list then goes back to its top and the pull state's scroll
 * offset to 0, out of sight, so the next open starts at the top of the list
 * (owner, 2026-12-06: it reopened scrolled part way down) and a pull at that
 * top closes as usual.
 */
export function justClosed(p: number, prev: number | null): boolean {
  'worklet';
  return p <= 0 && prev != null && prev > 0;
}

/**
 * The list's scroll offset for the pull rule. `ui` comes from the native
 * scroll event on the UI thread (current every frame, also during a fling);
 * `js` from the list's JS onScroll, which lags while the JS thread is busy
 * (rendering rows during a fling). Build 101 read only the JS value: right
 * after a fling it could still say "at the top" while the list was far down,
 * so a drag down became a pull instead of a scroll. The larger of the two is
 * never "at the top" too early; the UI value alone would do, the JS value is
 * kept as a fallback.
 */
export function listOffset(ui: number, js: number): number {
  'worklet';
  return Math.max(ui, js);
}

/**
 * Whether the drawer fills its list (drawer.tsx `prepared`). Only an explicit
 * false defers it: a customised index.tsx from before `prepared` existed never
 * passes it (built-in updates merge per file), and its drawer must not stay empty.
 */
export function listFilled(prepared: boolean | undefined): boolean {
  return prepared !== false;
}
