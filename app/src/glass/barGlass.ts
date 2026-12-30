// Where home's bar and the glass under it meet. The bar says where its pill is and what the finger
// does; GlassStage draws. They sit side by side in HomeHost, in one window and one React instance.
import React from 'react';
import { makeMutable, type SharedValue } from 'react-native-reanimated';

export type BarGlass = {
  /** The pill: centre x, y, width, height, radius. */
  pill: SharedValue<number[]>;
  /** Finger x, y, and 1 while it is down. */
  finger: SharedValue<number[]>;
  /** 1 while the bar is open for typing. */
  open: SharedValue<number>;
  /** 1 while the pill has stepped aside for the app drawer. */
  aside: SharedValue<number>;
};

/** The glass pill's size: dp from the screen's sides, and height. Open it is as wide as the bar always is. */
export const GLASS_PILL = { margin: 20, height: 56 } as const;

let bar: BarGlass | null = null;
/** Made on first use, so a mini-app's window, which has no glass, holds nothing. */
export const barGlass = (): BarGlass =>
  (bar ??= { pill: makeMutable([0, 0, 0, 0, 0]), finger: makeMutable([0, 0, 0]), open: makeMutable(0), aside: makeMutable(0) });

let on = false;
const listeners = new Set<() => void>();
export function setGlassOn(v: boolean) {
  if (on === v) return;
  on = v;
  listeners.forEach((l) => l());
}
/** True once there is glass under home's bar; until then, and wherever there is none, the bar has its own fill. */
export const useGlassOn = () =>
  React.useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => on);

/** The finger is on the bar: home may have to be copied again before the glass passes over it. */
const touches = new Set<() => void>();
export const barTouched = () => touches.forEach((l) => l());
export const onBarTouched = (l: () => void) => (touches.add(l), () => void touches.delete(l));
