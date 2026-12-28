// Which hidden apps give their screen back when the phone is short of memory, and
// when (native: MemoryCare.kt says it is). A put-away app keeps running code and
// every state; its views, pictures and effects go, and it is drawn again where the
// person was (kit keep.tsx rest and wake). Anything that could be lost by that, or
// that cannot be told, keeps the app as it is.
// Pure (no react-native), so it runs under `bun test`.
import { busyUntil, typedIn } from '../../../packages/kit/src/busy';
import { hasTimers } from './resources';

/** Hidden less than this: the person may be on the way back, and what they started may still be settling. */
export const HIDDEN_MS = 60_000;

/** Libraries that only draw, or answer at once. With any other (sound, camera, files, web pages) the app stays. */
const STILL = new Set([
  'react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-native', 'react-native-paper', 'react-native-reanimated', 'react-native-worklets',
  'react-native-gesture-handler', '@shopify/react-native-skia', 'react-native-svg', 'react-native-safe-area-context', 'react-native-screens',
  '@react-navigation/native', '@react-navigation/native-stack', '@react-navigation/bottom-tabs', '@expo/vector-icons', '@shopify/flash-list',
  '@react-native-community/slider', '@react-native-community/datetimepicker', 'expo-haptics', 'expo-clipboard', 'expo-image', 'expo-linear-gradient',
  'expo-blur', 'expo-device', 'expo-application', 'expo-constants', 'expo-crypto', 'expo-localization', 'expo-font', '@hatch/kit', '@hatch/keep', 'hatch',
]);
/** Words in an app's code that mean it may be sending, receiving, listening or staying awake. */
const ONGOING = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|onMessage|keepAwake|useKeepAwake|ble|nearby|net|worker|automations|addEventListener|addListener|Vibration|PanResponder)\b|^\/\/ hatch-worker /m;

/** Only looks at the code, so the answer is kept per build. */
export function drawsOnly(code: string): boolean {
  for (const m of code.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) if (!STILL.has(m[1])) return false;
  return !ONGOING.test(code);
}

export type Hidden = {
  appId: string;
  /** When its window left the front. */
  since: number;
  /** The code on screen when nothing about it is open (versions.ts calm), else null. */
  calm(): string | null;
  /** A change to it is asked, running or waiting for an answer. */
  changing(): boolean;
  /** False when it could not (it stays as it is). */
  putAway(): boolean;
};

const hidden = new Map<string, Hidden>();
const looked = new WeakMap<object, { code: string; ok: boolean }>();

/** The app's window left the front. The returned function: it is back, or closed. */
export function noteHidden(h: Hidden): () => void {
  hidden.set(h.appId, h);
  return () => {
    if (hidden.get(h.appId) === h) hidden.delete(h.appId);
  };
}

export function mayPutAway(h: Hidden, now = Date.now()): boolean {
  if (now - h.since < HIDDEN_MS || typedIn(h.appId) || hasTimers(h.appId) || busyUntil(h.appId) > now || h.changing()) return false;
  const code = h.calm();
  if (code === null) return false;
  let l = looked.get(h);
  if (l?.code !== code) looked.set(h, (l = { code, ok: drawsOnly(code) }));
  return l.ok;
}

/**
 * Memory is short: puts away hidden apps, the longest hidden first. `all` (Android is
 * about to end Hatch itself) also takes the last one the person left; otherwise it stays.
 * Returns the ids put away.
 */
export function memoryShort(all: boolean, now = Date.now()): string[] {
  const oldest = [...hidden.values()].sort((a, b) => a.since - b.since);
  if (!all) oldest.pop();
  const gone: string[] = [];
  for (const h of oldest) {
    if (!mayPutAway(h, now) || !h.putAway()) continue;
    hidden.delete(h.appId);
    gone.push(h.appId);
  }
  return gone;
}
