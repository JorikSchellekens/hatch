// The "working away" line (owner request 2026-12-06): when Claude is changing
// another app, or one is ready or needs you, a small chip sits 8 dp above the
// idle pill: "Tip Splitter is ready · Open". Tap opens the app (or, for a new
// app that never worked, puts the words back in the bar to try again).
//
// 32 dp, radius full, `surfaceContainerHigh` like the idle pill. Lead: an 8 dp
// dot, `primary` breathing (2.4 s) while working, `primary` when ready,
// `attention` when it needs you: never red. Fades in over `short`.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Text, tokens, useTheme } from '@hatch/kit';
import type { AwayLine } from './awayLine';
import { S } from '../strings';

const M = tokens.motion;
const H = 32;
const DOT = 8;
const BREATHE_MS = tokens.wave.limitDots.breathe;

function LeadDot({ tone }: { tone: AwayLine['tone'] }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const a = useSharedValue(1);
  React.useEffect(() => {
    if (tone === 'working' && !reduced) {
      a.value = 1;
      a.value = withRepeat(withTiming(0.35, { duration: BREATHE_MS / 2, easing: Easing.inOut(Easing.sin) }), -1, true);
    } else a.value = 1;
  }, [tone, reduced, a]);
  const style = useAnimatedStyle(() => ({ opacity: a.value }));
  const color = tone === 'needs' ? t.colors.attention : t.colors.primary;
  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}

export default function StatusChip({ line, onPress }: { line: AwayLine; onPress: () => void }) {
  const t = useTheme();
  const label = line.actionLabel ? S.awayA11yOpen(line.text) : line.text;
  return (
    <Animated.View entering={FadeIn.duration(M.duration.short)} exiting={FadeOut.duration(M.duration.short)} style={{ marginBottom: tokens.bar.chipsGap }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        hitSlop={8}
        style={({ pressed }) => [styles.chip, { backgroundColor: t.colors.surfaceContainerHigh, gap: t.space.sm, opacity: pressed ? 0.8 : 1 }]}
      >
        <LeadDot tone={line.tone} />
        <Text variant="label" numberOfLines={1} style={[styles.text, { color: t.colors.onSurface }]}>
          {line.text}
        </Text>
        {line.more ? (
          <Text variant="label" style={{ color: t.colors.onSurfaceVariant }}>
            {line.more}
          </Text>
        ) : null}
        {line.actionLabel ? (
          <View style={styles.action}>
            <Text variant="label" style={{ color: t.colors.primary }}>
              {line.actionLabel}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  chip: { height: H, borderRadius: H / 2, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', maxWidth: 320 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  text: { flexShrink: 1 },
  action: { marginLeft: 4 },
});
