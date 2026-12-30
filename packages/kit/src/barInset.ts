// The Hatch bar's footprint at the bottom of every mini-app (DESIGN 5.1, 5.2a).
// Pure (no react-native), so it runs under `bun test`.
import { tokens } from './tokens';

/**
 * Space kept free at the bottom for the Hatch bar: navigation inset + the
 * bar reserve (64 dp). The same for the idle pill and the resting line, so
 * content never jumps when the pill rests. `"bar": "hidden"`: the navigation
 * inset only.
 */
export function hatchBarInset(navInset: number, hidden: boolean, room: number = tokens.bar.reserve): number {
  return navInset + (hidden ? 0 : room);
}

/**
 * How far above the navigation inset each bar state reaches, in dp. The
 * reserve covers all of them; the resting line's backdrop (app/src/bar/restScrim.ts)
 * fills the reserve exactly.
 */
export function barFootprints(sizeMax = 1.3) {
  const B = tokens.bar;
  const R = tokens.wave.resting;
  return {
    idlePill: B.bottomGap + Math.round(B.idleHeight * sizeMax),
    restingLine: R.gapAboveNavInset + R.canvas.height,
    restingTouch: B.touchHeight,
  };
}

/** A FAB's height in dp (Material, with or without a label). */
export const FAB_SIZE = 56;

/**
 * Screen's bottom, so nothing a mini-app puts there sits under the Hatch bar
 * (owner report, build 227: a Budget FAB over its empty state, a bottom button
 * under the bar). `inset` is useHatchBarInset(); `footer` the measured height of
 * Screen's pinned `footer` (its own inset padding included, 0 for none); `fab`
 * whether a FAB is on the screen; `gap` the theme's lg space.
 * - contentPad: padding at the end of the content (scrolling or not), so the
 *   last thing ends above the bar, the footer and the FAB.
 * - fabBottom: the FAB's distance from the bottom of the screen.
 */
export function screenBottom(inset: number, footer: number, fab: boolean, gap: number) {
  const floor = footer > 0 ? footer : inset;
  return {
    contentPad: (footer > 0 ? 0 : inset) + (fab ? FAB_SIZE + 2 * gap : 0),
    fabBottom: floor + gap,
  };
}

/** How far (dp) a scroll must move before the FAB leaves or comes back. */
export const FAB_SCROLL_SLOP = 8;

/**
 * The FAB steps out of the content while the person scrolls down (so it never
 * sits over a row or a right-hand tile they are reading) and comes back when
 * they scroll up, at the top, or at the end, where the content already ends
 * above it (screenBottom). `y`/`lastY`: scroll offsets; `over`: how far the
 * content can scroll. Returns the new state.
 */
export function fabAway(away: boolean, y: number, lastY: number, over: number): boolean {
  if (y <= 0 || y >= over - FAB_SCROLL_SLOP) return false;
  const dy = y - lastY;
  if (dy > FAB_SCROLL_SLOP) return true;
  if (dy < -FAB_SCROLL_SLOP) return false;
  return away;
}
