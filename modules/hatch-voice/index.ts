// Hold to talk and crisp haptics (modules/hatch-voice, Kotlin). Host-only:
// mini-apps do not get this module.
import { NativeModule, requireOptionalNativeModule } from 'expo';

export type SpeechEvent =
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'level'; rmsDb: number }
  /** SpeechRecognizer error codes: 7 no match, 6 speech timeout, 9 no permission, -1 no recognizer. */
  | { type: 'error'; code: number; message: string }
  | { type: 'end' };

type Events = { onSpeech(e: SpeechEvent): void };

declare class HatchVoiceNative extends NativeModule<Events> {
  isAvailable(): boolean;
  hasPermission(): boolean;
  requestPermission(): Promise<{ granted: boolean; status: string }>;
  start(opts: { language?: string | null } | null): void;
  stop(): void;
  cancel(): void;
  /** Plays HapticFeedbackConstants.<name>; false when this phone lacks the constant. */
  performHaptic(name: string): boolean;
}

/** SpeechRecognizer.ERROR_SPEECH_TIMEOUT (6) and ERROR_NO_MATCH (7): nothing was heard. */
export const NOTHING_HEARD = new Set([6, 7]);

export default requireOptionalNativeModule<HatchVoiceNative>('HatchVoice');
