// Hatch's glass as numbers (shader.ts FROST says what each does). Changing the look is changing a line here.

/** A blurred copy of what is behind: sigma in dp, pixels per dp, with home drawn on it or the wallpaper alone. */
export type CopyOf = { sigma: number; scale: number; home: boolean };

export const COPIES: readonly CopyOf[] = [
  { sigma: 0, scale: 2, home: true },
  { sigma: 2, scale: 1, home: true },
  { sigma: 8, scale: 0.5, home: true },
  { sigma: 30, scale: 0.25, home: true },
  { sigma: 8, scale: 0.5, home: false },
  { sigma: 30, scale: 0.25, home: false },
];

export const FROST_NUMBERS = { lens: [15, 20, 26, 30], look: [0.12, 1.5, 0.24, 0.16], body: [1.15, 4.2, 0.5, 0.46], shine: [0.36, 1.3, 0.085, 0.01] };
