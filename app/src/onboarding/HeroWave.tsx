// The onboarding hero wave (DESIGN 9, INTERACTION 4.13): the same three layers
// and maths as the Hatch bar's wave (DESIGN 5.2), 160 dp tall with A = 40 and
// the centre line at h / 2. One full-screen Skia canvas, so the same wave can:
//   - show progress (layers drawn up to x = progress * W, the rest a flat line
//     at 30 % alpha, no numbers),
//   - play the Done pulse at hero size ("You're in ✓"),
//   - shrink into the Hatch bar for the finale (height and amplitude to the
//     pill, centre line to the pill's lower edge, on the `spatial` spring),
//   - lift toward the status bar at half height on screens with a list (the
//     permissions step), so the list has room and the wave stays the same one.
// Everything is computed in worklets from shared values: no JS per frame.
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Canvas, Path, type SkPathBuilder, useClock, usePathValue } from '@shopify/react-native-skia';
import { useDerivedValue, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens, useTheme } from '@hatch/kit';

const W8 = tokens.wave;
const HERO_H = W8.hero.height;
const HERO_A = W8.hero.A;

/** Where the hero wave sits: centred, its top at 12 % of the screen below the status bar. */
export function heroTop(windowHeight: number, insetTop: number) {
  return insetTop + Math.round(windowHeight * 0.12);
}

/** The lifted wave: centre line this far below the status bar, amplitude scaled by `amp`. */
export const HERO_LIFT = { cy: 60, amp: 0.5 };

/** Where screen content starts under the lifted wave. */
export function liftedContentTop(insetTop: number, gap: number) {
  return insetTop + HERO_LIFT.cy + HERO_A * HERO_LIFT.amp + gap;
}

type Geo = { width: number; heroCy: number; liftCy: number; pillCy: number; pillA: number; sideMargin: number };

function lerp(a: number, b: number, s: number) {
  'worklet';
  return a + (b - a) * s;
}

function build(b: SkPathBuilder, layer: number, t: number, g: Geo, progress: number, pulse: number, shrink: number, lift: number) {
  'worklet';
  const L = W8.layers[layer];
  const inset = W8.insetX;
  const x0 = lerp(inset, g.sideMargin + inset, shrink);
  const w = Math.max(1, lerp(g.width - 2 * inset, g.width - 2 * g.sideMargin - 2 * inset, shrink));
  const cy = lerp(lerp(g.heroCy, g.liftCy, lift), g.pillCy, shrink);
  // Done pulse: the wave settles toward a line and comes back.
  const settle = 1 - 0.85 * Math.sin(Math.PI * Math.min(1, Math.max(0, pulse)));
  const A = lerp(HERO_A * lerp(1, HERO_LIFT.amp, lift), g.pillA, shrink) * settle * (1 + W8.working.breathe.depth * Math.sin((2 * Math.PI * t * 1000) / W8.working.breathe.period));
  const end = progress < 0 ? w : Math.max(0, Math.min(1, progress)) * w;
  let started = false;
  for (let x = 0; x <= end + 0.01; x += W8.sampleStep) {
    const xx = Math.min(x, end);
    // While it fills, its end comes down to the flat line still to go.
    const env = Math.pow(Math.sin((Math.PI * xx) / w), 1.5) * (progress < 0 ? 1 : Math.min(1, (end - xx) / 48));
    const y = cy + A * L.amp * env * Math.sin(2 * Math.PI * ((L.k * xx) / w - L.speed * t) + L.phase);
    if (!started) {
      b.moveTo(x0 + xx, y);
      started = true;
    } else b.lineTo(x0 + xx, y);
  }
}

function buildRest(b: SkPathBuilder, g: Geo, progress: number, shrink: number, lift: number) {
  'worklet';
  if (progress < 0 || progress >= 1) return;
  const inset = W8.insetX;
  const x0 = lerp(inset, g.sideMargin + inset, shrink);
  const w = Math.max(1, lerp(g.width - 2 * inset, g.width - 2 * g.sideMargin - 2 * inset, shrink));
  const cy = lerp(lerp(g.heroCy, g.liftCy, lift), g.pillCy, shrink);
  const p = Math.max(0, progress) * w;
  b.moveTo(x0 + p, cy);
  b.lineTo(x0 + w, cy);
}

export type HeroWaveProps = {
  /** 0..1 to show progress; -1 for the whole wave. */
  progress: SharedValue<number>;
  /** 0 -> 1 plays the Done pulse once. */
  pulse: SharedValue<number>;
  /** 0 = hero, 1 = inside the Hatch bar. */
  shrink: SharedValue<number>;
  /** 0 = hero, 1 = lifted toward the status bar at half height. */
  lift: SharedValue<number>;
};

export default function HeroWave({ progress, pulse, shrink, lift }: HeroWaveProps) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const clock = useClock();
  const top = heroTop(height, insets.top);
  const B = tokens.bar;
  const geo: Geo = {
    width,
    heroCy: top + HERO_H / 2,
    liftCy: insets.top + HERO_LIFT.cy,
    // The expanded pill's lower-edge wave line (INTERACTION 3.2: cy = h - 10).
    pillCy: height - insets.bottom - B.bottomGap - 10,
    pillA: W8.working.A,
    sideMargin: B.sideMargin,
  };

  const sec = () => {
    'worklet';
    return reduced ? 0 : clock.value / 1000;
  };
  const p0 = usePathValue((b) => {
    'worklet';
    build(b, 0, sec(), geo, progress.value, pulse.value, shrink.value, lift.value);
  });
  const p1 = usePathValue((b) => {
    'worklet';
    build(b, 1, sec(), geo, progress.value, pulse.value, shrink.value, lift.value);
  });
  const p2 = usePathValue((b) => {
    'worklet';
    build(b, 2, sec(), geo, progress.value, pulse.value, shrink.value, lift.value);
  });
  const rest = usePathValue((b) => {
    'worklet';
    buildRest(b, geo, progress.value, shrink.value, lift.value);
  });
  // Text sits on the wave once it is in the bar (alphaUnderText).
  const under = useDerivedValue(() => lerp(1, W8.alphaUnderText, shrink.value));
  const a0 = useDerivedValue(() => W8.layers[0].alpha * under.value);
  const a1 = useDerivedValue(() => W8.layers[1].alpha * under.value);
  const a2 = useDerivedValue(() => W8.layers[2].alpha * under.value);
  const frontStroke = useDerivedValue(() => W8.layers[0].stroke + 1.5 * Math.sin(Math.PI * Math.min(1, Math.max(0, pulse.value))));
  const colour = (role: string) => (t.colors as unknown as Record<string, string>)[role];

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path path={rest} style="stroke" strokeWidth={2} strokeCap="round" color={colour('primary')} opacity={0.3} />
      <Path path={p2} style="stroke" strokeWidth={W8.layers[2].stroke} strokeCap="round" strokeJoin="round" color={colour(W8.layers[2].color)} opacity={a2} />
      <Path path={p1} style="stroke" strokeWidth={W8.layers[1].stroke} strokeCap="round" strokeJoin="round" color={colour(W8.layers[1].color)} opacity={a1} />
      <Path path={p0} style="stroke" strokeWidth={frontStroke} strokeCap="round" strokeJoin="round" color={colour(W8.layers[0].color)} opacity={a0} />
    </Canvas>
  );
}

export { HERO_H };
