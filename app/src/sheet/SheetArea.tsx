// Everything on home lies in this: a swipe up that starts anywhere, on an icon, a gap or the dock,
// takes the sheet from the first dp, and a swipe down is home's own. All of it on the UI thread.
// Sideways stays the pages' and a finger that rests stays the icon's.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, GestureStateManager, usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appSheetStore } from '../../../packages/kit/src/appSheet';
import { barGlass, barTouched, useGlassOn } from '../glass/barGlass';
import { useSheetOn } from './apps';
import { LEAVE, TAKE, clockEdge, homeVerdict } from './motion';
import { aim, away, drag, drop, grab, heightNow, homeUp, sheetMotion, sheetTop, useSheetHeight } from './state';

const swipedDown = () => appSheetStore.get()?.onSwipeDown?.();

/**
 * Up and down with the sheet, from home and from the field, at any height.
 * `held`: true while the finger is on something else (talking). `beside`: a gesture on the same place that goes on.
 */
export function useSheetDrag({ on, onDown, held, beside }: { on: boolean; onDown?: () => void; held?: SharedValue<boolean>; beside?: PanGesture }) {
  const m = sheetMotion();
  const { pill } = barGlass();
  const touch = useSharedValue({ x: 0, y: 0, t: 0, moved: 0 });
  /** The finger went down on a sheet at rest: that is home's, the sheet stays. */
  const down = useSharedValue(false);
  const said = React.useRef(onDown);
  said.current = onDown;
  const [sayDown] = React.useState(() => () => said.current?.());
  return usePanGesture({
    manualActivation: true,
    enabled: on,
    simultaneousWith: beside,
    onTouchesDown: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (!f) return;
      touch.value = { x: f.absoluteX, y: f.absoluteY, t: Date.now(), moved: 0 };
      down.value = false;
      scheduleOnRN(barTouched);
      // Still on its way down: it stops under the finger.
      if (m.height.value === 0 && m.moving.value && m.open.value > 0.04 && f.absoluteY > sheetTop(m, pill) - 10) GestureStateManager.activate(e.handlerTag);
    },
    onTouchesMove: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (!f || m.pull.value || down.value) return;
      if (e.numberOfTouches > 1 || held?.value) return GestureStateManager.fail(e.handlerTag);
      const s = touch.value;
      const dx = f.absoluteX - s.x;
      const dy = f.absoluteY - s.y;
      const moved = Math.max(s.moved, Math.hypot(dx, dy));
      touch.value = { ...s, moved };
      const v = homeVerdict({ dx, dy, held: Date.now() - s.t, moved });
      if (v === LEAVE) GestureStateManager.fail(e.handlerTag);
      else if (v === TAKE) {
        down.value = dy > 0 && m.height.value === 0 && !m.moving.value;
        GestureStateManager.activate(e.handlerTag);
      }
    },
    onActivate: (e) => {
      'worklet';
      if (down.value) return;
      const h = m.height.value;
      grab(m, pill, e.absoluteY, h === 0 ? 'rise' : h === 2 ? 'close' : e.absoluteY < touch.value.y ? 'mid' : 'closeHalf');
    },
    onUpdate: (e) => {
      'worklet';
      drag(m, e.absoluteY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (!down.value) return drop(m, pill, e.absoluteY, e.velocityY);
      const far = e.absoluteY - touch.value.y;
      if (far > 80 || (far > 0 && e.velocityY > 800)) scheduleOnRN(sayDown);
    },
    onFinalize: () => {
      'worklet';
      // Taken away half way (a call, another finger): back to where it was.
      if (m.pull.value) aim(m, pill, heightNow(m));
    },
  });
}

export default function SheetArea({ children }: { children: React.ReactNode }) {
  const on = useSheetOn();
  const stands = useSheetHeight();
  const glass = useGlassOn();
  const m = sheetMotion();
  const pan = useSheetDrag({ on: on && stands === 'rest', onDown: swipedDown });
  // Without glass home itself makes room; with it, the picture of home in the glass does.
  const { top } = useSafeAreaInsets();
  // Home goes up with a page over it (settings), and ends under the clock: nothing of it passes there. The edge comes
  // down in the first movement; only transforms, so nothing is laid out.
  const edge = useAnimatedStyle(() => ({ transform: [{ translateY: clockEdge(homeUp(m), top) }] }), [top]);
  const back = useAnimatedStyle(() => ({ opacity: glass ? 1 : 1 - away(m), transform: [{ translateY: -homeUp(m) - clockEdge(homeUp(m), top) }] }), [glass, top]);
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false} style={styles.fill} importantForAccessibility={stands === 'rest' ? 'auto' : 'no-hide-descendants'}>
        <Animated.View collapsable={false} style={[styles.edge, edge]}>
          {/* And at its own lower edge: a home from before the sheet keeps its drawer there. */}
          <Animated.View collapsable={false} style={[styles.edge, back]}>{children}</Animated.View>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 }, edge: { flex: 1, overflow: 'hidden' } });
