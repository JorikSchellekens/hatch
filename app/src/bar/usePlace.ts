// Where the pill is on the screen: over the keyboard or at the foot, and told to whoever follows it on
// the UI thread (the gestures, home's sheet, a new app opening out of it).
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { useAnimatedReaction, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens, useKeyboardRide } from '@hatch/kit';
import * as engine from '../engine/client';
import { barGlass } from '../glass/barGlass';
import { FIELD } from '../sheet/motion';
import { idleCenterX } from '../ui/hatchUi';
import { useHatchUi } from '../ui/useHatchUi';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import type { WaveCtl } from './BarWave';
import type { Pill } from './usePill';

const B = tokens.bar;

export function usePlace({ appId, kb, resizedBy, onSheet, busy, ctl, asideV, look }: { appId: string | null; kb: number; resizedBy: number; onSheet: boolean; busy: boolean; ctl: WaveCtl; asideV: SharedValue<number>; look: Pill }) {
  const ui = useHatchUi();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { asField, expanded, fullHeight, idleH, idleWidth, pillW, pillH, radius } = look;
  const keyboardUp = kb > 0;
  const bottom = keyboardUp ? Math.max(0, kb - resizedBy) + (onSheet ? FIELD.keys : B.bottomGap) : insets.bottom + (asField ? FIELD.gap : B.bottomGap);
  // It moves there with the keyboard. From the window's full height, so a window that resizes does not add to it.
  const ride = useKeyboardRide(bottom + resizedBy);
  const rideStyle = useAnimatedStyle(() => ({ transform: [{ translateY: resizedBy - ride.value }] }), [resizedBy]);

  // Where the pill is on screen, for the gesture worklets (window coordinates).
  const pillTop = useSharedValue(0);
  const pillMid = useSharedValue(0);
  const threadX = useSharedValue(width / 2);
  React.useEffect(() => {
    const barH = expanded ? fullHeight : idleH;
    pillTop.value = height - bottom - barH;
    pillMid.value = height - bottom - barH / 2;
    threadX.value = expanded ? width / 2 : idleCenterX(ui.bar.align, width, idleWidth, B.sideMargin);
  }, [height, width, bottom, expanded, fullHeight, idleH, idleWidth, ui.bar.align, pillTop, pillMid, threadX]);

  // Home's sheet follows the pill, the finger and the keyboard on the UI thread (glass/barGlass.ts).
  const g = asField ? barGlass() : null;
  const glassAlign = ui.bar.align;
  useAnimatedReaction(
    () => {
      if (!asField) return null;
      const w = pillW.value;
      const h0 = pillH.value;
      const x = idleCenterX(glassAlign, width, w, B.sideMargin);
      const y = height - ride.value - h0 / 2;
      return { pill: [x, y, w, h0, radius.value], finger: [x - w / 2 + ctl.chargeX.value, y - h0 / 2 + ctl.chargeY.value, ctl.chargeA.value > 0.5 ? 1 : 0], aside: asideV.value };
    },
    (now) => {
      if (!now || !g) return;
      g.pill.value = now.pill;
      g.finger.value = now.finger;
      g.aside.value = now.aside;
    },
    [asField, glassAlign, width, height]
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

  return { bottom, rideStyle, pillTop, pillMid, threadX };
}
