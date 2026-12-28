// Where the first wish is said: the Hatch bar's own look and gestures (DESIGN 5), on the real
// speech recognizer and wave, where the real bar sits on home.
//
//   - Hold (250 ms): Listening, the words as they come, the wave follows the voice. Let go: onSay.
//     The microphone is asked for here, on the first hold, by Android's own prompt.
//   - Tap: a text field in the pill. It grows with the words; Send or Enter: onSay.
// The words live in memory only (useSpeech keeps nothing). Motion runs on the UI thread.
import React from 'react';
import { Pressable, StyleSheet, TextInput, View, type GestureResponderEvent } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, WaveMark, tokens, useHaptics, useTheme } from '@hatch/kit';
import BarWave, { useWaveCtl, useWaveLoop } from '../bar/BarWave';
import { useSpeech } from '../bar/useSpeech';
import { O } from './strings';

const B = tokens.bar;
const M = tokens.motion;
const H = B.expandedHeight;

/** `words`: what was said before, to change it (opens in the field). */
export default function WishBar({ words = '', onSay }: { words?: string; onSay(text: string): void }) {
  const t = useTheme();
  const h = useHaptics();
  const [mode, setMode] = React.useState<'idle' | 'listening' | 'typing'>(words ? 'typing' : 'idle');
  const [typed, setTyped] = React.useState(words);
  const [note, setNote] = React.useState<string | null>(null);
  const held = React.useRef(false);
  const noteTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(noteTimer.current), []);
  const showNote = (text: string) => {
    clearTimeout(noteTimer.current);
    setNote(text);
    noteTimer.current = setTimeout(() => setNote(null), 4000);
  };

  const tint = useSharedValue(0);
  const quiet = () => {
    setMode('idle');
    tint.value = withTiming(0, { duration: M.duration.medium });
  };
  const speech = useSpeech({
    onFinal: (text) => {
      quiet();
      h.talkSend();
      onSay(text);
    },
    onError: () => {
      quiet();
      showNote(O.barNothing);
    },
  });
  const c = useWaveCtl(speech.level);
  useWaveLoop(c, true);
  const w = useSharedValue(0);
  const hh = useSharedValue<number>(H);
  // The wave per mode (JS sets targets on changes only; the loop runs on the UI thread).
  React.useEffect(() => {
    const listening = mode === 'listening';
    c.mode.value = 1;
    c.listen.value = listening ? 1 : 0;
    c.breathe.value = listening ? 0 : 1;
    c.alphaT.value = listening ? 1 : mode === 'typing' ? 0 : 0.55;
    if (!listening) c.At.value = 1.5;
  }, [mode, c]);

  const begin = async (fingerDown: boolean) => {
    if (!speech.available()) return showNote(O.barUnavailable);
    if (!speech.hasPermission()) {
      // Android's prompt takes the touch, so listening then ends with a tap.
      setNote(O.barAskingMic);
      const ok = await speech.requestPermission();
      if (!ok) return showNote(O.barMicNeeded);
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
  const onPress = () => {
    if (mode === 'listening') return speech.stop();
    h.expand();
    setNote(null);
    setMode('typing');
  };
  const send = () => {
    const text = typed.trim();
    if (!text) return;
    h.talkSend();
    onSay(text);
  };

  const pill = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(tint.value, [0, 1], [t.colors.surfaceContainerHigh, t.colors.primaryContainer]) }));
  return (
    <Animated.View
      collapsable={false}
      style={[styles.pill, { marginHorizontal: B.sideMargin }, pill]}
      onLayout={(e) => {
        w.value = e.nativeEvent.layout.width;
        hh.value = e.nativeEvent.layout.height;
      }}
    >
      <BarWave c={c} w={w} h={hh} />
      {mode === 'typing' ? (
        <View style={[styles.row, { paddingLeft: t.space.xl, paddingRight: t.space.sm, gap: t.space.sm }]}>
          <TextInput
            autoFocus
            multiline
            submitBehavior="submit"
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={send}
            onBlur={() => !typed.trim() && setMode('idle')}
            placeholder={O.barPlaceholder}
            placeholderTextColor={t.colors.onSurfaceVariant}
            accessibilityLabel={O.wishTitle}
            returnKeyType="send"
            style={[t.type.body as object, styles.input, { color: t.colors.onSurface }]}
          />
          <Pressable onPress={send} disabled={!typed.trim()} accessibilityRole="button" accessibilityLabel={O.barSend} accessibilityState={{ disabled: !typed.trim() }} style={styles.send}>
            <MaterialCommunityIcons name="arrow-up-circle" size={32} color={typed.trim() ? t.colors.primary : t.colors.outline} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onLongPress={() => mode === 'idle' && void begin(true)}
          onPress={onPress}
          delayLongPress={B.holdToTalkAfter}
          accessibilityRole="button"
          accessibilityLabel={mode === 'listening' ? `${O.barListening}, ${O.barTapDone}` : `${O.barHold}, ${O.barOrType}`}
          style={{ paddingHorizontal: t.space.lg, paddingVertical: t.space.md, gap: t.space.xs }}
        >
          <View pointerEvents="none" style={[styles.row, { gap: t.space.md, minHeight: H - 2 * t.space.md }]}>
            {mode === 'listening' ? (
              <>
                <MaterialCommunityIcons name="microphone" size={22} color={t.colors.primary} />
                <Text variant="label" style={{ color: t.colors.primary, flex: 1 }}>
                  {O.barListening}
                </Text>
                <Text variant="small" color="onSurfaceVariant">
                  {speech.latched ? O.barTapDone : O.barLetGo}
                </Text>
              </>
            ) : (
              <>
                <WaveMark width={26} height={18} />
                <Text style={{ flex: 1 }} color={note ? 'onSurfaceVariant' : 'onSurface'} accessibilityLiveRegion="polite">
                  {note ?? `${O.barHold} ${O.barOrType}`}
                </Text>
              </>
            )}
          </View>
          {mode === 'listening' ? (
            <Text numberOfLines={3} style={{ color: t.colors.onPrimaryContainer, paddingBottom: t.space.xs }}>
              {speech.partial || O.barTalkNow}
            </Text>
          ) : null}
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'stretch', borderRadius: H / 2, minHeight: H, overflow: 'hidden', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: H },
  input: { flex: 1, maxHeight: 120, paddingVertical: 8, textAlignVertical: 'center' },
  send: { width: tokens.touch.min, height: tokens.touch.min, alignItems: 'center', justifyContent: 'center' },
});
