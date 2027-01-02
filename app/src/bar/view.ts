// What the bar shows, by priority. One state at a time; what each looks like is rows/.
import { S } from '../strings';
import * as engine from '../engine/client';
import type { BarSlice } from '../engine/select';
import type { AllowItem } from './allow';
import { retryKind } from './keptWords';
import { doneLine } from './say';

export type BarView =
  | { kind: 'idle' }
  | { kind: 'typing' }
  | { kind: 'listening' }
  | { kind: 'review' }
  | { kind: 'note'; text: string; onPress?: () => void; word?: string; /** Something done on home by hand, and the way back. */ undo?: () => void; name?: string }
  | { kind: 'flash'; text: string }
  | { kind: 'working'; status: string; requestId: string; turn: engine.Turn }
  | { kind: 'done'; text: string; name: string | null; allow?: AllowItem | null }
  | { kind: 'needs'; text: string; onPress?: () => void; word?: string; /** Claude's usage limit, and the time it ends is known. */ limit?: boolean }
  | { kind: 'error'; text: string; turn: engine.Turn; retry: 'again' | 'reword' | null }
  | { kind: 'choosing'; question: string; options: { pick: string; label: string }[]; turn: engine.Turn };

export function timeOf(ms: number | null | undefined) {
  if (!ms) return null;
  try {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return null;
  }
}

export type Showing = {
  appId: string | null;
  st: BarSlice;
  turn: engine.Turn | null;
  talk: unknown;
  review: unknown;
  note: { text: string; onPress?: () => void; word?: string; undo?: () => void; name?: string } | null;
  flash: string | null;
  typing: unknown;
  /** The turn whose Done line is on its way in, or shown. */
  finish: { id: string; stage: 'settle' | 'show' } | null;
  allowFor: AllowItem | null;
  /** The usage limit has been said: only its dot is left. */
  limitIdle: boolean;
  onSheet: boolean;
  fieldOpen: boolean;
  onOpenSetup?: () => void;
  signIn(turn: engine.Turn | null): void;
};

export function viewOf({ appId, st, turn, talk, review, note, flash, typing, finish, allowFor, limitIdle, onSheet, fieldOpen, onOpenSetup, signIn }: Showing): BarView {
  let view: BarView;
  if (talk) view = { kind: 'listening' };
  else if (review) view = { kind: 'review' };
  else if (note) view = { kind: 'note', ...note };
  else if (turn?.phase === 'working' && st.down && engine.unsent(turn.requestId))
    view = { kind: 'needs', text: onOpenSetup ? S.needsNoEngine : S.needsEngineDown, word: onOpenSetup ? S.barSetUp : undefined, onPress: onOpenSetup ?? (() => engine.restartEngine()) };
  else if (turn?.phase === 'working') view = { kind: 'working', status: engine.gettingReady(turn.requestId) ? S.barGettingReady : turn.status || S.statusStart, requestId: turn.requestId, turn };
  else if (turn?.phase === 'done' && turn.stopped) view = { kind: 'flash', text: S.stoppedKept };
  else if (turn?.phase === 'done') {
    const show = finish?.id === turn.requestId && finish.stage === 'show';
    // During the settle the last status stays; then the done line rolls in.
    view = show ? { kind: 'done', text: allowFor ? allowFor.line : doneLine(turn), name: turn.name, allow: allowFor } : { kind: 'working', status: turn.status || S.statusStart, requestId: turn.requestId, turn };
  } else if (turn?.phase === 'choosing' && turn.choose) view = { kind: 'choosing', question: turn.choose.question, options: turn.choose.options, turn };
  else if (turn?.phase === 'needs' && turn.needs) {
    const needs = turn.needs;
    if (needs.kind === 'login') view = { kind: 'needs', text: S.needsSignIn, word: S.verbSignIn, onPress: () => signIn(turn) };
    else if (limitIdle) view = { kind: 'idle' };
    else {
      const time = timeOf(needs.resetsAt);
      view = { kind: 'needs', text: time ? S.needsLimit(time) : S.needsLimitNoTime, limit: !!time };
    }
  } else if (turn?.phase === 'error') view = { kind: 'error', text: turn.error || S.errorShort, turn, retry: turn.from === appId ? retryKind(turn) : null };
  else if (flash) view = { kind: 'flash', text: flash };
  else if (typing) view = { kind: 'typing' };
  // The sheet finds and opens apps whatever Claude is doing: there, signing in waits for the first wish (`signFirst`).
  else if (onSheet) view = { kind: 'idle' };
  else if (st.loggedIn === false) view = { kind: 'needs', text: st.login.stage === 'url' || st.login.stage === 'starting' ? S.signingIn : S.needsSignIn, word: S.verbSignIn, onPress: () => signIn(null) };
  else if (st.down)
    view = onOpenSetup
      ? { kind: 'needs', text: S.needsNoEngine, word: S.barSetUp, onPress: onOpenSetup }
      : { kind: 'needs', text: S.needsEngineDown, onPress: () => engine.restartEngine() };
  else view = { kind: 'idle' };
  // While the sheet is up its lower edge is the field. What Hatch was saying is there again when it goes down.
  if (fieldOpen && (view.kind === 'working' || view.kind === 'done' || view.kind === 'flash')) view = { kind: typing ? 'typing' : 'idle' };
  return view;
}
