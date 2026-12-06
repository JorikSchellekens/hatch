// Hold to talk and crisp haptics (modules/hatch-voice, Kotlin). Host-only:
// mini-apps do not get this module.
import { NativeModule, requireOptionalNativeModule } from 'expo';

/** Why native ended a hold by itself: finger up, system cancel, a tap (latched), focus lost, backgrounded, the safety cap. */
export type ReleaseHow = 'up' | 'cancel' | 'tap' | 'focus' | 'background' | 'cap';

/**
 * One hold (press to release) is one or more recognizer sessions; every event
 * carries the `id` passed to start. `partial`: the piece being heard now.
 * `segment`: a finished piece (empty text: nothing heard in it). `released`:
 * native saw the hold end (the last piece and `end` follow). `latched`: the
 * finger was already up at start, so a tap ends this hold. `mode`: feed (Hatch
 * records, no gaps) or mic (the recognizer records). `error`: the hold cannot
 * go on. `end`: always the last event of a hold.
 */
export type SpeechEvent = { id?: number | null } & (
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'segment'; text: string }
  /** rmsDb from the recognizer (mic mode) or dbfs measured by Hatch (feed mode). */
  | { type: 'level'; rmsDb?: number; dbfs?: number }
  | { type: 'released'; how: ReleaseHow }
  | { type: 'latched' }
  | { type: 'mode'; mode: 'feed' | 'mic' }
  /** SpeechRecognizer error codes: 9 no permission, 3 audio, 12/13 language, -1 no recognizer. */
  | { type: 'error'; code: number; message: string }
  | { type: 'end' }
);

export type StartOptions = {
  language?: string | null;
  id?: number;
  /** True: the finger is down and lifting it ends the hold. False: latched, the next tap ends it. */
  held?: boolean;
  /** Record once and feed the recognizer (Android 13+), so restarts lose nothing. */
  feed?: boolean;
  /** Audio replayed into each new session, ms (0..1000). */
  replayMs?: number;
  /** Safety cap, ms (10 s .. 10 min). */
  maxHoldMs?: number;
  /** Ask Google's recognizer for dictation rather than a search query. */
  dictation?: boolean;
  /** RecognizerIntent.EXTRA_ENABLE_FORMATTING. */
  formatting?: 'quality' | 'latency' | null;
  /** SpeechRecognizer.createOnDeviceSpeechRecognizer instead of the default service. */
  onDevice?: boolean;
};

type Events = { onSpeech(e: SpeechEvent): void };

/**
 * The finger as the window saw it, from the MotionEvents' own down and up
 * times (not from when JS got to it). known: false until a touch was seen.
 * heldMs: down to now while down, down to up once lifted.
 */
export type TouchNow = { known: boolean; down: boolean; heldMs: number };

declare class HatchVoiceNative extends NativeModule<Events> {
  isAvailable(): boolean;
  hasPermission(): boolean;
  requestPermission(): Promise<{ granted: boolean; status: string }>;
  /** Listens until the hold ends (see ReleaseHow), stop or cancel, across pauses. */
  start(opts: StartOptions | null): void;
  /** Release: the last piece comes as `segment`, then `end` (within 2 s). */
  stop(): void;
  /** Drops the hold: just `end`. */
  cancel(): void;
  /** The last press at the window (see TouchNow). Older builds lack it. */
  touch?(): TouchNow;
  /** Plays HapticFeedbackConstants.<name>; false when this phone lacks the constant. */
  performHaptic(name: string): boolean;
}

/** SpeechRecognizer.ERROR_SPEECH_TIMEOUT (6) and ERROR_NO_MATCH (7): nothing was heard. */
export const NOTHING_HEARD = new Set([6, 7]);

export default requireOptionalNativeModule<HatchVoiceNative>('HatchVoice');
