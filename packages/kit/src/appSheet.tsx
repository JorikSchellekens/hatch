// Home's app list, shown on Hatch's sheet (SPEC 3.5). Home says what is on it: which apps, in what
// order, how many columns, what an icon looks like and what touching it does. Hatch owns the sheet:
// the glass, the three heights, the finger, the field and its Enter, so no change to home can break
// the way to every app or the way to ask. The host draws it (app/src/sheet/HomeSheet.tsx).
import React from 'react';
import type { ItemHandlers, LauncherItem } from './launcher';

export type AppSheetWish = { verb: string; title: string; detail: string };

export type AppSheetProps<T extends LauncherItem = LauncherItem> = {
  /** Every app, in the order of the list. */
  items: readonly T[];
  /** Icons in a row, default 4. */
  columns?: number;
  /** dp, for the height of a row. Draw the same size in `renderItem`. */
  iconSize?: number;
  /** One app: its icon and name. Keep the function the same between renders (useCallback). */
  renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
  /** Touching an app: open it, its menu, dragging it out onto home. */
  handlers: ItemHandlers<T>;
  /** What the letters along the right edge go by; default the first letter of the name. Null: no letters. */
  letterOf?: ((item: T) => string) | null;
  /** Keys of the apps that stand ready above the keyboard before anything is typed, after the most used ones. */
  suggested?: readonly string[];
  /** What the "Yours" button leaves in the list; default the apps made with Hatch. */
  yours?: (item: T) => boolean;
  /** Words this home gives a meaning of its own ("make Maps green"): what the button and its row say. Null: Hatch decides. */
  wish?: (text: string) => AppSheetWish | null;
  /** Whether it stands on home, and putting it there: with both, a thing's own page offers "Add to home". */
  isOnHome?: (item: T) => boolean;
  onAddToHome?: (item: T) => void;
  /** A swipe down on home. */
  onSwipeDown?: () => void;
};

type Host = { height: () => 'rest' | 'half' | 'full'; go: (to: 'rest' | 'full') => void };
let shown: AppSheetProps | null = null;
let host: Host | null = null;
/** Hatch's own list, for a home that puts none on the sheet: one from before the sheet, kept because its owner changed it. */
let plain: AppSheetProps | null = null;
let filling = false;
const listeners = new Set<() => void>();
const KEYS = ['items', 'columns', 'iconSize', 'renderItem', 'handlers', 'letterOf', 'suggested', 'yours', 'wish', 'isOnHome', 'onAddToHome', 'onSwipeDown'] as const;
const same = (a: AppSheetProps | null, b: AppSheetProps | null) => a === b || (!!a && !!b && KEYS.every((k) => a[k] === b[k] || (k === 'suggested' && a[k]?.join() === b[k]?.join())));

/** Host side: what stands on the sheet, home's list or else Hatch's own. Not exported from the kit. */
export const appSheetStore = {
  get: () => shown ?? plain,
  /** Home gave its list. */
  fromHome: () => shown !== null,
  /** From now on there is a list whatever home does: what a home without one would open itself stays closed. */
  fill: (on: boolean) => void (filling = on),
  setPlain: (p: AppSheetProps | null) => {
    plain = p;
    if (!shown) listeners.forEach((l) => l());
  },
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  setHost: (h: Host | null) => void (host = h),
};
function show(next: AppSheetProps | null) {
  if (same(shown, next)) return;
  shown = next;
  listeners.forEach((l) => l());
}

type Swipe = (phase: 'move' | 'end', dy: number, vy: number) => void;
const swipes = new Set<{ current: Swipe | undefined }>();
/**
 * Home's own up and down (useSwipeArea, AppGrid, ItemCell). A home that gives no list used to open its drawer with them:
 * the sheet comes up there too now, and a second list must not. Down stays home's (swipeDown).
 */
export const homeSwipe = (fn: Swipe | undefined): Swipe | undefined => (filling && !shown ? undefined : fn);
export function useHomeSwipe(ref: { current: Swipe | undefined }) {
  React.useEffect(() => {
    swipes.add(ref);
    return () => void swipes.delete(ref);
  }, [ref]);
}
/** What such a home does when it is swiped down. */
export const swipeDown = () => [...swipes].find((s) => s.current)?.current?.('end', 140, 1000);

/** Puts home's apps on the sheet. Render it once, anywhere in home; it draws nothing itself. */
export function AppSheet<T extends LauncherItem>(props: AppSheetProps<T>): null {
  // The newest touch handlers without drawing every app again.
  const latest = React.useRef(props);
  latest.current = props;
  const [stable] = React.useState(() => {
    const call = (name: keyof ItemHandlers<T>) => (...a: unknown[]) => (latest.current.handlers[name] as ((...x: unknown[]) => void) | undefined)?.(...a);
    return {
      handlers: Object.fromEntries((['onPress', 'onLongPress', 'onDragStart', 'onDragMove', 'onDragEnd', 'onDragCancel'] as const).map((n) => [n, call(n)])) as ItemHandlers<T>,
      onSwipeDown: () => latest.current.onSwipeDown?.(),
      wish: (text: string) => latest.current.wish?.(text) ?? null,
    };
  });
  const [toHome] = React.useState(() => ({
    isOnHome: (item: LauncherItem) => latest.current.isOnHome?.(item as T) ?? true,
    onAddToHome: (item: LauncherItem) => latest.current.onAddToHome?.(item as T),
  }));
  React.useLayoutEffect(() => show({ ...props, ...stable, ...(props.isOnHome && props.onAddToHome ? toHome : null) } as unknown as AppSheetProps));
  React.useLayoutEffect(() => () => show(null), []);
  return null;
}

/** For home's own code: open the list, close it, ask whether it is up. */
export const appSheet = {
  open: () => host?.go('full'),
  close: () => host?.go('rest'),
  isOpen: () => (host?.height() ?? 'rest') !== 'rest',
};
