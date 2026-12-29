// Small pieces of the Hatch bar (INTERACTION 3.4, 4.4, 4.5, 4.9). Every
// animation here is a Reanimated or Skia animation on the UI thread; JS only
// changes what is shown.
import React from 'react';
import { StyleSheet, View, type TextStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { Canvas, Path, RadialGradient, Rect, Skia, vec } from '@shopify/react-native-skia';
import { Text, tokens, useTheme } from '@hatch/kit';

const M = tokens.motion;
const EASINGS = M.easing;
const ease = (k: keyof typeof M.easing) => {
  const [a, b, c, d] = EASINGS[k] as [number, number, number, number];
  return Easing.bezier(a, b, c, d);
};

/** Min time a status line stays, so fast steps still read (INTERACTION 3.4). */
const MIN_LINE_MS = 1200;

/** Holds each value for at least MIN_LINE_MS; the newest value wins after that. */
export function useHeldLine(value: string, immediate = false): string {
  const [shown, setShown] = React.useState(value);
  const since = React.useRef(Date.now());
  const latest = React.useRef(value);
  latest.current = value;
  React.useEffect(() => {
    if (value === shown) return;
    const wait = immediate ? 0 : Math.max(0, MIN_LINE_MS - (Date.now() - since.current));
    const id = setTimeout(() => {
      since.current = Date.now();
      setShown(latest.current);
    }, wait);
    return () => clearTimeout(id);
  }, [value, shown, immediate]);
  return immediate ? value : shown;
}

/**
 * Status lines roll: the new line rises 10 dp in, the old one rises 10 dp out. The first line is simply there,
 * and none of it is an `entering` animation: those hide a new view until their last frame arrives, and frames for
 * a view Android has not mounted yet are dropped, so in a window that was just opened the words could stay hidden.
 */
export function StatusRoll({ line, color, align = 'left', lines = 1, style }: { line: string; color: string; align?: 'left' | 'center' | 'right'; lines?: number; style?: TextStyle }) {
  const [rolled, setRolled] = React.useState({ line, was: '' });
  if (rolled.line !== line) setRolled({ line, was: rolled.line });
  const come = useSharedValue(1);
  const go = useSharedValue(1);
  React.useLayoutEffect(() => {
    if (!rolled.was) return;
    come.value = 0;
    come.value = withTiming(1, { duration: M.duration.medium, easing: ease('emphasizedDecelerate') });
    go.value = 0;
    go.value = withTiming(1, { duration: M.duration.short, easing: ease('emphasizedAccelerate') });
  }, [rolled, come, go]);
  const coming = useAnimatedStyle(() => ({ opacity: come.value, transform: [{ translateY: 10 * (1 - come.value) }] }));
  const going = useAnimatedStyle(() => ({ opacity: 1 - go.value, transform: [{ translateY: -10 * go.value }] }));
  const text = (words: string) => (
    <Text numberOfLines={lines} style={[{ color, textAlign: align }, style]}>
      {words}
    </Text>
  );
  return (
    <View style={styles.roll}>
      {rolled.was ? (
        <Animated.View aria-hidden importantForAccessibility="no-hide-descendants" style={[styles.rollLine, going]}>
          {text(rolled.was)}
        </Animated.View>
      ) : null}
      <Animated.View style={[styles.rollLine, coming]}>{text(line)}</Animated.View>
    </View>
  );
}

/** The heard capsule: the sent words rise above the pill and lift away (INTERACTION 4.5). */
export function Heard({ text, bottom, onDone }: { text: string; bottom: number; onDone: () => void }) {
  const t = useTheme();
  const p = useSharedValue(0);
  // Through a ref: the bar draws again on every step, and each time started this over, half faded.
  const done = React.useRef(onDone);
  done.current = onDone;
  React.useEffect(() => {
    p.value = withTiming(1, { duration: tokens.bar.heard.dur, easing: Easing.linear });
    const id = setTimeout(() => done.current(), tokens.bar.heard.dur + 50);
    return () => clearTimeout(id);
  }, [p]);
  const st = useAnimatedStyle(() => {
    const v = p.value;
    let y = 0;
    let o = 1;
    if (v < 0.25) {
      const e = v / 0.25;
      y = 8 * (1 - e);
      o = e;
    } else if (v > 0.85) {
      // Quick: half-faded words over icons read as a fault.
      const e = (v - 0.85) / 0.15;
      const k = e * e * (3 - 2 * e);
      y = -12 * k;
      o = 1 - k;
    }
    return { opacity: o, transform: [{ translateY: y }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.heard, { bottom, backgroundColor: t.colors.surfaceContainerHigh }, st]}>
      <Text numberOfLines={2} style={{ color: t.colors.onSurface, textAlign: 'center' }}>
        “{text}”
      </Text>
    </Animated.View>
  );
}

const CHECK = Skia.Path.MakeFromSVGString('M5 12.5 L10 17.5 L19 7.5')!;

/** Done's lead: a check that draws itself in 260 ms (INTERACTION 4.9). */
export function DrawnCheck({ color }: { color: string }) {
  const end = useSharedValue(0);
  React.useEffect(() => {
    end.value = withTiming(1, { duration: tokens.wave.done.check, easing: ease('emphasized') });
  }, [end]);
  return (
    <Canvas style={{ width: 24, height: 24 }}>
      <Path path={CHECK} style="stroke" strokeWidth={2.6} strokeCap="round" strokeJoin="round" color={color} start={0} end={end} />
    </Canvas>
  );
}

/**
 * The voice glow at the bottom edge while listening (INTERACTION 4.4). Skia
 * draws the gradient once; only the view's opacity follows the smoothed level.
 */
export function VoiceGlow({ level, visible, width }: { level: SharedValue<number>; visible: SharedValue<number>; width: number }) {
  const t = useTheme();
  const G = tokens.voiceGlow;
  const st = useAnimatedStyle(() => ({ opacity: visible.value * (G.base + (1 - G.base) * level.value) }));
  const hex = (c: string, a: number) => {
    const n = Math.round(a * 255).toString(16).padStart(2, '0');
    return c.length === 7 ? c + n : c;
  };
  return (
    <Animated.View pointerEvents="none" style={[styles.glow, { height: G.height }, st]}>
      <Canvas style={{ width, height: G.height }}>
        <Rect x={0} y={0} width={width} height={G.height} transform={[{ translateX: width / 2 }, { translateY: G.height }, { scaleX: width / 2 / G.height }, { translateX: -width / 2 }, { translateY: -G.height }]}>
          <RadialGradient c={vec(width / 2, G.height)} r={G.height} colors={[hex(t.colors.primary, G.primary), hex(t.colors.tertiary, G.tertiary), hex(t.colors.tertiary, 0)]} positions={[0, 0.55, 1]} />
        </Rect>
      </Canvas>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  roll: { flex: 1, justifyContent: 'center', overflow: 'hidden', alignSelf: 'stretch' },
  rollLine: { position: 'absolute', left: 0, right: 0 },
  heard: { position: 'absolute', alignSelf: 'center', maxWidth: '86%', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 8 },
  glow: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
