// What the glass on home is made of right now (GlassStage.tsx says it): the copies of the picture behind, light or
// dark, and its colours. For other pieces of the same glass (a menu, a folder), so nothing is copied or blurred twice.
import React from 'react';
import type { Backdrop } from './useBackdrop';

export type Stage = { backdrop: Backdrop; light: boolean; colours: { lamp: number[]; deep: number[] }; /** Tint in an open sheet, measured. */ tint: number };
let now: Stage | null = null;
const listeners = new Set<() => void>();
export function setStage(next: Stage | null) {
  if (next === now) return;
  now = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** Null: no glass on this phone, or not yet. Draw the solid twin then. */
export const useStage = () => React.useSyncExternalStore(subscribe, () => now);
