// The drawer's A-Z letter scrubber (drawer.tsx): which letter is under the
// finger, and where the list goes for it.
//
// Build 107 measured the scrubber with measureInWindow when it was laid out.
// The drawer is always mounted and slides in with a translateY transform
// (index.tsx), and a transform never lays out again, so that measure was
// taken with the drawer closed, one screen height lower. Every touch then
// read as above the first letter and the list stayed at its top (owner,
// 2026-12-06: "Clicking the small letters on the [drawer] doesn't work").
// The scrubber now reads the finger in its own coordinates (the gesture
// handler's `y`), which already include the transform.
//
// Pure maths, so it runs under `bun test` (packages/kit/test/drawerGesture.test.ts).

/**
 * The letter index under a finger `y` dp from the top of a scrubber `height`
 * dp tall holding `count` letters. Above the top is the first letter, below
 * the bottom the last; -1 when there are no letters.
 */
export function letterIndexAt(y: number, height: number, count: number): number {
  if (count <= 0) return -1;
  if (!(height > 0) || !Number.isFinite(y)) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor((y / height) * count)));
}

/** The section to jump to for a letter, or -1 when no section has that title. */
export function sectionFor(titles: string[], letter: string): number {
  return titles.indexOf(letter);
}

/**
 * Where to scroll when the list cannot jump straight to a section because its
 * rows are not laid out yet (onScrollToIndexFailed): the average row height
 * times the flat index React Native gives. The jump is tried again after.
 */
export function estimatedOffset(index: number, averageItemLength: number): number {
  if (!(index > 0) || !(averageItemLength > 0)) return 0;
  return index * averageItemLength;
}

/**
 * One touch on the scrubber, from finger down to lift. `move` takes the
 * finger's y in the scrubber's own coordinates and calls `onLetter` once per
 * new letter under it (the list jumps, the phone ticks), never twice in a row
 * for the same letter. `end` on lift, so the next touch fires again.
 */
export function scrubTouch(onLetter: (letter: string) => void) {
  let last: string | null = null;
  return {
    move(y: number, height: number, letters: string[]): string | null {
      const l = letters[letterIndexAt(y, height, letters.length)];
      if (l == null || l === last) return null;
      last = l;
      onLetter(l);
      return l;
    },
    end() {
      last = null;
    },
  };
}
