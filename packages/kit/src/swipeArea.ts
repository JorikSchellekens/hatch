// A vertical swipe from anywhere on a surface (the home screen's drawer
// gesture): the gaps between things, the dock, page dots, At a Glance, and on
// top of buttons and icons. Owner, 2026-12-06: "opening the app drawer is
// still impossible"; a swipe that started in the gap above the dock reached
// nothing.
//
// How it works with React Native's responder system:
// - onTouchStart/onTouchMove bubble to every ancestor whoever owns the touch,
//   so the start point and the speed are known for every touch.
// - onStartShouldSetResponder: a touch nothing else wanted (a gap) is ours.
// - onMoveShouldSetResponder: once the finger has gone SWIPE_SLOP dp, mostly
//   up or down, we ask for the touch; a button or an icon that is not in a
//   long-press gives it up.
// Kept free of react-native so the thumb cases run under `bun test`.
import { velocityTracker } from './velocity';

/** Movement in dp before a touch counts as a swipe (Android's touch slop). */
export const SWIPE_SLOP = 8;

export type SwipeEvent = { nativeEvent: { pageX: number; pageY: number; timestamp?: number; touches?: ArrayLike<unknown> } };
export type SwipeHandler = (phase: 'move' | 'end', dy: number, vy: number) => void;

/** Responder and touch props for a View. `onSwipe` is read on every call, so it may change. */
export function swipeArea(onSwipe: () => SwipeHandler | undefined) {
  const vel = velocityTracker();
  const s = { x0: 0, y0: 0, down: false, swipe: false, dy: 0 };
  const multi = (e: SwipeEvent) => (e.nativeEvent.touches?.length ?? 1) > 1;
  const vertical = (e: SwipeEvent) => {
    const dx = e.nativeEvent.pageX - s.x0;
    const dy = e.nativeEvent.pageY - s.y0;
    return Math.abs(dy) > SWIPE_SLOP && Math.abs(dy) > Math.abs(dx);
  };
  const begin = (e: SwipeEvent) => {
    s.x0 = e.nativeEvent.pageX;
    s.y0 = e.nativeEvent.pageY;
    s.down = true;
    s.swipe = false;
    s.dy = 0;
    vel.reset(e);
  };
  const end = (dy: number, vy: number) => {
    const was = s.swipe;
    s.swipe = false;
    s.down = false;
    if (was) onSwipe()?.('end', dy, vy);
  };
  return {
    onTouchStart(e: SwipeEvent) {
      if (multi(e)) s.down = false;
      else if (!s.swipe) begin(e);
    },
    onTouchMove(e: SwipeEvent) {
      if (s.down) vel.add(e);
    },
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: (e: SwipeEvent) => s.down && !s.swipe && !multi(e) && vertical(e),
    onResponderGrant(e: SwipeEvent) {
      if (!s.down) begin(e);
      if (vertical(e)) s.swipe = true;
      if (s.swipe) {
        s.dy = e.nativeEvent.pageY - s.y0;
        onSwipe()?.('move', s.dy, vel.velocity());
      }
    },
    onResponderMove(e: SwipeEvent) {
      if (!s.down) return;
      vel.add(e); // the bubbling onTouchMove may come after this; a repeated sample is harmless
      if (!s.swipe && vertical(e)) s.swipe = true;
      if (!s.swipe) return;
      s.dy = e.nativeEvent.pageY - s.y0;
      onSwipe()?.('move', s.dy, vel.velocity());
    },
    onResponderRelease(e: SwipeEvent) {
      vel.add(e);
      end(e.nativeEvent.pageY - s.y0, vel.velocity());
    },
    /** A swipe under way is not given up (to a page scroll or a button). */
    onResponderTerminationRequest: () => !s.swipe,
    /** Taken away anyway (the system): settle where the finger left it, not shut. */
    onResponderTerminate() {
      end(s.dy, vel.velocity());
    },
    /** True while a swipe is under way. */
    swiping: () => s.swipe,
  };
}
