// The app a piece of kit code runs for (set by the host around every mini-app),
// and self-test scratch copies (SPEC 4.4).
import React, { createContext, useContext } from 'react';

const AppIdContext = createContext<string | null>(null);

/** Set by the host around every mini-app. */
export function HatchAppProvider({ appId, children }: { appId: string; children: React.ReactNode }) {
  return <AppIdContext.Provider value={appId}>{children}</AppIdContext.Provider>;
}

/** The app id, or null outside a mini-app (the host's own chrome). */
export function useAppIdOrNull(): string | null {
  return useContext(AppIdContext);
}

export function useAppId(): string {
  const id = useContext(AppIdContext);
  if (!id) throw new Error('Hatch data hooks only work inside a Hatch mini-app');
  return id;
}

// ---- scratch copies for self-tests (SPEC 4.4) -----------------------------
// A self-test runs an app under its own id ("<id>.selftest"). Its data reads
// come from the real app, and its writes stay in memory: a test tap on
// "Reset" must never touch the owner's data.
const scratch = new Map<string, string>(); // scratch id -> real app id
let scratchGen = 0;
const scratchGens = new Map<string, number>();
const dropFns = new Set<(scratchId: string) => void>();

/** Makes `scratchId` a fresh scratch copy of `realId`'s data. */
export function markScratch(scratchId: string, realId: string) {
  dropScratch(scratchId);
  scratch.set(scratchId, realId);
  scratchGens.set(scratchId, ++scratchGen);
}

/** The real app behind a self-test id, and which fresh copy this is. */
export function scratchSource(id: string): { realId: string; gen: number } | null {
  const realId = scratch.get(id);
  return realId ? { realId, gen: scratchGens.get(id) ?? 0 } : null;
}

/** Forgets a scratch copy (the next read starts from the real data again). */
export function dropScratch(scratchId: string) {
  scratch.delete(scratchId);
  for (const f of dropFns) f(scratchId);
}

/** For data caches: called when a scratch copy is dropped. */
export function onScratchDropped(fn: (scratchId: string) => void) {
  dropFns.add(fn);
  return () => dropFns.delete(fn);
}
