// Per-app cleanup for native resources (sockets, BLE connections, ...).
// Apps in the shared instance come and go while the instance lives on, so the
// facade registers a release function for everything an app opens. The loader
// releases them when an app starts again from the beginning, and the host when
// the app's surface goes away. A new version that comes in under the screen
// (packages/kit/src/keep.tsx) closes only what the code that went had opened
// (ownersOf). Native OnDestroy covers the instance itself.

const releasers = new Map<string, Set<() => void>>();

/** The top-level value or statement of an app that is running now, with what it opens. */
let opening: Set<() => void> | null = null;

export type OnRelease = (fn: () => void) => () => void;

/** A headless evaluation owns its resources independently of the app's screen. */
export function createResourceScope() {
  const callbacks = new Set<() => void>();
  let released = false;
  const onRelease: OnRelease = (fn) => {
    if (released) fn();
    else callbacks.add(fn);
    return () => { callbacks.delete(fn); };
  };
  return {
    onRelease,
    get released() { return released; },
    release() {
      released = true;
      for (const fn of callbacks) {
        try {
          fn();
        } catch {}
      }
      callbacks.clear();
    },
  };
}

export function onRelease(appId: string, fn: () => void): () => void {
  opening?.add(fn);
  let set = releasers.get(appId);
  if (!set) releasers.set(appId, (set = new Set()));
  set.add(fn);
  return () => set!.delete(fn);
}

export function releaseApp(appId: string) {
  const set = releasers.get(appId);
  if (!set) return;
  releasers.delete(appId);
  for (const fn of set) {
    try {
      fn();
    } catch {}
  }
}

/**
 * Takes the app's current resources aside, so a new version can register its
 * own. release() closes the old ones (after a good reload); restore() puts them
 * back (after a failed one, where the old version keeps running).
 */
export function detachApp(appId: string): { release(): void; restore(): void } {
  const old = releasers.get(appId);
  releasers.delete(appId);
  return {
    release: () => {
      if (!old) return;
      for (const fn of old) {
        try {
          fn();
        } catch {}
      }
    },
    restore: () => {
      if (!old) return;
      releaseApp(appId); // anything the failed version opened
      releasers.set(appId, old);
    },
  };
}

/** For a Keeper: what each top-level value or statement of the app opened. */
export function ownersOf(appId: string) {
  const opened = new WeakMap<object, Set<() => void>>();
  return {
    run<T>(owner: object, fn: () => T): T {
      const before = opening;
      opening = new Set();
      try {
        return fn();
      } finally {
        opened.set(owner, opening);
        opening = before;
      }
    },
    release(owner: object) {
      const set = releasers.get(appId);
      for (const fn of opened.get(owner) ?? []) {
        if (!set?.delete(fn)) continue; // closed already
        try {
          fn();
        } catch {}
      }
      opened.delete(owner);
    },
  };
}

const running = new Map<string, Set<unknown>>();
/** An app's own timer began, and is over (it ran, or was cleared). */
export function timerStarted(appId: string, id: unknown) {
  let set = running.get(appId);
  if (!set) running.set(appId, (set = new Set()));
  set.add(id);
}
export const timerEnded = (appId: string, id: unknown) => void running.get(appId)?.delete(id);
export const hasTimers = (appId: string) => !!running.get(appId)?.size;

/** True while a top-level value or statement of an app runs: its timers end with it. */
export const isOpening = () => opening !== null;
