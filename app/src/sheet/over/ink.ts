// The ink of words on the wallpaper, measured on the picture behind them (SPEC 3.5): black or white for a whole row,
// and under each name just enough shade that it reads at 4.5:1 on its worst pixel. Pure, tested in runtime/test/ink.test.ts.
import type { Frame } from '../../glass/place';
import type { WallpaperInk } from '../../../../packages/kit/src/launcher';

/** RGBA pixels of the wallpaper alone, and the part of the screen they show, dp. */
export type Picture = { rgba: ArrayLike<number>; width: number; height: number; area: Frame; /** It slides with the pages: anything along a row may come behind a name. */ slides: boolean };

export const BLACK = '#08090B';
export const WHITE = '#FFFFFF';
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const coded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const BLACK_LIGHT = 0.0027;
/** A little over 4.5, for what rounding takes. */
const RATIO = 4.6;
/** The brightest a ground may be under white, the darkest under black. */
const UNDER_WHITE = 1.05 / RATIO - 0.05;
const UNDER_BLACK = (BLACK_LIGHT + 0.05) * RATIO - 0.05;
/** Where a row turns from white to black: white words look calmer on a middling picture. */
const TURN = 0.36;

export function range(p: Picture, part: Frame): { lo: number; hi: number; mid: number } {
  const across = p.width / p.area.width;
  const down = p.height / p.area.height;
  const x0 = p.slides ? 0 : Math.max(0, Math.floor((part.x - p.area.x) * across));
  const x1 = p.slides ? p.width : Math.min(p.width, Math.ceil((part.x + part.width - p.area.x) * across));
  const y0 = Math.max(0, Math.floor((part.y - p.area.y) * down));
  const y1 = Math.min(p.height, Math.ceil((part.y + part.height - p.area.y) * down));
  let lo = 1;
  let hi = 0;
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * p.width + x) * 4;
      const l = 0.2126 * linear(p.rgba[i] / 255) + 0.7152 * linear(p.rgba[i + 1] / 255) + 0.0722 * linear(p.rgba[i + 2] / 255);
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
      sum += l;
      n++;
    }
  return n ? { lo, hi, mid: sum / n } : { lo: 0, hi: 1, mid: 0.3 };
}
/** How much black (under white words) or white (under black ones) the worst pixel needs, 0..1. Android mixes coded values. */
export const shadeFor = (black: boolean, r: { lo: number; hi: number }) => {
  if (!black) return r.hi <= UNDER_WHITE ? 0 : 1 - coded(UNDER_WHITE) / coded(r.hi);
  return r.lo >= UNDER_BLACK ? 0 : (coded(UNDER_BLACK) - coded(r.lo)) / (1 - coded(r.lo));
};

export function inkOn(p: Picture, names: Frame[]): WallpaperInk[] {
  if (!names.length) return [];
  const each = names.map((n) => range(p, n));
  const black = each.reduce((s, r) => s + r.mid, 0) / each.length >= TURN;
  const color = black ? BLACK : WHITE;
  return each.map((r) => {
    const a = Math.min(1, shadeFor(black, r));
    if (a < 0.01) return { dark: black, color, text: { color } };
    const shade = `rgba(${black ? '255,255,255' : '0,0,0'},${Math.ceil(a * 100) / 100})`;
    // The ground carries the contrast; its soft edge keeps it from looking like a label.
    return { dark: black, color, text: { color, backgroundColor: shade, borderRadius: 8, boxShadow: `0px 0px 7px 3px ${shade}`, paddingHorizontal: 3 } };
  });
}
