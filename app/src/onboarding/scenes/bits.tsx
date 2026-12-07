// Small pieces the tour's scenes share: things that rise into place, float,
// app tiles with depth, a phone frame. Reanimated only (UI thread); every one
// is still under "Remove animations".
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, tokens, toneOf, useTheme } from '@hatch/kit';

const M = tokens.motion;

/** Fades and rises `from` dp into place after `delay` ms, on the spatial spring. */
export function Rise({ delay = 0, from = 16, scale = 1, children, style }: { delay?: number; from?: number; scale?: number; children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  React.useEffect(() => {
    if (reduced) return;
    p.value = withDelay(delay, withSpring(1, M.spring.spatial));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const s = useAnimatedStyle(() => ({
    opacity: Math.min(1, p.value * 1.4),
    transform: [{ translateY: (1 - p.value) * from }, { scale: scale + (1 - scale) * p.value }],
  }));
  return <Animated.View style={[s, style]}>{children}</Animated.View>;
}

/** A slow float up and down (period ms), offset by `phase` (0..1). */
export function Float({ amp = 6, period = 4200, phase = 0, children, style }: { amp?: number; period?: number; phase?: number; children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  React.useEffect(() => {
    if (reduced) return;
    const half = period / 2;
    const ease = Easing.inOut(Easing.sin);
    y.value = withDelay(
      phase * period,
      withRepeat(withSequence(withTiming(-amp, { duration: half, easing: ease }), withTiming(amp, { duration: half, easing: ease })), -1, true)
    );
  }, [reduced, amp, period, phase, y]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[s, style]}>{children}</Animated.View>;
}

/** A house-style app tile (DESIGN 8, icons.style "tile"): a gradient of the app colour, a light glyph, soft depth. */
export function AppTile({ glyph, color, size = 64, label }: { glyph: string; color: string; size?: number; label?: string }) {
  const t = useTheme();
  const top = toneOf(color, t.dark ? 55 : 62);
  const bottom = toneOf(color, t.dark ? 35 : 42);
  return (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <View style={[styles.tileShadow, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: bottom }]}>
        <LinearGradient colors={[top, bottom]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: size * 0.3 }]} />
        <MaterialCommunityIcons name={glyph as never} size={size * 0.48} color={toneOf(color, 97)} />
      </View>
      {label ? (
        <Text variant="small" color="onSurfaceVariant" numberOfLines={1} style={{ maxWidth: size + 24, textAlign: 'center' }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

/** A phone, drawn simply: a rounded frame on surfaceContainerLow with an inner screen. */
export function PhoneFrame({ width, height, children, style }: { width: number; height: number; children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View
      style={[
        styles.phone,
        { width, height, borderRadius: 30, borderColor: t.colors.outlineVariant, backgroundColor: t.colors.surfaceContainerLowest },
        style,
      ]}
    >
      <View style={[styles.camera, { backgroundColor: t.colors.outlineVariant }]} />
      {children}
    </View>
  );
}

/** A breathing ring that says "tap me". */
export function Beckon({ size, radius, color }: { size: { width: number; height: number }; radius: number; color: string }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  React.useEffect(() => {
    if (reduced) return;
    p.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false);
  }, [reduced, p]);
  const s = useAnimatedStyle(() => ({ opacity: reduced ? 0.6 : 0.7 * (1 - p.value), transform: [{ scale: 1 + 0.14 * p.value }] }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { ...size, borderRadius: radius, borderWidth: 2, borderColor: color }, s]} />;
}

const styles = StyleSheet.create({
  tileShadow: { alignItems: 'center', justifyContent: 'center', elevation: 6 },
  phone: { borderWidth: 1.5, overflow: 'hidden', elevation: 4, alignItems: 'stretch' },
  camera: { width: 8, height: 8, borderRadius: 4, alignSelf: 'center', marginTop: 10 },
});
