// What Hatch opened an app for (SPEC 6.6, intents): an invite link that was
// just joined, a notification tap, or something shared to it from another
// Android app. Hatch's fixed layer routes these by the app's declarations in
// app.json "handles"; the app only gets the target and decides what to show.
// Targets address a scope and a record, never a screen of the app.
export type OpenTarget = {
  /** The group (an invite that was joined, or a record in a group). */
  group?: string;
  /** A record: its collection and id (in `group`, or the personal scope). */
  collection?: string;
  id?: string;
  /** Shared to the app from another Android app ("share to"). Files are file:// URIs Hatch copied in. */
  share?: { text?: string; subject?: string; uris?: string[]; type?: string };
  /** When Hatch opened it (ms): a new open with the same fields is a new target object. */
  at: number;
};

const targets = new Map<string, OpenTarget>();
const listeners = new Map<string, Set<(t: OpenTarget) => void>>();

/** Host only: the app was opened (or brought to the front) for `t`. */
export function setOpenTarget(appId: string, t: Omit<OpenTarget, 'at'> & { at?: number }) {
  const target = { ...t, at: t.at ?? Date.now() } as OpenTarget;
  targets.set(appId, target);
  for (const f of [...(listeners.get(appId) ?? [])]) {
    try {
      f(target);
    } catch {}
  }
}

export function openTargetOf(appId: string): OpenTarget | null {
  return targets.get(appId) ?? null;
}

/** Calls `fn` for every later open (and now, if the app was opened for something). */
export function onOpen(appId: string, fn: (t: OpenTarget) => void): () => void {
  let set = listeners.get(appId);
  if (!set) listeners.set(appId, (set = new Set()));
  set.add(fn);
  return () => void set!.delete(fn);
}
