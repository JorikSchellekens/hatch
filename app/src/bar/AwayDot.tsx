// Working away's lead dot (DESIGN 7, READY_PILL_AUDIT.md): 8 dp, `primary`
// breathing over 2.4 s while working, `primary` when ready, `attention` when
// it needs you: never red. It leads the line inside the idle pill, and stays
// alone at the pill's end once a ready or working line has settled.
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { tokens, useTheme } from '@hatch/kit';
import type { AwayLine } from './awayLine';

const DOT = tokens.bar.limitDot;
const BREATHE_MS = tokens.wave.limitDots.breathe;

export default function AwayDot({ tone, visible, accessibilityLabel }: { tone: AwayLine['tone']; visible: boolean; accessibilityLabel?: string }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const a = useSharedValue(1);
  React.useEffect(() => {
    if (tone === 'working' && visible && !reduced) {
      a.value = 1;
      a.value = withRepeat(withTiming(0.35, { duration: BREATHE_MS / 2, easing: Easing.inOut(Easing.sin) }), -1, true);
    } else a.value = 1;
  }, [tone, visible, reduced, a]);
  const style = useAnimatedStyle(() => ({ opacity: a.value }));
  const color = tone === 'needs' ? t.colors.attention : t.colors.primary;
  return (
    <Animated.View
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      style={[styles.dot, { backgroundColor: color }, style]}
    />
  );
}

const styles = StyleSheet.create({
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
});
