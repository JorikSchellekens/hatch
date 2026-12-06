// Hold to talk and crisp haptics (modules/hatch-voice, Kotlin). Host-only:
// mini-apps do not get this module.
import { NativeModule, requireOptionalNativeModule } from 'expo';

/**
 * One hold (press to release) is one or more recognizer sessions; every event
 * carries the `id` passed to start. `partial`: the piece being heard now.
 * `segment`: a finished piece (empty text: nothing heard in it). `error`: the
 * hold cannot go on. `end`: always the last event of a hold.
 */
export type SpeechEvent = { id?: number | null } & (
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'segment'; text: string }
  | { type: 'level'; rmsDb: number }
  /** SpeechRecognizer error codes: 9 no permission, 3 audio, 12/13 language, -1 no recognizer. */
  | { type: 'error'; code: number; message: string }
  | { type: 'end' }
);

type Events = { onSpeech(e: SpeechEvent): void };

declare class HatchVoiceNative extends NativeModule<Events> {
  isAvailable(): boolean;
  hasPermission(): boolean;
  requestPermission(): Promise<{ granted: boolean; status: string }>;
  /** Listens until stop or cancel, across pauses. */
  start(opts: { language?: string | null; id?: number } | null): void;
  /** Release: the last piece comes as `segment`, then `end` (within 1.5 s). */
  stop(): void;
  /** Drops the hold: just `end`. */
  cancel(): void;
  /** Plays HapticFeedbackConstants.<name>; false when this phone lacks the constant. */
  performHaptic(name: string): boolean;
}

/** SpeechRecognizer.ERROR_SPEECH_TIMEOUT (6) and ERROR_NO_MATCH (7): nothing was heard. */
export const NOTHING_HEARD = new Set([6, 7]);

export default requireOptionalNativeModule<HatchVoiceNative>('HatchVoice');
