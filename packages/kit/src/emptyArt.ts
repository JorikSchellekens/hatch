// Pure (no react-native), so the layout test runs under `bun test`.

/**
 * EmptyState's illustration, in dp inside its box (top-left origin). Every shape
 * lies wholly inside the box, which clips, so nothing can reach the text below
 * (test: packages/kit/test/emptyState.test.ts).
 */
export const EMPTY_ART = {
  box: { w: 132, h: 120 },
  halo: { x: 10, y: 4, d: 112 },
  disc: { x: 26, y: 20, d: 80 },
  icon: 40,
  dot1: { x: 110, y: 10, d: 18 },
  dot2: { x: 10, y: 97, d: 11 },
} as const;

/** Every shape of the illustration as a rectangle, for the layout test. */
export function emptyArtShapes() {
  const a = EMPTY_ART;
  return [a.halo, a.disc, a.dot1, a.dot2].map((s) => ({ x: s.x, y: s.y, w: s.d, h: s.d }));
}
