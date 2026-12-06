// Hold to talk (SPEC 4.0, DESIGN 5.4): Android's SpeechRecognizer through
// modules/hatch-voice, listening until release. Partial words come back as React state (a few per
// second); the mic level goes straight into a shared value, so the wave can
// follow it on the UI thread without a React render per level event.
import React from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { tokens } from '@hatch/kit';
import HatchVoice, { type SpeechEvent } from '../../../modules/hatch-voice';
import { emptyHeard, heardOutcome, heardStep, heardText, type Heard } from './transcript';

const L = tokens.wave.listening;

/** DESIGN 5.4: raw = clamp((rmsDb - floor) / (ceil - floor), 0, 1), level = raw ^ curve. */
export function levelFromRms(rmsDb: number): number {
  const raw = Math.min(1, Math.max(0, (rmsDb - L.floorDb) / (L.ceilDb - L.floorDb)));
  return Math.pow(raw, L.curve);
}

export type Speech = {
  /** Starts listening. False when there is no recognizer or the mic is not allowed. */
  start(): Promise<boolean>;
  /** Release: stops and delivers everything heard in this hold to onFinal (or onError when nothing was heard). */
  stop(): void;
  /** Drops the hold: neither onFinal nor onError is called. */
  cancel(): void;
  /** Everything said so far in this hold, in order, the live words last. */
  partial: string;
  listening: boolean;
  /** Mapped mic level 0..1, not smoothed (the wave smooths it). */
  level: SharedValue<number>;
};

/** Release waits for the native `end` (which itself waits at most 1.5 s); past this, send what we have. */
const END_CAP_MS = 2500;
let nextHoldId = 1;

/**
 * A hold listens until release, across pauses: the native module starts a new
 * recognizer session (or segment) at every pause and this joins the pieces
 * (transcript.ts). Only stop (release) or cancel ends it.
 */
export function useSpeech(opts: { onFinal?: (text: string) => void; onError?: (code: number) => void; language?: string | null } = {}): Speech {
  const [partial, setPartial] = React.useState('');
  const [listening, setListening] = React.useState(false);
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
    if (cancelled.current) return;
    const out = heardOutcome(heard.current);
    if ('text' in out) cb.current.onFinal?.(out.text);
    else cb.current.onError?.(out.code);
  }, [level]);

  React.useEffect(() => {
    if (!HatchVoice) return;
    const sub = HatchVoice.addListener('onSpeech', (e: SpeechEvent) => {
      if (!hold.current || e.id !== hold.current) return;
      switch (e.type) {
        case 'level':
          level.value = levelFromRms(e.rmsDb);
          return;
        case 'partial':
        case 'segment':
        case 'error':
          heard.current = heardStep(heard.current, e);
          setPartial(heardText(heard.current));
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
  }, [level, finish]);

  const start = React.useCallback(async () => {
    if (!HatchVoice) return false;
    try {
      if (!HatchVoice.isAvailable()) return false;
      if (!HatchVoice.hasPermission()) {
        const r = await HatchVoice.requestPermission();
        if (!r?.granted) return false;
      }
    } catch {
      return false;
    }
    if (endCap.current) clearTimeout(endCap.current);
    endCap.current = null;
    cancelled.current = false;
    heard.current = emptyHeard();
    hold.current = nextHoldId++;
    level.value = 0;
    setPartial('');
    setListening(true);
    HatchVoice.start({ language: cb.current.language ?? null, id: hold.current });
    return true;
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
    }, END_CAP_MS);
  }, [finish]);

  const cancel = React.useCallback(() => {
    if (!hold.current) return;
    cancelled.current = true;
    HatchVoice?.cancel();
    finish(); // the native `end` that follows is for a hold that is over
  }, [finish]);

  return { start, stop, cancel, partial, listening, level };
}
