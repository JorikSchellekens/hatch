// Plain geometry for the Hatch wave, kept apart from Skia so it can be tested.
import { tokens } from './tokens';

const W = tokens.wave;

/**
 * Inset of the wave from each end of its box. Full size waves (the bar, the
 * onboarding hero) keep tokens.wave.insetX. Small marks (28 dp in the idle pill,
 * 16 dp in the sheet) shrink the inset to an eighth of the width, so the
 * drawable width stays three quarters of the box. With the fixed 16 dp inset a
 * 28 dp mark had max(1, 28 - 32) = 1 dp to draw in and showed nothing.
 */
export function waveInsetX(width: number): number {
  return Math.min(W.insetX, width / 8);
}

/** Drawable width of the wave inside a box of this width. */
export function waveDrawWidth(width: number): number {
  return Math.max(1, width - 2 * waveInsetX(width));
}

/** Distance between path points: tokens.wave.sampleStep, finer for small marks (at least 12 segments). */
export function waveSampleStep(width: number): number {
  return Math.max(1, Math.min(W.sampleStep, waveDrawWidth(width) / 12));
}

export type MarkStroke = { d: string; layer: 0 | 1 | 2; stroke: number; alpha: number; top: number; bottom: number };

/**
 * The Hatch mark: three short parallel sine strokes, front layer on top, in
 * tokens.wave.layers colour order. Pure and deterministic, so every render and
 * every remount draws the same thing; the caller turns `d` into an SkPath.
 * `top`/`bottom` are each stroke's extent including half the stroke width.
 */
export function waveMarkStrokes(width: number, height: number): MarkStroke[] {
  const M = W.mark;
  const stroke = Math.max(1, M.stroke * height);
  const amp = M.amp * height;
  const gap = M.gap * height;
  const x0 = stroke / 2 + 1;
  const w = Math.max(1, width - 2 * x0);
  const n = Math.max(8, Math.round(w));
  const out: MarkStroke[] = [];
  for (const i of [0, 1, 2] as const) {
    const cy = height / 2 + (i - 1) * gap;
    let d = '';
    for (let j = 0; j <= n; j++) {
      const x = x0 + (w * j) / n;
      const y = cy - amp * Math.sin((2 * Math.PI * M.periods * j) / n);
      d += (j === 0 ? 'M' : ' L') + x.toFixed(2) + ' ' + y.toFixed(2);
    }
    out.push({ d, layer: i, stroke, alpha: M.alpha[i], top: cy - amp - stroke / 2, bottom: cy + amp + stroke / 2 });
  }
  return out;
}
