// What lies over home for a moment: a menu that grows from an icon, an open folder, an icon under the finger.
// While there is none, nothing here runs and nothing is drawn. How far each is out lives on the UI thread.
import React from 'react';
import { makeMutable } from 'react-native-reanimated';

const make = () => ({
  /** The menu: 0 inside its icon, 1 out. */
  menu: makeMutable(0),
  /** The folder: 0 its icon, 1 open. */
  folder: makeMutable(0),
});
/** No finger light, no working light and nothing chosen: as many numbers each as the shader takes (glass/shader.ts). */
export const NO_TOUCH = [0, 0, 0, 0], NO_RUN = [0, 0], NO_LIT = [0, 0, 0, 0, 0, 0], NO_TINT = [0, 0];
export type OverMotion = ReturnType<typeof make>;
let motion: OverMotion | null = null;
/** Made on first use. */
export const overMotion = (): OverMotion => (motion ??= make());

let on = false;
const listeners = new Set<() => void>();
export function setOver(next: boolean) {
  if (next === on) return;
  on = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** Something lies over home. */
export const useOver = () => React.useSyncExternalStore(subscribe, () => on);
