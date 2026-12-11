// When an icon's image fails to load (its cached file was deleted or is being
// rewritten), the icon asks native for it again instead of staying blank.
// Bounded per key so a picture that can never load does not loop.

/**
 * What an icon draws: the picture once there is a URI, and the fallback tile
 * (letter, or a plain circle for Android apps) under it until the picture has
 * loaded. An icon is never blank: no URI yet, a URI whose file is still being
 * made or cannot be read all show the fallback.
 */
export function iconFace(uri: string | null, loaded: boolean): { image: boolean; fallback: boolean } {
  return { image: uri != null, fallback: uri == null || !loaded };
}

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
