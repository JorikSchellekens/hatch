// Kit dialogs that are open, per app, so floating things (the FAB) get out of
// their way: a FAB with a higher elevation was drawn over the edge of the group
// invite's QR dialog (owner report, Shelf). One store per JS instance, keyed by
// app id, like barAside.ts. Pure (no react-native), so it runs under `bun test`.

type Listener = () => void;

const open = new Map<string, number>();
const listeners = new Set<Listener>();

/** Marks a dialog open for `appId` until the returned function runs (once). */
export function holdOverlay(appId: string): () => void {
  open.set(appId, (open.get(appId) ?? 0) + 1);
  listeners.forEach((l) => l());
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const n = (open.get(appId) ?? 1) - 1;
    if (n > 0) open.set(appId, n);
    else open.delete(appId);
    listeners.forEach((l) => l());
  };
}

/** True while a kit dialog is open in `appId`. */
export function isOverlayOpen(appId: string): boolean {
  return (open.get(appId) ?? 0) > 0;
}

export function onOverlay(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// What a screen keeps pinned at its bottom (Screen's `footer`: often a field), so a Toast
// comes above it and not over it. The tallest counts: a kept screen may still be mounted.
const footers = new Map<string, Set<{ height: number }>>();

/** Keeps `height` dp at the bottom of `appId`'s screen until the returned function runs. */
export function holdFooter(appId: string, height: number): () => void {
  const mine = { height };
  footers.set(appId, (footers.get(appId) ?? new Set()).add(mine));
  listeners.forEach((l) => l());
  return () => {
    footers.get(appId)?.delete(mine);
    listeners.forEach((l) => l());
  };
}

/** The height in dp of what is pinned at the bottom (its room for the Hatch bar included), 0 for nothing. */
export function footerHeight(appId: string): number {
  return Math.max(0, ...[...(footers.get(appId) ?? [])].map((f) => f.height));
}
