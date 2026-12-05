// Spoken replies (SPEC 4.0, COPY settings.bar.spoken): Android's own
// text-to-speech through expo-speech. Off by default; the choice is kept in
// Hatch's private storage (expo-secure-store), never on /sdcard.
import * as Speech from 'expo-speech';
import * as SecureStore from 'expo-secure-store';

const KEY = 'hatch.spokenReplies';
let cached: boolean | null = null;

export function getSpokenReplies(): boolean {
  if (cached !== null) return cached;
  try {
    cached = SecureStore.getItem(KEY) === '1';
  } catch {
    cached = false;
  }
  return cached;
}

export function setSpokenReplies(on: boolean) {
  cached = on;
  try {
    SecureStore.setItem(KEY, on ? '1' : '0');
  } catch {}
  if (!on) Speech.stop().catch(() => {});
}

/** Says Claude's one-line reply out loud, only when spoken replies are on. */
export function speakReply(text: string) {
  const t = text.trim();
  if (!t || !getSpokenReplies()) return;
  Speech.stop()
    .catch(() => {})
    .then(() => Speech.speak(t));
}

export function stopSpeaking() {
  Speech.stop().catch(() => {});
}
