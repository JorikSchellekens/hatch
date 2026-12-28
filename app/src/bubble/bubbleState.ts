// What the Hatch bubble (native Bubble.kt) shows for each Android app, from
// the engine's turns: the same change the bar shows, in the bubble's words.
//   working   the ring (a change or an Undo running)
//   needs     a dot: the change asks something (Allow and change), or sign-in / the limit
//   error     a dot: it did not work (tap: the bar, with the words kept)
//   done      Done, with Undo when the change can be undone (10 s, in the bubble)
//   idle      the mark
// Pure (no react-native import), so it runs under `bun test`.
export type BubblePhase = 'idle' | 'working' | 'needs' | 'error' | 'done';
export type BubbleTurn = { phase: BubblePhase; requestId: string | null; undo: boolean };

/** The fields of an engine Turn this needs (engine/client.ts Turn). */
export type TurnLike = {
  requestId: string;
  appId: string | null;
  phase: 'idle' | 'working' | 'done' | 'needs' | 'error' | 'choosing';
  kind: string;
  commit: string | null;
  stopped: boolean;
  t: number;
};

const PREFIX = 'android:';

function phaseOf(t: TurnLike, canUndo: boolean): BubbleTurn {
  switch (t.phase) {
    case 'working':
      return { phase: 'working', requestId: t.requestId, undo: false };
    case 'choosing':
    case 'needs':
      return { phase: 'needs', requestId: t.requestId, undo: false };
    case 'error':
      return { phase: 'error', requestId: t.requestId, undo: false };
    case 'done':
      // Stop: "Stopped. Your app is as it was." is the bar's; the bubble goes back to the mark.
      if (t.stopped) return { phase: 'idle', requestId: null, undo: false };
      // An Undo ends in Done too, but is not undone again from it (androidTurn.ts: no commit).
      return { phase: 'done', requestId: t.requestId, undo: canUndo && t.kind === 'ask' && !!t.commit };
    default:
      return { phase: 'idle', requestId: null, undo: false };
  }
}

/** Per original package: the newest Android turn's state. Apps with no turn are not listed (idle). */
export function bubbleTurns(turns: readonly TurnLike[], canUndo: boolean): Map<string, BubbleTurn> {
  const newest = new Map<string, TurnLike>();
  for (const t of turns) {
    if (!t.appId || !t.appId.startsWith(PREFIX)) continue;
    const pkg = t.appId.slice(PREFIX.length);
    const was = newest.get(pkg);
    if (!was || t.t >= was.t) newest.set(pkg, t);
  }
  const out = new Map<string, BubbleTurn>();
  for (const [pkg, t] of newest) {
    const b = phaseOf(t, canUndo);
    if (b.phase !== 'idle') out.set(pkg, b);
  }
  return out;
}

/** What to tell Bubble.kt: every app whose state changed since `before`, idle for the ones that went. */
export function bubbleChanges(before: Map<string, BubbleTurn>, now: Map<string, BubbleTurn>): [string, BubbleTurn][] {
  const out: [string, BubbleTurn][] = [];
  for (const [pkg, b] of now) {
    const was = before.get(pkg);
    if (!was || was.phase !== b.phase || was.requestId !== b.requestId || was.undo !== b.undo) out.push([pkg, b]);
  }
  for (const pkg of before.keys()) if (!now.has(pkg)) out.push([pkg, { phase: 'idle', requestId: null, undo: false }]);
  return out;
}
