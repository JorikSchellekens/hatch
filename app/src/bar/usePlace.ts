// Where the pill is on the screen: over the keyboard or at the foot, and told to whoever follows it on
// the UI thread (the gestures, home's sheet, a new app opening out of it).
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { useAnimatedReaction, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens, useKeyboardRide } from '@hatch/kit';
import * as engine from '../engine/client';
import { barGlass } from '../glass/barGlass';
import { FIELD, mix } from '../sheet/motion';
import { idleCenterX } from '../ui/hatchUi';
import { useHatchUi } from '../ui/useHatchUi';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import type { Finger } from './Light';
import type { Pill } from './usePill';

const B = tokens.bar;

export function usePlace({ appId, kb, resizedBy, onWall, busy, finger, asideV, look }: { appId: string | null; kb: number; resizedBy: number; onWall: boolean; busy: boolean; finger: Finger; asideV: SharedValue<number>; look: Pill }) {
  const ui = useHatchUi();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { fieldH, fieldW, pillW, pillH, radius } = look;
  const keyboardUp = kb > 0;
  const bottom = keyboardUp ? Math.max(0, kb - resizedBy) + FIELD.keys : insets.bottom + FIELD.gap;
  // It moves there with the keyboard. From the window's full height, so a window that resizes does not add to it.
  const ride = useKeyboardRide(bottom + resizedBy);
  const rideStyle = useAnimatedStyle(() => ({ transform: [{ translateY: resizedBy - ride.value }] }), [resizedBy]);

  // Where the pill is on screen, for the gesture worklets (window coordinates).
  const pillTop = useSharedValue(0);
  const pillMid = useSharedValue(0);
  React.useEffect(() => {
    pillTop.value = height - bottom - fieldH;
    pillMid.value = height - bottom - fieldH / 2;
  }, [height, bottom, fieldH, pillTop, pillMid]);

  // Home's sheet follows the pill, the finger and the keyboard on the UI thread (glass/barGlass.ts).
  const g = onWall ? barGlass() : null;
  const glassAlign = ui.bar.align;
  useAnimatedReaction(
    () => {
      if (!onWall) return null;
      const w = pillW.value;
      const h0 = pillH.value;
      const x = idleCenterX(glassAlign, width, w, B.sideMargin);
      const y = height - ride.value - h0 / 2;
      // The voice has the light while somebody talks.
      const v = finger.voice.value;
      return { pill: [x, y, w, h0, radius], finger: [mix(x - w / 2 + finger.x.value, x + finger.drift.value * w * 0.22, v), mix(y - h0 / 2 + finger.y.value, y, v), Math.max(finger.down.value, v) > 0.5 ? 1 : 0], aside: asideV.value };
    },
    (now) => {
      if (!now || !g) return;
      g.pill.value = now.pill;
      g.finger.value = now.finger;
      g.aside.value = now.aside;
    },
    [onWall, glassAlign, width, height, radius]
  );
  React.useEffect(() => {
    if (g) g.busy.value = busy ? 1 : 0;
  }, [g, busy]);
  // Home: the new app's first look opens out of the pill (clip reveal), and the bar there carries on.
  React.useEffect(() => {
    if (appId !== null) return;
    engine.setAppOpener((id) => {
      const w0 = pillW.value;
      const h0 = pillH.value;
      const rect = { x: (width - w0) / 2, y: pillTop.value, width: w0, height: h0 };
      if (HatchLauncher) HatchLauncher.launchMiniApp(id, { rect, reveal: 'clip' });
      else HatchRuntime.openApp(id, null, null);
    });
    return () => engine.setAppOpener(null);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return { bottom, rideStyle, pillTop, pillMid, x: idleCenterX(ui.bar.align, width, fieldW, B.sideMargin) };
}
