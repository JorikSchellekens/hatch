// Never lose what was said (UX pass 2026-12-08): a request that failed, hit
// Claude's usage limit or needed sign-in keeps its words. Pure, unit tested in
// app/src/runtime/test/keptWords.test.ts; HatchBar wires it.
import type { Turn } from '../engine/client';

/** How long kept words wait for the next tap on the bar (after a limit: after it lifts). */
export const KEEP_WORDS_MS = 30 * 60_000;
/** A request that needed sign-in goes by itself if sign-in finishes within this. */
export const AFTER_LOGIN_MS = 15 * 60_000;

export type Kept = { text: string; until: number };

type T = Pick<Turn, 'kind' | 'phase' | 'text' | 'needs' | 'stopped'>;

/** The words to keep from a turn that ended without doing what was asked, or null. */
export function keepWords(turn: T, now: number): Kept | null {
  if (turn.kind !== 'ask' || !turn.text.trim()) return null;
  if (turn.phase === 'error') return { text: turn.text, until: now + KEEP_WORDS_MS };
  if (turn.phase === 'needs' && turn.needs) {
    const from = turn.needs.kind === 'limit' && turn.needs.resetsAt && turn.needs.resetsAt > now ? turn.needs.resetsAt : now;
    return { text: turn.text, until: from + KEEP_WORDS_MS };
  }
  return null;
}

/** The words to put in the typing field the bar opens now: only into an empty field, only while kept. */
export function prefillFrom(kept: Kept | null, now: number, typed: string): string | null {
  if (!kept || typed.trim() || now > kept.until) return null;
  return kept.text;
}

/**
 * The failed bar's one action. "again": send the same words (Claude was out of reach).
 * "reword": the change kept failing its checks, so the words go back into the field to say
 * it another way. null: nothing to retry (Undo, Go back, an action).
 */
export function retryKind(turn: Pick<Turn, 'kind' | 'why' | 'text'>): 'again' | 'reword' | null {
  if (turn.kind !== 'ask' || !turn.text.trim()) return null;
  return turn.why === 'checks' ? 'reword' : 'again';
}
