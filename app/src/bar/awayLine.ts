// The bar's "working away" line: other apps being changed, ready, or needing
// the owner, said in one honest line inside the idle pill (design/READY_PILL_AUDIT.md).
// Pure (no react-native), so it runs under `bun test`.
//
// - Groups, most pressing first: needs you, then ready, then working. The line
//   talks about one group and names its newest app; the other groups show on
//   their icons. Several in a group collapse into one line ("Movies and Nearby
//   Chat are ready", "3 changes working…").
// - Work nobody asked for (unasked: the after-update fix) is never in the line.
// - awayShow(): ready and working lines show for ANNOUNCE_MS once the window is
//   in front, then settle into a dot at the pill's end; needs you stays as a
//   line until the app is opened or the line is swiped away.
import type { AppStatusItem } from '../../../packages/kit/src/appStatus';
import { tokens } from '../../../packages/kit/src/tokens';
import { S } from '../strings';

export type AwayLine = {
  /** The app named first, and what a tap on the action opens. */
  appId: string;
  /** Every app the line speaks for: a swipe dismisses them all. */
  appIds: string[];
  text: string;
  tone: 'working' | 'ready' | 'needs';
  /**
   * What a tap does: open the app, or try the request again: a new app that never worked (the
   * words go back in the bar), or an Android app whose first copy failed (it runs again),
   * or bring in the version that waits.
   */
  action: 'open' | 'retry' | 'show';
  /** The app's name, for a retry. */
  name: string;
  actionLabel: string | null;
  /** For retry: the words asked last time. */
  retryText: string;
  /** Changes only when something new arrives (a new app in the group, or one finished again). */
  key: string;
};

const RANK: Record<AppStatusItem['state'], number> = { needs: 0, ready: 1, working: 2 };

export function awayLine(items: AppStatusItem[], skip: (e: AppStatusItem) => boolean): AwayLine | null {
  const list = items.filter((e) => !e.unasked && !skip(e));
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => RANK[a.state] - RANK[b.state] || b.t - a.t);
  const top = sorted[0];
  const group = sorted.filter((e) => e.state === top.state);
  const n = group.length;
  let text: string;
  if (top.state === 'working') text = n > 1 ? S.awayMany(n) : top.isNew ? S.awayMaking(top.name) : S.awayChanging(top.name);
  else if (top.state === 'ready') text = n === 1 ? S.awayReady(top.name) : n === 2 ? S.awayReadyTwo(top.name, group[1].name) : S.awayReadyMany(top.name, n - 1);
  else if (n > 1) text = S.awayNeedsMany(top.name, n - 1);
  else if (top.removed) text = S.awayRemoved(top.name);
  else if (top.why === 'interrupted') text = S.awayInterrupted(top.name);
  else if (top.why === 'signin') text = S.awaySignIn(top.name);
  else if (top.why === 'limit') text = S.awayLimit(top.name);
  else if (top.why === 'question') text = S.awayQuestion(top.name);
  else text = S.awayFailed(top.name);
  const retry = top.state === 'needs' && (top.removed || top.retry === true);
  return {
    appId: top.appId,
    appIds: group.map((e) => e.appId),
    text,
    tone: top.state,
    action: retry ? 'retry' : 'open',
    // Several working: no single app to open.
    actionLabel: top.state === 'working' ? null : retry ? S.awayTryAgain : S.awayOpen,
    name: top.name,
    retryText: retry ? top.text : '',
    key: `${top.state}|${group.map((e) => `${e.appId}:${e.t}`).sort().join(',')}`,
  };
}

/** A finished change to the app on screen that waits for the person to pause (runtime/versions.ts). */
export function heldLine(appId: string, t: number): AwayLine {
  return { appId, appIds: [], text: S.held, tone: 'ready', action: 'show', actionLabel: S.heldShow, name: '', retryText: '', key: `held|${appId}:${t}` };
}

/** How long a ready or working line shows before it settles into a dot (tokens.bar.awayAnnounce). */
export const ANNOUNCE_MS = tokens.bar.awayAnnounce;

export type AwayShow = 'line' | 'dot' | 'none';

/**
 * Line, dot or nothing, and when that changes by itself.
 * `announced`: key -> when that line first showed with its window in front.
 * Shared by every bar in the JS instance, so news is announced once, not once
 * per window. Records the start (mutates `announced`) the first time the
 * line can show while `front`. A key set to -Infinity was swiped away.
 */
export function awayShow(line: AwayLine | null, announced: Map<string, number>, front: boolean, now: number): { show: AwayShow; until: number | null } {
  if (!line) return { show: 'none', until: null };
  // A failure waits to be seen: it stays a line until the app is opened or the line is swiped away.
  if (line.tone === 'needs') return { show: 'line', until: null };
  let at = announced.get(line.key);
  if (at === undefined) {
    if (!front) return { show: 'dot', until: null };
    at = now;
    announced.set(line.key, at);
  }
  const until = at + ANNOUNCE_MS;
  return now < until ? { show: 'line', until } : { show: 'dot', until: null };
}

/**
 * Whether a sideways or downward slide on the idle pill dismisses the line:
 * the same distance as "slide sideways to cancel" while talking (cancelDragDistance).
 */
export function isDismissFling(dx: number, dy: number, D: number = tokens.bar.cancelDragDistance): boolean {
  'worklet';
  return (Math.abs(dx) > D && Math.abs(dx) > Math.abs(dy) * 1.5) || (dy > D && dy > Math.abs(dx) * 1.5);
}
