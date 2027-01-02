// One canvas of Hatch's glass over a picture that was copied and blurred beforehand (copies.ts).
// Everything that moves is a shared value: nothing is drawn until one of them changes.
import React from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, FilterMode, ImageShader, MipmapMode, Rect, Shader, Skia } from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { FROST } from './shader';
import { FROST_NUMBERS } from './materials';
import type { Copies } from './copies';

type Live<T> = Readonly<{ value: T }>;
/** Everything in screen dp. The names are the shader's. */
export type GlassMotion = {
  /** The sheet: centre x, y, width, height, corner radius, corner power, thickness (1 at rest). */
  sheet: Live<number[]>;
  /** A drop that leaves it: centre, radius, how far the sheet reaches for it. */
  drop?: Live<number[]>;
  /** A small glass above it: centre x, y, width, height, corner radius, corner power, strength. */
  small?: Live<number[]>;
  /** 0 home as it is, 1 everything behind out of focus. */
  focus: Live<number>;
  /** 1 at Full. */
  full: Live<number>;
  /** 1 while home stands somewhere else than in the copies: the wallpaper alone. */
  bare?: Live<number>;
  /** Tint in the sheet and in the small glass (place.ts frostTint). */
  tint: Live<number[]>;
  /** Finger x, y and strength 0..1. */
  touch: Live<number[]>;
  /** Light along the lower edge while Hatch works: x and strength. */
  run: Live<number[]>;
  /** The lit answer: centre x, y, half width, half height, radius, strength. */
  lit: Live<number[]>;
};

let made: ReturnType<typeof Skia.RuntimeEffect.Make> | undefined;
const LINEAR = { filter: FilterMode.Linear, mipmap: MipmapMode.None };
/** The widest thing outside the glass: its shadow at rest (shader.ts). */
const SHADOW = 42;
const NONE = [0, 0, 0, 0];
const NO_SMALL = [0, 1e5, 2, 2, 1, 2, 0];

export default function Glass({ copies, light, colours, shift, motion, screen, dpr }: {
  copies: Copies;
  light: boolean;
  /** The colour of the light and of the glass (place.ts lightOf). */
  colours: { lamp: number[]; deep: number[] };
  /** How far the wallpaper has moved since the copies were made, dp. */
  shift: SharedValue<number>;
  motion: GlassMotion;
  screen: { width: number; height: number };
  dpr: number;
}) {
  const { sheet, drop, small, focus, full, bare, tint, touch, run, lit } = motion;
  const uniforms = useDerivedValue(() => {
    const [x, y, w, h, radius, power, thick] = sheet.value;
    const [sx, sy, sw, sh, sr, sp, sa] = small?.value ?? NO_SMALL;
    const [lx, ly, lw, lh, lr, la] = lit.value;
    return {
      S: [screen.width, screen.height], dpr, shift: shift.value,
      A: [x, y, w / 2, h / 2], Aq: [Math.min(radius, w / 2, h / 2), power, thick], D: drop?.value ?? NONE,
      M: [sx, sy, sw / 2, sh / 2], Mq: [Math.min(sr, sw / 2, sh / 2), sp, sa],
      focus: Math.min(1, Math.max(0, focus.value)), full: Math.min(1, Math.max(0, full.value)), bare: bare?.value ?? 0, light: light ? 1 : 0, tint: tint.value,
      touch: touch.value, sel: [lx, ly, lw, lh], selR: [lr, la], lamp: colours.lamp, deep: colours.deep, run: run.value, ...FROST_NUMBERS,
    };
  }, [copies, light, colours, screen.width, screen.height, dpr]);
  // At rest only the glass and its shadow are painted, not the whole screen.
  const area = useDerivedValue(() => {
    if (focus.value > 0) return { x: 0, y: 0, width: screen.width, height: screen.height };
    const [x, y, w, h] = sheet.value;
    const l = { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
    const d = drop?.value;
    if (d && d[2] > 0) {
      l.x0 = Math.min(l.x0, d[0] - d[2]);
      l.x1 = Math.max(l.x1, d[0] + d[2]);
      l.y0 = Math.min(l.y0, d[1] - d[2]);
      l.y1 = Math.max(l.y1, d[1] + d[2]);
    }
    const s = small?.value;
    if (s && s[6] > 0) {
      l.x0 = Math.min(l.x0, s[0] - s[2] / 2);
      l.x1 = Math.max(l.x1, s[0] + s[2] / 2);
      l.y0 = Math.min(l.y0, s[1] - s[3] / 2);
      l.y1 = Math.max(l.y1, s[1] + s[3] / 2);
    }
    return { x: l.x0 - SHADOW, y: l.y0 - SHADOW, width: l.x1 - l.x0 + 2 * SHADOW, height: l.y1 - l.y0 + 2 * SHADOW };
  }, [screen.width, screen.height]);
  const source = (made ??= Skia.RuntimeEffect.Make(FROST));
  if (!source) return null;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Rect rect={area}>
        <Shader source={source} uniforms={uniforms}>
          {copies.images.map((image, i) => (
            <ImageShader key={i} image={image} fit="fill" tx="clamp" ty="clamp" rect={copies.area} sampling={LINEAR} />
          ))}
        </Shader>
      </Rect>
    </Canvas>
  );
}
