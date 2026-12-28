// Apps whose new version waits for a calm moment (versions.ts), for the bar's line.
const held = new Map<string, () => void>();
const listeners = new Set<() => void>();

/** `show` brings it in now; null: nothing waits any more. */
export function setHeld(appId: string, show: (() => void) | null) {
  if (show ? held.get(appId) === show : !held.has(appId)) return;
  if (show) held.set(appId, show);
  else held.delete(appId);
  listeners.forEach((l) => l());
}

export const heldFor = (appId: string): (() => void) | null => held.get(appId) ?? null;

export function onHeld(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
