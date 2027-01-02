// The one sheet on home: its height, and how it moves. HomeHost shows a single sheet, so there is one
// of everything. What stands on it is somebody else's business: every app (AppGrid.tsx) or a page (page.ts).
//
// Finger and springs live on the UI thread; JS hears where the sheet is going, once.
import React from 'react';
import { ReduceMotion, cancelAnimation, makeMutable, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { appSheetStore } from '../../../packages/kit/src/appSheet';
import { barGlass } from '../glass/barGlass';
import { SHEET, SPRINGS, mix, risen, rub, settle, smooth, spring, type Height, type Pull } from './motion';

const make = () => ({
  /** 0 home, 1 the sheet is up. */
  open: makeMutable(0),
  /** 1 at Full: home's icons are gone from the glass. */
  full: makeMutable(0),
  /** The top edge, while `pin` is 1. */
  top: makeMutable(0),
  pin: makeMutable(0),
  /** How far the glass stands above the field while `pin` is 0. */
  lift: makeMutable(0),
  /** 1 the list, 0 what stands on the field. */
  list: makeMutable(0),
  /** 1 while a page stands on it instead of the apps. */
  page: makeMutable(0),
  /** dp home moves up while a page that shows home is on the sheet (page.ts overHome), and 1 while that page itself is on top. */
  look: makeMutable(0),
  clear: makeMutable(0),
  /** How far what stands on it is scrolled. */
  scroll: makeMutable(0),
  /** Where the top belongs at each height: Full, Half (above the field), the field at rest. */
  at: makeMutable({ full: 56, half: 0, rest: 800 }),
  /** 0 rest, 1 half, 2 full: where it is or is going. */
  height: makeMutable(0),
  /** The pull under way: which, where the finger was, how far the sheet was. */
  pull: makeMutable<{ kind: Pull; y: number; p: number; from: number } | null>(null),
  moving: makeMutable(0),
  /** What stands on it is not put away by hand (page.ts stay): a pull down only gives. */
  stays: makeMutable(false),
  /** The lit answer: centre x, up from the field, half width, half height, radius, strength. */
  lit: makeMutable([0, 0, 40, 46, 26, 0]),
  /** The letter under the thumb: how far it is out, and its y. */
  letter: makeMutable(0),
  letterY: makeMutable(400),
  /** Reduced motion: short springs without a bounce. The finger still leads. */
  calm: makeMutable(false),
});
export type Motion = ReturnType<typeof make>;
let motion: Motion | null = null;
/** Made on first use: a window without the sheet holds nothing. */
export const sheetMotion = (): Motion => (motion ??= make());

/** The field's top edge now, and the sheet's. */
export function fieldTop(pill: SharedValue<number[]>) {
  'worklet';
  return pill.value[1] - pill.value[3] / 2;
}
export function sheetTop(m: Motion, pill: SharedValue<number[]>) {
  'worklet';
  const y = fieldTop(pill);
  return Math.min(mix(y - m.lift.value, m.top.value, m.pin.value), y - SHEET.above * Math.min(1, m.open.value));
}

/** How far home stands higher, for the page over it (settings). */
export function homeUp(m: Motion) {
  'worklet';
  return m.look.value * Math.min(1, Math.max(0, m.open.value));
}
/** How far home is out of focus: with the sheet, except under a page that shows home, until that is pulled up. */
export function away(m: Motion) {
  'worklet';
  const open = Math.min(1, Math.max(0, m.open.value));
  return m.clear.value ? open * (1 - m.clear.value * (1 - Math.min(1, Math.max(0, m.full.value)))) : open;
}

// ---- where JS thinks it is ------------------------------------------------------------------------

let height: Height = 'rest';
const listeners = new Set<(now: Height, was: Height) => void>();
function arrive(next: Height) {
  if (next === height) return;
  const was = height;
  height = next;
  listeners.forEach((l) => l(next, was));
}
export const sheetHeight = () => height;
export const onSheet = (l: (now: Height, was: Height) => void) => (listeners.add(l), () => void listeners.delete(l));
export const useSheetHeight = () => React.useSyncExternalStore(onSheet, sheetHeight);

// ---- moving ---------------------------------------------------------------------------------------

const HEIGHTS: Height[] = ['rest', 'half', 'full'];

function to(value: number, kind: readonly [number, number], calm: boolean, velocity = 0, done?: () => void) {
  'worklet';
  return withSpring(value, { ...spring(kind[0], kind[1], calm), velocity: calm ? 0 : velocity, reduceMotion: ReduceMotion.Never }, (finished) => {
    'worklet';
    if (finished) done?.();
  });
}

export const heightNow = (m: Motion): Height => {
  'worklet';
  return HEIGHTS[m.height.value];
};

/** Lets the sheet go to a height from wherever it is, with the speed it has. */
export function aim(m: Motion, pill: SharedValue<number[]>, next: Height, vy = 0) {
  'worklet';
  const calm = m.calm.value;
  const at = m.at.value;
  const now = sheetTop(m, pill);
  m.pull.value = null;
  m.moving.value = 1;
  const was = m.height.value;
  m.height.value = HEIGHTS.indexOf(next);
  const rested = () => {
    'worklet';
    m.moving.value = 0;
  };
  const speed = Math.max(-12, Math.min(12, -vy / 300));
  m.open.value = to(next === 'rest' ? 0 : 1, SPRINGS.open, calm, speed);
  m.full.value = to(next === 'full' ? 1 : 0, SPRINGS.full, calm);
  if (next === 'full') {
    if (was === 0) m.list.value = 1;
    else m.list.value = to(1, SPRINGS.in, calm);
    if (m.pin.value < 1) m.top.value = now;
    m.pin.value = 1;
    m.top.value = to(at.full, SPRINGS.top, calm, vy, rested);
    return;
  }
  if (next === 'half') {
    if (was === 0) m.list.value = 0;
    else m.list.value = to(0, SPRINGS.out, calm);
    // From here the top hangs on the field, which rides on the keyboard.
    m.lift.value = fieldTop(pill) - now;
    m.pin.value = 0;
    m.lift.value = to(at.half, SPRINGS.lift, calm, -vy, rested);
    return;
  }
  if (m.pin.value < 1) {
    m.lift.value = to(0, SPRINGS.lift, calm, -vy, rested);
    return;
  }
  m.top.value = to(at.rest, SPRINGS.top, calm, vy, () => {
    'worklet';
    m.pin.value = 0;
    m.lift.value = 0;
    m.moving.value = 0;
  });
}

/** The finger takes the sheet, still or moving. */
export function grab(m: Motion, pill: SharedValue<number[]>, y: number, kind: Pull) {
  'worklet';
  const now = sheetTop(m, pill);
  const at = m.at.value;
  for (const v of [m.open, m.full, m.top, m.lift, m.list]) cancelAnimation(v);
  m.moving.value = 1;
  if (kind === 'closeHalf') {
    m.pull.value = { kind, y, p: at.half > 0 ? Math.min(1, m.lift.value / at.half) : 1, from: now };
    return;
  }
  m.top.value = now;
  m.pin.value = 1;
  if (kind === 'rise') m.list.value = 1;
  m.pull.value = { kind, y, p: kind === 'mid' ? 0 : (at.rest - now) / Math.max(1, at.rest - at.full), from: now };
}

const share = (m: Motion, y: number) => {
  'worklet';
  const g = m.pull.value;
  if (!g) return 0;
  const at = m.at.value;
  if (g.kind === 'closeHalf') return g.p - (y - g.y) / 230;
  if (g.kind === 'mid') return g.p + (g.y - y) / Math.max(120, g.from - at.full);
  return g.p + (g.y - y) / Math.max(1, at.rest - at.full);
};

export function drag(m: Motion, y: number) {
  'worklet';
  const g = m.pull.value;
  if (!g) return;
  const at = m.at.value;
  const pulled = Math.max(0, share(m, y));
  const p = m.stays.value && g.kind !== 'mid' && pulled < 1 ? 1 - rub(1 - pulled) * 0.4 : pulled;
  if (g.kind === 'closeHalf') {
    const e = p > 1 ? 1 + rub(p - 1) * 0.5 : p;
    m.lift.value = at.half * e;
    m.open.value = Math.min(1, e);
  } else if (g.kind === 'mid') {
    m.top.value = mix(g.from, Math.min(g.from, at.full), Math.min(1, p)) - (p > 1 ? rub(p - 1) * 60 : 0);
    m.full.value = smooth(0, 1, p);
    m.list.value = smooth(0.1, 0.7, p);
  } else {
    const r = risen(p, at.rest, at.full);
    m.open.value = r.open;
    m.full.value = r.full;
    m.top.value = r.top;
  }
}

/** Released at `y` with speed `vy`: it goes where the throw points. */
export function drop(m: Motion, pill: SharedValue<number[]>, y: number, vy: number) {
  'worklet';
  const g = m.pull.value;
  if (!g) return;
  const at = m.at.value;
  let next = settle(g.kind, share(m, y), vy);
  if (next === 'rest' && m.stays.value) next = g.kind === 'close' ? 'full' : 'half';
  // All of the page stands at Half already, and only there it rides on the keyboard.
  if (next === 'full' && g.kind === 'mid' && at.rest - at.full <= at.half + 1) next = 'half';
  aim(m, pill, next, vy);
  scheduleOnRN(arrive, next);
}

/** From JS: a tap, Back, the keyboard. */
export function go(next: Height) {
  if (next === height) return;
  const m = sheetMotion();
  const { pill } = barGlass();
  scheduleOnUI(() => {
    'worklet';
    aim(m, pill, next);
  });
  arrive(next);
}

// Home asks for its list through the kit (appSheet).
appSheetStore.setHost({ height: () => height, go });

/** Out of sight (an app opened over home): back to rest with nothing to watch. */
export function putAway() {
  const m = sheetMotion();
  scheduleOnUI(() => {
    'worklet';
    for (const v of [m.open, m.full, m.top, m.lift, m.list]) cancelAnimation(v);
    m.open.value = m.full.value = m.pin.value = m.lift.value = m.moving.value = m.height.value = m.page.value = m.scroll.value = m.look.value = m.clear.value = 0;
    m.pull.value = null;
  });
  arrive('rest');
}

/** Where each height is, told by whoever lays it out. The sheet moves along if it stands there. */
export function setPlaces(next: { full: number; half: number; rest: number }) {
  const m = sheetMotion();
  scheduleOnUI(() => {
    'worklet';
    const was = m.at.value;
    m.at.value = next;
    if (m.pull.value) return;
    const calm = m.calm.value;
    if (m.height.value === 1 && next.half !== was.half && m.pin.value < 1) m.lift.value = to(next.half, SPRINGS.lift, calm);
    if (m.height.value === 2 && next.full !== was.full) m.top.value = to(next.full, SPRINGS.top, calm);
  });
}

// ---- what is typed, and what the sheet shows for it -------------------------------------------------

type Said = { /** In the field now; '' unless the person is typing. */ text: string; yours: boolean };
let said: Said = { text: '', yours: false };
const saidListeners = new Set<() => void>();
export const setSaid = (next: Partial<Said>) => {
  const merged = { ...said, ...next };
  if (merged.text === said.text && merged.yours === said.yours) return;
  said = merged;
  saidListeners.forEach((l) => l());
};
export const useSaid = () => React.useSyncExternalStore((l) => (saidListeners.add(l), () => void saidListeners.delete(l)), () => said);
