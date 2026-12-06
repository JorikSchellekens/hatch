// The backdrop behind the resting line inside apps (DESIGN 5.2a). Owner report,
// build 108: in Deep Focus the bare resting line sat over an empty state's text
// at the bottom of the screen and read as strikethrough. The line now sits on a
// fade from the surface colour: solid (ui.json `bar.restScrim`) from the bottom
// of the screen to the top of the line's canvas, then fading to clear above it.
// The whole backdrop is exactly the bar reserve (useHatchBarInset), so a
// `<Screen>` scrolled to its end never has content under it.
//
// Pure (no react-native), so it runs under `bun test`.
import { tokens } from '../../../packages/kit/src/tokens';

const B = tokens.bar;
const R = tokens.wave.resting;

/** dp the backdrop fades over above the line's canvas: the rest of the reserve. */
export const REST_SCRIM_FADE = B.reserve - R.gapAboveNavInset - R.canvas.height;

export type RestScrim = {
  /** dp from the bottom of the screen. */
  height: number;
  /** Top to bottom: where (0..1 of height) and how opaque the surface colour is. */
  stops: { at: number; alpha: number }[];
};

/** The backdrop for a navigation inset and a strength (0..1); null when the strength is 0. */
export function restScrim(navInset: number, strength: number): RestScrim | null {
  const s = Math.min(1, Math.max(0, strength));
  if (s === 0) return null;
  const height = navInset + B.reserve;
  const solidFrom = REST_SCRIM_FADE / height; // the canvas top
  // An eased fade: soft at the top, nearly solid by the time it reaches the line.
  return {
    height,
    stops: [
      { at: 0, alpha: 0 },
      { at: solidFrom * 0.5, alpha: s * 0.45 },
      { at: solidFrom, alpha: s },
      { at: 1, alpha: s },
    ],
  };
}

/** `#rrggbb` + alpha as `#rrggbbaa` (other colour forms are returned as they are). */
export function withAlpha(hex: string, a: number): string {
  return hex.length === 7 ? hex + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0') : hex;
}
