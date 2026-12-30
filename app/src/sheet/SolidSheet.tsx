// The sheet without glass: the same shape and the same movement in one colour, for a live wallpaper,
// a wallpaper Hatch may not read, high contrast, "less transparency" and phones that cannot keep up.
// Two views that only move: no picture of home, no shader, no layout while it opens.
import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useTheme } from '@hatch/kit';
import { barGlass } from '../glass/barGlass';
import { SHEET, smooth } from './motion';
import { fieldTop, sheetMotion, sheetTop } from './state';

export default function SolidSheet() {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const m = sheetMotion();
  const { pill } = barGlass();
  const foot = () => {
    'worklet';
    return fieldTop(pill) + pill.value[3] + SHEET.below * Math.min(1, m.open.value);
  };
  const scrim = useAnimatedStyle(() => ({ opacity: 0.22 * Math.min(1, m.open.value) }));
  const outer = useAnimatedStyle(() => ({ opacity: smooth(0, 0.12, m.open.value), transform: [{ translateY: foot() - height }] }), [height]);
  const inner = useAnimatedStyle(() => ({ transform: [{ translateY: sheetTop(m, pill) - foot() + height }] }), [height]);
  const edge = { borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.outlineVariant };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, scrim]} />
      <Animated.View style={[styles.outer, { height }, outer]}>
        <Animated.View style={[styles.inner, edge, { height: height + SHEET.radius, backgroundColor: t.colors.surfaceContainer }, inner]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { position: 'absolute', top: 0, left: SHEET.side, right: SHEET.side, overflow: 'hidden', borderBottomLeftRadius: SHEET.radius, borderBottomRightRadius: SHEET.radius },
  inner: { position: 'absolute', top: 0, left: 0, right: 0, borderTopLeftRadius: SHEET.radius, borderTopRightRadius: SHEET.radius },
});
