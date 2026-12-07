// The tour's depth: three large, soft colour fields (radial gradients, no blur
// mask) drifting slowly behind everything, so the surface never feels flat.
// One Skia canvas, positions computed from the frame clock in worklets: no JS
// per frame. "Remove animations" draws them still. `mood` (0..1, a shared
// value) moves the fields between two arrangements as the scenes change.
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Canvas, Circle, RadialGradient, useClock, vec } from '@shopify/react-native-skia';
import { useDerivedValue, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '@hatch/kit';

/** #RRGGBB plus an alpha 0..1 as #RRGGBBAA. */
function withAlpha(hex: string, a: number): string {
  const n = Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0');
  return hex.length === 7 ? `${hex}${n}` : hex;
}

type Field = { x0: number; y0: number; x1: number; y1: number; r: number; sx: number; sy: number; period: number; role: 'primaryContainer' | 'tertiaryContainer' | 'secondaryContainer' };

/** Fractions of the screen; sx/sy the drift in dp; period in s. */
const FIELDS: Field[] = [
  { x0: 0.1, y0: 0.18, x1: 0.85, y1: 0.12, r: 0.75, sx: 28, sy: 18, period: 19, role: 'primaryContainer' },
  { x0: 0.95, y0: 0.55, x1: 0.15, y1: 0.6, r: 0.65, sx: 22, sy: 30, period: 23, role: 'tertiaryContainer' },
  { x0: 0.3, y0: 0.95, x1: 0.75, y1: 0.9, r: 0.7, sx: 30, sy: 14, period: 29, role: 'secondaryContainer' },
];

export default function Backdrop({ mood }: { mood: SharedValue<number> }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const clock = useClock();
  const strength = t.dark ? 0.32 : 0.55;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      {FIELDS.map((f, i) => (
        <Blob key={i} f={f} clock={clock} mood={mood} reduced={reduced} width={width} height={height} color={(t.colors as unknown as Record<string, string>)[f.role]} strength={strength} />
      ))}
    </Canvas>
  );
}

function Blob({ f, clock, mood, reduced, width, height, color, strength }: { f: Field; clock: SharedValue<number>; mood: SharedValue<number>; reduced: boolean; width: number; height: number; color: string; strength: number }) {
  const r = f.r * Math.max(width, height) * 0.6;
  const centre = useDerivedValue(() => {
    const s = reduced ? 0 : clock.value / 1000;
    const m = mood.value;
    const x = (f.x0 + (f.x1 - f.x0) * m) * width + f.sx * Math.sin((2 * Math.PI * s) / f.period);
    const y = (f.y0 + (f.y1 - f.y0) * m) * height + f.sy * Math.cos((2 * Math.PI * s) / (f.period * 1.3));
    return vec(x, y);
  });
  const cx = useDerivedValue(() => centre.value.x);
  const cy = useDerivedValue(() => centre.value.y);
  return (
    <Circle cx={cx} cy={cy} r={r}>
      <RadialGradient c={centre} r={r} colors={[withAlpha(color, strength), withAlpha(color, 0)]} />
    </Circle>
  );
}
