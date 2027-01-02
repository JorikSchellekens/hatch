// Home's settings (SPEC 3.5): home says what can be set and does the setting; Hatch shows them on its sheet
// (app/src/sheet/settings), with home itself as the preview. A home that does not say so keeps settings of its own.
import React from 'react';
import { makeMutable, type SharedValue } from 'react-native-reanimated';

/** What the pages can change, all of it in layout.json. */
export type HomeLookValues = {
  /** dp */
  iconSize: number;
  names: boolean;
  columns: number;
  rows: number;
  shape: string;
  themedIcons: boolean;
  iconPack: string | null;
  /** The date and the line under it. */
  date: boolean;
  /** The next thing in the calendar may be that line. Only ever turned on by the person. */
  nextEvent: boolean;
  addNewApps: boolean;
};
export type HomeLookProps = {
  values: HomeLookValues;
  onChange: (part: Partial<HomeLookValues>) => void;
  /** Apps left out of the list. */
  hidden: readonly { key: string; label: string }[];
  onShow: (key: string) => void;
  onWidgets: () => void;
};
let sizing: SharedValue<number> | null = null;
/** How much larger home's icons are drawn while a finger chooses their size. 1 at any other time: then the size is in the values. */
export const iconSizing = () => (sizing ??= makeMutable(1));
let quiet: SharedValue<number> | null = null;
/** 1 while home is only a picture of itself under settings: what is not part of its look (page dots) steps away. */
export const homeQuiet = () => (quiet ??= makeMutable(0));
let up = () => 0;
/** Host side: how much higher home is drawn than it stands, dp (settings). */
export const setHomeUp = (fn: () => number) => void (up = fn);
export const homeUp = () => up();
let shown: HomeLookProps | null = null;
let open: (() => void) | null = null;
const listeners = new Set<() => void>();
const same = (a: HomeLookProps | null, b: HomeLookProps | null) => !!a && !!b && JSON.stringify([a.values, a.hidden]) === JSON.stringify([b.values, b.hidden]);
/** Host side. Not exported from the kit. */
export const homeLookStore = {
  get: () => shown,
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  setHost: (fn: () => void) => void (open = fn),
};
/** Render it once, anywhere in home; it draws nothing. */
export function HomeLook(props: HomeLookProps): null {
  const latest = React.useRef(props);
  latest.current = props;
  const [calls] = React.useState(() => ({
    onChange: (part: Partial<HomeLookValues>) => latest.current.onChange(part),
    onShow: (key: string) => latest.current.onShow(key),
    onWidgets: () => latest.current.onWidgets(),
  }));
  const { iconSize } = props.values;
  const drawn = React.useRef(iconSize);
  React.useLayoutEffect(() => {
    // The chosen size is in the icons themselves now.
    if (drawn.current !== iconSize) iconSizing().value = 1;
    drawn.current = iconSize;
  }, [iconSize]);
  React.useLayoutEffect(() => {
    if (same(shown, props)) return;
    shown = { ...props, ...calls };
    listeners.forEach((l) => l());
  });
  React.useLayoutEffect(
    () => () => {
      shown = null;
      listeners.forEach((l) => l());
    },
    []
  );
  return null;
}
/** Opens the settings of home and Hatch. */
export const homeLook = { open: () => open?.() };
