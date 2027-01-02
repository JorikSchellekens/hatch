import { PRESENCE } from '../sheet/tokens';

/** How long the field stays before it is the mark again; null: it stays. */
export function restsAfter(now: { inApp: boolean; busy: boolean; kind: string; undo: boolean; line: boolean }): number | null {
  if (!now.inApp || now.busy || now.undo) return null;
  // While Hatch works the mark shows it: light goes through it.
  if (now.kind !== 'idle' && now.kind !== 'working') return null;
  return now.line ? PRESENCE.noteFor : PRESENCE.quietAfter;
}
