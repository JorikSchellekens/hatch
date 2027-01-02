// Where the first minute, the sign-in and the engine's setup stand: the same sheet as on home, over the
// phone's own wallpaper, with a field at its foot that always takes words. MainActivity only, one at a time.
//
// Android shows the wallpaper behind the window without asking anyone; reading it, which glass needs, comes
// with the folder. Until then the sheet is solid, in the tone the glass will have, and then it clears.
import React from 'react';
import { StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ThemeProvider } from '@hatch/kit';
import HatchLauncher, { type HomeLayer } from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import GlassStage from '../glass/GlassStage';
import { barGlass, useGlass } from '../glass/barGlass';
import { SheetInk } from '../sheet/ink';
import { FIELD, SPRINGS, spring } from '../sheet/motion';
import { closePage, definePage, openPage } from '../sheet/page';
import PageSlot, { First } from '../sheet/PageSlot';
import { useRoom } from '../sheet/room';
import SolidSheet from '../sheet/SolidSheet';
import Stand from '../sheet/Stand';
import { go, onSheet, putAway } from '../sheet/state';
import { START } from '../sheet/tokens';
import StartField, { type FieldWords } from './StartField';

export type Step = {
  key: string;
  body: React.ReactNode;
  /** What is left of it while somebody types and there is no room for all. */
  tight?: React.ReactNode;
};
type Props = {
  step: Step;
  field: FieldWords;
  /** Hatch is busy with what was asked: light walks along the edge. */
  busy?: boolean;
  /** Hatch may read its folder, and so the wallpaper. */
  files: boolean;
  /** Pulled down or tapped beside. Without it the sheet stays. */
  onAway?: () => void;
};
/** The sheet goes down and what is behind it takes over. */
export type StartSheetRef = { leave(then: () => void): void };
/** Down, before the window goes. */
const DOWN_MS = 380;

const StepContext = React.createContext<{ step: Step; typed: number }>({ step: { key: '', body: null }, typed: 0 });
const page = definePage<object>({ name: 'start', Body });

/** The phone's wallpaper wants dark words on it. What Android says of it needs no permission. */
const pale = () => {
  try {
    return !!HatchLauncher?.wallpaperColors().supportsDarkText;
  } catch {
    return false;
  }
};

export default function StartSheet({ ref, ...props }: Props & { ref?: React.Ref<StartSheetRef> }) {
  const glass = useGlass();
  const [light] = React.useState(pale);
  React.useLayoutEffect(() => void HatchRuntime.showWallpaper(), []);
  return (
    <ThemeProvider fixed dark={glass === 'none' ? !light : glass === 'dark'}>
      <StatusBar barStyle={light ? 'dark-content' : 'light-content'} />
      <Sheet {...props} handle={ref} />
    </ThemeProvider>
  );
}

function Sheet({ step, field, busy = false, files, onAway, handle }: Props & { handle?: React.Ref<StartSheetRef> }) {
  const [keys, setKeys] = React.useState(0);
  const layer = React.useRef<HomeLayer | null>(null);
  const leaving = React.useRef(false);
  const away = React.useRef(onAway);
  away.current = onAway;
  React.useImperativeHandle(handle, () => ({
    leave: (then) => {
      leaving.current = true;
      closePage();
      setTimeout(then, DOWN_MS);
    },
  }), []);
  React.useEffect(() => {
    openPage(page, {});
    const off = onSheet((now, was) => {
      if (now !== 'rest' || leaving.current) return;
      if (away.current) away.current();
      else go(was);
    });
    return () => {
      off();
      putAway();
      barGlass().busy.value = 0;
    };
  }, []);
  React.useEffect(() => {
    barGlass().busy.value = busy ? 1 : 0;
  }, [busy]);
  const now = React.useMemo(() => ({ step, typed: keys }), [step, keys]);
  return (
    <View style={StyleSheet.absoluteFill}>
      {files ? <GlassStage layer={layer} /> : null}
      <Clearing />
      <StepContext.Provider value={now}>
        <SheetInk>
          <Stand><PageSlot /></Stand>
        </SheetInk>
      </StepContext.Provider>
      <StartField {...field} onKeys={setKeys} />
    </View>
  );
}

/** The solid sheet clears to the glass that is already behind it. */
function Clearing() {
  const glass = useGlass() !== 'none';
  const calm = useReducedMotion();
  const [done, setDone] = React.useState(false);
  const over = useSharedValue(1);
  React.useEffect(() => {
    if (!glass) return;
    over.value = 1;
    over.value = withDelay(START.clearAfter, withTiming(0, { duration: calm ? 1 : START.clear }, (ended) => {
      'worklet';
      if (ended) scheduleOnRN(setDone, true);
    }));
  }, [glass, calm, over]);
  const style = useAnimatedStyle(() => ({ opacity: over.value }));
  return glass && !done ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}><SolidSheet /></Animated.View> : null;
}

// ---- the page: one step in the place of another -----------------------------------------------

function Body() {
  const { step, typed } = React.useContext(StepContext);
  const room = useRoom();
  const { height } = useWindowDimensions();
  const [tall, setTall] = React.useState<Record<string, number>>({});
  // With the keyboard up the page stands on it: what does not fit goes, never the question.
  const left = height - typed - FIELD.keys - FIELD.height * room.fontScale - room.full;
  const tight = !!typed && !!step.tight && (tall[step.key] ?? 0) + 40 > left;
  const was = React.useRef<Step | null>(null);
  const [gone, setGone] = React.useState<Step | null>(null);
  const swaps = !!was.current && was.current.key !== step.key;
  React.useLayoutEffect(() => {
    const before = was.current;
    was.current = step;
    if (before && before.key !== step.key) setGone(before);
  }, [step]);
  return (
    <>
      <First>
        <Fade key={step.key} from={swaps ? 0 : 1} to={1}>
          <View onLayout={(e) => { const h = e.nativeEvent.layout.height; if (!tight) setTall((t) => (t[step.key] === h ? t : { ...t, [step.key]: h })); }}>{tight ? step.tight : step.body}</View>
        </Fade>
        {gone && gone.key !== step.key ? <Fade key={`gone ${gone.key}`} from={1} to={0} onEnd={() => setGone((g) => (g === gone ? null : g))}>{gone.body}</Fade> : null}
      </First>
      {/* Half ends at <First>: a page of nothing else would stand at Full, which does not ride on the keyboard. */}
      <View style={styles.rest} />
    </>
  );
}

function Fade({ from, to, onEnd, children }: { from: number; to: number; onEnd?: () => void; children: React.ReactNode }) {
  const calm = useReducedMotion();
  const o = useSharedValue(from);
  const [ended] = React.useState(() => () => onEnd?.());
  React.useEffect(() => {
    o.value = withSpring(to, spring(...SPRINGS.deeper, calm), (done) => {
      'worklet';
      if (done && to === 0) scheduleOnRN(ended);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents={to ? 'auto' : 'none'} importantForAccessibility={to ? 'auto' : 'no-hide-descendants'} style={[to ? null : styles.over, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  rest: { height: 2 },
  over: { position: 'absolute', left: 0, right: 0, top: 0 },
});
