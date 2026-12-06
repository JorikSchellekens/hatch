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
