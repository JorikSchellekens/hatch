// The drawer gesture (owner feedback 2026-12-06: "I shouldn't have to drag up
// the entire screen", "responsive to scroll speed as well"). Pure maths, so it
// can run as a worklet and under `bun test`.
//
// Progress p runs 0 (closed) to 1 (open). The drawer's top edge sits at
// (1 - p) * screen height; home fades and scales back with the same p.

/** Drag distance, as a share of the screen height, that opens the drawer fully. */
export const DRAWER_FULL_DRAG = 0.4;
/**
 * Ease-out power of the progress curve. With 2 and DRAWER_FULL_DRAG 0.4, a
 * drag of 22 % of the screen shows 80 % of the drawer, 25 % shows 86 %.
 */
export const DRAWER_CURVE = 2;
/**
 * Release speed in dp/s that counts as a flick. A flick decides on its own,
 * whatever the distance: up opens, down closes. Needs tuning on the S23.
 */
export const DRAWER_FLICK = 500;
/** Without a flick, the drawer ends open when it is more than this far up on release. */
export const DRAWER_SNAP = 0.5;

/** Progress for a finger that has moved `dist` dp toward the open (up) or closed (down) end. */
export function dragProgress(dist: number, screenH: number): number {
  'worklet';
  const x = Math.min(1, Math.max(0, dist / (DRAWER_FULL_DRAG * screenH)));
  return 1 - Math.pow(1 - x, DRAWER_CURVE);
}

/** How fast progress moves per dp of finger at `dist` (the curve's slope). */
function slope(dist: number, screenH: number): number {
  'worklet';
  const full = DRAWER_FULL_DRAG * screenH;
  const x = Math.min(1, Math.max(0, dist / full));
  return (DRAWER_CURVE * Math.pow(1 - x, DRAWER_CURVE - 1)) / full;
}

/**
 * Where to settle on release. `p` is the progress now; `vy` is the finger's
 * release speed in dp/s (negative = up).
 */
export function settleOpen(p: number, vy: number): boolean {
  'worklet';
  if (vy <= -DRAWER_FLICK) return true;
  if (vy >= DRAWER_FLICK) return false;
  return p > DRAWER_SNAP;
}

/**
 * The finger's release speed as progress per second, for withSpring's
 * `velocity`, so the spring picks up where the finger left off. Past the end
 * of the curve the drawer no longer follows the finger, so the spring starts
 * from rest there.
 */
export function progressVelocity(dist: number, vy: number, screenH: number): number {
  'worklet';
  // Opening, p rises as dist (up) grows; closing, p falls as dist (down)
  // grows. Both come out as: finger up = progress up.
  return -vy * slope(dist, screenH);
}
