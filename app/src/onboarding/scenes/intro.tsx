// The first scenes: Hello (apps rising out of the wave), Your apps live on
// this phone (files), and Hold the bar and talk (what was heard, word by word).
import React from 'react';
import { StyleSheet, View } from 'react-native';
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
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, tokens, useTheme } from '@hatch/kit';
import { AppTile, Float, Rise } from './bits';
import { O } from '../strings';

const M = tokens.motion;
/** The three apps of the finale chips: water, the 8-ball, the packing list. */
export const HELLO_GLYPHS = ['cup-water', 'crystal-ball', 'bag-suitcase-outline'];

/** Hello: three apps, each one a sentence, hatch out of the wave and float. */
export function HelloStage() {
  const t = useTheme();
  const colors = [t.colors.primary, t.colors.tertiary, t.colors.secondary];
  const tiles = HELLO_GLYPHS.map((glyph, i) => ({ glyph, color: colors[i], label: O.helloTiles[i], lift: i === 1 ? 0 : 18 }));
  return (
    <View style={styles.helloRow}>
      {tiles.map((x, i) => (
        <Rise key={x.glyph} delay={260 + i * 140} from={90} scale={0.5} style={{ marginTop: x.lift }}>
          <Float amp={5} period={4200 + i * 500} phase={i * 0.3}>
            <AppTile glyph={x.glyph} color={x.color} size={72} label={x.label} />
          </Float>
        </Rise>
      ))}
    </View>
  );
}

/** Files: the apps settle into a folder on the phone. */
export function FilesStage() {
  const t = useTheme();
  const colors = [t.colors.primary, t.colors.tertiary, t.colors.secondary];
  return (
    <View style={styles.center}>
      <View style={styles.files}>
        {HELLO_GLYPHS.map((g, i) => (
          <Rise key={g} delay={350 + i * 120} from={-48}>
            <AppTile glyph={g} color={colors[i]} size={44} />
          </Rise>
        ))}
      </View>
      <Rise from={24} scale={0.8}>
        <View style={[styles.folder, { backgroundColor: t.colors.primaryContainer, borderRadius: 32 }]}>
          <MaterialCommunityIcons name="folder-heart-outline" size={64} color={t.colors.onPrimaryContainer} />
        </View>
      </Rise>
    </View>
  );
}

/** Talk: a finger that shows the hold, then what was heard, word by word. */
export function TalkStage({ heard }: { heard: string | null }) {
  const t = useTheme();
  if (!heard) return <HoldHint />;
  return (
    <View style={[styles.center, { gap: t.space.lg, alignSelf: 'stretch' }]}>
      <Rise from={20} scale={0.94} style={{ alignSelf: 'stretch' }}>
        <View style={[styles.quote, { backgroundColor: t.colors.surfaceContainerLow, borderRadius: t.radius.lg, padding: t.space.xl }]}>
          <MaterialCommunityIcons name="format-quote-open" size={28} color={t.colors.primary} />
          <Words key={heard} text={heard} />
        </View>
      </Rise>
      <Rise delay={500} from={10}>
        <Text color="onSurfaceVariant" style={styles.text}>
          {O.talkHeard}
        </Text>
      </Rise>
    </View>
  );
}

/** The words appear one by one (60 ms apart, at most 1.2 s in all). */
function Words({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const words = text.split(/\s+/).filter(Boolean);
  const [n, setN] = React.useState(reduced ? words.length : 0);
  React.useEffect(() => {
    if (reduced) return;
    const step = Math.max(20, Math.min(60, 1200 / Math.max(1, words.length)));
    const id = setInterval(() => setN((k) => (k >= words.length ? (clearInterval(id), k) : k + 1)), step);
    return () => clearInterval(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Text variant="title" style={{ marginTop: 4 }}>
      {words.slice(0, n).join(' ')}
    </Text>
  );
}

/** A finger presses and holds, over and over, pointing at the bar below. */
function HoldHint() {
  const t = useTheme();
  const reduced = useReducedMotion();
  const press = useSharedValue(0);
  React.useEffect(() => {
    if (reduced) return;
    press.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 420, easing: Easing.out(Easing.quad) }),
        withDelay(900, withTiming(0, { duration: 420, easing: Easing.in(Easing.quad) })),
        withDelay(500, withTiming(0, { duration: 1 }))
      ),
      -1,
      false
    );
  }, [reduced, press]);
  const finger = useAnimatedStyle(() => ({ transform: [{ translateY: 20 * press.value }, { scale: 1 - 0.1 * press.value }] }));
  const ring = useAnimatedStyle(() => ({ opacity: press.value * 0.8, transform: [{ scale: 0.6 + 0.8 * press.value }] }));
  return (
    <View style={styles.center}>
      <View style={styles.hint}>
        <Animated.View style={[styles.hintRing, { borderColor: t.colors.primary }, ring]} />
        <Animated.View style={finger}>
          <MaterialCommunityIcons name="gesture-tap-hold" size={64} color={t.colors.onSurfaceVariant} />
        </Animated.View>
      </View>
      <Rise delay={200}>
        <MaterialCommunityIcons name="chevron-double-down" size={28} color={t.colors.primary} style={{ marginTop: t.space.md, opacity: 0.8 }} />
      </Rise>
    </View>
  );
}

/** Springs a number up when it changes (the water count). */
export function useBump(value: number) {
  const reduced = useReducedMotion();
  const s = useSharedValue(1);
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current || reduced) {
      first.current = false;
      return;
    }
    s.value = withSequence(withTiming(1.18, { duration: M.duration.short }), withSpring(1, M.spring.spatialFast));
  }, [value, reduced, s]);
  return useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  helloRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28 },
  folder: { width: 132, height: 132, alignItems: 'center', justifyContent: 'center' },
  files: { flexDirection: 'row', gap: 12, marginBottom: -22, zIndex: 1, elevation: 8 },
  quote: { gap: 4 },
  text: { textAlign: 'center' },
  hint: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center' },
  hintRing: { position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 3, top: 34 },
});
