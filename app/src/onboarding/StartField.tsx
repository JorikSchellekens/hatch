// The field at the foot of the first minute's sheet: home's field in looks (sheet/Field.tsx), with words that
// go to the step it stands under. Not the Hatch bar: there is no engine and no home yet for it to talk to.
import React from 'react';
import { Keyboard, Pressable, StyleSheet, View, useWindowDimensions, type TextInput } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, useKeyboardInset, useKeyboardRide, useTheme, tokens } from '@hatch/kit';
import { useDictation } from '../bar/Dictate';
import { withAlpha } from '../bar/withAlpha';
import { voiceLook } from '../bar/voiceLook';
import { barGlass, useGlassOn } from '../glass/barGlass';
import { FieldInput, FieldRow, FIELD_TEXT, Question, Verb } from '../sheet/Field';
import { useSheetInk } from '../sheet/ink';
import { FIELD, fieldHeight, smooth } from '../sheet/motion';
import { sheetMotion } from '../sheet/state';
import { S } from '../strings';
import { useHatchUi } from '../ui/useHatchUi';

export type FieldWords = {
  placeholder: string;
  verb: string;
  words: string;
  onWords(words: string): void;
  onSay(words: string): void;
  /** A new number opens the keyboard on it: the words came back to be changed. */
  ask?: number;
};

export default function StartField({ placeholder, verb, words, onWords, onSay, ask = 0, onKeys }: FieldWords & { onKeys(height: number): void }) {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { size } = useHatchUi().bar;
  const { ink } = useSheetInk();
  const t = useTheme();
  const glass = useGlassOn();
  const m = sheetMotion();
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const [typing, setTyping] = React.useState(false);
  const [lines, setLines] = React.useState(1);
  const [kb, probe] = useKeyboardInset('first minute', () => setTyping(false));
  React.useEffect(() => onKeys(kb), [kb]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (ask) setTyping(true);
  }, [ask]);

  const [note, setNote] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), voiceLook.timings.noteFor);
    return () => clearTimeout(id);
  }, [note]);
  const dict = useDictation({
    text: words,
    setText: onWords,
    onNote: setNote,
    onSend: (said) => {
      if (!said.trim()) return;
      Keyboard.dismiss();
      setTyping(false);
      onSay(said.trim());
    },
  });
  const said = dict.value;
  React.useEffect(() => {
    if (!said) setLines(1);
  }, [said]);

  const one = fieldHeight(size, fontScale);
  const tall = fieldHeight(size, fontScale, lines);
  const wide = Math.min(1, size) * (width - 2 * FIELD.margin);
  const ride = useKeyboardRide(kb > 0 ? kb + FIELD.keys : insets.bottom + FIELD.gap);
  const h = useSharedValue(tall);
  React.useEffect(() => {
    h.value = withSpring(tall, tokens.motion.spring.settle);
  }, [tall, h]);
  const { pill } = barGlass();
  useAnimatedReaction(() => [width / 2, height - ride.value - h.value / 2, wide, h.value, one / 2], (now) => {
    pill.value = now;
  }, [width, height, wide, one]);
  const place = useAnimatedStyle(() => ({ height: h.value, transform: [{ translateY: -ride.value }] }));
  // On its way up and down again the solid field has a ground of its own; the sheet's takes over.
  const ground = useAnimatedStyle(() => ({ opacity: glass ? 0 : 1 - smooth(0, 0.12, m.open.value), borderRadius: one / 2 }), [glass, one]);

  return (
    <>
      {probe}
      <Animated.View collapsable={false} style={[styles.field, { left: (width - wide) / 2, width: wide }, place]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.surfaceContainer }, ground]} />
        <FieldRow one={one} end={said.trim() && !dict.listening ? <Verb word={verb} onPress={dict.send} /> : dict.mic}>
          {typing ? (
            <FieldInput one={one} input={input} d={dict} rest="" placeholder={dict.listening ? S.voiceFieldListening : note ?? placeholder} selected={false} onLines={setLines} onBlur={() => undefined} />
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel={said || placeholder} onPress={() => setTyping(true)} style={[styles.words, { minHeight: one }]}>
              {said ? <Text numberOfLines={lines} maxFontSizeMultiplier={FIELD.largest} style={[FIELD_TEXT, { color: ink }]}>{said}</Text> : <Question words={dict.listening ? S.voiceFieldListening : note ?? placeholder} one={one} first={wide - FIELD.mark - FIELD.height} color={withAlpha(ink, 0.8)} />}
            </Pressable>
          )}
          {dict.drain}
        </FieldRow>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  field: { position: 'absolute', bottom: 0 },
  words: { justifyContent: 'center' },
});
