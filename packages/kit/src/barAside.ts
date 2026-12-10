// "Step aside": an app asks the Hatch bar's idle pill to fade away while the
// app shows its own search or typing surface (home's drawer search). One store
// per JS instance, keyed by app id, so the home instance's bar and the home
// app share it. Only the idle pill steps aside; the bar's other states
// (typing, working, done, Undo) always show. Pure (no react-native), so it
// runs under `bun test`.

type Listener = () => void;

const holders = new Map<string, number>();
const listeners = new Set<Listener>();

/** Holds the bar aside for `appId` until the returned function runs (once). */
export function holdBarAside(appId: string): () => void {
  holders.set(appId, (holders.get(appId) ?? 0) + 1);
  listeners.forEach((l) => l());
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const n = (holders.get(appId) ?? 1) - 1;
    if (n > 0) holders.set(appId, n);
    else holders.delete(appId);
    listeners.forEach((l) => l());
  };
}

/** True while anything holds the bar aside for `appId`. */
export function isBarAside(appId: string): boolean {
  return (holders.get(appId) ?? 0) > 0;
}

export function onBarAside(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
