// The sums behind the look controls. Pure, tested in runtime/test/settings.test.ts; numbers from design/next/tokens.json.
/** Icons on home as designed, dp; the slider runs from `small` to `large` times that. */
export const ICON = { size: 60, small: 0.84, large: 1.16, stick: 0.02, words: [0.93, 1.08] } as const;
/** Glass 0..1: up to the first number it is called clear, from the second it is the solid sheet. */
export const GLASS = { words: [0.12, 0.85] } as const;

/** 0, 1 or 2: which of three words a value goes by. */
export function wordOf(v: number, [a, b]: readonly [number, number] | readonly number[]): 0 | 1 | 2 {
  'worklet';
  return v < a ? 0 : v < b ? 1 : 2;
}
/** Where a finger puts a slider: 0..1, held a little at `stick`. */
export function slideTo(from: number, dx: number, width: number, stick: number | null, hold: number): number {
  'worklet';
  const k = Math.min(1, Math.max(0, from + dx / Math.max(1, width)));
  return stick !== null && Math.abs(k - stick) < hold ? stick : k;
}
export const sizeAt = (k: number) => {
  'worklet';
  return ICON.small + (ICON.large - ICON.small) * k;
};
export const atSize = (s: number) => Math.min(1, Math.max(0, (s - ICON.small) / (ICON.large - ICON.small)));

export type UiChange = { bar?: { material?: 'solid' | 'frost'; frosting?: number }; vibration?: boolean };
/** The slider at its far end is the solid sheet; before that, glass that hides more and more. */
export const glassAt = (v: number): UiChange => ({ bar: v >= GLASS.words[1] ? { material: 'solid', frosting: 0 } : { material: 'frost', frosting: Math.round((v / GLASS.words[1]) * 100) / 100 } });
export const atGlass = (bar: { material: string; frosting: number }) => (bar.material === 'solid' ? 1 : bar.frosting * GLASS.words[1]);

/** ui.json with a change in it, everything else in the file as it was. Null: the file is not ours to touch, it cannot be read. */
export function withUi(text: string | null, change: UiChange): string | null {
  let ui: Record<string, unknown> = {};
  if (text?.trim()) {
    try {
      const read: unknown = JSON.parse(text);
      if (!read || typeof read !== 'object' || Array.isArray(read)) return null;
      ui = read as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  const { bar, ...rest } = change;
  return JSON.stringify({ ...ui, ...rest, ...(bar ? { bar: { ...(ui.bar as object | undefined), ...bar } } : null) }, null, 2) + '\n';
}
