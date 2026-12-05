// Hold to talk (SPEC 4.0, DESIGN 5.4): Android's SpeechRecognizer through
// modules/hatch-voice. Partial words come back as React state (a few per
// second); the mic level goes straight into a shared value, so the wave can
// follow it on the UI thread without a React render per level event.
import React from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { tokens } from '@hatch/kit';
import HatchVoice, { type SpeechEvent } from '../../../modules/hatch-voice';

const L = tokens.wave.listening;

/** DESIGN 5.4: raw = clamp((rmsDb - floor) / (ceil - floor), 0, 1), level = raw ^ curve. */
export function levelFromRms(rmsDb: number): number {
  const raw = Math.min(1, Math.max(0, (rmsDb - L.floorDb) / (L.ceilDb - L.floorDb)));
  return Math.pow(raw, L.curve);
}

export type Speech = {
  /** Starts listening. False when there is no recognizer or the mic is not allowed. */
  start(): Promise<boolean>;
  /** Stops and delivers what was heard to onFinal (or onError when nothing was heard). */
  stop(): void;
  /** Drops the utterance: neither onFinal nor onError is called. */
  cancel(): void;
  /** Live partial words. */
  partial: string;
  listening: boolean;
  /** Mapped mic level 0..1, not smoothed (the wave smooths it). */
  level: SharedValue<number>;
};

export function useSpeech(opts: { onFinal?: (text: string) => void; onError?: (code: number) => void; language?: string | null } = {}): Speech {
  const [partial, setPartial] = React.useState('');
  const [listening, setListening] = React.useState(false);
  const level = useSharedValue(0);
  const cb = React.useRef(opts);
  cb.current = opts;
  // Partial words seen so far: some recognizers return an empty final after good partials.
  const lastPartial = React.useRef('');
  const cancelled = React.useRef(false);
  const active = React.useRef(false);

  React.useEffect(() => {
    if (!HatchVoice) return;
    const sub = HatchVoice.addListener('onSpeech', (e: SpeechEvent) => {
      if (!active.current) return;
      switch (e.type) {
        case 'level':
          level.value = levelFromRms(e.rmsDb);
          return;
        case 'partial':
          lastPartial.current = e.text;
          setPartial(e.text);
          return;
        case 'final': {
          const text = (e.text || lastPartial.current).trim();
          if (cancelled.current) return;
          if (text) cb.current.onFinal?.(text);
          else cb.current.onError?.(7); // ERROR_NO_MATCH
          return;
        }
        case 'error': {
          if (cancelled.current) return;
          // A stop after good partials can still end in "no match": keep the words.
          const text = lastPartial.current.trim();
          if (text) cb.current.onFinal?.(text);
          else cb.current.onError?.(e.code);
          return;
        }
        case 'end':
          active.current = false;
          level.value = 0;
          setListening(false);
          return;
      }
    });
    return () => {
      sub.remove();
      if (active.current) HatchVoice?.cancel();
    };
  }, [level]);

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
    cancelled.current = false;
    lastPartial.current = '';
    active.current = true;
    level.value = 0;
    setPartial('');
    setListening(true);
    HatchVoice.start({ language: cb.current.language ?? null });
    return true;
  }, [level]);

  const stop = React.useCallback(() => {
    if (active.current) HatchVoice?.stop();
  }, []);

  const cancel = React.useCallback(() => {
    if (!active.current) return;
    cancelled.current = true;
    HatchVoice?.cancel();
  }, []);

  return { start, stop, cancel, partial, listening, level };
}
