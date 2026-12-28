// The tour's practice bar: the real Hatch bar's look and gestures (DESIGN 5),
// wired to the real speech recognizer and wave, but nothing it hears is sent
// anywhere. The scene that owns it decides what the words do (the live card
// changes, the finale starts a real first app).
//
//   - Hold (250 ms): the hold charge grows from the finger, then Listening:
//     tinted primaryContainer, the words as they come, the wave following the
//     mic. Let go: the words go to onHeard. The microphone is asked for here,
//     on the first hold, with the system's own prompt (never before).
//   - Tap: a text field in the pill; Enter sends the words to onHeard.
//   - The owner scene can play Working, Done and Undo on it (ref handle).
// The words live in memory only (useSpeech keeps nothing).
// All motion runs on the UI thread: BarWave's frame loop, Reanimated styles.
import React from 'react';
import { Pressable, StyleSheet, TextInput, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  Easing,
  LinearTransition,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, WaveMark, tokens, useHaptics, useTheme } from '@hatch/kit';
import BarWave, { useWaveCtl, useWaveLoop } from '../bar/BarWave';
import { useSpeech } from '../bar/useSpeech';
import { O } from './strings';

const B = tokens.bar;
const M = tokens.motion;
const H = B.expandedHeight;

export type PracticeBarHandle = {
  /** Working, with a one-line status; the wave flows and quickens now and then. */
  working(text: string): void;
  /** The Done sweep and check, then back to idle. */
  done(text?: string): void;
  /** Undo: the wave and sweep run backwards. */
  undone(text?: string): void;
  idle(): void;
};

type Mode = 'idle' | 'listening' | 'typing' | 'status';

type Props = {
  onHeard(text: string, how: 'voice' | 'typed'): void;
  /** The idle words (default "Hold to talk"). */
  label?: string;
  /** A soft ring breathes around the pill until it is first used. */
  invite?: boolean;
  /** An Undo chip at the right end (the change scene). */
  undo?: (() => void) | null;
  disabled?: boolean;
};

export default React.forwardRef<PracticeBarHandle, Props>(function PracticeBar({ onHeard, label = O.barHold, invite = false, undo = null, disabled = false }, ref) {
  const t = useTheme();
  const h = useHaptics();
  const reduced = useReducedMotion();
  const [mode, setMode] = React.useState<Mode>('idle');
  const [status, setStatus] = React.useState<{ text: string; check: boolean } | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [typed, setTyped] = React.useState('');
  const [used, setUsed] = React.useState(false);
  const held = React.useRef(false);
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const kicker = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const heardCb = React.useRef(onHeard);
  heardCb.current = onHeard;

  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));
  const clearAll = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    if (kicker.current) clearInterval(kicker.current);
    kicker.current = null;
  };
  React.useEffect(() => clearAll, []);

  const showNote = (text: string, ms = 2600) => {
    setNote(text);
    later(() => setNote((n) => (n === text ? null : n)), ms);
  };

  const speech = useSpeech({
    onFinal: (text) => {
      setMode('idle');
      tint.value = withTiming(0, { duration: M.duration.medium });
      h.talkSend();
      heardCb.current(text, 'voice');
    },
    onError: () => {
      setMode('idle');
      tint.value = withTiming(0, { duration: M.duration.medium });
      showNote(O.barNothing);
    },
  });
  const c = useWaveCtl(speech.level);
  useWaveLoop(c, true);
  const w = useSharedValue(0);
  const hh = useSharedValue<number>(H);
  const tint = useSharedValue(0);
  const ring = useSharedValue(0);

  // The wave per mode (JS sets targets on changes only; the loop runs on the UI thread).
  React.useEffect(() => {
    c.mode.value = 1;
    if (mode === 'listening') {
      c.listen.value = 1;
      c.breathe.value = 0;
      c.alphaT.value = 1;
    } else if (mode === 'status') {
      c.listen.value = 0;
    } else {
      c.listen.value = 0;
      c.At.value = 1.5;
      c.breathe.value = 1;
      c.alphaT.value = mode === 'typing' ? 0 : 0.55;
      c.dir.value = 1;
    }
  }, [mode, c]);

  // The invitation ring.
  React.useEffect(() => {
    if (invite && !used && !reduced) {
      ring.value = 0;
      ring.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
    } else {
      cancelAnimation(ring);
      ring.value = 0;
    }
  }, [invite, used, reduced, ring]);

  React.useImperativeHandle(
    ref,
    () => ({
      working(text) {
        clearAll();
        setMode('status');
        setStatus({ text, check: false });
        c.listen.value = 0;
        c.dir.value = 1;
        c.At.value = tokens.wave.working.A;
        c.breathe.value = 1;
        c.alphaT.value = 1;
        // A step now and then, like Claude working (each one a kick and a spark).
        c.kicks.value += 1;
        kicker.current = setInterval(() => (c.kicks.value += 1), 650);
      },
      done(text = O.barDone) {
        clearAll();
        setMode('status');
        c.tauA.value = 90;
        c.At.value = 0;
        later(() => {
          c.sweepDir.value = 1;
          c.sweepColor.value = 0;
          c.sweepReq.value += 1;
          h.done();
          setStatus({ text, check: true });
        }, 280);
        later(() => {
          c.tauA.value = 200;
          setStatus(null);
          setMode('idle');
        }, 1800);
      },
      undone(text = O.barDone) {
        clearAll();
        setMode('status');
        c.dir.value = -1;
        c.At.value = tokens.wave.working.A;
        c.breathe.value = 0;
        c.alphaT.value = 1;
        c.kicks.value += 1;
        later(() => {
          c.At.value = 0;
          c.sweepDir.value = -1;
          c.sweepColor.value = 1;
          c.sweepReq.value += 1;
          setStatus({ text, check: true });
        }, 500);
        later(() => {
          c.dir.value = 1;
          setStatus(null);
          setMode('idle');
        }, 1900);
      },
      idle() {
        clearAll();
        setStatus(null);
        setMode('idle');
      },
    }),
    [c, h] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const begin = async (fingerDown: boolean) => {
    setUsed(true);
    if (!speech.available()) {
      showNote(O.barUnavailable);
      return;
    }
    if (!speech.hasPermission()) {
      // The system's own prompt. It takes the touch, so listening then ends with a tap.
      setNote(O.barAskingMic);
      const ok = await speech.requestPermission();
      setNote(null);
      if (!ok) {
        showNote(O.barMicNeeded, 4000);
        return;
      }
      fingerDown = false;
    }
    held.current = fingerDown;
    setNote(null);
    setMode('listening');
    tint.value = withTiming(1, { duration: M.duration.medium });
    h.talkStart();
    speech.start(fingerDown);
  };

  const onPressIn = (e: GestureResponderEvent) => {
    if (mode !== 'idle') return;
    c.chargeX.value = e.nativeEvent.locationX;
    c.chargeY.value = e.nativeEvent.locationY;
    c.chargeA.value = 1;
    c.charge.value = 0;
    c.charge.value = withTiming(1, { duration: B.holdToTalkAfter, easing: Easing.linear });
  };
  const onPressOut = () => {
    c.chargeA.value = withTiming(0, { duration: M.duration.short });
    if (mode === 'listening' && held.current) speech.stop();
  };
  const onLongPress = () => {
    if (mode === 'idle') void begin(true);
  };
  const onPress = () => {
    if (mode === 'listening') {
      speech.stop();
      return;
    }
    if (mode !== 'idle') return;
    setUsed(true);
    h.expand();
    setMode('typing');
  };
  const send = () => {
    const text = typed.trim();
    setMode('idle');
    setTyped('');
    if (text) {
      h.talkSend();
      heardCb.current(text, 'typed');
    }
  };

  const pill = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(tint.value, [0, 1], [t.colors.surfaceContainerHigh, t.colors.primaryContainer]),
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - ring.value),
    transform: [{ scaleX: 1 + 0.06 * ring.value }, { scaleY: 1 + 0.5 * ring.value }],
  }));

  const listening = mode === 'listening';
  const words = listening ? speech.partial || O.barTalkNow : null;
  const lineText = note ?? status?.text ?? (listening ? null : label);

  return (
    <View collapsable={false} style={[styles.wrap, { marginHorizontal: B.sideMargin }]} pointerEvents={disabled ? 'none' : 'auto'}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ring, { borderColor: t.colors.primary }, ringStyle]} />
      <Animated.View
        layout={LinearTransition.springify().stiffness(M.spring.spatial.stiffness).damping(M.spring.spatial.damping)}
        style={[styles.pill, { opacity: disabled ? 0.5 : 1 }, pill]}
        onLayout={(e) => {
          w.value = e.nativeEvent.layout.width;
          hh.value = e.nativeEvent.layout.height;
        }}
      >
        <BarWave c={c} w={w} h={hh} />
        {mode === 'typing' ? (
          <View style={[styles.row, { paddingHorizontal: t.space.lg, gap: t.space.sm }]}>
            <TextInput
              autoFocus
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={send}
              onBlur={() => !typed.trim() && setMode('idle')}
              placeholder={O.barPlaceholder}
              placeholderTextColor={t.colors.onSurfaceVariant}
              returnKeyType="send"
              style={[t.type.body as object, styles.input, { color: t.colors.onSurface }]}
            />
            <Pressable onPress={send} hitSlop={8} accessibilityRole="button" accessibilityLabel={O.barDone} style={styles.send}>
              <MaterialCommunityIcons name="arrow-up-circle" size={32} color={typed.trim() ? t.colors.primary : t.colors.outline} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            onLongPress={onLongPress}
            onPress={onPress}
            delayLongPress={B.holdToTalkAfter}
            accessibilityRole="button"
            accessibilityLabel={`${label}, ${O.barOrType}`}
            style={styles.press}
          >
            <View pointerEvents="none" style={{ paddingHorizontal: t.space.lg, paddingVertical: t.space.md, gap: t.space.xs }}>
              <View style={[styles.row, { gap: t.space.md, minHeight: H - 2 * t.space.md }]}>
                {listening ? (
                  <MaterialCommunityIcons name="microphone" size={22} color={t.colors.primary} />
                ) : status?.check ? (
                  <MaterialCommunityIcons name="check" size={22} color={t.colors.primary} />
                ) : (
                  <WaveMark width={26} height={18} />
                )}
                {listening ? (
                  <>
                    <Text variant="label" style={{ color: t.colors.primary, flex: 1 }}>
                      {O.barListening}
                    </Text>
                    <Text variant="small" color="onSurfaceVariant">
                      {speech.latched ? O.barTapDone : O.barLetGo}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text numberOfLines={1} style={{ flex: 1, color: note ? t.colors.onSurfaceVariant : t.colors.onSurface }} accessibilityLiveRegion="polite">
                      {lineText}
                    </Text>
                    {!status && !note && !undo ? (
                      <Text variant="small" color="onSurfaceVariant">
                        {O.barOrType}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>
              {words ? (
                <Text numberOfLines={3} style={{ color: t.colors.onPrimaryContainer, paddingBottom: t.space.xs }}>
                  {words}
                </Text>
              ) : null}
            </View>
          </Pressable>
        )}
        {undo && mode === 'idle' ? <UndoChip onPress={undo} /> : null}
      </Animated.View>
    </View>
  );
});

/** Undo inside the pill (DESIGN 5.3): scales in on spatialFast, a 2 dp line drains over 10 s. */
function UndoChip({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  const h = useHaptics();
  const pop = useSharedValue(0);
  const drain = useSharedValue(1);
  React.useEffect(() => {
    pop.value = withSequence(withTiming(0, { duration: M.duration.short }), withSpring(1, M.spring.spatialFast));
    drain.value = withTiming(0, { duration: B.undoChipFor, easing: Easing.linear });
  }, [pop, drain]);
  const style = useAnimatedStyle(() => ({ opacity: pop.value, transform: [{ scale: 0.8 + 0.2 * pop.value }] }));
  const line = useAnimatedStyle(() => ({ width: `${drain.value * 100}%` }));
  return (
    <Animated.View style={[styles.undo, { right: t.space.md }, style]}>
      <Pressable
        onPress={() => {
          h.undo();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={O.changeUndo}
        style={[styles.undoChip, { backgroundColor: t.colors.secondaryContainer }]}
      >
        <MaterialCommunityIcons name="undo" size={18} color={t.colors.onSecondaryContainer} />
        <Text variant="label" style={{ color: t.colors.onSecondaryContainer }}>
          {O.changeUndo}
        </Text>
        <Animated.View style={[styles.drain, { backgroundColor: t.colors.onSecondaryContainer }, line]} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch' },
  ring: { borderRadius: 999, borderWidth: 2 },
  pill: { borderRadius: H / 2, minHeight: H, overflow: 'hidden', justifyContent: 'center' },
  press: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: H },
  input: { flex: 1, minHeight: 48 },
  send: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  undo: { position: 'absolute', top: (H - B.undoChip.h) / 2 },
  undoChip: {
    height: B.undoChip.h,
    minWidth: B.undoChip.w,
    borderRadius: B.undoChip.h / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  drain: { position: 'absolute', left: 0, bottom: 0, height: 2, opacity: 0.5 },
});
