// The one small card Hatch itself may show on home, above the bar: solid, in the sheet's colours.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { tokens, useHatchBarInset, useTheme } from '@hatch/kit';
import { SHEET, SPRINGS, spring } from '../sheet/motion';
import { Buttons, Do, Say } from '../sheet/parts';

export type Tap = { title: string; onPress(): void };

export default function HomeCard({ title, body, yes, no }: { title: string; body: string; yes?: Tap; no: Tap }) {
  const t = useTheme();
  const room = useHatchBarInset();
  const calm = useReducedMotion();
  const p = useSharedValue(calm ? 1 : 0);
  React.useEffect(() => {
    p.value = withSpring(1, spring(...SPRINGS.page, calm));
  }, [p, calm]);
  const comes = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value), transform: [{ translateY: 24 * (1 - p.value) }] }));
  return (
    <Animated.View collapsable={false} pointerEvents="box-none" style={[styles.wrap, { bottom: room + t.space.sm }, comes]}>
      <View style={[styles.card, { backgroundColor: t.colors.surfaceContainer, borderColor: t.colors.outlineVariant }]}>
        <Say kind="title" lines={2} accessibilityRole="header">{title}</Say>
        <Say kind="body" soft accessibilityLiveRegion="polite">{body}</Say>
        <Buttons>
          {yes ? <Do word={yes.title} onPress={yes.onPress} /> : null}
          <Do word={no.title} quiet onPress={no.onPress} />
        </Buttons>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 10, left: SHEET.side, right: SHEET.side },
  card: { elevation: tokens.elevation[3].androidElevation, borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12, gap: 4 },
});
