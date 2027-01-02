// The field's body: its size and what it is filled with. On home the sheet of glass is under it; inside an
// app and wherever there is no glass it is the same shape in one colour, and in an app it draws itself
// together into a small mark (usePresence.ts).
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { tokens, useTheme } from '@hatch/kit';
import { useGlassComing, useGlassOn } from '../glass/barGlass';
import { useSheetInk } from '../sheet/ink';
import { FIELD, SHEET, fieldHeight, mix, spring } from '../sheet/motion';
import { sheetMotion } from '../sheet/state';
import { COMING, PRESENCE, SHEET_WIDTH } from '../sheet/tokens';
import { useHatchUi } from '../ui/useHatchUi';
import type { BarView } from './view';

const M = tokens.motion;
const GONE = { backgroundColor: 'transparent', borderWidth: 0 };

export function usePill({ view, saying, long, words, onWall, onPanel, quiet }: {
  view: BarView;
  /** Hatch says something in the field's place. */
  saying: boolean;
  /** It takes two lines. */
  long: boolean;
  /** Which words stand in it: new ones fade in. */
  words: string;
  onWall: boolean;
  /** Something stands on it (home's sheet, or the panel in an app): that is the ground, the field has none. */
  onPanel: boolean;
  /** 1 while it is the small mark. */
  quiet: SharedValue<number>;
}) {
  const t = useTheme();
  const ui = useHatchUi();
  const { width, fontScale } = useWindowDimensions();
  const paper = useSheetInk();
  const glassOn = useGlassOn() && onWall;
  const [typed, setLines] = React.useState(1);
  const oneLine = fieldHeight(ui.bar.size, fontScale);
  // Large text already has room for two smaller lines (rows/said.tsx).
  const lines = saying ? (long && fontScale < 1.4 ? 2 : 1) : typed;
  const fieldW = Math.min(1, ui.bar.size) * Math.min(width - 2 * FIELD.margin, onWall ? width : SHEET_WIDTH - 2 * SHEET.side);
  const fieldH = fieldHeight(ui.bar.size, fontScale, lines);
  const pillW = useSharedValue<number>(fieldW);
  const pillH = useSharedValue<number>(fieldH);
  React.useEffect(() => {
    pillW.value = withSpring(fieldW, M.spring.settle);
    pillH.value = withSpring(fieldH, M.spring.settle);
  }, [fieldW, fieldH, pillW, pillH]);
  const radius = oneLine / 2;
  const pill = useAnimatedStyle(() => {
    const q = quiet.value;
    const h = mix(pillH.value, PRESENCE.height, q);
    return { width: mix(pillW.value, PRESENCE.width, q), height: h, borderRadius: Math.min(radius, h / 2), transform: [{ translateY: PRESENCE.below * q }] };
  }, [radius]);

  // The solid field's own ground and edge go as the sheet's come.
  const bare = glassOn || onPanel;
  const ground = useSharedValue(bare ? 0 : 1);
  const coming = useGlassComing();
  // Once it is out of sight it has no colour either: a view that is made again starts from the style it had at first.
  const [gone, setGone] = React.useState(bare);
  React.useEffect(() => {
    const id = setTimeout(() => setGone(bare), bare ? 1000 : 0);
    return () => clearTimeout(id);
  }, [bare]);
  React.useEffect(() => {
    ground.value = withSpring(bare ? 0 : 1, spring(glassOn ? COMING.out : 0.2, 1));
  }, [bare, glassOn, ground]);
  const rising = onWall ? sheetMotion() : null;
  const groundStyle = useAnimatedStyle(() => ({ opacity: ground.value * (1 - Math.min(1, (rising?.open.value ?? 0) / 0.12)) }));
  const fill = onWall && coming !== 'none' ? COMING[coming] : t.colors.surfaceContainer;
  const groundLook = gone && bare ? GONE : { backgroundColor: fill, borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.outlineVariant };

  // New words fade in, and all of them go as the field becomes the mark. Only opacity moves, on a view that stays
  // mounted: taking views out and putting them back under the gesture detector made Android lose the bar's native view.
  const wordsIn = useSharedValue(1);
  const wordsWere = React.useRef(words);
  React.useLayoutEffect(() => {
    if (wordsWere.current === words) return;
    wordsWere.current = words;
    wordsIn.value = 0;
    wordsIn.value = withDelay(M.duration.short / 3, withTiming(1, { duration: M.duration.short }));
  }, [words, wordsIn]);
  const wordsStyle = useAnimatedStyle(() => ({ opacity: wordsIn.value * Math.max(0, 1 - 1.6 * quiet.value) }));
  const markStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, 3 * quiet.value) }));
  return { glassOn, oneLine, lines, setLines, fieldW, fieldH, pillW, pillH, radius, pill, groundStyle, groundLook, wordsStyle, markStyle, ink: paper.ink, kind: view.kind };
}
export type Pill = ReturnType<typeof usePill>;
