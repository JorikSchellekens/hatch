// The light in the field where there is no glass under it: under the finger, with the voice, and along the
// lower edge while Hatch works. Drawn once each; after that only opacity and place change, on the UI thread.
// On home's glass the shader does the same (glass/shader.ts), and it reads the same finger.
import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { Canvas, Circle, RadialGradient, vec } from '@shopify/react-native-skia';
import { useTheme } from '@hatch/kit';
import { spring } from '../sheet/motion';

const R = 62;
/** The light that runs while Hatch works is wider, and stands under the edge so the words stay easy to read. */
const WIDE = 104;
const UNDER = 14;
/** Once along the edge. */
const LAP_MS = 2600;
/** To one side while somebody talks. */
const DRIFT_MS = 1900;

/** The finger on the bar, or the voice in its place. Gestures write `x`, `y` and `down`. */
export function useFinger(level: SharedValue<number>) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const down = useSharedValue(0);
  /** 1 while listening. */
  const voice = useSharedValue(0);
  const drift = useSharedValue(0);
  const loud = useDerivedValue(() => withTiming(level.value, { duration: 120 }));
  return { x, y, down, voice, drift, loud };
}
export type Finger = ReturnType<typeof useFinger>;

/** The voice has the light: it stands in the middle, moves a little to each side and grows with what it hears. */
export function useVoiceLight(f: Finger, on: boolean) {
  const calm = useReducedMotion();
  React.useEffect(() => {
    f.voice.value = withSpring(on ? 1 : 0, spring(0.3, 1));
    if (!on || calm) return;
    const side = (to: number) => withTiming(to, { duration: DRIFT_MS, easing: Easing.inOut(Easing.sin) });
    f.drift.value = withRepeat(withSequence(side(1), side(-1)), -1, true);
    return () => {
      cancelAnimation(f.drift);
      f.drift.value = withSpring(0, spring(0.3, 1));
    };
  }, [on, calm]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Glow({ r, alpha }: { r: number; alpha: [string, string] }) {
  const t = useTheme();
  const c = t.dark ? '#ffffff' : t.colors.primary;
  return (
    <Canvas style={{ width: 2 * r, height: 2 * r }}>
      <Circle cx={r} cy={r} r={r}>
        <RadialGradient c={vec(r, r)} r={r} colors={[`${c}${alpha[0]}`, `${c}${alpha[1]}`, `${c}00`]} positions={[0, 0.45, 1]} />
      </Circle>
    </Canvas>
  );
}

export default function Light({ f, w, h, working }: { f: Finger; w: SharedValue<number>; h: SharedValue<number>; working: boolean }) {
  const { dark } = useTheme();
  const calm = useReducedMotion();
  const lap = useSharedValue(0);
  const busy = useSharedValue(0);
  React.useEffect(() => {
    busy.value = withSpring(working ? 1 : 0, spring(0.7, 1));
    if (!working) return;
    lap.value = calm ? 0.5 : 0;
    if (!calm) lap.value = withRepeat(withTiming(1, { duration: LAP_MS, easing: Easing.inOut(Easing.quad) }), -1);
    return () => cancelAnimation(lap);
  }, [working, calm, busy, lap]);
  const touch = useAnimatedStyle(() => {
    const v = f.voice.value;
    const x = f.x.value * (1 - v) + (w.value / 2 + f.drift.value * w.value * 0.22) * v;
    const y = f.y.value * (1 - v) + h.value * 0.5 * v;
    return { opacity: Math.max(f.down.value, v * (0.35 + 0.55 * f.loud.value)), transform: [{ translateX: x - R }, { translateY: y - R }, { scale: 1 + v * (0.6 + 0.5 * f.loud.value) }] };
  });
  const run = useAnimatedStyle(() => ({ opacity: busy.value, transform: [{ translateX: -WIDE + lap.value * w.value }, { translateY: h.value + UNDER - WIDE }] }));
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.at, touch]}><Glow r={R} alpha={['38', '1a']} /></Animated.View>
      {working ? <Animated.View pointerEvents="none" style={[styles.at, run]}><Glow r={WIDE} alpha={dark ? ['9e', '2e'] : ['4d', '17']} /></Animated.View> : null}
    </>
  );
}

const styles = StyleSheet.create({ at: { position: 'absolute', left: 0, top: 0 } });
