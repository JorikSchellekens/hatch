// Lines that Hatch says in the field. The movement is Reanimated's on the UI thread; JS only changes what is shown.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Text, tokens } from '@hatch/kit';
import { FIELD_TEXT } from '../sheet/Field';
import { LOW, type Fitted } from '../sheet/fit';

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
export function StatusRoll({ name, line, color, soft, fitted }: { /** What it is about, first and strong; then the rest is quieter. */ name: string | null; line: string; color: string; soft: string; /** How large it stands, on one line or two. */ fitted: Fitted }) {
  const [rolled, setRolled] = React.useState({ name, line, was: '' });
  if (rolled.line !== line || rolled.name !== name) setRolled({ name, line, was: (rolled.name ? `${rolled.name} ` : '') + rolled.line });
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
  const letters = [FIELD_TEXT, { fontSize: fitted.size, lineHeight: fitted.line }];
  const text = (words: string, about: string | null) => (
    <Text numberOfLines={fitted.lines} textBreakStrategy="balanced" allowFontScaling={false} style={[letters, { color: about ? soft : color }]}>
      {about ? <Text allowFontScaling={false} style={[letters, styles.name, { color }]}>{about} </Text> : null}
      {words}
    </Text>
  );
  return (
    <View style={[styles.roll, fitted.lines === 2 && { paddingTop: LOW }]}>
      {rolled.was ? (
        <Animated.View aria-hidden importantForAccessibility="no-hide-descendants" style={[styles.rollLine, going]}>
          {text(rolled.was, null)}
        </Animated.View>
      ) : null}
      <Animated.View style={[styles.rollLine, coming]}>{text(line, name)}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  roll: { flex: 1, justifyContent: 'center', overflow: 'hidden', alignSelf: 'stretch' },
  rollLine: { position: 'absolute', left: 0, right: 0 },
  name: { fontWeight: '600' },
});
