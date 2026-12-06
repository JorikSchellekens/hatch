// Hold to talk (SPEC 4.0, DESIGN 5.4): Android's SpeechRecognizer through
// modules/hatch-voice, listening until the hold ends. Partial words come back as React state (a few per
// second); the mic level goes straight into a shared value, so the wave can
// follow it on the UI thread without a React render per level event.
//
// Privacy: the words live in memory only (this hook's state and the bar's
// review). Nothing here logs or stores them.
import React from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { tokens } from '@hatch/kit';
import HatchVoice, { type ReleaseHow, type SpeechEvent } from '../../../modules/hatch-voice';
import { emptyHeard, heardOutcome, heardStep, heardText, type Heard } from './transcript';
import { voiceLook } from './voiceLook';

const L = tokens.wave.listening;
const V = voiceLook.level;

/** DESIGN 5.4: raw = clamp((rmsDb - floor) / (ceil - floor), 0, 1), level = raw ^ curve. */
export function levelFromRms(rmsDb: number): number {
  const raw = Math.min(1, Math.max(0, (rmsDb - L.floorDb) / (L.ceilDb - L.floorDb)));
  return Math.pow(raw, L.curve);
}

/** Feed mode: the same curve over dBFS measured by Hatch. */
export function levelFromDbfs(dbfs: number): number {
  const raw = Math.min(1, Math.max(0, (dbfs - V.floorDbfs) / (V.ceilDbfs - V.floorDbfs)));
  return Math.pow(raw, L.curve);
}

export type Speech = {
  /** A recognizer exists on this phone. */
  available(): boolean;
  hasPermission(): boolean;
  /** Shows the system prompt; true when allowed. */
  requestPermission(): Promise<boolean>;
  /** Starts a hold. held: the finger is down (lifting it ends the hold); otherwise a tap ends it. */
  start(held: boolean): boolean;
  /** The hold is ending: delivers everything heard to onFinal (or onError when nothing was heard). */
  stop(): void;
  /** Drops the hold: neither onFinal nor onError is called. */
  cancel(): void;
  /** A hold is running (until its `end`). */
  active(): boolean;
  /** The finger now, from the touch's own down and up times (native). null: not known here. */
  touch(): { down: boolean; heldMs: number } | null;
  /** Everything said so far in this hold, in order, the live words last. */
  partial: string;
  listening: boolean;
  /** The hold ends at the next tap (the finger was not down when it began). */
  latched: boolean;
  /** Mapped mic level 0..1, not smoothed (the wave smooths it). */
  level: SharedValue<number>;
};

let nextHoldId = 1;

/**
 * A hold listens until it ends, across pauses: the native module records once
 * and feeds each recognizer session (or restarts the recognizer at pauses),
 * and this joins the pieces (transcript.ts). Native also ends a hold by itself
 * when the finger lifts, the touch is cancelled, focus or the app goes away,
 * or at the 10 minute cap: onReleased says why, then onFinal/onError follow.
 */
export function useSpeech(
  opts: { onFinal?: (text: string) => void; onError?: (code: number) => void; onReleased?: (how: ReleaseHow) => void; language?: string | null } = {}
): Speech {
  const [partial, setPartial] = React.useState('');
  const [listening, setListening] = React.useState(false);
  const [latched, setLatched] = React.useState(false);
  const level = useSharedValue(0);
  const cb = React.useRef(opts);
  cb.current = opts;
  const heard = React.useRef<Heard>(emptyHeard());
  const cancelled = React.useRef(false);
  /** The hold in progress (0: none). Events of other holds are dropped. */
  const hold = React.useRef(0);
  const endCap = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = React.useCallback(() => {
    if (endCap.current) clearTimeout(endCap.current);
    endCap.current = null;
    hold.current = 0;
    level.value = 0;
    setListening(false);
    setLatched(false);
    if (cancelled.current) return;
    const out = heardOutcome(heard.current);
    heard.current = emptyHeard();
    if ('text' in out) cb.current.onFinal?.(out.text);
    else cb.current.onError?.(out.code);
  }, [level]);

  const stop = React.useCallback(() => {
    if (!hold.current || endCap.current) return;
    HatchVoice?.stop();
    const id = hold.current;
    endCap.current = setTimeout(() => {
      endCap.current = null;
      if (hold.current !== id) return;
      HatchVoice?.cancel();
      finish();
    }, voiceLook.timings.endCap);
  }, [finish]);

  React.useEffect(() => {
    if (!HatchVoice) return;
    const sub = HatchVoice.addListener('onSpeech', (e: SpeechEvent) => {
      if (!hold.current || e.id !== hold.current) return;
      switch (e.type) {
        case 'level':
          level.value = typeof e.dbfs === 'number' ? levelFromDbfs(e.dbfs) : levelFromRms(e.rmsDb ?? -100);
          return;
        case 'partial':
        case 'segment':
        case 'error':
          heard.current = heardStep(heard.current, e);
          setPartial(heardText(heard.current));
          return;
        case 'latched':
          setLatched(true);
          return;
        case 'released':
          // Native is already stopping; the JS cap makes sure onFinal comes.
          stop();
          cb.current.onReleased?.(e.how);
          return;
        case 'end':
          finish();
          return;
      }
    });
    return () => {
      sub.remove();
      if (hold.current) {
        cancelled.current = true;
        HatchVoice?.cancel();
      }
    };
  }, [level, finish, stop]);

  const available = React.useCallback(() => {
    try {
      return !!HatchVoice && HatchVoice.isAvailable();
    } catch {
      return false;
    }
  }, []);

  const hasPermission = React.useCallback(() => {
    try {
      return !!HatchVoice && HatchVoice.hasPermission();
    } catch {
      return false;
    }
  }, []);

  const requestPermission = React.useCallback(async () => {
    try {
      const r = await HatchVoice?.requestPermission();
      return !!r?.granted;
    } catch {
      return false;
    }
  }, []);

  const start = React.useCallback(
    (held: boolean) => {
      if (!HatchVoice) return false;
      if (endCap.current) clearTimeout(endCap.current);
      endCap.current = null;
      cancelled.current = false;
      heard.current = emptyHeard();
      hold.current = nextHoldId++;
      level.value = 0;
      setPartial('');
      setListening(true);
      setLatched(!held);
      const R = voiceLook.recognizer;
      HatchVoice.start({
        language: cb.current.language ?? null,
        id: hold.current,
        held,
        feed: R.feed,
        replayMs: R.replayMs,
        maxHoldMs: voiceLook.timings.maxHold,
        dictation: R.dictation,
        formatting: R.formatting,
        onDevice: R.onDevice,
      });
      return true;
    },
    [level]
  );

  const cancel = React.useCallback(() => {
    if (!hold.current) return;
    cancelled.current = true;
    HatchVoice?.cancel();
    finish(); // the native `end` that follows is for a hold that is over
  }, [finish]);

  const active = React.useCallback(() => hold.current !== 0, []);

  const touch = React.useCallback(() => {
    try {
      const t = HatchVoice?.touch?.();
      return t && t.known ? { down: t.down, heldMs: t.heldMs } : null;
    } catch {
      return null;
    }
  }, []);

  return { available, hasPermission, requestPermission, start, stop, cancel, active, touch, partial, listening, latched, level };
}
