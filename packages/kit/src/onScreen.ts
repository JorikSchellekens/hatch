// Drawing that moves by itself stops while nobody sees it. Local apps share one
// React instance, which Android pauses only when all of them are hidden, so a
// hidden app has to stop its own clocks.
import React from 'react';
import { cancelAnimation, useFrameCallback, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

/** False while this app's window is not in front (screen off, another window). Set by MiniAppHost. */
export const OnScreen = React.createContext(true);

/**
 * Milliseconds that pass only while `seen` and `moving`, and go on where they
 * stopped. With `settle`, they slow down to a stop (and pick up again) over that
 * many ms, starting from full speed. Stopped, it asks for no frames at all.
 */
export function useClockWhile(seen: boolean, { moving = true, settle = 0 }: { moving?: boolean; settle?: number } = {}): SharedValue<number> {
  const clock = useSharedValue(0);
  const rate = useSharedValue(1);
  const stopped = React.useRef(false);
  const frames = useFrameCallback((f) => {
    'worklet';
    clock.value += (f.timeSincePreviousFrame ?? 0) * rate.value;
  }, false);
  React.useEffect(() => {
    const stop = () => {
      stopped.current = true;
      frames.setActive(false);
      cancelAnimation(rate);
      rate.value = moving ? 1 : 0;
    };
    if (!seen || (!moving && (!settle || stopped.current))) return stop();
    if (stopped.current && settle && moving) rate.value = 0;
    rate.value = settle ? withTiming(moving ? 1 : 0, { duration: settle }) : 1;
    stopped.current = false;
    frames.setActive(true);
    if (moving) return;
    const id = setTimeout(stop, settle);
    return () => clearTimeout(id);
  }, [seen, moving, settle, frames, clock, rate]);
  return clock;
}
