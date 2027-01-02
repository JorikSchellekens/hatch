// Where a page stands on the sheet (page.ts). It takes the page's size, tells the sheet its heights, lets it go,
// and scrolls once the sheet is as high as it can be.
import React from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useHaptics } from '@hatch/kit';
import { useFocusBack } from './focus';
import { usePages, type Shown } from './page';
import { SPRINGS, smooth, spring } from './motion';
import { useRoom } from './room';
import { HANDLE, SheetScroll } from './SheetScroll';
import { go, setPlaces, sheetHeight, sheetMotion, useSheetHeight } from './state';

/** A page starts here from the sheet's top, and ends here above the field. */
const TOP = 24;
const END = 14;
const ASIDE = 22;
/** From home's dock to the field, less what stays free between the dock and the page under it. */
const DOCK_GAP = 20;

/** How far down the first part ends, for what a page stands on (also talk/Panel.tsx). */
export const FirstContext = React.createContext<(bottom: number) => void>(() => undefined);
/** Around the first part of a page, straight in its Body: the page opens just high enough for it. */
export function First({ children }: { children: React.ReactNode }) {
  const said = React.useContext(FirstContext);
  return <View onLayout={(e) => said(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>{children}</View>;
}

export default function PageSlot() {
  const pages = usePages();
  const m = sheetMotion();
  const calm = useReducedMotion();
  const on = pages.length > 0;
  React.useEffect(() => {
    // From home the page is simply there; over what is on the sheet it fades in.
    m.page.value = sheetHeight() === 'rest' ? (on ? 1 : 0) : withSpring(on ? 1 : 0, spring(...SPRINGS.page, calm));
    if (on) Keyboard.dismiss();
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  // A page about home (page.ts overHome) leaves home sharp while it is on top.
  const overHome = !!pages[0]?.page.overHome;
  const clear = overHome && pages.length === 1 ? 1 : 0;
  React.useEffect(() => {
    const still = sheetHeight() === 'rest';
    if (m.clear.value !== clear) m.clear.value = still ? clear : withSpring(clear, spring(...SPRINGS.full, calm));
    if (!overHome && m.look.value) m.look.value = still ? 0 : withSpring(0, spring(...SPRINGS.page, calm));
  }, [clear, overHome]); // eslint-disable-line react-hooks/exhaustive-deps
  return pages.map((shown, i) => <Frame key={shown.id} shown={shown} top={i === pages.length - 1} deep={i > 0} />);
}

function Frame({ shown, top, deep }: { shown: Shown; top: boolean; deep: boolean }) {
  const room = useRoom();
  const h = useHaptics();
  const stands = useSheetHeight();
  const calm = useReducedMotion();
  const m = sheetMotion();
  useFocusBack(top);
  const { page, props } = shown;
  const [size, setSize] = React.useState(0);
  const [first, setFirst] = React.useState(0);
  const scroll = useSharedValue(0);
  // A page that counts from its end (page.ts `foot`) stays there, until somebody scrolls up in it.
  const list = React.useRef<any>(null);
  const foot = () => page.foot && scroll.value >= size - (room.rest - full) - 48 && requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false }));

  // ---- how high ---------------------------------------------------------
  const full = Math.max(room.full, room.rest - size);
  const low = HANDLE + first + END;
  // A page that is all first part stands at Half too: there it rides on the keyboard.
  const half = first && low < room.rest - room.full ? Math.min(low, room.rest - full) : 0;
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (!top || !size) return;
    setPlaces({ full, half: half || room.rest - full, rest: room.rest });
    if (page.overHome && !deep) {
      const up = Math.max(0, half - DOCK_GAP);
      m.look.value = opened.current ? withSpring(up, spring(...SPRINGS.page, calm)) : up;
    }
    if (opened.current) return;
    opened.current = true;
    // A deeper page keeps the height the sheet has, unless it has no first part to stand on.
    if (!deep || !half || sheetHeight() === 'rest') go(half ? 'half' : 'full');
  }, [top, size, full, half, room.rest]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- one level deeper: it comes from the right and leaves the same way --
  const at = useSharedValue(deep ? 1 : 0);
  React.useEffect(() => {
    at.value = withSpring(top ? 0 : -1, spring(...SPRINGS.deeper, calm));
    if (deep) h.toggle();
  }, [top]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ opacity: m.page.value * smooth(0.25, 0.8, m.open.value) * (1 - Math.min(1, Math.abs(at.value))), transform: [{ translateX: calm ? 0 : ASIDE * at.value }] }), [calm]);

  useAnimatedReaction(
    () => (top ? scroll.value : -1),
    (y) => {
      if (y >= 0) m.scroll.value = y;
    },
    [top]
  );
  const { Body } = page;
  const frame = size ? room.rest - full : room.rest - room.full;
  return (
    <Animated.View pointerEvents={top ? 'auto' : 'none'} importantForAccessibility={top ? 'auto' : 'no-hide-descendants'} style={[styles.frame, { height: frame }, style]}>
      <SheetScroll
        y={scroll}
        height={frame}
        length={size - HANDLE}
        scrollEnabled={stands === 'full'}
        contentContainerStyle={styles.body}
        ref={list}
        onContentSizeChange={(_w, hh) => (setSize(hh + HANDLE), foot())}
        onLayout={foot}
      >
        <FirstContext.Provider value={setFirst}>
          <Body {...props} />
        </FirstContext.Provider>
      </SheetScroll>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', left: 0, right: 0, top: 0 },
  body: { paddingTop: TOP - HANDLE, paddingBottom: END, paddingHorizontal: 28 },
});
