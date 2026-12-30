// Hold to talk: the microphone, the words as they come, and the look at them before they go
// (INTERACTION 4.4, 4.10). Which finger does it is usePress.ts; the rules are hold.ts.
import React from 'react';
import { AppState, Linking, type ScrollView } from 'react-native';
import { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { tokens, useHaptics } from '@hatch/kit';
import { S } from '../strings';
import type * as engine from '../engine/client';
import { interceptSubmit } from '../runtime/barSearch';
import HatchUpdate from '../../../modules/hatch-engine/update';
import { useWaveCtl } from './BarWave';
import { afterHold, HoldEnd, noteFor, pressCheck, reasonFromNative, type AfterHold, type EndReason, type VoiceNote } from './hold';
import { openNamed } from './open';
import { usePointAt } from './PointAt';
import { useSpeech } from './useSpeech';
import { voiceLook } from './voiceLook';

const B = tokens.bar;
const M = tokens.motion;
const VL = voiceLook;
/** Times the point-at hint has shown (INTERACTION 4.4 step 7: first 3 times only). */
let pointHintsShown = 0;

// Gesture modes, shared with the UI thread.
export const G_NONE = 0;
export const G_PENDING = 1; // finger down, not yet a hold
export const G_LISTEN = 2;
export const G_CANCEL = 3;
export const G_POINT = 4;
export const G_SWIPE = 5;
export const G_STOPTAP = 6; // a new touch while a hold is listening: a tap that stops it

export function useTalk({ appId, android, onHomeOptions, later, send, openTyping, setText, setResting }: {
  appId: string | null;
  android: boolean;
  onHomeOptions?: () => void;
  later(fn: () => void, ms: number): unknown;
  send(words: string, target?: engine.PointTarget | null): void;
  openTyping(kind?: 'plain' | 'point'): void;
  setText(words: string): void;
  setResting(on: boolean): void;
}) {
  const h = useHaptics();
  const [talk, setTalk] = React.useState<null | 'listen' | 'cancel' | 'point'>(null);
  const [flash, setFlash] = React.useState<string | null>(null);
  const [hint, setHint] = React.useState<string | null>(null);
  /** After a hold: the words, shown before sending (auto: a short countdown) or kept until the person chooses. */
  const [review, setReview] = React.useState<{ text: string; auto: boolean; waiting: boolean; target: engine.PointTarget | null } | null>(null);
  /** A one-line voice note (no mic, mic busy...); onPress when it can be acted on. */
  const [note, setNote] = React.useState<{ text: string; onPress?: () => void; needs?: boolean } | null>(null);
  const [voiceWordsH, setVoiceWordsH] = React.useState(0);
  const holdEnd = React.useRef(new HoldEnd());
  const after = React.useRef<AfterHold>({ kind: 'review', auto: true });
  const talkRef = React.useRef<null | 'listen' | 'cancel' | 'point'>(null);
  const pendingTarget = React.useRef<engine.PointTarget | null>(null);

  /** The hold ended on the native side by itself (an error, a lost mic): the bar leaves Listening too. */
  const endedUnderUs = () => {
    if (talkRef.current === null) return;
    if (holdEnd.current.end('systemCancel')) after.current = afterHold('systemCancel');
    endTalk();
  };
  const speech = useSpeech({
    onFinal: (words) => {
      endedUnderUs();
      const target = pendingTarget.current;
      pendingTarget.current = null;
      const a = after.current;
      if (a.kind === 'drop') {
        setReview(null);
        point.end(false);
        return;
      }
      // The words show in the pill: sent after a short countdown, or kept until the person chooses.
      setReview({ text: words, auto: a.auto, waiting: false, target });
    },
    onError: (code) => {
      endedUnderUs();
      setReview(null);
      // Pointed but said nothing: keep the outline and ask in words (INTERACTION 4.10 step 5).
      if (pendingTarget.current) {
        point.end(true);
        openTyping('point');
        return;
      }
      point.end(false);
      showNote(noteFor(code));
    },
    onReleased: (how) => finishHold(reasonFromNative(how, talkRef.current)),
  });
  const ctl = useWaveCtl(speech.level);
  const partialRef = React.useRef('');
  partialRef.current = speech.partial;
  const point = usePointAt(appId);
  const wordsScroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);

  const noteTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNote = (kind: VoiceNote | 'askingMic') => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = null;
    if (kind === 'didntCatch') {
      setFlash(VL.copy.didntCatch);
      later(() => setFlash(null), B.didntCatchFor);
      return;
    }
    const n =
      kind === 'askingMic'
        ? { text: VL.copy.askingMic, needs: true }
        : kind === 'micNeeded'
          ? { text: VL.copy.micNeeded, needs: true, onPress: () => Linking.openSettings().catch(() => {}) }
          : kind === 'unavailable'
            ? { text: VL.copy.unavailable, onPress: () => openTyping() }
            : { text: kind === 'micBusy' ? VL.copy.micBusy : kind === 'language' ? VL.copy.language : VL.copy.trouble };
    setNote(n);
    if (kind !== 'askingMic') noteTimer.current = setTimeout(() => setNote(null), VL.timings.noteFor);
  };
  const clearNote = () => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = null;
    setNote(null);
  };
  // Hatch just updated itself (SPEC 10): one quiet note, once, in the first bar that opens.
  React.useEffect(() => {
    let v: number | null = null;
    try {
      v = HatchUpdate?.takeUpdatedNote() ?? null;
    } catch {}
    if (!v) return;
    setNote({ text: S.barUpdated });
    noteTimer.current = setTimeout(() => setNote(null), VL.timings.noteFor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a hold: send the words, or open them in the typing field to change them.
  const sendReview = () => {
    if (!review || review.waiting) return;
    const r = review;
    setReview(null);
    point.end(false);
    if (r.target || android) return send(r.text, r.target);
    openNamed(r.text).then((opened) => opened || interceptSubmit(r.text, appId, 'voice') || send(r.text));
  };
  const editReview = () => {
    if (!review) return;
    const r = review;
    setReview(null);
    if (r.waiting) speech.cancel(); // the last words are not in yet: what is shown is what you get
    setText(r.text);
    if (r.target) point.end(true);
    openTyping(r.target ? 'point' : 'plain');
  };
  const reviewDrain = useSharedValue(1);
  React.useEffect(() => {
    if (!review || !review.auto || review.waiting) return;
    reviewDrain.value = 1;
    reviewDrain.value = withTiming(0, { duration: VL.timings.sendAfter, easing: Easing.linear });
    const id = setTimeout(sendReview, VL.timings.sendAfter);
    return () => clearTimeout(id);
  }, [review]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewDrainStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: reviewDrain.value }] }));

  const gMode = useSharedValue(G_NONE);
  const glowOn = useSharedValue(0);
  /** A hold is listening (UI-thread copy): a new touch on the pill is a tap that stops it. */
  const holdOn = useSharedValue(false);
  const silentHold = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const capTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSilent = () => {
    silentHold.current.forEach(clearTimeout);
    silentHold.current = [];
    setHint(null);
  };
  const setTalkState = (v: null | 'listen' | 'cancel' | 'point') => {
    talkRef.current = v;
    holdOn.value = v !== null;
    setTalk(v);
  };


  /**
   * Tap or hold, from the touch's own down and up times (hold.ts pressCheck),
   * not from when JS got here: a tap handled late by a busy JS thread still
   * types, and only a finger still down past holdToTalkAfter listens.
   */
  const checkPress = (waited: boolean) => {
    const step = pressCheck({ pending: gMode.value === G_PENDING, touch: speech.touch(), waited }, VL.timings.holdToTalkAfter);
    if (step.kind === 'wait') {
      later(() => checkPress(true), step.ms);
      return;
    }
    if (step.kind !== 'listen') return;
    gMode.value = G_LISTEN;
    beginListening(true);
  };

  /** held: the finger is down now. False after the permission prompt, or when the press ended before listening began. */
  const beginListening = async (held: boolean) => {
    if (!speech.available()) {
      if (held) gMode.value = G_SWIPE; // swallow the release
      showNote('unavailable');
      return;
    }
    if (!speech.hasPermission()) {
      // The system prompt takes the touch: listening starts after it, and a tap sends.
      gMode.value = G_SWIPE;
      showNote('askingMic');
      const ok = await speech.requestPermission();
      clearNote();
      if (!ok) {
        showNote('micNeeded');
        return;
      }
      held = false;
    }
    clearNote();
    setReview(null);
    holdEnd.current.begin();
    after.current = { kind: 'review', auto: true };
    h.talkStart();
    setResting(false);
    setTalkState('listen');
    glowOn.value = withTiming(1, { duration: M.duration.medium });
    pendingTarget.current = null;
    speech.start(held);
    // The native module caps a hold too; this ends the bar's side even if native never answers.
    if (capTimer.current) clearTimeout(capTimer.current);
    capTimer.current = setTimeout(() => finishHold('cap'), VL.timings.maxHold + 2000);
    if (!held) return;
    // Home: a silent hold opens home options (owner decision 4).
    if (appId === null && onHomeOptions) {
      silentHold.current.push(
        setTimeout(() => {
          if (!partialRef.current && talkRef.current) setHint(S.safeHint);
        }, B.safeHint),
        setTimeout(() => {
          if (partialRef.current || !talkRef.current || speech.latched) return;
          gMode.value = G_SWIPE; // swallow the release
          finishHold('safeMode');
          h.safeMode();
          onHomeOptions();
        }, B.safeModeHold)
      );
    } else if (pointHintsShown < B.pointHintTimes) {
      silentHold.current.push(
        setTimeout(() => {
          if (partialRef.current || !talkRef.current) return;
          pointHintsShown++;
          setHint(S.pointHint);
        }, B.pointHintAfter)
      );
    }
  };
  const endTalk = () => {
    clearSilent();
    if (capTimer.current) clearTimeout(capTimer.current);
    capTimer.current = null;
    setTalkState(null);
    glowOn.value = withTiming(0, { duration: M.duration.short });
  };

  /** Every end path of a hold comes here (hold.ts); only the first one counts. */
  const finishHold = (reason: EndReason) => {
    if (!holdEnd.current.end(reason)) return;
    const talkWas = talkRef.current;
    const a = afterHold(reason);
    after.current = a;
    endTalk();
    if (a.kind === 'drop') {
      speech.cancel();
      point.end(false);
      pendingTarget.current = null;
      return;
    }
    h.talkSend();
    if (talkWas === 'point') pendingTarget.current = point.pointed();
    if (speech.active()) {
      // The last words are on their way (at most a couple of seconds): show what we have now.
      setReview({ text: partialRef.current, auto: a.auto, waiting: true, target: pendingTarget.current });
      speech.stop();
    } else if (pendingTarget.current) {
      point.end(true);
      openTyping('point');
    } else point.end(false);
  };

  // The app leaves the screen: the hold ends (native ends it too), the words wait for a choice.
  const finishRef = React.useRef(finishHold);
  finishRef.current = finishHold;
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && talkRef.current) finishRef.current('background');
    });
    return () => sub.remove();
  }, []);

  const jsPoint = () => {
    setTalkState('point');
    setHint(null);
    glowOn.value = withTiming(0, { duration: M.duration.short });
    point.start();
  };
  const jsCancel = (on: boolean) => {
    if (talkRef.current === null) return;
    setTalkState(on ? 'cancel' : gMode.value === G_POINT ? 'point' : 'listen');
  };
  return {
    talk, flash, hint, review, note, speech, ctl, point, wordsScroll, setVoiceWordsH, voiceWordsH, reviewDrainStyle,
    sendReview, editReview, beginListening, finishHold, checkPress, jsPoint, jsCancel, talkRef, holdEnd, gMode, glowOn, holdOn,
  };
}
export type Talk = ReturnType<typeof useTalk>;
