// Resting (DESIGN 5.2a): inside an app the untouched bar becomes a line, and it steps aside when the
// app asks for that.
import React from 'react';
import { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { tokens } from '@hatch/kit';
import { restingTouch } from './hold';

const B = tokens.bar;
const R = tokens.wave.resting;
const M = tokens.motion;
// The resting line acts as the bar (DESIGN 5.2a): its touch area takes the same tap and hold.
const rt = restingTouch({ canvasWidth: R.canvas.width, touchZone: R.touchZone }, { idleWidthApp: B.idleWidthApp, touchHeight: B.touchHeight });
export const restingZone = { minWidth: rt.width, minHeight: rt.height };

export function useRest({ can, touchedAt, resting, setResting, aside: asideNow }: { can: boolean; touchedAt: number; resting: boolean; setResting(on: boolean): void; aside: boolean }) {
  React.useEffect(() => {
    if (!can) {
      setResting(false);
      return;
    }
    setResting(false);
    const id = setTimeout(() => setResting(true), B.restAfter);
    return () => clearTimeout(id);
  }, [can, touchedAt]);
  const rest = useSharedValue(0);
  React.useEffect(() => {
    rest.value = withTiming(resting ? 1 : 0, { duration: R.morph, easing: Easing.bezier(...M.easing.emphasized) });
  }, [resting, rest]);
  const asideV = useSharedValue(0);
  React.useEffect(() => {
    // Out of the way at once, back at its ease.
    asideV.value = withTiming(asideNow ? 1 : 0, { duration: asideNow ? M.duration.short / 3 : M.duration.short, easing: Easing.bezier(...M.easing.standard) });
  }, [asideNow, asideV]);
  const pillRest = useAnimatedStyle(() => ({
    opacity: (1 - rest.value) * (1 - asideV.value),
    transform: [{ scaleX: 1 - rest.value * (1 - R.width / B.idleWidthApp) }, { scaleY: 1 - rest.value * 0.9 }],
  }));
  const lineRest = useAnimatedStyle(() => ({ opacity: rest.value }));
  return { asideV, pillRest, lineRest };
}
