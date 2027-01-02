// Pages: anything longer than an answer stands on the same sheet, above the same field (design/next/SYSTEM.md 11).
// A page is a file of its own that ends in definePage(); whoever wants it calls openPage(). There is no list of
// pages to add yours to. pages/example.tsx shows every part once; parts.tsx has the rows and buttons.
//
// A page opens at the height its first part needs (<First>), a pull shows the rest, then it scrolls. From a page
// you can go one level deeper, never two.
import React from 'react';
import type { Picture } from '../bar/picture';
import { onSheet, go, sheetHeight } from './state';

/** What the field does while the page is up. Without `say` the field finds and makes as always, and the page goes when somebody types. */
export type PageField = { placeholder: string } & ({ say?: undefined; verb?: undefined } | { /** The button's word. */ verb: string; say(words: string, picture?: Picture | null): void });
export type PageOf<P> = {
  name: string;
  field?(props: P): PageField;
  /** Its end is what counts (a talk): it opens there and stays there while it grows. */
  foot?: boolean;
  /** Home is what this page is about: it stays sharp and moves up to stand clear above the page's first part. */
  overHome?: true;
  /** It cannot be put away by hand (the first minute): no handle, a pull only gives, a tap beside does nothing. */
  stay?(props: P): boolean;
  Body: React.ComponentType<P>;
};
export type Shown = { id: number; page: PageOf<any>; props: any };

export const definePage = <P extends object>(page: PageOf<P>) => page;

let stack: Shown[] = [];
let ids = 0;
const listeners = new Set<() => void>();
const set = (next: Shown[]) => {
  stack = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Opens a page, from home or in the place of what is on the sheet. PageSlot lets the sheet go once the page has its size. */
export function openPage<P extends object>(page: PageOf<P>, props: P): void {
  set([{ id: ++ids, page, props }]);
}
/** One level deeper, from a page. From a deeper page it takes that one's place. */
export function deeper<P extends object>(page: PageOf<P>, props: P): void {
  if (!stack.length) return openPage(page, props);
  set([stack[0], { id: ++ids, page, props }]);
}
/** Back to the page before. False when there is none: then the sheet itself goes (Back, closePage). */
export function backPage(): boolean {
  if (stack.length < 2 || sheetHeight() === 'rest') return false;
  set([stack[0]]);
  return true;
}
/** Down: the page goes once it is out of sight. */
export const closePage = () => go('rest');
/** Somebody types something that is not for the page: the answers take its place. */
export function leavePage(): void {
  if (!stack.length) return;
  set([]);
  if (sheetHeight() !== 'rest') go('half');
}

export const pages = () => stack;
export const usePages = () => React.useSyncExternalStore(subscribe, pages);
export const useStays = () => usePages().some((s) => s.page.stay?.(s.props));
/** What the open page wants of the field; null when there is no page. */
export function usePageField(): PageField | null {
  const top = usePages().at(-1);
  return top ? top.page.field?.(top.props) ?? null : null;
}

const GONE_MS = 360;
onSheet((now) => {
  if (now !== 'rest' || !stack.length) return;
  const was = stack;
  setTimeout(() => stack === was && sheetHeight() === 'rest' && set([]), GONE_MS);
});
