// The resting Hatch bar inside apps (design/DESIGN.md 5.2a): a short piece of
// the wave. It moves while Hatch works (lineMoves.ts) and else lies still. Front layer only, one gentle crest drifting
// left to right, tapered ends, with a soft blurred glow drawn first.
import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { BlurMask, Canvas, Path, usePathValue } from '@shopify/react-native-skia';
import { useReducedMotion } from 'react-native-reanimated';
import { tokens, useTheme } from '@hatch/kit';
import { useClockWhile } from '../../../packages/kit/src/onScreen';
import { LINE_SETTLE_MS } from './lineMoves';

const R = tokens.wave.resting;

/**
 * `visible`: the app's window is in front. `moving`: lineMoves. Hidden or at rest, the
 * line asks for no frames.
 */
export default function RestingLine({ visible, moving, still = false, style }: { visible: boolean; moving: boolean; still?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  // "Remove animations" on: the line is drawn still (DESIGN 4, 5.2a).
  const frozen = useReducedMotion() || still;
  const clock = useClockWhile(visible && !frozen, { moving, settle: LINE_SETTLE_MS });
  const { width: cw, height: ch } = R.canvas;
  const path = usePathValue((b) => {
    'worklet';
    const ms = frozen ? 0 : clock.value;
    const x0 = (cw - R.width) / 2;
    const cy = ch / 2;
    // About 15 points: sample every 4 dp across the 56 dp line.
    for (let x = 0; x <= R.width; x += 4) {
      const env = Math.pow(Math.sin((Math.PI * x) / R.width), 1.5);
      const y = cy + R.A * env * Math.sin(2 * Math.PI * ((R.k * x) / R.width - R.speed * (ms / 1000)));
      if (x === 0) b.moveTo(x0 + x, y);
      else b.lineTo(x0 + x, y);
    }
  });
  const colour = (t.colors as Record<string, string>)[R.color];
  return (
    <Canvas style={[{ width: cw, height: ch, opacity: R.opacity }, style]} pointerEvents="none">
      <Path path={path} style="stroke" strokeWidth={R.glow.stroke} strokeCap="round" color={colour} opacity={R.glow.alpha}>
        <BlurMask blur={R.glow.blurSigma} style="normal" />
      </Path>
      <Path path={path} style="stroke" strokeWidth={R.stroke} strokeCap="round" color={colour} />
    </Canvas>
  );
}
