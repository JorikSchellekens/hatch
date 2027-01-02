// The sheet of glass on home, as numbers: where it stands at each height, how it follows a finger
// and where it settles. Lengths in dp, y down, speeds in dp/s (down is positive). Pure, and every
// function is a worklet: the finger is followed on the UI thread. Tested in runtime/test/sheet.test.ts.
// Numbers: design/next/glass/hatch/NOTES.md.

/** Rest: the field. Half: the field on the keyboard, with answers above it. Full: every app. */
export type Height = 'rest' | 'half' | 'full';

export const FIELD = { margin: 20, height: 56, radius: 28, /** Above the system's own bar. */ gap: 10, /** Above the keyboard. */ keys: 12, line: 22, lines: 4, /** Its words grow this far with the phone's text: 21 on 28. */ largest: 1.27, /** Sides when open. */ open: 14, /** Its mark, before the words. */ mark: 54, /** Where its words begin once open. */ words: 48 } as const;
/** The field's height with home's bar size (ui.json) and the text size: 56, 76 at 200 %. */
export const fieldHeight = (size: number, text: number, lines = 1) => Math.round((FIELD.height + Math.max(0, text - 1) * 20) * size + (Math.min(FIELD.lines, Math.max(1, lines)) - 1) * FIELD.line * Math.min(text, FIELD.largest));
export const SHEET = {
  /** From the screen's sides. */ side: 10,
  radius: 36,
  /** Corner power: a softer shoulder than a circle's. */ power: 2.3,
  /** From the status bar to the top edge at Full. */ gap: 10,
  /** Glass below and above the field once open. */ below: 4,
  above: 8,
} as const;
/** Movement before a touch is a swipe, and the time after which a still finger is holding an icon. */
export const SLOP = 8;
export const HOLD_MS = 360;

const clamp = (x: number, a = 0, b = 1) => {
  'worklet';
  return Math.min(b, Math.max(a, x));
};
export const mix = (a: number, b: number, t: number) => {
  'worklet';
  return a + (b - a) * t;
};
export const smooth = (a: number, b: number, x: number) => {
  'worklet';
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Pulled past its end, a thing gives less and less. */
export const rub = (x: number) => {
  'worklet';
  return 0.32 * (1 - 1 / (x * 1.7 + 1));
};

/** Reanimated's values for a spring of `response` seconds and `ratio` damping (1: no overshoot). */
export function spring(response: number, ratio: number, calm = false) {
  'worklet';
  const w = (2 * Math.PI) / (calm ? Math.min(response, 0.22) : response);
  return { mass: 1, stiffness: w * w, damping: 2 * (calm ? 1 : ratio) * w };
}
/** [response, damping] */
export const SPRINGS = { open: [0.44, 0.86], top: [0.46, 0.8], lift: [0.46, 0.8], full: [0.4, 1], move: [0.4, 0.82], in: [0.26, 1], out: [0.14, 1], list: [0.3, 1], letter: [0.3, 0.72], lit: [0.32, 0.86], page: [0.42, 0.88], deeper: [0.3, 1] } as const;

/** Home to Full under a finger: `p` 0 at rest, 1 at Full; past 1 it gives. */
export function risen(p: number, rest: number, full: number) {
  'worklet';
  const e = clamp(p);
  const over = p > 1 ? rub(p - 1) * 60 : 0;
  return { open: smooth(0, 0.6, e), full: smooth(0.1, 0.8, e), top: mix(rest, full, e) - over };
}

export type Pull = 'rise' | 'close' | 'closeHalf' | 'mid';
/**
 * Where a released sheet goes. `p`: how far it is on its way up (rise, close: 0 rest, 1 Full;
 * closeHalf: 0 rest, 1 Half; mid: 0 Half, 1 Full). A throw counts for as much as the distance it would cover.
 */
export function settle(pull: Pull, p: number, vy: number): Height {
  'worklet';
  if (pull === 'rise') return p - vy / 1400 > 0.2 ? 'full' : 'rest';
  if (pull === 'mid') return p - vy / 1100 > 0.28 ? 'full' : 'half';
  return 1 - p + vy / 1300 > 0.32 ? 'rest' : pull === 'close' ? 'full' : 'half';
}

export const WAIT = 0;
export const TAKE = 1;
export const LEAVE = 2;
/**
 * A finger on the open sheet, before it is clear what it wants. TAKE: the sheet follows it from now.
 * LEAVE: it is a scroll, a hold or a tap for what is under it. `down` is measured from the highest
 * point the finger reached since the list was at its top, so one long pull scrolls up and then closes.
 */
export function verdict(o: { height: Height; scroll: number; dx: number; dy: number; down: number; held: number; moved: number }) {
  'worklet';
  if (o.moved < SLOP && o.held >= HOLD_MS) return LEAVE;
  if (o.moved < SLOP) return WAIT;
  if (Math.abs(o.dx) > Math.abs(o.dy) && Math.abs(o.dx) > SLOP) return LEAVE;
  if (o.scroll <= 1 && o.down > SLOP) return TAKE;
  return o.height === 'half' && o.dy < -SLOP ? TAKE : WAIT;
}
/** A finger on home: up opens the sheet, down is home's own; sideways turns the page. */
export function homeVerdict(o: { dx: number; dy: number; held: number; moved: number }) {
  'worklet';
  if (o.moved < SLOP) return o.held >= HOLD_MS ? LEAVE : WAIT;
  return Math.abs(o.dy) > Math.abs(o.dx) ? TAKE : LEAVE;
}

/** Tiles in the sheet: `width` of the screen, the text's size (200 %: 2). */
export function tiles(width: number, columns: number, icon: number, text: number) {
  const side = 8.67;
  // Large text: one app a row with its name beside it, because names would not fit under icons.
  if (text >= 1.6) return { one: true, columns: 1, side, cell: width - 2 * side, first: 58, row: icon + 16, icon, foot: icon / 2 };
  const cell = (width - 2 * side) / columns;
  const name = 16 * Math.min(text, 1.6);
  return { one: false, columns, side, cell, /** Middle of the first icon from the sheet's top. */ first: 58, row: Math.round(icon + 8 + name + 12), icon, /** From an icon's middle to the bottom of its name. */ foot: icon / 2 + 5 + name };
}
export type Tiles = ReturnType<typeof tiles>;

/** How far the list can scroll in a window `view` high. */
export const listHeight = (n: number, columns: number, t: Tiles) => t.first + Math.ceil(n / columns) * t.row;

/** The sheet's top when it holds `n` tiles and no more ("Yours"): never above `full`. */
export function topFor(n: number, columns: number, t: Tiles, field: number, full: number) {
  return Math.max(full, field - 62 - t.first - (Math.max(1, Math.ceil(n / columns)) - 1) * t.row);
}

/** Answers stand on the field: where each one is, up from the field's top edge, and how high they reach. */
export function stand(apps: number, rows: number, columns: number, t: Tiles, rowHeight: number) {
  const lines = Math.ceil(apps / columns);
  const line = t.one ? t.row : t.row - 4;
  const at = Array.from({ length: apps }, (_, i) => ({ x: t.side + t.cell * ((i % columns) + 0.5), y: -(62 + Math.floor(i / columns) * line) }));
  let up = 10 + (lines ? 88 + (t.one ? t.row - 80 : t.row - 96) + (lines - 1) * line : 0);
  const rowAt = Array.from({ length: rows }, () => -(up += rowHeight));
  return { at, rowAt, height: up + (rows ? 10 : lines ? 8 : -2) };
}

/** The letter under a thumb at `y` on the strip from `top` to `bottom`. */
export function letterAt(y: number, top: number, bottom: number, n: number) {
  'worklet';
  return clamp(Math.floor(((y - top) / Math.max(1, bottom - top)) * n), 0, n - 1);
}
/** Home that moved up by `up` ends this far from the top: under the clock (`top`), from the first movement on. */
export function clockEdge(up: number, top: number) {
  'worklet';
  return top * clamp(up / 24);
}
/** Where the list goes for a letter whose first tile is in `row`: that row a third of the way down. */
export function letterScroll(row: number, rowHeight: number, view: number, max: number) {
  'worklet';
  return clamp(row * rowHeight - view * 0.36, 0, Math.max(0, max));
}

/** The height of the keyboard the field stands on (bar/keyboardSoon.ts). `seen`: it was up since the tap, so 0 now means it went. */
export const standsOn = (o: { kb: number; typing: boolean; seen: boolean; late: boolean; last: number }) => (o.kb > 0 || !o.typing || o.seen || o.late ? o.kb : o.last);
