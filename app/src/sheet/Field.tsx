// The field: the lower edge of the sheet at every height, and what is said while Hatch works. The bar
// (bar/HatchBar.tsx) decides what it says; this is how it looks. Its width never changes, so nothing
// is laid out while the sheet moves: the ends slide 6 dp apart instead.
import React from 'react';
import { Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';
import { Icon, Text, WaveMark, useHaptics } from '@hatch/kit';
import type { Dictation } from '../bar/Dictate';
import { S } from '../strings';
import { withAlpha } from '../bar/restScrim';
import { FIELD, SPRINGS, spring } from './motion';
import { useSheetInk } from './ink';
import { useSheetDrag } from './SheetArea';
import { sheetMotion } from './state';

/** Letters in the field: 16.5 on 22. */
export const FIELD_TEXT = { fontSize: 16.5, lineHeight: FIELD.line, letterSpacing: -0.18, fontWeight: '400' as const, includeFontPadding: false, textAlignVertical: 'center' as const, padding: 0 };
const APART = FIELD.margin - FIELD.open;

/** Lets the finger take the sheet by the field. */
export function FieldDrag({ on, held, beside, onDown, children }: { on: boolean; held: SharedValue<boolean>; beside: PanGesture; onDown?: () => void; children: React.ReactElement }) {
  return <GestureDetector gesture={useSheetDrag({ on, held, beside, onDown })}>{children}</GestureDetector>;
}

/** Mark, words, and at the end what you can do about them. `one`: the height of a line of it. */
export function FieldRow({ one, onMark, children, end }: { one: number; onMark?: () => void; children: React.ReactNode; end?: React.ReactNode }) {
  const { ink } = useSheetInk();
  const m = sheetMotion();
  const left = useAnimatedStyle(() => ({ transform: [{ translateX: -APART * Math.min(1, m.open.value) }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ translateX: APART * Math.min(1, m.open.value) }] }));
  const mark = <WaveMark width={24} height={18} color={ink} />;
  return (
    <View collapsable={false} style={styles.row}>
      <Animated.View style={[styles.left, left]}>
        <Pressable disabled={!onMark} onPress={onMark} accessible={!!onMark} accessibilityRole="button" accessibilityLabel={S.sheetTalk} style={[styles.mark, { height: one }]}>
          {mark}
        </Pressable>
        <View style={styles.words}>{children}</View>
      </Animated.View>
      <Animated.View style={[styles.end, { height: one }, right]}>{end}</Animated.View>
    </View>
  );
}

/** What Enter does, said on the button. */
export function Verb({ word, onPress }: { word: string; onPress: () => void }) {
  const { button, onButton } = useSheetInk();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={word} onPress={onPress} hitSlop={{ top: 8, bottom: 8, right: 8 }} style={({ pressed }) => [styles.verb, { backgroundColor: button, opacity: pressed ? 0.8 : 1 }]}>
      <Text style={{ color: onButton, fontSize: 14.5, lineHeight: 20, fontWeight: '600', letterSpacing: -0.12 }}>{word}</Text>
    </Pressable>
  );
}

/** Only what you made. Stands beside the microphone while the whole list is up. */
export function Yours({ on, shown, onPress }: { on: boolean; shown: boolean; onPress: () => void }) {
  const { ink, button, onButton, quiet } = useSheetInk();
  const h = useHaptics();
  const m = sheetMotion();
  const a = useSharedValue(shown ? 1 : 0);
  React.useEffect(() => {
    a.value = withSpring(shown ? 1 : 0, spring(SPRINGS.in[0], 1));
  }, [shown, a]);
  const style = useAnimatedStyle(() => ({ opacity: a.value * Math.max(0, m.full.value * 2 - 1) }));
  return (
    <Animated.View style={style} pointerEvents={shown ? 'auto' : 'none'} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}>
      <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={S.sheetYoursA11y} hitSlop={{ top: 8, bottom: 8 }} onPress={() => (h.toggle(), onPress())} style={[styles.yours, { backgroundColor: on ? button : quiet }]}>
        <Text style={{ color: on ? onButton : ink, fontSize: 14, lineHeight: 20, fontWeight: '500' }}>{S.sheetYours}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function Mic({ onPress }: { onPress: () => void }) {
  const { ink } = useSheetInk();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={S.voiceFieldMic} onPress={onPress} style={styles.mic}>
      <Icon name="microphone-outline" size={24} color={ink as never} />
    </Pressable>
  );
}

/** Where you type. `rest`: how the name goes on that Enter would open. */
export function FieldInput({ input, d, rest, placeholder, selected, onLines, onBlur }: {
  input: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  d: Dictation;
  rest: string;
  placeholder: string;
  /** Words that came back are selected: typing replaces them. */
  selected: boolean;
  onLines: (n: number) => void;
  onBlur: () => void;
}) {
  const { ink, soft } = useSheetInk();
  const { fontScale } = useWindowDimensions();
  return (
    <View>
      {rest ? (
        <Text pointerEvents="none" numberOfLines={1} importantForAccessibility="no" style={[styles.rest, FIELD_TEXT, { color: 'transparent' }]}>
          {d.value}
          <Text style={[FIELD_TEXT, { color: soft }]}>{rest}</Text>
        </Text>
      ) : null}
      <TextInput
        ref={input}
        value={d.value}
        onChangeText={(v) => d.onChangeText(v.replace(/\n/g, ' '))}
        onPressIn={d.hold}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={withAlpha(ink, 0.8)}
        selectionColor={ink}
        style={[FIELD_TEXT, { color: ink, maxHeight: FIELD.lines * FIELD.line * fontScale }]}
        multiline
        submitBehavior="submit"
        returnKeyType="go"
        onSubmitEditing={d.send}
        onContentSizeChange={(e) => onLines(Math.round(e.nativeEvent.contentSize.height / (FIELD.line * fontScale)))}
        autoFocus
        selectTextOnFocus={selected}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignSelf: 'stretch' },
  left: { flex: 1, flexDirection: 'row' },
  mark: { width: 54, paddingLeft: 18, justifyContent: 'center' },
  words: { flex: 1, justifyContent: 'center' },
  end: { flexDirection: 'row', alignItems: 'center' },
  verb: { minWidth: 68, height: 40, paddingHorizontal: 16, borderRadius: 20, marginLeft: 8, marginRight: 8, alignItems: 'center', justifyContent: 'center' },
  yours: { height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center' },
  mic: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  rest: { position: 'absolute', left: 0, right: 0, top: 0 },
});
