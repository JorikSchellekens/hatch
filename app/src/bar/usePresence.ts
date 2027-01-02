// Hatch inside somebody's app: one small mark. It opens into the field when it has something to say or somebody
// touches it, and draws itself together again a moment later, so it is never in front of the app's own buttons.
import React from 'react';
import { Easing, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { tokens } from '@hatch/kit';
import { spring } from '../sheet/motion';
import { PRESENCE } from '../sheet/tokens';

const M = tokens.motion;

export function usePresence({ after, news, touchedAt, aside }: {
  after: number | null;
  /** Changes when there is something new to say: the field opens for it. */
  news: string;
  touchedAt: number;
  /** The app has the keyboard, or asked for room. */
  aside: boolean;
}) {
  const calm = useReducedMotion();
  const [asleep, setAsleep] = React.useState(false);
  React.useEffect(() => {
    setAsleep(false);
    if (after === null) return;
    const id = setTimeout(() => setAsleep(true), after);
    return () => clearTimeout(id);
  }, [after, news, touchedAt]);
  const quiet = useSharedValue(0);
  React.useEffect(() => {
    quiet.value = withSpring(asleep ? 1 : 0, spring(...PRESENCE.spring, calm));
  }, [asleep, calm, quiet]);
  const asideV = useSharedValue(0);
  React.useEffect(() => {
    // Out of the way at once, back at its ease.
    asideV.value = withTiming(aside ? 1 : 0, { duration: aside ? M.duration.short / 3 : M.duration.short, easing: Easing.bezier(...M.easing.standard) });
  }, [aside, asideV]);
  return { asleep, quiet, asideV };
}
