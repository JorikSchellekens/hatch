// When an icon's image fails to load (its cached file was deleted or is being
// rewritten), the icon asks native for it again instead of staying blank.
// Bounded per key so a picture that can never load does not loop.

export type IconRetry = {
  /** True when the icon with this key may fetch its URI again. Counts the attempt. */
  take(key: string): boolean;
  /** How many attempts this key has used. */
  used(key: string): number;
};

export function iconRetry(maxPerKey = 4): IconRetry {
  const counts = new Map<string, number>();
  return {
    take(key) {
      const n = counts.get(key) ?? 0;
      if (n >= maxPerKey) return false;
      counts.set(key, n + 1);
      return true;
    },
    used(key) {
      return counts.get(key) ?? 0;
    },
  };
}
