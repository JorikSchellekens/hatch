// "Being made" signals for mini-app icons (design/interaction/INTERACTION.md 4.8).
// The Hatch bar (host) drives them; AppIcon draws them. One store per JS
// instance, so the home instance's bar and the home grid share it.
//   setMaking(id, 'making')  -> a ring of turning dots around the icon
//   setMaking(id, 'ready')   -> the dots close into a solid ring, fade, then clear
//   markBorn(id)             -> the icon grows out of the landed drop
//   registerIconRect / iconRect / onIconRect: where a mini-app icon sits on
//     screen (window coordinates), so the bar can fly the drop to it.
import React from 'react';

export type MakingState = 'making' | 'ready' | null;
export type IconRect = { x: number; y: number; width: number; height: number };

type Listener = () => void;

const making = new Map<string, MakingState>();
const born = new Map<string, number>();
const rects = new Map<string, IconRect>();
const listeners = new Map<string, Set<Listener>>();
const rectListeners = new Map<string, Set<(r: IconRect | null) => void>>();

function notify(id: string) {
  listeners.get(id)?.forEach((l) => l());
}

function subscribe(id: string, l: Listener) {
  let set = listeners.get(id);
  if (!set) listeners.set(id, (set = new Set()));
  set.add(l);
  return () => {
    set!.delete(l);
  };
}

/** Marks a mini-app as being made ('making'), just finished ('ready'), or neither (null). */
export function setMaking(id: string, state: MakingState): void {
  if ((making.get(id) ?? null) === state) return;
  if (state) making.set(id, state);
  else making.delete(id);
  notify(id);
}

export function getMaking(id: string): MakingState {
  return making.get(id) ?? null;
}

/** The icon's "being made" state; re-renders on change. */
export function useMaking(id: string | null | undefined): MakingState {
  return React.useSyncExternalStore(
    React.useCallback((l: Listener) => (id ? subscribe(id, l) : () => {}), [id]),
    () => (id ? making.get(id) ?? null : null),
    () => null
  );
}

/** The drop landed: the icon grows out of it (scale 0 to 1 on `spatial`, fade over `short`, label over `medium`). */
export function markBorn(id: string): void {
  born.set(id, Date.now());
  notify(id);
}

/** Time the icon was born (ms since epoch), or 0. AppIcon plays the birth once per value. */
export function useBorn(id: string | null | undefined): number {
  return React.useSyncExternalStore(
    React.useCallback((l: Listener) => (id ? subscribe(id, l) : () => {}), [id]),
    () => (id ? born.get(id) ?? 0 : 0),
    () => 0
  );
}

/** AppIcon reports where a mini-app icon is (window coordinates), or null when it leaves the screen. */
export function registerIconRect(id: string, rect: IconRect | null): void {
  const prev = rects.get(id);
  if (rect && prev && prev.x === rect.x && prev.y === rect.y && prev.width === rect.width && prev.height === rect.height) return;
  if (rect) rects.set(id, rect);
  else rects.delete(id);
  rectListeners.get(id)?.forEach((l) => l(rect));
}

/** Where the mini-app's icon is on screen right now, if it is shown. */
export function iconRect(id: string): IconRect | null {
  return rects.get(id) ?? null;
}

/** Called whenever the icon's rect changes (or it leaves: null). Returns an unsubscribe function. */
export function onIconRect(id: string, fn: (r: IconRect | null) => void): () => void {
  let set = rectListeners.get(id);
  if (!set) rectListeners.set(id, (set = new Set()));
  set.add(fn);
  return () => {
    set!.delete(fn);
  };
}

// Icons measure themselves on layout. Paging and scrolling move them without a
// layout pass, so grids ask every icon to measure again when they settle.
const remeasure = new Set<() => void>();

/** Internal (kit): AppIcon listens; AppGrid calls requestRemeasure() after a page settles. */
export function onRemeasure(fn: () => void): () => void {
  remeasure.add(fn);
  return () => {
    remeasure.delete(fn);
  };
}

export function requestRemeasure(): void {
  remeasure.forEach((f) => f());
}
