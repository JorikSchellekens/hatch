// Pure (no react-native), so the layout test runs under `bun test`.

/**
 * EmptyState's illustration, in dp inside its box (top-left origin): a ghost of
 * the content to come (owner 2026-12-10: no icon in a circle). A faded row
 * behind, the front row with the app's icon on a tile and two text lines, a
 * faded row under it. Every shape lies wholly inside the box, which clips, so
 * nothing can reach the text below (test: packages/kit/test/emptyState.test.ts).
 */
export const EMPTY_ART = {
  box: { w: 184, h: 116 },
  back: { x: 20, y: 0, w: 144, h: 40, r: 14 },
  row: { x: 0, y: 20, w: 184, h: 68, r: 20 },
  tile: { x: 14, y: 32, w: 44, h: 44, r: 14 },
  icon: 24,
  line1: { x: 70, y: 40, w: 84, h: 10, r: 5 },
  line2: { x: 70, y: 58, w: 52, h: 10, r: 5 },
  under: { x: 20, y: 98, w: 144, h: 18, r: 9 },
} as const;

/** Every shape of the illustration as a rectangle, for the layout test. */
export function emptyArtShapes() {
  const a = EMPTY_ART;
  return [a.back, a.row, a.tile, a.line1, a.line2, a.under].map((s) => ({ x: s.x, y: s.y, w: s.w, h: s.h }));
}
