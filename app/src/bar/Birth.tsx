// A new app is born (INTERACTION 4.8 step 2): a drop lifts out of the bar's
// wave and flies in an arc to the new icon's cell, then the icon grows out of
// it (kit markBorn). One Reanimated timing on the UI thread drives the arc.
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { iconRect, markBorn, onIconRect, requestRemeasure, tokens, useHaptics, useTheme, type IconRect } from '@hatch/kit';

const BR = tokens.birth;

export default function Birth({ appId, from, onDone }: { appId: string; from: { x: number; y: number }; onDone: () => void }) {
  const t = useTheme();
  const h = useHaptics();
  const [to, setTo] = React.useState<IconRect | null>(() => iconRect(appId));
  const p = useSharedValue(0);

  // Wait for the grid to show the new icon (it refreshes on appCreated); give up after 3 s.
  React.useEffect(() => {
    if (to) return;
    requestRemeasure();
    const off = onIconRect(appId, (r) => r && setTo(r));
    const id = setTimeout(onDone, 3000);
    return () => {
      off();
      clearTimeout(id);
    };
  }, [appId, to, onDone]);

  const land = React.useCallback(() => {
    markBorn(appId);
    h.born();
    onDone();
  }, [appId, h, onDone]);

  React.useEffect(() => {
    if (!to) return;
    p.value = withTiming(1, { duration: BR.dur, easing: Easing.bezier(...tokens.motion.easing.emphasized) }, (fin) => {
      if (fin) scheduleOnRN(land);
    });
  }, [to, p, land]);

  const x1 = to ? to.x + to.width / 2 : from.x;
  const y1 = to ? to.y + to.height / 2 : from.y;
  // Quadratic arc whose top is apexAbove dp above the higher end, apexSide dp to the side.
  const top = Math.min(from.y, y1) - BR.apexAbove;
  const cx = (from.x + x1) / 2 + (x1 >= from.x ? -BR.apexSide : BR.apexSide) * 2;
  const cy = 2 * top - (from.y + y1) / 2;
  const st = useAnimatedStyle(() => {
    const s = p.value;
    const u = 1 - s;
    const x = u * u * from.x + 2 * u * s * cx + s * s * x1;
    const y = u * u * from.y + 2 * u * s * cy + s * s * y1;
    const k = 0.6 + (BR.grow - 0.6) * s;
    return { opacity: to ? 1 : 0, transform: [{ translateX: x - BR.drop / 2 }, { translateY: y - BR.drop / 2 }, { scale: k }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.drop, { width: BR.drop, height: BR.drop, borderRadius: BR.drop / 2, backgroundColor: t.colors.primary, boxShadow: `0 0 ${BR.drop}px ${t.colors.primary}` } as object, st]}
    />
  );
}

const styles = StyleSheet.create({ drop: { position: 'absolute', left: 0, top: 0 } });
