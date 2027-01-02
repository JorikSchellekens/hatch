// Where the menu and an open folder stand on home, and how they grow there. Lengths in dp. Pure, tested in
// runtime/test/over.test.ts. Numbers: design/next/tokens.json component.menu and component.folder.
import { mix, smooth } from '../motion';

type Point = { x: number; y: number };
export const MENU = { width: 212, wide: 308, row: 48, high: 62, detail: 40, pad: 6, radius: 24, /** From the middle of the icon. */ away: 46, edge: 12, from: 24 } as const;
export const FOLDER = { width: 308, radius: 36, head: 66, row: 98, foot: 8, step: 96, tile: 60, edge: 24, small: 10.5, preview: 17.5 } as const;
const clamp = (v: number, a: number, b: number) => {
  'worklet';
  return Math.min(Math.max(a, b), Math.max(a, v));
};
/** 0 at normal text, 1 where names get large (160 %). */
const large = (text: number) => clamp((text - 1) / 0.6, 0, 1);

export type Box = { x: number; y: number; width: number; height: number; radius: number };
/** `rows`: which have a second line. `screen.foot` is what stays free below: the field. */
export function menuAt(icon: Point, rows: readonly boolean[], text: number, screen: { width: number; height: number; head: number; foot: number }) {
  const row = Math.round(mix(MENU.row, MENU.high, clamp(text - 1, 0, 1)));
  const width = Math.min(screen.width - 2 * MENU.edge, Math.round(mix(MENU.width, MENU.wide, large(text))));
  const heights = rows.map((two) => row + (two ? Math.round(MENU.detail * text) : 0));
  const whole = heights.reduce((a, b) => a + b, 0) + 2 * MENU.pad;
  const over = icon.y - MENU.away - screen.head;
  const under = screen.height - screen.foot - icon.y - MENU.away;
  // Above when the icon is low, or when there is no room under it; whichever side has more when neither is enough.
  const up = icon.y > screen.height * 0.46 || whole > under ? over >= whole || over >= under : false;
  const height = Math.min(whole, up ? over : under);
  const left = clamp(icon.x - 44, MENU.edge, screen.width - MENU.edge - width);
  const top = up ? icon.y - MENU.away - height : icon.y + MENU.away;
  return { left, top, width, height, up, heights, scrolls: whole > height };
}
/** The glass on its way: `t` 0 inside the icon, 1 out. */
export function menuBox(icon: Point, at: { left: number; top: number; width: number; height: number }, t: number): Box {
  'worklet';
  const w = mix(MENU.from, at.width, t);
  const h = mix(MENU.from, at.height, t);
  return { x: mix(icon.x, at.left + at.width / 2, t), y: mix(icon.y, at.top + at.height / 2, t), width: Math.max(2, w), height: Math.max(2, h), radius: Math.min(MENU.radius, w / 2, h / 2) };
}
/** Rows come one after the other, the one nearest the icon first. */
export function rowIn(t: number, from: number) {
  'worklet';
  return smooth(Math.min(0.9, 0.62 + 0.06 * from), Math.min(1, 0.86 + 0.04 * from), t);
}

export function folderAt(icon: Point, n: number, screen: { width: number; height: number; head: number; foot: number }) {
  const whole = FOLDER.head + Math.max(1, Math.ceil(n / 3)) * FOLDER.row + FOLDER.foot;
  const room = screen.height - screen.head - screen.foot;
  const height = Math.min(whole, room);
  const width = Math.min(FOLDER.width, screen.width - 2 * FOLDER.edge);
  return {
    x: clamp(icon.x, FOLDER.edge + width / 2, screen.width - FOLDER.edge - width / 2),
    y: clamp(icon.y, screen.head + height / 2, screen.height - screen.foot - height / 2),
    width, height, scrolls: whole > height,
  };
}
export function folderBox(icon: Point, at: { x: number; y: number; width: number; height: number }, tile: number, t: number): Box {
  'worklet';
  const w = Math.max(2, mix(tile, at.width, t));
  const h = Math.max(2, mix(tile, at.height, t));
  return { x: mix(icon.x, at.x, t), y: mix(icon.y, at.y, t), width: w, height: h, radius: Math.min(mix(tile / 2, FOLDER.radius, Math.min(1, Math.max(0, t))), w / 2, h / 2) };
}
/** Where the small icons of a closed folder are, from its middle. */
export function previewAt(i: number, tile: number) {
  'worklet';
  const j = Math.min(i, 3);
  const d = (FOLDER.small * tile) / FOLDER.tile;
  return { x: j % 2 ? d : -d, y: j < 2 ? -d : d, scale: FOLDER.preview / FOLDER.tile };
}
/** An icon's middle in the open folder, from the folder's top left. */
export const seatAt = (i: number, width: number) => ({ x: width / 2 + ((i % 3) - 1) * FOLDER.step, y: FOLDER.head + 34 + Math.floor(i / 3) * FOLDER.row });
export const inside = (p: Point, at: { x: number; y: number; width: number; height: number }, more: number) => Math.abs(p.x - at.x) <= at.width / 2 + more && Math.abs(p.y - at.y) <= at.height / 2 + more;
