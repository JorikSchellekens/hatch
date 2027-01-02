// What the glass on home is made of right now (GlassStage.tsx says it): the copies of the picture behind, light or
// dark, and its colours. For other pieces of the same glass (a menu, a folder), so nothing is copied or blurred twice.
import React from 'react';
import { makeMutable, type SharedValue } from 'react-native-reanimated';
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

let frosting: SharedValue<number> | null = null;
/** ui.json bar.frosting, and the value under the finger while it is chosen in settings. */
export const glassFrosting = () => (frosting ??= makeMutable(0));
/** The tint a pane needs for its words, or more when the person wants the glass to hide more. */
export function frosted(tint: number, f: number): number {
  'worklet';
  return tint + (Math.max(tint, 0.97) - tint) * Math.min(1, Math.max(0, f));
}
