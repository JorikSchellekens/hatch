// What a thing is doing now, and the one button for it (design/next/SYSTEM.md 10). Out of what hatchd says and
// nothing else: no time that was not measured, no percentage. Pure; tested in runtime/test/place.test.ts.
import type { AppStatusItem, Turn, UpdateFixItem } from '../../engine/client';

export type Doing =
  /** Being made or changed. `now`: hatchd's own line; `stop`: whether it can be stopped. */
  | { is: 'making' | 'changing'; now: string | null; steps: string[]; turn: Turn | null; stop: boolean }
  | { is: 'asks'; turn: Turn }
  /** Claude needs a break, until `until` when it said so. */
  | { is: 'waits'; until: number | null; again: Again }
  | { is: 'signin'; turn: Turn | null }
  | { is: 'snag'; again: Again | null }
  | { is: 'still' };
/** What Try again does: the same turn, the same words, or Hatch's own fix. */
export type Again = { turn: Turn } | { words: string; isNew: boolean } | { fix: true };

export function doingOf({ appId, turns, status, fix }: { appId: string | null; turns: readonly Turn[]; status: readonly AppStatusItem[]; fix?: UpdateFixItem | null }): Doing {
  const mine = turns.filter((t) => t.appId !== null && t.appId === appId);
  const live = [...mine].reverse().find((t) => t.phase === 'working' || t.phase === 'choosing');
  if (live) return ofTurn(live);
  const last = mine[mine.length - 1];
  if (last && (last.phase === 'needs' || last.phase === 'error')) return ofTurn(last);
  if (fix?.state === 'checking' || fix?.state === 'fixing') return { is: 'changing', now: fix.status, steps: [], turn: null, stop: false };
  const here = status.find((e) => e.appId === appId);
  if (here?.state === 'working') return { is: here.isNew ? 'making' : 'changing', now: null, steps: [], turn: null, stop: false };
  if (here?.state === 'needs') {
    const again: Again | null = here.text ? { words: here.text, isNew: here.isNew } : null;
    if (here.why === 'signin') return { is: 'signin', turn: null };
    if (here.why === 'limit' && again) return { is: 'waits', until: null, again };
    return { is: 'snag', again };
  }
  if (fix && (fix.state === 'failed' || fix.state === 'needs')) return { is: 'snag', again: { fix: true } };
  return { is: 'still' };
}

/** A turn that may not have an app yet: a new thing has its place from the first moment. */
export function ofTurn(turn: Turn): Doing {
  if (turn.phase === 'choosing' && turn.choose) return { is: 'asks', turn };
  if (turn.phase === 'needs' && turn.needs) return turn.needs.kind === 'login' ? { is: 'signin', turn } : { is: 'waits', until: turn.needs.resetsAt ?? null, again: { turn } };
  if (turn.phase === 'error') return { is: 'snag', again: { turn } };
  if (turn.phase === 'working' || turn.phase === 'choosing')
    // Going back takes a moment and cannot be left half way.
    return { is: turn.isNew ? 'making' : 'changing', now: turn.status || null, steps: turn.steps, turn, stop: turn.kind !== 'undo' && turn.kind !== 'goBack' && turn.kind !== 'action' };
  return { is: 'still' };
}

/** The steps for the eye: what is done, and what is going on now, never the same line twice. */
export function stepsOf(d: Extract<Doing, { is: 'making' | 'changing' }>, first: string): { done: string[]; now: string } {
  const plain = (s: string) => s.replace(/…$/, '').trim();
  const now = plain(d.now ?? d.steps[d.steps.length - 1] ?? first);
  const done: string[] = [];
  for (const s of d.steps.map(plain)) if (s !== now && done[done.length - 1] !== s) done.push(s);
  return { done, now };
}
