// What stands over the field inside an app: the solid twin of home's sheet, in the app's own window. Home's sheet has
// one movement for the whole phone, so this has its own, with the same numbers (sheet/motion.ts) and the same pages.
// The field stays the bar's (bar/HatchBar.tsx); this is the ground behind it and what is above.
import React from 'react';
import { AccessibilityInfo, BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, GestureStateManager, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@hatch/kit';
import { S } from '../../strings';
import { useSheetInk } from '../ink';
import { LEAVE, SHEET, SPRINGS, TAKE, mix, rub, spring, verdict } from '../motion';
import type { Shown } from '../page';
import { FirstContext } from '../PageSlot';
import { SheetPan } from '../pan';
import { HANDLE, SheetScroll } from '../SheetScroll';
import { SHEET_WIDTH } from '../tokens';
import { NavContext, type Nav } from './nav';

/** A page starts and ends here (PageSlot.tsx). */
const TOP = 24;
const END = 14;
/** Down this far, or thrown, and it goes. */
const AWAY = 120;

/** The panel's movement in one window: a finger on the field pulls it up (bar/usePress.ts), or it goes by itself. */
export type Lift = { /** 0 behind the field, 1 up. */ open: SharedValue<number>; /** How far up that is; the finger covers this. */ reach: SharedValue<number>; /** A finger has it. */ held: SharedValue<boolean> };
export function useLift(): Lift {
  const open = useSharedValue(0);
  const reach = useSharedValue(420);
  const held = useSharedValue(false);
  return React.useMemo(() => ({ open, reach, held }), [open, reach, held]);
}

export default function Panel({ nav, lift, fieldH, bottom, ride }: {
  nav: Nav;
  lift: Lift;
  fieldH: number;
  /** The field's lower edge from the window's, keyboard and all. */
  bottom: number;
  /** Moves with the field on the keyboard. */
  ride: ReturnType<typeof useAnimatedStyle>;
}) {
  const up = nav.stack.length > 0;
  // It keeps what was on it while it goes.
  const [kept, setKept] = React.useState<Shown[]>(nav.stack);
  if (up && kept !== nav.stack) setKept(nav.stack);
  const calm = useReducedMotion();
  const { open, held } = lift;
  const [there, setThere] = React.useState(up);
  if (up && !there) setThere(true);
  React.useEffect(() => {
    if (up && held.value) return;
    open.value = withSpring(up ? 1 : 0, spring(...SPRINGS.open, calm), (done) => {
      'worklet';
      if (done && !up) scheduleOnRN(setThere, false);
    });
  }, [up, calm, open, held]);
  React.useEffect(() => {
    if (!up) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!nav.back()) nav.close();
      return true;
    });
    return () => back.remove();
  }, [up, nav.stack.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = kept[kept.length - 1];
  if (!there || !top) return null;
  return <Standing key="panel" shown={top} nav={{ ...nav, stack: kept }} lift={lift} up={up} fieldH={fieldH} bottom={bottom} ride={ride} />;
}

function Standing({ shown, nav, lift, up, fieldH, bottom, ride }: { shown: Shown; nav: Nav; lift: Lift; up: boolean; fieldH: number; bottom: number; ride: ReturnType<typeof useAnimatedStyle> }) {
  const t = useTheme();
  const { ink } = useSheetInk();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const calm = useReducedMotion();
  const room = Math.max(160, height - insets.top - SHEET.gap - bottom - fieldH - SHEET.above);
  const [size, setSize] = React.useState(0);
  // It opens as high as the page's first part needs; a pull shows the rest, then it scrolls (PageSlot.tsx does the same at home).
  const [part, setPart] = React.useState({ id: shown.id, end: 0 });
  const [said] = React.useState(() => (id: number) => (end: number) => setPart({ id, end }));
  const [tall, setTall] = React.useState(false);
  React.useEffect(() => {
    // TalkBack reads all of it.
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => on && setTall(true));
  }, []);
  const top = Math.min(size, room);
  const low = part.id === shown.id && part.end ? Math.min(HANDLE + part.end + END, top) : top;
  const high = tall ? top : low;
  const more = top - high;
  const { open, reach } = lift;
  const whole = height + SHEET.radius;
  const h = useSharedValue(0);
  const pulled = useSharedValue(0);
  const scroll = useSharedValue(0);
  const seen = React.useRef(false);
  React.useEffect(() => {
    if (!high) return;
    h.value = seen.current ? withSpring(high, spring(...SPRINGS.lift, calm)) : high;
    seen.current = true;
    reach.value = SHEET.above + high;
  }, [high, calm, h, reach]);

  const foot = SHEET.below + fieldH;
  /** How much of it is in sight, up from its lower edge. */
  const seenH = () => {
    'worklet';
    return mix(foot, foot + SHEET.above + h.value, open.value) - pulled.value;
  };
  const inner = useAnimatedStyle(() => ({ transform: [{ translateY: whole - Math.max(foot, seenH()) }] }), [whole, foot]);
  const shade = useAnimatedStyle(() => ({ opacity: 0.22 * Math.min(1, open.value) }));
  const body = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, open.value * 1.4 - 0.4)) }));

  const touch = useSharedValue({ x: 0, y: 0, t: 0, high: 0, moved: 0 });
  const [close] = React.useState(() => () => nav.close());
  const pan = usePanGesture({
    manualActivation: true,
    cancelsJSResponder: true,
    enabled: up,
    onTouchesDown: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (f) touch.value = { x: f.absoluteX, y: f.absoluteY, t: Date.now(), high: f.absoluteY, moved: 0 };
    },
    onTouchesMove: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (!f || pulled.value) return;
      if (e.numberOfTouches > 1) return GestureStateManager.fail(e.handlerTag);
      const s = touch.value;
      const highest = scroll.value > 1 ? f.absoluteY : Math.min(s.high, f.absoluteY);
      const moved = Math.max(s.moved, Math.hypot(f.absoluteX - s.x, f.absoluteY - s.y));
      touch.value = { ...s, high: highest, moved };
      const v = verdict({ height: more > 0 ? 'half' : 'full', scroll: scroll.value, dx: f.absoluteX - s.x, dy: f.absoluteY - s.y, down: f.absoluteY - highest, held: Date.now() - s.t, moved });
      if (v === TAKE) GestureStateManager.activate(e.handlerTag);
      else if (v === LEAVE) GestureStateManager.fail(e.handlerTag);
    },
    onUpdate: (e) => {
      'worklet';
      const y = e.absoluteY - touch.value.high;
      pulled.value = y > 0 ? y : -Math.min(-y, more) - rub(Math.max(0, -y - more) / 200) * 60;
    },
    onDeactivate: (e) => {
      'worklet';
      touch.value = { ...touch.value, t: 0 };
      const at = pulled.value + e.velocityY * 0.15;
      const goes = { ...spring(...SPRINGS.lift, calm), velocity: 0 };
      if (more > 0 && at < -40) {
        // The rest of the page: what the finger did already stays done.
        h.value -= pulled.value;
        pulled.value = 0;
        h.value = withSpring(top, goes);
        return scheduleOnRN(setTall, true);
      }
      if (tall && low < top && at > 60 && at < top - low + AWAY) {
        h.value -= pulled.value;
        pulled.value = 0;
        h.value = withSpring(low, goes);
        return scheduleOnRN(setTall, false);
      }
      const go = at > AWAY;
      pulled.value = withSpring(0, { ...goes, velocity: go ? 0 : e.velocityY });
      if (go) scheduleOnRN(close);
    },
    onFinalize: () => {
      'worklet';
      // Taken away half way (a call, another finger): back to where it was.
      if (pulled.value && touch.value.t) pulled.value = withSpring(0, spring(...SPRINGS.lift, calm));
    },
  });

  // Its end is what counts in a talk: it opens there, and stays there until somebody scrolls up.
  const list = React.useRef<any>(null);
  const { Body, foot: atEnd } = shown.page;
  const toEnd = () => atEnd && scroll.value >= size - room - 48 && requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false }));
  React.useEffect(() => {
    scroll.value = 0;
  }, [shown.id, scroll]);
  const edge = { borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.outlineVariant };
  return (
    <View collapsable={false} pointerEvents={up ? 'box-none' : 'none'} style={StyleSheet.absoluteFill} accessibilityViewIsModal={up}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, shade]}>
        <Pressable style={styles.fill} accessibilityRole="button" accessibilityLabel={S.close} onPress={() => nav.close()} />
      </Animated.View>
      <Animated.View pointerEvents="box-none" style={[styles.dock, ride]}>
        <View pointerEvents="box-none" style={[styles.outer, { height: whole, marginBottom: -SHEET.below }]}>
          <Animated.View pointerEvents="none" style={[styles.inner, edge, { height: whole + SHEET.radius, backgroundColor: t.colors.surfaceContainer }, inner]} />
          <SheetPan.Provider value={pan}>
            {/* What is on it ends at the field: a page that is not all the way up goes on behind that edge. */}
            <View pointerEvents="box-none" style={[styles.window, { bottom: foot + SHEET.above }]}>
              <GestureDetector gesture={pan}>
                <Animated.View collapsable={false} style={[styles.inner, { height: whole }, inner]}>
                  <Animated.View style={body}>
                    <SheetScroll
                      key={shown.id}
                      ref={list}
                      y={scroll}
                      height={size ? top : room}
                      length={size - HANDLE}
                      scrollEnabled={size > room && !more}
                      contentContainerStyle={styles.body}
                      onLayout={toEnd}
                      onContentSizeChange={(_w, hh) => (setSize(hh + HANDLE), toEnd())}
                    >
                      <NavContext.Provider value={nav}>
                        <FirstContext.Provider value={said(shown.id)}>
                          <Body {...shown.props} />
                        </FirstContext.Provider>
                      </NavContext.Provider>
                    </SheetScroll>
                  </Animated.View>
                  <View pointerEvents="none" style={[styles.handle, { backgroundColor: ink }]} />
                </Animated.View>
              </GestureDetector>
            </View>
          </SheetPan.Provider>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dock: { position: 'absolute', left: SHEET.side, right: SHEET.side, bottom: 0, alignItems: 'center' },
  outer: { width: '100%', maxWidth: SHEET_WIDTH, overflow: 'hidden', borderBottomLeftRadius: SHEET.radius, borderBottomRightRadius: SHEET.radius },
  inner: { position: 'absolute', top: 0, left: 0, right: 0, borderTopLeftRadius: SHEET.radius, borderTopRightRadius: SHEET.radius },
  window: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden' },
  body: { paddingTop: TOP - HANDLE, paddingBottom: END, paddingHorizontal: 18 },
  handle: { position: 'absolute', top: 6.5, alignSelf: 'center', width: 30, height: 4, borderRadius: 2, opacity: 0.34 },
});
