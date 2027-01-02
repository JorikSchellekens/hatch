// The one way to scroll up and down on the sheet. Pulled down from its top, the sheet comes along under the
// same finger. What scrolls away fades out under the handle and above the field, and a thin bar says where you are.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { ScrollView } from 'react-native-gesture-handler';
import { useSheetInk } from './ink';
import { SHEET } from './motion';
import { useSheetPan } from './pan';

const List = Animated.createAnimatedComponent(ScrollView);
/** The handle's own strip: what scrolls ends below it. Contents count from here, not from the sheet's top. */
export const HANDLE = 12;
const FADE = 22;
const BAR = 3;

export function SheetScroll({ ref, y, height, length, children, ...rest }: Omit<React.ComponentProps<typeof List>, 'simultaneousWith' | 'ref' | 'onScroll'> & {
  ref?: React.ComponentProps<typeof List>['ref'];
  /** Where it is, written here. */
  y: SharedValue<number>;
  /** Of the sheet it stands on, handle and all. */
  height: number;
  /** Of what is in it. */
  length: number;
}) {
  const { ink } = useSheetInk();
  const view = height - HANDLE;
  const shown = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.value = e.contentOffset.y;
    },
    onBeginDrag: () => {
      shown.value = withTiming(1, { duration: 90 });
    },
    onEndDrag: () => {
      shown.value = withDelay(700, withTiming(0, { duration: 260 }));
    },
    onMomentumBegin: () => {
      shown.value = withTiming(1, { duration: 90 });
    },
    onMomentumEnd: () => {
      shown.value = withDelay(500, withTiming(0, { duration: 260 }));
    },
  });
  const track = view - 2 * FADE;
  const size = Math.max(28, (track * view) / Math.max(view, length));
  const more = Math.max(1, length - view);
  const bar = useAnimatedStyle(() => ({ opacity: 0.42 * shown.value, transform: [{ translateY: HANDLE + FADE + (track - size) * Math.min(1, Math.max(0, y.value / more)) }] }), [track, size, more]);
  return (
    <View style={{ height }}>
      <List ref={ref} scrollEventThrottle={16} overScrollMode="never" fadingEdgeLength={FADE} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.list} {...rest} onScroll={onScroll} simultaneousWith={useSheetPan()}>
        {children}
      </List>
      {length > view + 1 ? <Animated.View pointerEvents="none" style={[styles.bar, { height: size, backgroundColor: ink }, bar]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, marginTop: HANDLE },
  bar: { position: 'absolute', top: 0, right: SHEET.side + 4, width: BAR, borderRadius: BAR / 2 },
});
