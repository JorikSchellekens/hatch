// The picture behind the glass, copied and blurred once: the still wallpaper with whatever home
// drew on it. Made when home settles, never per frame. Numbers and memory: place.ts.
import { AlphaType, ClipOp, ColorType, FilterMode, MipmapMode, Skia, TileMode, type SkCanvas, type SkImage } from '@shopify/react-native-skia';
import type { CopyOf } from './materials';
import { behindScreen, copySizes, lumaIn, wantsLight, type Frame } from './place';

/** Pixels from Kotlin: RGBA, 8 bits each, alpha multiplied in. */
export type Pixels = { width: number; height: number; bytes: Uint8Array };

export function toImage(p: Pixels): SkImage | null {
  return Skia.Image.MakeImage({ width: p.width, height: p.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul }, Skia.Data.fromBytes(p.bytes), p.width * 4);
}

export type Copies = {
  /** One for each asked for, in that order. */
  images: SkImage[];
  /** What they show, in screen dp. Wider than the screen when the wallpaper slides with the pages. */
  area: Frame;
  /** The wallpaper at one pixel in four dp, for its colour. RGBA. */
  wallpaper: ArrayLike<number>;
  /** Luminance behind a part of the screen, for the amount of tint: with what home drew there, or without. */
  behind: (part: Frame, home: boolean) => { lo: number; hi: number };
  dispose: () => void;
};

const LINEAR = [FilterMode.Linear, MipmapMode.Linear] as const;
const whole = (i: SkImage) => Skia.XYWHRect(0, 0, i.width(), i.height());

/** Draws into a surface of its own and hands the pixels back free of this thread's graphics context. */
function picture(width: number, height: number, draw: (canvas: SkCanvas) => void): SkImage {
  const surface = Skia.Surface.MakeOffscreen(width, height);
  if (!surface) throw new Error('no surface');
  draw(surface.getCanvas());
  surface.flush();
  const shot = surface.makeImageSnapshot();
  const plain = shot.makeNonTextureImage() ?? shot;
  if (plain !== shot) shot.dispose();
  surface.dispose();
  return plain;
}

/** The wallpaper where Android puts it, with home's drawing on it or not. */
const drawn = (wallpaper: SkImage, frame: Frame, area: Frame, width: number, height: number, home: SkImage | null, screen: { width: number; height: number }) =>
  picture(width, height, (canvas) => {
    const paint = Skia.Paint();
    canvas.scale(width / area.width, height / area.height);
    canvas.translate(-area.x, -area.y);
    canvas.drawImageRectOptions(wallpaper, whole(wallpaper), Skia.XYWHRect(frame.x, frame.y, frame.width, frame.height), ...LINEAR, paint);
    if (home) canvas.drawImageRectOptions(home, whole(home), Skia.XYWHRect(0, 0, screen.width, screen.height), ...LINEAR, paint);
  });

/** One pixel in four dp. */
const tiny = (area: Frame) => ({ w: Math.round(area.width / 4), h: Math.round(area.height / 4) });
function pixelsIn(image: SkImage): ArrayLike<number> {
  const pixels = image.readPixels(0, 0, { width: image.width(), height: image.height(), colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as ArrayLike<number> | null;
  image.dispose();
  if (!pixels) throw new Error('no pixels');
  return pixels;
}

/** Light or dark by the picture: the same answer for glass and for its solid twin. */
export function toneOf(wallpaper: SkImage, frame: Frame, slides: boolean, screen: { width: number; height: number }): 'light' | 'dark' {
  const area = behindScreen(frame, slides, screen);
  const { w, h } = tiny(area);
  return wantsLight(pixelsIn(drawn(wallpaper, frame, area, w, h, null, screen))) ? 'light' : 'dark';
}

export function makeCopies(o: {
  wallpaper: SkImage;
  frame: Frame;
  home: SkImage | null;
  copies: readonly CopyOf[];
  slides: boolean;
  screen: { width: number; height: number };
  dpr: number;
}): Copies {
  const { frame, screen } = o;
  const area = behindScreen(frame, o.slides, screen);
  const sizes = copySizes(o.copies, area.width, area.height, o.dpr);
  const images: SkImage[] = [];
  const dispose = () => images.forEach((x) => x.dispose());
  const behind = (home: boolean, width: number, height: number) => drawn(o.wallpaper, frame, area, width, height, home ? o.home : null, screen);
  try {
    o.copies.forEach((c, i) => {
      const { width, height } = sizes[i];
      if (!c.sigma) return images.push(behind(c.home, width, height));
      // Each blur starts from the widest one before it, so wide ones stay cheap: variances add up.
      const j = o.copies.findLastIndex((b, k) => k < i && b.home === c.home && b.sigma < c.sigma);
      const from = j < 0 ? behind(c.home, width, height) : images[j];
      const sigma = Math.sqrt(c.sigma ** 2 - (j < 0 ? 0 : o.copies[j].sigma) ** 2) * (width / area.width);
      const paint = Skia.Paint();
      paint.setImageFilter(Skia.ImageFilter.MakeBlur(sigma, sigma, TileMode.Clamp, null));
      images.push(
        picture(width, height, (canvas) => {
          const edge = Skia.XYWHRect(0, 0, width, height);
          canvas.clipRect(edge, ClipOp.Intersect, false);
          canvas.drawImageRectOptions(from, whole(from), edge, ...LINEAR, paint);
        })
      );
      if (j < 0) from.dispose();
    });
    const { w, h } = tiny(area);
    const read = (home: boolean) => pixelsIn(behind(home, w, h));
    const wallpaper = read(false);
    const all = o.home ? read(true) : wallpaper;
    const part = (p: Frame): Frame => ({ x: ((p.x - area.x) * w) / area.width, y: (p.y * h) / area.height, width: (p.width * w) / area.width, height: (p.height * h) / area.height });
    return { images, area, wallpaper, behind: (p, home) => lumaIn(home ? all : wallpaper, w, h, part(p)), dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}
