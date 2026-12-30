// One canvas of Hatch's glass over a picture that was copied and blurred beforehand (copies.ts).
// Everything that moves is a shared value: nothing is drawn until one of them changes.
import React from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, FilterMode, ImageShader, MipmapMode, Rect, Shader, Skia } from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { FROST, LENS } from './shader';
import type { GlassMaterial } from './materials';
import type { Copies } from './copies';

/** A piece of glass, in screen dp. `own`: 1 is a button lit from inside. `thick`: 1 at rest. */
export type Piece = { x: number; y: number; w: number; h: number; radius: number; power?: number; thick?: number; own?: number };

export type GlassMotion = {
  /** The field, the results above it, a button in it, a new thing. Null: not there. */
  pieces: Readonly<{ value: (Piece | null)[] }>;
  /** How far pieces 1 to 3 reach for the ones before them, dp. */
  reach?: SharedValue<number[]>;
  /** 0 home as it is, 1 everything behind out of focus. */
  focus: SharedValue<number>;
  /** Finger x, y and strength 0..1. */
  touch: SharedValue<number[]>;
  /** Light along the lower edge while Hatch works (frost): x and strength. */
  run?: SharedValue<number[]>;
  /** Where the window light sits, dp from the left (lens looks). */
  glint?: SharedValue<number>;
  /** The chosen row: centre, half size, radius, alpha. */
  chosen?: SharedValue<number[]>;
};

const SOURCES = { frost: FROST, lens: LENS };
const made: Partial<Record<keyof typeof SOURCES, ReturnType<typeof Skia.RuntimeEffect.Make>>> = {};
const effect = (p: keyof typeof SOURCES) => (made[p] ??= Skia.RuntimeEffect.Make(SOURCES[p]));

const AWAY: Piece = { x: 0, y: 1e5, w: 2, h: 2, radius: 1 };
const LINEAR = { filter: FilterMode.Linear, mipmap: MipmapMode.None };
/** The widest thing outside a piece: its shadow at rest (shader.ts). */
const SHADOW = 42;

export default function Glass({ copies, material, light, tint, colours, shift, motion, screen, dpr }: {
  copies: Copies;
  material: GlassMaterial;
  light: boolean;
  /** How much tint at rest and open (place.ts frostTint, lensTint). */
  tint: readonly [rest: number, open: number];
  /** The colour of the light and of the glass (place.ts lightOf). */
  colours: { lamp: number[]; deep: number[] };
  /** How far the wallpaper has moved since the copies were made, dp. */
  shift: SharedValue<number>;
  motion: GlassMotion;
  screen: { width: number; height: number };
  dpr: number;
}) {
  const { pieces, reach, focus, touch, glint, run, chosen } = motion;
  const uniforms = useDerivedValue(() => {
    const all = [0, 1, 2, 3].map((i) => pieces.value[i] ?? AWAY);
    const f = Math.min(1, Math.max(0, focus.value));
    const c = chosen?.value ?? [0, 0, 1, 1, 1, 0];
    return {
      S: [screen.width, screen.height], dpr, shift: shift.value,
      B: all.flatMap((p) => [p.x, p.y, p.w / 2, p.h / 2]),
      Q: all.flatMap((p) => [Math.min(p.radius, p.w / 2, p.h / 2), p.power ?? 2, p.thick ?? 1, p.own ?? 0]),
      K: reach?.value ?? [0, 0, 0],
      focus: f, light: light ? 1 : 0, tint: tint[0] + (tint[1] - tint[0]) * f,
      touch: touch.value, glint: glint?.value ?? 96, run: run?.value ?? [0, 0], lamp: colours.lamp, deep: colours.deep, sel: c.slice(0, 4), selR: c.slice(4, 6),
      lens: [...material.lens], look: [...material.look], body: [...material.body], shine: [...material.shine],
    };
  }, [copies, material, light, tint, colours, screen.width, screen.height, dpr]);
  // At rest only the pieces and their shadows are painted, not the whole screen.
  const area = useDerivedValue(() => {
    if (focus.value > 0) return { x: 0, y: 0, width: screen.width, height: screen.height };
    const l = { x0: screen.width, y0: screen.height, x1: 0, y1: 0 };
    for (const p of pieces.value) {
      if (!p) continue;
      l.x0 = Math.min(l.x0, p.x - p.w / 2 - SHADOW);
      l.x1 = Math.max(l.x1, p.x + p.w / 2 + SHADOW);
      l.y0 = Math.min(l.y0, p.y - p.h / 2 - SHADOW);
      l.y1 = Math.max(l.y1, p.y + p.h / 2 + SHADOW);
    }
    return { x: l.x0, y: l.y0, width: Math.max(0, l.x1 - l.x0), height: Math.max(0, l.y1 - l.y0) };
  }, [screen.width, screen.height]);
  const source = effect(material.program);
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
