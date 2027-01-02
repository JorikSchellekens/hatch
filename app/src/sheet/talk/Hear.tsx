// While you talk: your words, large, over the field, and what sends them. The bar (bar/HatchBar.tsx) says what is heard.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { S } from '../../strings';
import { definePage } from '../page';
import { Say } from '../parts';
import { Stack } from './Stack';

export type Heard = {
  words: string;
  /** Instead of words, before there are any. */
  hint: string | null;
  /** What happens next. */
  small: string;
  /** Said, and about to go: a touch on the words changes them. */
  onWords?: () => void;
};

let heard: Heard = { words: '', hint: null, small: '' };
const listeners = new Set<() => void>();
export function setHeard(next: Heard) {
  if (next.words === heard.words && next.hint === heard.hint && next.small === heard.small && next.onWords === heard.onWords) return;
  heard = next;
  listeners.forEach((l) => l());
}

const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

function Body() {
  const { words, hint, small, onWords } = React.useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => heard);
  return (
    <Stack>
      <Pressable disabled={!onWords} onPress={onWords} accessibilityRole={onWords ? 'button' : undefined} accessibilityLabel={onWords ? S.voiceReviewA11y : undefined} accessibilityHint={words} style={styles.hear}>
        <Say kind="ask" soft={!words}>{words ? cap(words) : hint ?? S.voiceTalkNow}</Say>
        <View accessibilityLiveRegion="polite"><Say kind="second" soft>{small}</Say></View>
      </Pressable>
    </Stack>
  );
}

const styles = StyleSheet.create({ hear: { minHeight: 150, justifyContent: 'flex-end', gap: 14, paddingBottom: 6 } });

export default definePage<object>({ name: 'hear', foot: true, field: () => ({ placeholder: S.voiceListening }), Body });
