// Voice in any text field Hatch owns (owner 2026-12-08: "voice available at all
// times, including in the conversation sheet's reply box"). Same recognizer as
// hold to talk (modules/hatch-voice through useSpeech); the rules are in
// dictateRules.ts.
//
// Tap the mic: the words appear in the field while you talk; the next tap
// anywhere (the mic again, or send) stops. Hold the mic: talk, let go, and it
// sends after the bar's short countdown (a thin line drains; touch the field to
// stop it and change the words).
//
// Privacy: the words live in memory and in the field only, as with the bar.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon, IconButton, useHaptics, useTheme } from '@hatch/kit';
import { useSpeech } from './useSpeech';
import { noteFor } from './hold';
import { voiceLook } from './voiceLook';
import { afterDictation, joinWords, type DictateMode } from './dictateRules';
import { S } from '../strings';

const VL = voiceLook;

export type Dictation = {
  /** What the field shows: the text, with the words heard so far while listening. */
  value: string;
  listening: boolean;
  /** Hold to talk let go: sending soon (the drain line shows). */
  countdown: boolean;
  /** The field's onChangeText: typing stops listening and the countdown, and keeps what is shown. */
  onChangeText(v: string): void;
  /** The field was touched: no sending by itself; the words wait for the person. */
  hold(): void;
  /** Send now; while listening, send once the last words are in. */
  send(): void;
  /** The field went away: stop listening and sending, keep nothing new. */
  cancel(): void;
  /** Mic button for the field's trail. */
  mic: React.ReactNode;
  /** The countdown line for the bottom of the field (absolute, full width). */
  drain: React.ReactNode;
};

export function useDictation({ text, setText, onSend, onNote }: { text: string; setText: (v: string) => void; onSend: (text: string) => void; onNote: (line: string) => void }): Dictation {
  const t = useTheme();
  const h = useHaptics();
  const mode = React.useRef<DictateMode>('field');
  const sendAsked = React.useRef(false);
  const textRef = React.useRef(text);
  textRef.current = text;
  const [countdown, setCountdown] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const drainV = useSharedValue(1);
  const stopCountdown = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    cancelAnimation(drainV);
    setCountdown(false);
  }, [drainV]);
  React.useEffect(() => stopCountdown, [stopCountdown]);

  const done = (next: string) => {
    const r = afterDictation(mode.current, sendAsked.current, next);
    sendAsked.current = false;
    if (r === 'send') return onSend(next);
    if (r !== 'countdown') return;
    setCountdown(true);
    drainV.value = 1;
    drainV.value = withTiming(0, { duration: VL.timings.sendAfter, easing: Easing.linear });
    timer.current = setTimeout(() => {
      timer.current = null;
      setCountdown(false);
      if (textRef.current.trim()) onSend(textRef.current);
    }, VL.timings.sendAfter);
  };

  const speech = useSpeech({
    onFinal: (words) => {
      const next = joinWords(textRef.current, words);
      setText(next);
      done(next);
    },
    onError: (code) => {
      const kind = noteFor(code);
      // Send was pressed with words already typed: they still go.
      if (sendAsked.current && textRef.current.trim()) {
        sendAsked.current = false;
        return onSend(textRef.current);
      }
      sendAsked.current = false;
      onNote(kind === 'didntCatch' ? VL.copy.didntCatch : kind === 'micNeeded' ? S.voiceMicField : kind === 'micBusy' ? VL.copy.micBusy : kind === 'language' ? VL.copy.language : kind === 'unavailable' ? S.voiceUnavailableField : VL.copy.trouble);
    },
  });

  const begin = async (held: boolean) => {
    if (!speech.available()) return onNote(S.voiceUnavailableField);
    if (!speech.hasPermission()) {
      const ok = await speech.requestPermission();
      if (!ok) return onNote(S.voiceMicField);
      held = false; // the system prompt took the finger: a tap ends it
    }
    stopCountdown();
    sendAsked.current = false;
    mode.current = held ? 'hold' : 'field';
    h.talkStart();
    speech.start(held);
  };
  const stop = () => {
    if (!speech.listening) return;
    h.talkSend();
    speech.stop();
  };

  // The mic's halo follows the voice, smoothed on the UI thread.
  const lvl = useDerivedValue(() => withTiming(speech.level.value, { duration: 120 }));
  const halo = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.45 * lvl.value }] }));
  const drainStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: drainV.value }] }));

  const mic = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={speech.listening ? S.voiceFieldStop : S.voiceFieldMic}
      accessibilityState={{ selected: speech.listening }}
      onPress={() => (speech.listening ? stop() : begin(false))}
      onLongPress={() => !speech.listening && begin(true)}
      delayLongPress={VL.timings.holdToTalkAfter}
      hitSlop={4}
      style={styles.mic}
    >
      {speech.listening ? <Animated.View style={[styles.halo, { backgroundColor: t.colors.primaryContainer }, halo]} /> : null}
      <Icon name="microphone" size={22} color={speech.listening ? 'primary' : 'onSurfaceVariant'} />
    </Pressable>
  );
  const drain = countdown ? <Animated.View pointerEvents="none" style={[styles.drain, { backgroundColor: t.colors.primary }, drainStyle]} /> : null;

  return {
    value: speech.listening ? joinWords(text, speech.partial) : text,
    listening: speech.listening,
    countdown,
    onChangeText: (v) => {
      if (speech.listening) speech.cancel();
      sendAsked.current = false;
      stopCountdown();
      setText(v);
    },
    hold: stopCountdown,
    send: () => {
      if (speech.listening) {
        sendAsked.current = true;
        stop();
        return;
      }
      stopCountdown();
      if (textRef.current.trim()) onSend(textRef.current);
    },
    cancel: () => {
      // Send was pressed (the keyboard closing with it): the mic is already stopping and the words still go.
      if (sendAsked.current) return;
      if (speech.listening) speech.cancel();
      sendAsked.current = false;
      stopCountdown();
    },
    mic,
    drain,
  };
}

const styles = StyleSheet.create({
  mic: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 36, height: 36, borderRadius: 18 },
  trail: { flexDirection: 'row', alignItems: 'center' },
  drain: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, opacity: 0.6, transformOrigin: 'left' },
});

/** A field's trail: the mic always, and send once there is something to send. */
export function FieldTrail({ d, canSend, sendLabel }: { d: Dictation; canSend: boolean; sendLabel: string }) {
  return (
    <View style={styles.trail}>
      {d.mic}
      {canSend ? <IconButton icon="arrow-up" variant="filled" onPress={d.send} accessibilityLabel={sendLabel} /> : null}
    </View>
  );
}
