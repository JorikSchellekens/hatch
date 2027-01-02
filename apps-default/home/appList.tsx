// Every app, for Hatch's sheet (kit AppSheet). This file says what stands on it: which apps, in what
// order, how many in a row, what an icon and its name look like and what touching one does. "Sort by
// how often I use them", "five in a row", "no names", "my own first" are changes here (or in
// layout.json, which home's grid shares). The sheet itself, its glass, its heights, the field and
// what Enter does are Hatch's, so whatever changes here the way to every app stays.
import React from 'react';
import { AppIcon, AppSheet, type AppSheetWish, type IconLook, type ItemHandlers, type LauncherItem } from '@hatch/kit';

/** Order of the list. */
const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare;
/** The small Hatch mark on apps you made. Off: they are coloured glass, and "Yours" shows only them. Android apps you changed always have it. */
const MARK = false;

export function AppList({ items, columns, look, names, dotOf, largeText, handlers, suggested, wish, isOnHome, onAddToHome, onSwipeDown }: {
  items: LauncherItem[];
  columns: number;
  look: IconLook;
  /** Names under the icons. */
  names: boolean;
  dotOf: (i: LauncherItem) => number;
  largeText: boolean;
  handlers: ItemHandlers<LauncherItem>;
  /** Apps that stand ready above the keyboard until the phone knows which you use most. */
  suggested: string[];
  wish: (text: string) => AppSheetWish | null;
  isOnHome: (i: LauncherItem) => boolean;
  onAddToHome: (i: LauncherItem) => void;
  onSwipeDown: () => void;
}) {
  const sorted = React.useMemo(() => [...items].sort((a, b) => byName(a.label, b.label)), [items]);
  const renderItem = React.useCallback(
    (i: LauncherItem, state: { pressed: boolean; lifted: boolean }) => (
      <AppIcon item={i} look={look} label={names} badge={i.type === 'mini' ? MARK : undefined} dot={dotOf(i)} pressed={state.pressed} labelLines={largeText ? 2 : 1} holdsFirstFrame={false} />
    ),
    [look, names, dotOf, largeText]
  );
  return <AppSheet items={sorted} columns={columns} iconSize={look.size} renderItem={renderItem} handlers={handlers} suggested={suggested} wish={wish} isOnHome={isOnHome} onAddToHome={onAddToHome} onSwipeDown={onSwipeDown} />;
}
