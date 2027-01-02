// The past as pictures side by side: the newest in the middle, older ones to its left. It moves under the finger and
// always comes to rest on one. Only the pictures near the middle exist.
import React from 'react';
import { Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ScrollView } from 'react-native-gesture-handler';
import { useHaptics } from '@hatch/kit';
import { S } from '../../strings';
import { useSheetInk } from '../ink';
import { SHEET } from '../motion';
import { PLACE } from '../tokens';

const List = Animated.createAnimatedComponent(ScrollView);
const NEAR = 4;
const SMALLER = 0.1;
const PALER = 0.45;

export type Shot = { key: string; /** Null: no picture was taken of it. */ uri: string | null; words: string };

export function Strip({ shots, at, onAt, blank, pale }: {
  shots: Shot[];
  /** The one in the middle; 0 is the newest. */
  at: number;
  onAt(i: number): void;
  /** In place of a picture. */
  blank: React.ReactNode;
  /** It is not there yet: being made. */
  pale?: boolean;
}) {
  const h = useHaptics();
  const { width: window } = useWindowDimensions();
  const [width, setWidth] = React.useState(window - 2 * SHEET.side);
  const ref = useAnimatedRef<any>();
  const x = useSharedValue(at * PLACE.step);
  const now = React.useRef(at);
  const [pass] = React.useState(() => (i: number) => {
    if (i === now.current) return;
    now.current = i;
    h.toggle();
    said.current(i);
  });
  const said = React.useRef(onAt);
  said.current = onAt;
  const last = shots.length - 1;
  useAnimatedReaction(
    () => Math.min(last, Math.max(0, Math.round(x.value / PLACE.step))),
    (i, was) => {
      if (was !== null && i !== was) scheduleOnRN(pass, i);
    },
    [last]
  );
  const onScroll = useAnimatedScrollHandler((e) => {
    x.value = e.contentOffset.x;
  });
  const go = (i: number, animated = true) => ref.current?.scrollTo({ x: Math.min(last, Math.max(0, i)) * PLACE.step, y: 0, animated });
  // Somebody else moved it: a new version stands in the middle, or the one that was asked for.
  React.useEffect(() => {
    if (at === now.current) return;
    now.current = at;
    go(at, false);
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  const side = (width - PLACE.step) / 2;
  const near = shots.map((s, i) => ({ ...s, i })).filter((s) => Math.abs(s.i - at) <= NEAR);
  return (
    <View
      style={styles.strip}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={shots[at] ? S.placeVersion(shots.length - at, shots.length, shots[at].words) : undefined}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => go(at + (e.nativeEvent.actionName === 'increment' ? -1 : 1))}
    >
      {/* Turned round, and each picture turned back: the newest is where it starts, whatever is added to the past. */}
      <List
        ref={ref}
        horizontal
        style={[styles.fill, styles.round]}
        scrollEnabled={last > 0}
        snapToInterval={PLACE.step}
        decelerationRate="fast"
        overScrollMode="never"
        fadingEdgeLength={28}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: at * PLACE.step, y: 0 }}
        contentContainerStyle={{ width: 2 * side + shots.length * PLACE.step }}
        onScroll={onScroll}
      >
        {near.map(({ i, key, uri }) => (
          <Card key={key} i={i} x={x} left={side + i * PLACE.step + (PLACE.step - PLACE.picture[0]) / 2} onPress={i === at ? undefined : () => go(i)}>
            {uri ? <Image source={{ uri }} fadeDuration={0} resizeMode="cover" style={styles.fill} /> : <View style={[styles.blank, pale && styles.pale]}>{blank}</View>}
          </Card>
        ))}
      </List>
    </View>
  );
}

function Card({ i, x, left, onPress, children }: { i: number; x: SharedValue<number>; left: number; onPress?: () => void; children: React.ReactNode }) {
  const { quiet } = useSheetInk();
  const style = useAnimatedStyle(() => {
    const away = Math.min(1, Math.abs(i - x.value / PLACE.step));
    return { opacity: 1 - PALER * away, transform: [{ scaleX: -(1 - SMALLER * away) }, { scaleY: 1 - SMALLER * away }] };
  }, [i]);
  return (
    <Animated.View style={[styles.card, { left, backgroundColor: quiet, borderColor: quiet }, style]}>
      <Pressable disabled={!onPress} onPress={onPress} accessible={false} style={styles.fill}>{children}</Pressable>
      {/* Where hatchd knows which part is being changed, its edge goes here, over the picture (research/live-making). */}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { height: PLACE.picture[1] + 12, marginTop: 8, marginHorizontal: -18 },
  round: { transform: [{ scaleX: -1 }] },
  card: { position: 'absolute', top: 4, width: PLACE.picture[0], height: PLACE.picture[1], borderRadius: PLACE.radius, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  blank: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pale: { opacity: 0.4 },
});
