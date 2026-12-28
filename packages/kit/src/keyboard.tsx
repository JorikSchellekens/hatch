// The keyboard's height in this window. One mechanism for everything that rides on it: the
// Hatch bar and its sheet, onboarding's bottom row, home's "Change it" sheet.
import React from 'react';
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';
import { Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { KeyboardRest, type KeyboardFacts } from './keyboardRest';
import { tokens } from './tokens';

type ProbeProps = ViewProps & { onKeyboard: (e: NativeSyntheticEvent<KeyboardFacts>) => void };
let probeView: React.ComponentType<ProbeProps> | null | undefined;
function probe() {
  if (probeView === undefined) probeView = requireOptionalNativeModule('HatchKeyboard') ? requireNativeView<ProbeProps>('HatchKeyboard') : null;
  return probeView;
}

const PLACE = { position: 'absolute', width: 0, height: 0 } as const;

/**
 * `[height, probe]`: the keyboard's height in dp from the window's bottom edge (0 when there is
 * none, or it floats), and an invisible element to render in the same window: in a Modal, inside
 * it. `onHide` runs when the keyboard goes away. `where` names the caller in the log.
 */
export function useKeyboardInset(where: string, onHide?: () => void): [number, React.ReactNode] {
  const [height, setHeight] = React.useState(0);
  const latest = React.useRef({ where, onHide });
  latest.current = { where, onHide };
  const [rest] = React.useState(
    () =>
      new KeyboardRest({
        height: setHeight,
        hidden: () => latest.current.onHide?.(),
        leftover: (f) => console.warn(`[hatch] keyboard leftover in ${latest.current.where}: ${JSON.stringify(f)}, settled`),
      })
  );
  React.useEffect(() => () => rest.stop(), [rest]);
  const Probe = probe();
  return [height, Probe ? <Probe key="keyboard" pointerEvents="none" style={PLACE} onKeyboard={(e) => rest.report(e.nativeEvent)} /> : null];
}

/**
 * Moves with the keyboard: a shared value that goes to `rest` (a distance from the window's
 * bottom edge worked out from useKeyboardInset) each time it changes, on Android's own keyboard curves. It always ends at `rest`,
 * and with reduced motion it is there at once. Use it in a style's `translateY: -ride.value`.
 */
export function useKeyboardRide(rest: number): SharedValue<number> {
  const ride = useSharedValue(rest);
  const was = React.useRef(rest);
  React.useEffect(() => {
    if (was.current === rest) return;
    const k = tokens.motion.keyboard;
    const [a, b, c, d] = rest > was.current ? k.show : k.hide;
    was.current = rest;
    ride.value = withTiming(rest, { duration: k.duration, easing: Easing.bezier(a, b, c, d) });
  }, [rest, ride]);
  return ride;
}
