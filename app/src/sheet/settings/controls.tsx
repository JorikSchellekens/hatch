// The two controls only settings has: a slider whose finger is followed on the UI thread, and a choice of a few words.
import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useHaptics } from '@hatch/kit';
import { spring } from '../motion';
import { useSheetInk } from '../ink';
import { Say } from '../parts';
import { slideTo, wordOf } from './values';

const THUMB = 26;
/** `at`: 0..1, moved by the finger. `onEnd`: let go there. */
export function Slider({ title, at, words, limits, stick = null, onEnd }: { title: string; at: SharedValue<number>; /** What three parts of the way are called. */ words: readonly string[]; limits: readonly [number, number]; stick?: number | null; onEnd(at: number): void }) {
  const { ink, quiet } = useSheetInk();
  const { fontScale } = useWindowDimensions();
  const h = useHaptics();
  const calm = useReducedMotion();
  const width = 248 - 30 * Math.max(0, Math.min(2, fontScale) - 1);
  const way = width - THUMB;
  const from = useSharedValue(0);
  const [word, setWord] = React.useState(() => wordOf(at.value, limits));
  const [tick] = React.useState(() => () => h.toggle());
  const end = React.useRef(onEnd);
  end.current = onEnd;
  const [done] = React.useState(() => (k: number) => end.current(k));
  useAnimatedReaction(() => wordOf(at.value, limits), (now, was) => {
    if (was !== null && now !== was) scheduleOnRN(setWord, now);
  }, [limits]);
  const pan = usePanGesture({
    activeOffsetX: [-6, 6],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      from.value = at.value;
    },
    onUpdate: (e) => {
      'worklet';
      const next = slideTo(from.value, e.translationX, way, stick, 0.06);
      if (next === stick && at.value !== stick) scheduleOnRN(tick);
      at.value = next;
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(done, at.value);
    },
  });
  const to = (k: number) => {
    const next = slideTo(k, 0, way, stick, 0.09);
    at.value = withSpring(next, spring(0.3, 0.8, calm));
    h.toggle();
    onEnd(next);
  };
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * way }] }), [way]);
  const full = useAnimatedStyle(() => ({ width: at.value * way + THUMB / 2 }), [way]);
  return (
    <View style={[styles.row, { minHeight: 56 * (0.5 + 0.5 * Math.max(1, fontScale)) }]}>
      <View style={styles.words}>
        <Say>{title}</Say>
        <Say kind="second" soft>{words[word]}</Say>
      </View>
      <GestureDetector gesture={pan}>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={title}
          accessibilityValue={{ text: words[word] }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => to(at.value + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))}
          onPress={(e) => to((e.nativeEvent.locationX - THUMB / 2) / way)}
          style={{ width, height: 48 }}
        >
          <View pointerEvents="none" style={[styles.track, { width, backgroundColor: quiet }]} />
          <Animated.View pointerEvents="none" style={[styles.track, { backgroundColor: ink, opacity: 0.85 }, full]} />
          <Animated.View pointerEvents="none" style={[styles.thumb, thumb]} />
        </Pressable>
      </GestureDetector>
    </View>
  );
}

export function Segment({ title, words, at, onPick }: { title: string; words: readonly string[]; at: number; onPick(i: number): void }) {
  const { quiet, button } = useSheetInk();
  const { fontScale } = useWindowDimensions();
  const h = useHaptics();
  const calm = useReducedMotion();
  const [width, setWidth] = React.useState(0);
  const x = useSharedValue(at);
  React.useEffect(() => {
    if (x.value !== at) x.value = withSpring(at, spring(0.3, 0.82, calm));
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  const one = width / words.length;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * one }] }), [one]);
  // Light glass has a dark button colour; there the chosen word stands on white.
  const chosen = button === '#FFFFFF' ? 'rgba(255,255,255,0.14)' : '#FFFFFF';
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={title} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[styles.segment, { backgroundColor: quiet, height: 48 * (0.6 + 0.4 * Math.max(1, fontScale)) }]}>
      {width ? (
        <Animated.View pointerEvents="none" style={[styles.pick, { width: one }, style]}>
          <View style={[styles.fill, { borderRadius: 20, backgroundColor: chosen }]} />
        </Animated.View>
      ) : null}
      {words.map((w, i) => (
        <Pressable key={w} accessibilityRole="radio" accessibilityState={{ checked: i === at }} onPress={() => i !== at && (h.toggle(), onPick(i))} style={styles.word}>
          <Say kind="button" lines={1}>{w}</Say>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  words: { flex: 1 },
  track: { position: 'absolute', left: 0, top: 21, height: 6, borderRadius: 3 },
  thumb: { position: 'absolute', left: 0, top: 11, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: '#fff', boxShadow: '0 1px 5px rgba(0,0,0,0.3)' },
  segment: { flexDirection: 'row', marginTop: 4, marginBottom: 6, borderRadius: 24 },
  pick: { position: 'absolute', left: 0, top: 0, bottom: 0, padding: 4 },
  word: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
