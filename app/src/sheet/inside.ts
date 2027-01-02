// People and things inside other apps, among the answers: a chat with Ana, a playlist, a new note. Apps offer
// these to the home screen themselves (their shortcuts), so it needs no permission and nothing is asked. A phone
// where Hatch is not the home app gives none.
import React from 'react';
import HatchLauncher from '../../../modules/hatch-launcher';

export type Inside = { package: string; id: string; user: number; label: string; app: string; icon: string | null };

/** Words longer than this are a wish, not a name. */
const MOST_WORDS = 4;
const WAIT_MS = 60;
const NONE: Inside[] = [];
let now: { text: string; found: Inside[] } = { text: '', found: NONE };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** What was found for these words; empty until the phone has answered. */
export const insideFor = (text: string): Inside[] => (now.text === text.trim() ? now.found : NONE);
/** Draws again when something was found. */
export const useInsideFound = () => React.useSyncExternalStore(subscribe, () => now);

/** Looks while somebody types. Once, by the field. */
export function useInside(text: string): void {
  const q = text.trim();
  useInsideFound();
  React.useEffect(() => {
    if (!HatchLauncher?.findShortcuts || q.length < 2 || q.split(/\s+/).length > MOST_WORDS) return;
    let gone = false;
    const id = setTimeout(() => {
      HatchLauncher!.findShortcuts!(q, 2, { size: 40, shape: 'circle' }).then(
        (found) => {
          if (gone) return;
          now = { text: q, found };
          listeners.forEach((l) => l());
        },
        () => {}
      );
    }, WAIT_MS);
    return () => {
      gone = true;
      clearTimeout(id);
    };
  }, [q]);
}

export const openInside = (it: Inside): boolean => HatchLauncher?.launchShortcut(it.package, it.id, { user: it.user }) ?? false;
