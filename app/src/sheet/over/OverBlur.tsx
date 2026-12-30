// Home goes out of focus behind a menu or an open folder: between home and the glass of the field (HomeHost).
// It draws the copies the glass already has, only while something lies over home.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import Glass from '../../glass/Glass';
import { useStage, type Stage } from '../../glass/stage';
import { overMotion, useOver } from './state';

/** How far home steps back for each (the sheet: 1). */
const BEHIND = { menu: 0.42, folder: 0.8 } as const;
const NOWHERE = [0, -2000, 2, 2, 1, 2, 1];

export default function OverBlur() {
  const stage = useStage();
  if (!useOver()) return null;
  return stage ? <Soft {...stage} /> : <Dim />;
}

const useBehind = () => {
  const m = overMotion();
  return useDerivedValue(() => Math.min(1, Math.max(0, m.menu.value * BEHIND.menu, m.folder.value * BEHIND.folder)));
};

function Soft({ backdrop, light, colours }: Stage) {
  const focus = useBehind();
  const none = useSharedValue(NOWHERE);
  const still = useSharedValue([0, 0, 0, 0, 0, 0]);
  const full = useSharedValue(0);
  const motion = React.useMemo(() => ({ sheet: none, focus, full, tint: still, touch: still, run: still, lit: still }), [none, focus, full, still]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Glass {...backdrop} light={light} colours={colours} motion={motion} />
    </View>
  );
}

/** Without glass there is no copy of home: it gets a little darker. */
function Dim() {
  const focus = useBehind();
  const style = useAnimatedStyle(() => ({ opacity: 0.5 * focus.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, style]} />;
}
