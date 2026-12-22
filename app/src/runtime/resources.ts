// Per-app cleanup for native resources (sockets, BLE connections, ...).
// Apps in the shared instance come and go while the instance lives on, so the
// facade registers a release function for everything an app opens. The loader
// calls releaseApp before each (re)evaluation and the host calls it when the
// app's surface goes away. Native OnDestroy covers the instance itself.

const releasers = new Map<string, Set<() => void>>();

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
