// What is behind the glass on home: the still wallpaper, where Android puts it, with home's own
// drawing on top. Read when it changes, copied when home settles, never while anything moves.
import React from 'react';
import { AccessibilityInfo, PixelRatio, useWindowDimensions } from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import type { SkImage } from '@shopify/react-native-skia';
import HatchLauncher, { type HomeLayer, type WallpaperPicture } from '../../../modules/hatch-launcher';
import type { BarMaterial } from '../ui/hatchUi';
import { COPIES } from './materials';
import { makeCopies, toImage, toneOf, type Copies } from './copies';
import { offset as wallpaperAt } from './offset';
import { wallpaperFrame, wallpaperTravel, whyNoGlass, type NoGlass } from './place';
import { onBarTouched, onHomeQuiet } from './barGlass';
import { onSheet, sheetHeight } from '../sheet/state';

/** Home has settled when its page has not moved for this long. */
const SETTLE_MS = 300;
/** After a finger went down nothing is copied for this long. */
const HANDS_OFF_MS = 900;
/** While nobody touches home (a clock ticks), copying takes at most one part in this many of the time. */
const SHARE = 40;
/** Pixels per dp of the sharpest copy (materials.ts). */
const SHARP = 2;
/** Pixels high: enough to tell light from dark, when there is no glass to make. */
const SMALL = 256;

export type Backdrop = { copies: Copies; shift: SharedValue<number>; screen: { width: number; height: number }; dpr: number };

export type Behind = {
  /** What the glass shows; null: no glass, or not yet. */
  backdrop: Backdrop | null;
  /** Why there will be none. */
  why: NoGlass | null;
  /** By the picture, with glass or without. Null: it cannot be read; undefined: not known yet. */
  tone: 'light' | 'dark' | null | undefined;
};

export function useBackdrop(material: BarMaterial, slow: boolean, layer: React.RefObject<HomeLayer | null>): Behind {
  const { width, height } = useWindowDimensions();
  const [contrast, setContrast] = React.useState(false);
  const [wall, setWall] = React.useState<(Omit<WallpaperPicture, 'picture'> & { image: SkImage | null }) | null>(null);
  const [copies, setCopies] = React.useState<Copies | null>(null);
  const shift = useSharedValue(0);
  const wanted = material !== 'solid';

  React.useEffect(() => {
    if (!wanted) return;
    void AccessibilityInfo.isHighTextContrastEnabled?.().then(setContrast, () => {});
    const sub = AccessibilityInfo.addEventListener('highTextContrastChanged', setContrast);
    return () => sub.remove();
  }, [wanted]);

  // The wallpaper: read once, and again only when Android says it is another one.
  const readId = React.useRef<number | null>(null);
  const size = wanted ? Math.round(height * SHARP) : SMALL;
  React.useEffect(() => {
    let gone = false;
    const read = async () => {
      if (!HatchLauncher?.wallpaperPicture) return setWall({ state: 'unreadable', id: -1, zoom: 1, sdk: 0, lowRam: false, image: null });
      const id = HatchLauncher.wallpaperId?.() ?? -1;
      if (id >= 0 && id === readId.current) return;
      readId.current = id;
      const { picture, ...facts } = await HatchLauncher.wallpaperPicture(size);
      if (gone) return;
      const image = picture ? toImage(picture) : null;
      setWall({ ...facts, state: facts.state === 'still' && !image ? 'unreadable' : facts.state, image });
    };
    const again = () => void read().catch(() => setWall(null));
    again();
    const subs = [HatchLauncher?.addListener('onColorsChanged', again), HatchLauncher?.addListener('onHomeShown', again)];
    return () => {
      gone = true;
      readId.current = null;
      subs.forEach((s) => s?.remove());
    };
  }, [size]);

  const tone = React.useMemo(() => {
    if (!wall) return undefined;
    const image = wall.image;
    if (!image) return null;
    const at = { picture: { width: image.width(), height: image.height() }, screen: { width, height }, offset: 0, zoom: wall.zoom };
    try {
      return toneOf(image, wallpaperFrame(at), wallpaperTravel(at) >= 1, at.screen);
    } catch {
      return null;
    }
  }, [wall, width, height]);

  const why = wall && whyNoGlass({ material, highContrast: contrast, sdk: wall.sdk, lowRam: wall.lowRam, picture: wall.state, slow });
  const usable = wanted && wall && !why && wall.image ? wall : null;

  React.useEffect(() => {
    if (!usable?.image) return setCopies(null);
    const image = usable.image;
    const screen = { width, height };
    const at = (offset: number) => ({ picture: { width: image.width(), height: image.height() }, screen, offset, zoom: usable.zoom });
    const travel = wallpaperTravel(at(0));
    let madeAt = 0;
    let home: SkImage | null = null;
    let first = true;
    let gone = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let due = false;
    let touchedAt = 0;
    let doneAt = 0;
    let cost = 0;
    const make = async () => {
      if (running || gone) return;
      // Home is asked for its picture on the main thread: never under an open sheet. Once it is down, then.
      if (!first && sheetHeight() !== 'rest') return void (due = true);
      due = false;
      running = true;
      const t0 = Date.now();
      const starts = first;
      try {
        const offset = wallpaperAt.at();
        if (offset === null) return; // Android has not said yes to a position: onMoved comes
        // The first one is the wallpaper alone, so the field has its glass soon; home is still drawing itself.
        const shot = first ? null : (await layer.current?.capture(SHARP)) ?? null;
        if (gone || (!shot && !first && offset === madeAt)) return;
        if (shot) {
          home?.dispose();
          home = toImage(shot);
        }
        const next = makeCopies({ wallpaper: image, frame: wallpaperFrame(at(offset)), home, copies: COPIES, slides: travel >= 1, screen, dpr: PixelRatio.get() });
        first = false;
        madeAt = offset;
        shift.value = -((wallpaperAt.at() ?? madeAt) - madeAt) * travel;
        setCopies(next);
      } catch {
        setCopies(null); // no room for them: the bar is a plain pill
      } finally {
        running = false;
        doneAt = Date.now();
        cost = doneAt - t0;
        if (starts && !first) settle();
      }
    };
    const settle = () => {
      clearTimeout(timer);
      const now = Date.now();
      const at = Math.max(now + SETTLE_MS, touchedAt + HANDS_OFF_MS, home && touchedAt < doneAt ? doneAt + cost * SHARE : 0);
      timer = setTimeout(() => ((timer = undefined), void make()), at - now);
    };
    void make();
    const offs = [
      wallpaperAt.onMoved((x) => {
        shift.value = -(x - madeAt) * travel;
        if (first) void make();
        else settle();
      }),
      onHomeQuiet(settle),
      onBarTouched(() => {
        touchedAt = Date.now();
        if (timer !== undefined) settle();
      }),
      onSheet((now) => now === 'rest' && due && settle()),
    ];
    const shown = HatchLauncher?.addListener('onHomeShown', settle);
    return () => {
      gone = true;
      clearTimeout(timer);
      offs.forEach((o) => o());
      shown?.remove();
      home?.dispose();
    };
  }, [usable, material, width, height, layer, shift]);

  // Freed once the canvas has had time to draw without them.
  React.useEffect(() => {
    if (!copies) return;
    return () => void setTimeout(copies.dispose, 500);
  }, [copies]);

  const backdrop = React.useMemo(() => (copies && !why ? { copies, shift, screen: { width, height }, dpr: PixelRatio.get() } : null), [copies, why, shift, width, height]);
  return { backdrop, why, tone };
}
