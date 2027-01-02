// Where home's bar and the glass under it meet. The bar says where its pill is and what the finger
// does; GlassStage draws. They sit side by side in HomeHost, in one window and one React instance.
import React from 'react';
import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { bootCache } from '../../../packages/kit/src/bootCache';

export type BarGlass = {
  /** The pill: centre x, y, width, height, radius. */
  pill: SharedValue<number[]>;
  /** Finger x, y, and 1 while it is down. */
  finger: SharedValue<number[]>;
  /** Light where you type: x from the field's first letter, y from its middle, strength (more with each letter). */
  caret: SharedValue<number[]>;
  /** 1 while Hatch works on something: light moves along the lower edge. */
  busy: SharedValue<number>;
  /** 1 while the pill has stepped aside for a list of home's own. */
  aside: SharedValue<number>;
};

let bar: BarGlass | null = null;
/** Made on first use, so a mini-app's window, which has no glass, holds nothing. */
export const barGlass = (): BarGlass =>
  (bar ??= { pill: makeMutable([0, 0, 0, 0, 0]), finger: makeMutable([0, 0, 0]), caret: makeMutable([0, 0, 0]), busy: makeMutable(0), aside: makeMutable(0) });

export type GlassNow = 'none' | 'dark' | 'light';
const LAST = 'glass';
let on: GlassNow = 'none';
let known = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export function setGlass(v: GlassNow) {
  if (on === v && known) return;
  on = v;
  known = true;
  if (bootCache.get<GlassNow>(LAST) !== v) bootCache.set(LAST, v);
  listeners.forEach((l) => l());
}
/** Dark or light glass, or none. What stands on it takes its ink from this, not from the phone's theme. */
export const useGlass = () => React.useSyncExternalStore(subscribe, () => on);
/** True once there is glass under home's bar; until then, and wherever there is none, the bar has its own fill. */
export const useGlassOn = () => useGlass() !== 'none';
/** After a start, until the glass is made: what it was last time, so the field looks nearly the same before and after. */
export const useGlassComing = () => React.useSyncExternalStore(subscribe, () => (known ? 'none' : bootCache.get<GlassNow>(LAST) ?? 'none'));

/** Home drew something new and is still again (HomeLayerView.kt): time to copy it. */
const quiets = new Set<() => void>();
export const homeQuiet = () => quiets.forEach((l) => l());
export const onHomeQuiet = (l: () => void) => (quiets.add(l), () => void quiets.delete(l));
/** A finger is on home or the bar: nothing is copied now. */
const touches = new Set<() => void>();
export const barTouched = () => touches.forEach((l) => l());
export const onBarTouched = (l: () => void) => (touches.add(l), () => void touches.delete(l));
