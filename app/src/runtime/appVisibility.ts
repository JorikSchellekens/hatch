// Is a mini-app's window really in front of the owner? (owner report 2026-12-06,
// build 108: a new app's first look opened while the owner was in Android
// Settings; its window was started behind Settings, never resumed, but counted
// as "on screen", so the app finished with no ready mark and no notification.)
//
// The answer comes from the activity's own resume and pause (MiniAppActivity
// inFront, onAppVisible), never from "the surface mounted": a window can mount
// behind another app. Pure (no react-native import), so it runs under `bun test`.

export type VisibilityNative = {
  /** MiniAppActivity.inFront: the window is resumed now. Optional: older shells lack it. */
  isInFront?(appId: string): boolean;
  addListener(event: 'onAppVisible', fn: (e: { appId: string; visible: boolean }) => void): { remove(): void };
};

/**
 * Calls `onChange(true|false)` whenever `appId`'s window comes to the front or
 * leaves it, starting with where it is now. Returns the stop function, which
 * reports "not visible" if it was.
 */
export function trackAppVisible(appId: string, native: VisibilityNative, onChange: (visible: boolean) => void): () => void {
  let last: boolean | null = null;
  const set = (v: boolean) => {
    if (v === last) return;
    last = v;
    onChange(v);
  };
  // Listen first, then ask: a resume that happened before the listener existed is still seen.
  const sub = native.addListener('onAppVisible', (e) => {
    if (e.appId === appId) set(e.visible);
  });
  if (last === null) {
    let now = true; // shells without isInFront: the old "mounted means on screen"
    try {
      if (typeof native.isInFront === 'function') now = native.isInFront(appId);
    } catch {}
    set(now);
  }
  return () => {
    sub.remove();
    if (last) set(false);
  };
}
