// The pill: its size, its colours, and how both change with the state.
import React from 'react';
import { interpolateColor, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { useWindowDimensions } from 'react-native';
import { tokens, useTheme, useWallpaperInk } from '@hatch/kit';
import { useGlassOn } from '../glass/barGlass';
import { useSheetInk } from '../sheet/ink';
import { FIELD, fieldHeight } from '../sheet/motion';
import { sheetMotion } from '../sheet/state';
import { useHatchUi } from '../ui/useHatchUi';
import { voicePillHeight } from './hold';
import { withAlpha } from './restScrim';
import type { BarView } from './view';
import { voiceLook } from './voiceLook';

const B = tokens.bar;
const M = tokens.motion;
const VL = voiceLook;

export function usePill({ appId, view, talk, voiceWordsH, undo, line, onWall, onSheet, fieldOpen }: {
  appId: string | null;
  view: BarView;
  talk: null | 'listen' | 'cancel' | 'point';
  voiceWordsH: number;
  /** Undo stands in the idle pill. */
  undo: boolean;
  /** The line about another app that stands in it (its key). */
  line: string | null;
  onWall: boolean;
  onSheet: boolean;
  fieldOpen: boolean;
}) {
  const t = useTheme();
  const ui = useHatchUi();
  const { width, fontScale } = useWindowDimensions();
  const paper = useSheetInk();
  const expanded = view.kind !== 'idle';
  // Pill size: idle (wider with Undo in it), expanded, or two lines for a long error.
  const twoLine = view.kind === 'choosing' ? view.question.length > B.statusMaxChars : (view.kind === 'error' || view.kind === 'done' || view.kind === 'note' || view.kind === 'needs') && view.text.length > B.statusMaxChars;
  // Listening and review grow with the words, up to voiceLook.layout.maxLines (then they scroll).
  const voiceH = view.kind === 'listening' || view.kind === 'review' ? voicePillHeight(voiceWordsH, VL.layout, B.expandedHeight) : 0;
  // Size, place, words and fill of the idle pill come from home/ui.json (SPEC 3.4).
  // On home the pill may be glass (glass/GlassStage.tsx draws it): then it is as wide as a field.
  const glassOn = useGlassOn() && onWall;
  /** The bar as a field: on glass, and on any sheet. Its width stays; the ends of what is in it move (sheet/Field.tsx). */
  const asField = glassOn || onSheet;
  const oneLine = fieldHeight(ui.bar.size, fontScale);
  const [lines, setLines] = React.useState(1);
  const idleBase = asField ? Math.min(1, ui.bar.size) * (width - 2 * FIELD.margin) : Math.round((appId === null ? B.idleWidthHome : B.idleWidthApp) * ui.bar.size);
  const idleWidth = line !== null && !asField ? Math.max(idleBase, width - 2 * B.sideMargin) : idleBase + (undo && !asField && view.kind === 'idle' ? B.undoExtraWidth : 0);
  const idleH = asField ? (fieldOpen ? fieldHeight(ui.bar.size, fontScale, lines) : oneLine) : Math.round(B.idleHeight * ui.bar.size);
  const fullWidth = onSheet ? idleBase : width - 2 * B.sideMargin;
  const fullHeight = onSheet ? idleH : B.expandedHeight;
  const pillW = useSharedValue<number>(idleWidth);
  const pillH = useSharedValue<number>(idleH);
  const radius = useSharedValue<number>(idleH / 2);
  React.useEffect(() => {
    pillW.value = withSpring(expanded ? fullWidth : idleWidth, M.spring.settle);
    pillH.value = withSpring(voiceH || (twoLine ? B.twoLine.height : expanded ? fullHeight : idleH), M.spring.settle);
    radius.value = withSpring(voiceH ? B.twoLine.radius : twoLine ? B.twoLine.radius : (onSheet ? oneLine : expanded ? B.expandedHeight : idleH) / 2, M.spring.settle);
  }, [expanded, fullWidth, fullHeight, oneLine, onSheet, idleWidth, idleH, twoLine, voiceH, pillW, pillH, radius]);
  const pill = useAnimatedStyle(() => ({ width: pillW.value, height: pillH.value, borderRadius: radius.value }));

  // The solid field's own edge goes as the sheet's comes.
  const rising = onWall ? sheetMotion() : null;
  const pillEdge = useAnimatedStyle(() => ({ borderRadius: radius.value, opacity: 0.3 * (1 - Math.min(1, (rising?.open.value ?? 0) / 0.12)) }));

  // Fill colour: amber for Needs you, red only for Error, a darker grey while "Let go to cancel".
  // Listening is tinted (voiceLook.colors) so it can never be mistaken for Working.
  const colors = t.colors as unknown as Record<string, string>;
  const needsTone = view.kind === 'needs' || (view.kind === 'note' && view.needs);
  const fill = needsTone
    ? t.colors.attentionContainer
    : view.kind === 'error'
      ? t.colors.errorContainer
      : talk === 'cancel'
        ? colors[VL.colors.cancelFill]
        : view.kind === 'listening'
          ? colors[VL.colors.listeningFill]
          : view.kind === 'review'
            ? colors[VL.colors.reviewFill]
            : t.colors.surfaceContainerHigh;
  // On home the idle pill sits on the wallpaper, not on a screen: smoked glass with the wallpaper's
  // ink, so its words read on any picture in either theme.
  const wallInk = useWallpaperInk();
  const idleFill = onSheet ? t.colors.surfaceContainer : onWall ? (wallInk.dark ? '#FFFFFF' : '#0B0B0D') : fill;
  const idleInk = onWall && !asField ? wallInk.color : onSheet ? paper.ink : t.colors.onSurface;
  // The pill's colour follows its state on `effects` (ahead of its words), from whatever colour it has at that moment.
  // At rest only the fill is see-through (home/ui.json idleOpacity); label and mark stay opaque.
  // Glass shows through while idle and typing; a state with a colour of its own covers it.
  const plain = ['idle', 'typing', 'working', 'done', 'flash', 'choosing'].includes(view.kind) || (view.kind === 'note' && !view.needs);
  const clear = plain && (glassOn || fieldOpen);
  const tone = clear ? withAlpha(onSheet ? idleFill : fill, 0) : onSheet && plain ? idleFill : view.kind === 'idle' ? withAlpha(idleFill, ui.bar.idleOpacity) : fill;
  // The words of a new state fade in while the pill takes its shape. Listening and review are one, and so are
  // working and done: their line rolls (StatusRoll). Only opacity moves, on a view that stays mounted: taking
  // views out and putting them back under the gesture detector made Android lose the bar's native view.
  const words = view.kind === 'review' ? 'listening' : view.kind === 'done' ? 'working' : view.kind === 'idle' && line !== null ? `line ${line}` : onSheet && view.kind === 'idle' ? 'typing' : view.kind;
  const wordsIn = useSharedValue(1);
  const wordsWere = React.useRef(words);
  React.useLayoutEffect(() => {
    if (wordsWere.current === words) return;
    wordsWere.current = words;
    wordsIn.value = 0;
    wordsIn.value = withDelay(M.duration.short / 3, withTiming(1, { duration: M.duration.short }));
  }, [words, wordsIn]);
  const wordsStyle = useAnimatedStyle(() => ({ opacity: wordsIn.value }));
  const tones = useSharedValue({ from: tone, to: tone });
  const toned = useSharedValue(1);
  React.useEffect(() => {
    scheduleOnUI((to: string) => {
      'worklet';
      tones.value = { from: interpolateColor(toned.value, [0, 1], [tones.value.from, tones.value.to]), to };
      toned.value = 0;
      toned.value = withSpring(1, M.spring.effects);
    }, tone);
  }, [tone, tones, toned]);
  const pillTone = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(toned.value, [0, 1], [tones.value.from, tones.value.to]) }));
  const ink = needsTone
    ? t.colors.onAttentionContainer
    : view.kind === 'error'
      ? t.colors.onErrorContainer
      : view.kind === 'listening' && talk !== 'cancel'
        ? colors[VL.colors.listeningInk]
        : onSheet && plain
          ? paper.ink
          : t.colors.onSurface;
  return { expanded, twoLine, glassOn, asField, oneLine, lines, setLines, idleWidth, idleH, fullHeight, pillW, pillH, radius, pill, pillEdge, colors, idleInk, clear, wordsStyle, pillTone, ink };
}
export type Pill = ReturnType<typeof usePill>;
