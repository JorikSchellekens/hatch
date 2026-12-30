// The glass looks as numbers (shader.ts). Changing a look is changing a line here.

/** A blurred copy of what is behind: sigma in dp, pixels per dp, with home drawn on it or the wallpaper alone. */
export type CopyOf = { sigma: number; scale: number; home: boolean };
type Four = readonly [number, number, number, number];
/** Four numbers each; what they mean belongs to the program and is written beside its uniforms. */
export type GlassMaterial = { program: 'frost' | 'lens'; copies: readonly CopyOf[]; lens: Four; look: Four; body: Four; shine: Four };

const SHARP: CopyOf = { sigma: 0, scale: 2, home: true };
const FOR_FROST: readonly CopyOf[] = [SHARP, { sigma: 2, scale: 1, home: true }, { sigma: 8, scale: 0.5, home: true }, { sigma: 30, scale: 0.25, home: true }, { sigma: 8, scale: 0.5, home: false }];
const FOR_LENS: readonly CopyOf[] = [SHARP, { sigma: 1.5, scale: 1, home: true }, { sigma: 4, scale: 0.5, home: true }, { sigma: 13, scale: 0.25, home: true }, { sigma: 38, scale: 0.25, home: true }];

export const MATERIALS = {
  /** Satin glass with light inside: Hatch's own. design/next/glass/frost. */
  frost: { program: 'frost', copies: FOR_FROST, lens: [15, 20, 26, 30], look: [0.12, 1.5, 0.24, 0.16], body: [1.15, 4.2, 0.5, 0.42], shine: [0.36, 1.3, 0.085, 0.01] },
  /** Coated lens: light bends most at the edge, smoke only behind words. design/next/glass/optic. */
  optic: { program: 'lens', copies: FOR_LENS, lens: [8, 10.5, 0, 1], look: [1.2, 1.2, 0.055, 0.35], body: [1, 0, 0, 0.2], shine: [118, 1, 0, 0] },
  /** Optic without colour fringes, to measure what they cost. */
  'optic-plain': { program: 'lens', copies: FOR_LENS, lens: [8, 10.5, 0, 1], look: [1.2, 1.2, 0, 0.35], body: [1, 0, 0, 0.2], shine: [118, 1, 0, 0] },
  /** Clear liquid: a round shoulder, no smoke, light all along the edge. design/next/glass/clear. */
  clear: { program: 'lens', copies: FOR_LENS, lens: [6, 0, 27, 0], look: [0.5, 2.1, 0.035, 0], body: [0, 1, 0.035, 0.035], shine: [900, 0, 0.42, 1] },
} as const satisfies Record<string, GlassMaterial>;

export type MaterialName = keyof typeof MATERIALS;
