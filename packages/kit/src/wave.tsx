// The Hatch wave (design/DESIGN.md 5.2): three stroked sine layers, drawn in
// Skia, animated on the UI thread. Used by the Hatch bar and by mini-apps
// (at most once per screen, for listening, loading or a celebration).
import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { Canvas, Path, type SkPathBuilder, useClock, usePathValue } from '@shopify/react-native-skia';
import { useSharedValue, withTiming, Easing, type SharedValue } from 'react-native-reanimated';
import { tokens } from './tokens';
import { useTheme } from './theme';
import { waveInsetX, waveSampleStep } from './waveGeom';

const W = tokens.wave;

function buildLayer(
  b: SkPathBuilder,
  t: number,
  width: number,
  height: number,
  A: number,
  layer: (typeof W.layers)[number],
  boost: number,
  insetX: number,
  step: number
) {
  'worklet';
  const x0 = insetX;
  const w = Math.max(1, width - 2 * insetX);
  const cy = height / 2;
  const speed = layer.speed * (1 + W.step.speedGain * boost);
  const amp = A * (1 + W.step.ampGain * boost) * layer.amp;
  for (let x = 0; x <= w; x += step) {
    const env = Math.pow(Math.sin((Math.PI * x) / w), 1.5);
    const y = cy + amp * env * Math.sin(2 * Math.PI * ((layer.k * x) / w - speed * t) + layer.phase);
    if (x === 0) b.moveTo(x0 + x, y);
    else b.lineTo(x0 + x, y);
  }
}

export type WaveProps = {
  width: number;
  height: number;
  /** Amplitude in dp. Defaults to the Working value (5). */
  amplitude?: number;
  /** Increment to make the wave quicken briefly (one per step). */
  kick?: number;
  /** Breathe gently (Working). */
  breathe?: boolean;
  /** Multiplies every layer's alpha; 0.45 when text sits on the wave. */
  alpha?: number;
  /** Hold the wave at t = 0 (the idle pill's mark is still). */
  still?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** The Hatch wave. Colours come from the theme (primary, tertiary, secondary). */
export function Wave({ width, height, amplitude = W.working.A, kick = 0, breathe = true, alpha = 1, still = false, style }: WaveProps) {
  const t = useTheme();
  const clock = useClock();
  const A = useSharedValue(amplitude);
  const boost = useSharedValue(0);
  const boostAt = useSharedValue(0);

  React.useEffect(() => {
    A.value = withTiming(amplitude, { duration: tokens.motion.duration.medium, easing: Easing.bezier(...tokens.motion.easing.emphasized) });
  }, [amplitude, A]);

  React.useEffect(() => {
    if (kick > 0) {
      // boost = min(boost + kick, max), then decays with tau = decay ms (computed per frame below).
      const now = clock.value;
      const elapsed = Math.max(0, now - boostAt.value);
      const current = boost.value * Math.exp(-elapsed / W.step.decay);
      boost.value = Math.min(current + W.step.kick, W.step.maxBoost);
      boostAt.value = now;
    }
  }, [kick, boost, boostAt, clock]);

  const inset = waveInsetX(width);
  const step = waveSampleStep(width);
  const amp = (ms: number) => {
    'worklet';
    const breath = breathe && !still ? 1 + W.working.breathe.depth * Math.sin((2 * Math.PI * ms) / W.working.breathe.period) : 1;
    return A.value * breath;
  };
  const currentBoost = (ms: number) => {
    'worklet';
    return boost.value * Math.exp(-Math.max(0, ms - boostAt.value) / W.step.decay);
  };
  const p0 = usePathValue((b) => {
    'worklet';
    const ms = still ? 0 : clock.value;
    buildLayer(b, ms / 1000, width, height, amp(ms), W.layers[0], currentBoost(ms), inset, step);
  });
  const p1 = usePathValue((b) => {
    'worklet';
    const ms = still ? 0 : clock.value;
    buildLayer(b, ms / 1000, width, height, amp(ms), W.layers[1], currentBoost(ms), inset, step);
  });
  const p2 = usePathValue((b) => {
    'worklet';
    const ms = still ? 0 : clock.value;
    buildLayer(b, ms / 1000, width, height, amp(ms), W.layers[2], currentBoost(ms), inset, step);
  });
  const paths: SharedValue<any>[] = [p0, p1, p2];
  const colour = (role: string) => (t.colors as Record<string, string>)[role];

  return (
    <Canvas style={[{ width, height }, style]} pointerEvents="none">
      {/* Draw order: back (3) to front (1). */}
      {[2, 1, 0].map((i) => (
        <Path
          key={i}
          path={paths[i]}
          style="stroke"
          strokeWidth={W.layers[i].stroke}
          strokeCap="round"
          strokeJoin="round"
          color={colour(W.layers[i].color)}
          opacity={W.layers[i].alpha * alpha}
        />
      ))}
    </Canvas>
  );
}
