// Is the person in the middle of something in an app right now? A finger down, a
// list moving, words being typed, a dialog open: a new version of the app waits
// for a calm moment (app/src/runtime/versions.ts). Only timestamps, nothing runs.
// Pure (no react-native), so it runs under `bun test`.
import { isOverlayOpen, onOverlay } from './overlays';

/** How long after the last sign the moment counts as calm. Typing has thinking pauses in it. */
const AFTER = { touch: 400, scroll: 400, type: 2000 };
/** A lost "finger up" or "scroll ended" must not hold a version for ever. */
const CAP = 15_000;

type What = keyof typeof AFTER;
const until = new Map<string, Partial<Record<What, number>>>();
const listeners = new Set<() => void>();
/** Apps the person typed in since they opened: whether that is saved, only the app knows. */
const typed = new Set<string>();
export const typedIn = (appId: string) => typed.has(appId);
export const forgetTyped = (appId: string) => void typed.delete(appId);

/** `on` true: it began and goes on until told (touch, scroll); false: it just ended or happened (a typed letter). */
export function noteBusy(appId: string | null, what: What, on = false, now = Date.now()) {
  if (!appId) return;
  if (what === 'type') typed.add(appId);
  let m = until.get(appId);
  if (!m) until.set(appId, (m = {}));
  m[what] = now + (on ? CAP : AFTER[what]);
  listeners.forEach((l) => l());
}

/** When the app is calm as far as is known: now or earlier = calm, Infinity = when a dialog closes. */
export function busyUntil(appId: string): number {
  if (isOverlayOpen(appId)) return Infinity;
  return Math.max(0, ...Object.values(until.get(appId) ?? {}));
}

export function onBusy(fn: () => void): () => void {
  listeners.add(fn);
  const off = onOverlay(fn);
  return () => {
    listeners.delete(fn);
    off();
  };
}
