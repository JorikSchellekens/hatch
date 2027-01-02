// Where Android draws the still wallpaper, how much memory our copies take, and whether this phone
// gets glass. Pure, so it runs under `bun test`. All lengths are in the unit you pass in (dp here).

export type Frame = { x: number; y: number; width: number; height: number };

/**
 * Android fits the picture so it fills the screen, slides the spare width with the home page
 * (offset 0..1) and enlarges the result about the middle of the screen (Android 11 and later:
 * config_wallpaperMaxScale). Source: WallpaperController.updateWallpaperOffset, WindowState.
 */
export function wallpaperFrame(o: { picture: { width: number; height: number }; screen: { width: number; height: number }; offset: number; zoom: number }): Frame {
  const { picture, screen, zoom } = o;
  const fit = Math.max(screen.width / picture.width, screen.height / picture.height);
  const w = picture.width * fit;
  const h = picture.height * fit;
  const x = -(w - screen.width) * Math.min(1, Math.max(0, o.offset));
  const y = -(h - screen.height) / 2;
  const cx = screen.width / 2;
  const cy = screen.height / 2;
  return { x: cx + (x - cx) * zoom, y: cy + (y - cy) * zoom, width: w * zoom, height: h * zoom };
}

/** How far the wallpaper moves over all pages. */
export function wallpaperTravel(o: Parameters<typeof wallpaperFrame>[0]): number {
  return wallpaperFrame({ ...o, offset: 0 }).x - wallpaperFrame({ ...o, offset: 1 }).x;
}

/** What can ever be behind the screen: wider than it when the wallpaper slides with the pages. */
export const behindScreen = (frame: Frame, slides: boolean, screen: { width: number; height: number }): Frame => ({ x: slides ? frame.x : 0, y: 0, width: slides ? frame.width : screen.width, height: screen.height });

/**
 * How long home is left alone after a copy that took `cost` ms, the `n`th since a finger was last on it. Short at first:
 * after a start its icons arrive one by one, and the glass should not keep the empty places. Then longer each time, so
 * that a home that always moves (a clock, a game) is copied at most 2.5 % of the time.
 */
export const restFor = (n: number, cost: number) => cost * Math.min(40, 2 ** Math.max(0, n));

/** Pixel sizes of the copies for an area of `width` x `height` dp. Never sharper than the screen. */
export function copySizes(copies: readonly { scale: number }[], width: number, height: number, dpr: number) {
  return copies.map((c) => ({ width: Math.max(1, Math.round(width * Math.min(c.scale, dpr))), height: Math.max(1, Math.round(height * Math.min(c.scale, dpr))) }));
}

/** Bytes of all copies, 4 a pixel. */
export const copyBytes = (...a: Parameters<typeof copySizes>) => copySizes(...a).reduce((n, c) => n + c.width * c.height * 4, 0);

export type NoGlass = 'off' | 'contrast' | 'old' | 'small' | 'live' | 'noAccess' | 'unreadable' | 'slow';

/** Why this phone gets the solid bar, or null for glass. */
export function whyNoGlass(o: { material: string; highContrast: boolean; sdk: number; lowRam: boolean; picture: 'still' | 'live' | 'noAccess' | 'unreadable'; slow: boolean }): NoGlass | null {
  if (o.material === 'solid') return 'off';
  if (o.highContrast) return 'contrast';
  if (o.sdk < 29) return 'old';
  if (o.lowRam) return 'small';
  if (o.picture !== 'still') return o.picture;
  return o.slow ? 'slow' : null;
}

type Colour = [number, number, number];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** How much of `tint` over `behind` gives `want`; none when what is behind is there already. */
const share = (behind: number, want: number, tint: number) => ((behind - want) * (tint - want) >= 0 ? 0 : (behind - want) / (behind - tint));

/**
 * How much tint frosted glass needs for words to pass 4.5:1 on the brightest (dark theme) or
 * darkest (light theme) tenth of what is behind. Linear luminance 0..1. `open`: the picture is dimmed.
 */
export function frostTint(r: { lo: number; hi: number }, light: boolean, open: boolean): number {
  if (light) return clamp(share(r.lo, 0.3, 0.86), open ? 0.52 : 0.62, open ? 0.86 : 0.85);
  const hi = open ? r.hi * 0.52 : r.hi;
  return clamp(share(hi, 0.052, 0.012), open ? 0.42 : 0.24, open ? 0.86 : 0.92);
}
/**
 * The same at Full, where sixty names stand on it: as much as they need over the brightest (darkest) part of
 * all that is behind, and no more, so a dark, calm picture keeps its depth. The words' own room above 4.5:1 is
 * for what the shader adds: light high up, tooth, the strong colour.
 */
export function fullTint(r: { lo: number; hi: number }, light: boolean): number {
  if (light) return clamp(share(r.lo, 0.4, 0.86), 0.34, 0.9);
  return clamp(share(r.hi, 0.075, 0.014), 0.34, 0.92);
}

/** The picture's strongest single hue, not an average that turns to mud, and what the glass is tinted with. Linear. */
export function lightOf(rgba: ArrayLike<number>, light: boolean): { lamp: Colour; deep: Colour } {
  const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  const sum = [0, 0, 0];
  const n = rgba.length / 4;
  for (let i = 0; i < n; i++) {
    const c = [toLinear(rgba[i * 4] / 255), toLinear(rgba[i * 4 + 1] / 255), toLinear(rgba[i * 4 + 2] / 255)];
    const [r, g, b] = c;
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    const weight = chroma ** 1.5 * max ** 0.5 * (0.6 + (0.8 * i) / n) * (r > b ? 1.5 : 1) + 1e-9;
    const hue = chroma < 1e-5 ? 0 : max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    const bin = bins[Math.min(23, Math.floor(hue * 4))];
    for (let j = 0; j < 3; j++) {
      bin[j] += c[j] * weight;
      sum[j] += c[j];
    }
    bin[3] += weight;
  }
  const power = (i: number) => bins[(i + 23) % 24][3] * 0.6 + bins[i][3] + bins[(i + 1) % 24][3] * 0.6;
  const top = bins.reduce((best, _, i) => (power(i) > power(best) ? i : best), 0);
  const hue = [0, 1, 2].map((j) => bins[(top + 23) % 24][j] + bins[top][j] + bins[(top + 1) % 24][j]);
  const most = Math.max(...hue, 1e-9);
  const lamp = hue.map((v) => (light ? (v / most) ** 1.1 * 0.94 + 0.06 : (v / most) ** 1.35 * 0.96 + 0.04)) as Colour;
  const mean = Math.max(0.2126 * sum[0] + 0.7152 * sum[1] + 0.0722 * sum[2], 1e-6);
  const deep = sum.map((v) => (light ? 0.9 * (0.9 + 0.1 * Math.min(1.3, v / mean)) : 0.014 * (0.4 + (0.6 * v) / mean))) as Colour;
  return { lamp, deep };
}

/** Bright enough that dark glass turns grey on it: then the sheet is light, glass or solid. The mean light of the picture, 0..1. */
export function wantsLight(rgba: ArrayLike<number>): boolean {
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) sum += 0.2126 * toLinear(rgba[i] / 255) + 0.7152 * toLinear(rgba[i + 1] / 255) + 0.0722 * toLinear(rgba[i + 2] / 255);
  return sum / Math.max(1, rgba.length / 4) > 0.42;
}

/** Linear luminance in part of an RGBA picture: its darkest and brightest tenth, near enough. */
export function lumaIn(rgba: ArrayLike<number>, width: number, height: number, part: Frame): { lo: number; hi: number } {
  const l: number[] = [];
  const x1 = Math.min(width, Math.ceil(part.x + part.width));
  const y1 = Math.min(height, Math.ceil(part.y + part.height));
  for (let y = Math.max(0, Math.floor(part.y)); y < y1; y++)
    for (let x = Math.max(0, Math.floor(part.x)); x < x1; x++) {
      const i = (y * width + x) * 4;
      l.push(0.2126 * toLinear(rgba[i] / 255) + 0.7152 * toLinear(rgba[i + 1] / 255) + 0.0722 * toLinear(rgba[i + 2] / 255));
    }
  if (!l.length) return { lo: 0, hi: 1 };
  l.sort((a, b) => a - b);
  return { lo: l[Math.floor(0.08 * (l.length - 1))], hi: l[Math.floor(0.92 * (l.length - 1))] };
}
