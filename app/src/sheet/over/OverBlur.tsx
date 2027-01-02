// Home goes out of focus behind a menu or an open folder: between home and the glass of the field (HomeHost).
// It draws the copies the glass already has, only while something lies over home.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import Glass from '../../glass/Glass';
import { useStage, type Stage } from '../../glass/stage';
import { NO_LIT, NO_RUN, NO_TINT, NO_TOUCH, overMotion, useOver } from './state';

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
  const [tint, touch, run, lit] = [useSharedValue(NO_TINT), useSharedValue(NO_TOUCH), useSharedValue(NO_RUN), useSharedValue(NO_LIT)];
  const full = useSharedValue(0);
  const motion = React.useMemo(() => ({ sheet: none, focus, full, tint, touch, run, lit }), [none, focus, full, tint, touch, run, lit]);
  // Behind the sheet home's icons fade out too (the shader's copies without home). Behind a menu or a folder they stay.
  const copies = React.useMemo(() => {
    const [sharp, near, soft, far] = backdrop.copies.images;
    return { ...backdrop.copies, images: [sharp, near, soft, far, soft, far] };
  }, [backdrop.copies]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Glass {...backdrop} copies={copies} light={light} colours={colours} motion={motion} />
    </View>
  );
}

/** Without glass there is no copy of home: it gets a little darker. */
function Dim() {
  const focus = useBehind();
  const style = useAnimatedStyle(() => ({ opacity: 0.5 * focus.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, style]} />;
}
