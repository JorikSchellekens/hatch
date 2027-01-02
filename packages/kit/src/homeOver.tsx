// What lies over home for a moment (SPEC 3.5): the menu that grows from an icon, an open folder, and the icon under
// the finger. Home says what they hold and what a touch does; Hatch draws them, in its glass, over everything
// (app/src/sheet/over). The same press goes all the way: hold, the menu, and on into dragging without letting go.
//
// The finger is followed on the UI thread by HoldDrag. Without it (a list outside it) ItemCell passes it on from JS.
import React from 'react';
import type { ViewStyle } from 'react-native';
import { View } from 'react-native';
import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { GestureDetector, GestureStateManager, usePanGesture } from 'react-native-gesture-handler';

type Point = { x: number; y: number };

/** Something taken from home: where its middle is on the screen, how large it is and what it looks like without its name. */
export type HeldThing = Point & { key: string; size: number; /** Of a widget, which is no square. */ width?: number; height?: number; draw: () => React.ReactNode };
export type OverRow = {
  icon: string;
  label: string;
  onPress: () => void;
  /** It takes something away. */
  remove?: boolean;
  off?: boolean;
  /** A second, quieter line. */
  detail?: string;
  /** A picture in the icon's place (a shortcut's own). */
  image?: string | null;
};
export type OverMenu = Point & { /** Said aloud when it opens. */ title: string; rows: OverRow[]; onClose: () => void };
export type FolderThing = { key: string; label: string };
export type OverFolder<T extends FolderThing = FolderThing> = Point & {
  id: string;
  name: string;
  items: readonly T[];
  size: number;
  /** An icon without its name. */
  draw: (item: T) => React.ReactNode;
  onPress: (item: T) => void;
  /** `at`: the icon's middle. */
  onHold: (item: T, at: Point) => void;
  onDragStart: (item: T, at: Point) => void;
  onDragMove: (item: T, at: Point) => void;
  onDragEnd: (item: T, at: Point) => void;
  onDragCancel: (item: T) => void;
  onClose: () => void;
  /** Tapping the name. */
  onRename?: () => void;
};
export type Landing = Point & { /** 1 as large as on home; smaller into a folder. */ scale: number };
export type Lift = { thing: HeldThing; stage: 'held' | 'drag' | 'land'; /** Over another icon, about to become a folder. */ small: boolean; to: Landing | null };

/** Said where the field is, for a few seconds: what was just done, and the way back. */
export type OverNote = { id: number; text: string; undo?: () => void; /** What it is about, if the text begins with it: that stands out. */ name?: string };
export type Over = { menu: OverMenu | null; folder: OverFolder | null; lift: Lift | null; note: OverNote | null; /** A folder on its way back into its icon. */ closing: string | null };
let over: Over = { menu: null, folder: null, lift: null, note: null, closing: null };
let hosted = false;
let notes = 0;
let back: ((id: string, name: string) => void) | null = null;
let asker: ((q: NameQuestion) => void) | null = null;
export type NameQuestion = { title: string; name: string; onName: (name: string) => void };
let landed: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (part: Partial<Over>) => {
  over = { ...over, ...part };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** Host side. Not exported from the kit. */
export const overStore = {
  get: () => over,
  subscribe,
  /** Somebody draws what lies over home, and says when a folder is back in its icon. */
  setHost: (on: boolean) => void (hosted = on),
  shut: () => over.closing && set({ closing: null }),
  setBringBack: (fn: (id: string, name: string) => void) => void (back = fn),
  setAsker: (fn: (q: NameQuestion) => void) => void (asker = fn),
  /** The icon has come down. */
  landed(key: string) {
    if (over.lift?.stage !== 'land' || over.lift.thing.key !== key) return;
    const done = landed;
    landed = null;
    set({ lift: null });
    done?.();
  },
};
export const useOverStore = () => React.useSyncExternalStore(subscribe, overStore.get);
/** Is this what is off home now, lifted or as an open folder? Its place on home stays empty until it is back. */
export const useIsOut = (key: string) => React.useSyncExternalStore(subscribe, () => over.lift?.thing.key === key || key === `folder:${over.folder?.id ?? over.closing}`);

/** The icon in the hand. */
export const homeOver = {
  lift(thing: HeldThing) {
    landed = null;
    set({ lift: { thing, stage: 'held', small: false, to: null } });
  },
  drag: () => over.lift && set({ lift: { ...over.lift, stage: 'drag', to: null } }),
  small: (small: boolean) => over.lift && over.lift.small !== small && set({ lift: { ...over.lift, small } }),
  /** The middle of what is held, for a finger at `at`. */
  middle: (at: Point): Point => (over.lift ? { x: at.x + over.lift.thing.x - heldAt.x, y: at.y + over.lift.thing.y - heldAt.y } : at),
  /** Lets it go to its place; `done` once it is there. */
  land(to: Landing, done?: () => void) {
    if (!over.lift) return done?.();
    landed = done ?? null;
    set({ lift: { ...over.lift, stage: 'land', to } });
  },
  /** Gone at once: what it was no longer exists, or Home was pressed. A finger still on it holds nothing any more. */
  vanish() {
    holdOver();
    last = null;
    landed = null;
    if (over.lift) set({ lift: null });
  },
  lifted: () => over.lift?.thing.key ?? null,
  note: (text: string, undo?: () => void, name?: string) => set({ note: { id: ++notes, text, undo, name } }),
  hush: () => over.note && set({ note: null }),
  /** An app made here that was removed comes back, with all that was in it. */
  bringBack: (id: string, name: string) => back?.(id, name),
  /** Asks for a name in the field. */
  askName: (q: NameQuestion) => asker?.(q),
};

/** The menu of what is held. Render it while it is open; it draws nothing where it stands. */
export function HomeMenu(props: OverMenu): null {
  React.useLayoutEffect(() => set({ menu: props }));
  React.useLayoutEffect(() => () => set({ menu: null }), []);
  return null;
}
/** An open folder. The place it grows from is its icon's middle. */
export function HomeFolder<T extends FolderThing>(props: OverFolder<T>): null {
  React.useLayoutEffect(() => set({ folder: props as unknown as OverFolder, closing: null }));
  React.useLayoutEffect(() => () => set({ folder: null, closing: hosted ? over.folder?.id ?? null : null }), []);
  return null;
}

// ---- one press --------------------------------------------------------------------------------------

/** From here on a held finger drags. */
export const DRAG_SLOP = 11;
type Held = { start(at: Point): void; move(at: Point): void; end(at: Point): void; cancel(): void };
let held: Held | null = null;
let heldAt: Point = { x: 0, y: 0 };
/** The gesture has the finger: the cell it started on hears no more of it. */
let taken = false;
/** Whoever was held last: while its menu is open it can be taken up again. */
let last: Held | null = null;
type Hand = {
  /** Where the hold began, and whether a finger is holding. */ hold: SharedValue<{ on: boolean; x: number; y: number }>;
  /** The finger while it drags. */ finger: SharedValue<Point>;
};
let made: Hand | null = null;
export const hand = (): Hand => (made ??= { hold: makeMutable<{ on: boolean; x: number; y: number }>({ on: false, x: 0, y: 0 }), finger: makeMutable<Point>({ x: 0, y: 0 }) });

const setHold = (on: boolean, at: Point) => {
  const { hold, finger } = hand();
  scheduleOnUI(() => {
    'worklet';
    hold.value = { on, x: at.x, y: at.y };
    if (on) finger.value = at;
  });
};
/** An icon is held at `at`: from now until it is let go this press may become a drag. */
export function holdBegan(at: Point, h: Held) {
  heldAt = at;
  held = last = h;
  taken = false;
  setHold(true, at);
}
/** A finger back on the lifted icon, its menu open. */
export const holdAgain = (at: Point) => last && holdBegan(at, last);
export const holdTaken = () => taken;
/** Let go without a drag, or done with it. */
export function holdOver() {
  held = null;
  taken = false;
  setHold(false, { x: 0, y: 0 });
}
/** For ItemCell, which follows the finger in JS where no HoldDrag does. */
export function fingerAt(at: Point) {
  hand().finger.value = at;
}

const start = (x: number, y: number) => {
  if (!held) return;
  taken = true;
  held.start({ x, y });
};
const move = (x: number, y: number) => taken && held?.move({ x, y });
const end = (x: number, y: number, whole: boolean) => {
  const h = held;
  if (!h || !taken) return;
  holdOver();
  if (whole) h.end({ x, y });
  else h.cancel();
};

/** Around everything whose icons can be dragged: the finger that holds one is followed on the UI thread. */
export function HoldDrag({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const { hold, finger } = hand();
  const [told] = React.useState(() => makeMutable({ x: 0, y: 0, done: true }));
  const pan = usePanGesture({
    manualActivation: true,
    cancelsJSResponder: true,
    onTouchesMove: (e) => {
      'worklet';
      const f = e.allTouches[0];
      const h = hold.value;
      if (!f || !h.on || !told.value.done) return;
      if (Math.hypot(f.absoluteX - h.x, f.absoluteY - h.y) > DRAG_SLOP) GestureStateManager.activate(e.handlerTag);
    },
    onActivate: (e) => {
      'worklet';
      finger.value = { x: e.absoluteX, y: e.absoluteY };
      told.value = { x: e.absoluteX, y: e.absoluteY, done: false };
      scheduleOnRN(start, e.absoluteX, e.absoluteY);
    },
    onUpdate: (e) => {
      'worklet';
      const { absoluteX: x, absoluteY: y } = e;
      finger.value = { x, y };
      // Home only needs to know which place it is over.
      if (Math.hypot(x - told.value.x, y - told.value.y) < 3) return;
      told.value = { x, y, done: false };
      scheduleOnRN(move, x, y);
    },
    onDeactivate: (e) => {
      'worklet';
      told.value = { ...told.value, done: true };
      scheduleOnRN(end, e.absoluteX, e.absoluteY, true);
    },
    onFinalize: () => {
      'worklet';
      if (told.value.done) return;
      told.value = { ...told.value, done: true };
      scheduleOnRN(end, 0, 0, false);
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false} style={style ?? { flex: 1 }}>{children}</View>
    </GestureDetector>
  );
}
