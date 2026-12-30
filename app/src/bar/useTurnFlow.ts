// What happens to a turn once it ends: Done and its Undo, an error that goes away, the usage limit
// lying down, a new app being born (INTERACTION 4.9).
import React from 'react';
import { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { requireOptionalNativeModule } from 'expo';
import { setMaking, tokens, useHaptics } from '@hatch/kit';
import * as engine from '../engine/client';
import HatchRuntime from '../../../modules/hatch-runtime';
import { nextAllow } from './allow';
import { doneSeen } from './doneSeen';
import { keepWords, retryKind, type Kept } from './keptWords';
import { takeSnap } from './snaps';
import { speakReply } from './tts';

const B = tokens.bar;
const DN = tokens.wave.done;
/** Android settings and rule grants (HatchRulesModule): the Done card's Allow. */
export const rulesNative = requireOptionalNativeModule<{ has(kind: string): boolean; openSettings(kind: string): boolean; askPending(app: string, key: string | null): Promise<string> }>('HatchRules');
const phoneHas = (kind: string) => (rulesNative ? rulesNative.has(kind) : true);
/** Done lines that must be read (a rule's answer, or one on two lines) hold 80 ms a character, up to 7 s. */
const READ_MS_PER_CHAR = 80;
const READ_HOLD_MAX = 7000;
function readHold(tn: { appId: string | null; doneText: string | null; rule?: boolean }): number {
  const text = tn.doneText ?? '';
  if (!tn.rule && text.length <= tokens.bar.statusMaxChars) return DN.hold;
  return Math.max(DN.hold, Math.min(READ_HOLD_MAX, text.length * READ_MS_PER_CHAR));
}
/** A failed request with Try again stays this long (long enough to reach for the button); its words are kept after. */
const ERROR_RETRY_MS = 6000;

export function useTurnFlow({ appId, turn, kept }: { appId: string | null; turn: engine.Turn | null; kept: React.RefObject<Kept | null> }) {
  const h = useHaptics();
  const [undoFor, setUndoFor] = React.useState<{ turn: engine.Turn; until: number } | null>(null);
  // A turn that removed this bar's own app: its window goes once Undo is no longer offered.
  const closeIfRemoved = (done: engine.Turn) => {
    if (!appId || !done.removedApps?.includes(appId)) return;
    try {
      HatchRuntime.closeApp(appId);
    } catch {}
  };
  const [finish, setFinish] = React.useState<{ id: string; stage: 'settle' | 'show' } | null>(null);
  const [limitIdle, setLimitIdle] = React.useState(false);
  const [birth, setBirth] = React.useState<string | null>(null);
  const bornFor = React.useRef<Set<string>>(new Set());

  // A rule this turn wrote needs something the phone has not allowed: the Done card says so, with Allow.
  const allowFor = React.useMemo(() => (turn?.phase === 'done' && !turn.stopped ? nextAllow(turn.allow, phoneHas) : null), [turn?.requestId, turn?.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // Done: settle (280 ms), sweep + check + haptic, hold, collapse with Undo (INTERACTION 4.9).
  React.useEffect(() => {
    if (!turn) return;
    if (turn.phase === 'done') {
      if (turn.stopped) {
        const id = setTimeout(() => engine.dismiss(turn.requestId), B.stoppedFor);
        return () => clearTimeout(id);
      }
      // Finished while the owner was elsewhere: the ready mark and line say it, no Done or Undo here.
      if (!doneSeen(engine.isVisible(appId ?? 'home'), turn.t, Date.now())) {
        if (turn.isNew && turn.appId) setMaking(turn.appId, 'ready');
        engine.dismiss(turn.requestId);
        closeIfRemoved(turn);
        return;
      }
      setFinish({ id: turn.requestId, stage: 'settle' });
      const a = setTimeout(() => {
        setFinish({ id: turn.requestId, stage: 'show' });
        h.done();
        if (turn.isNew && turn.appId) setMaking(turn.appId, 'ready');
        if (turn.answer) speakReply(turn.answer);
        // The timeline's picture of the app after this change (owner decision 6).
        if (appId && turn.appId === appId && turn.commit) takeSnap(appId, turn.commit);
      }, DN.settle);
      const b = setTimeout(() => {
        setFinish(null);
        // A change (commit) or an action that can be undone ("add a glass", SPEC 6.8).
        if (turn.commit || turn.undoable) setUndoFor({ turn, until: Date.now() + B.undoChipFor });
        else closeIfRemoved(turn);
        engine.dismiss(turn.requestId);
      }, DN.settle + DN.sweep + readHold(allowFor ? { ...turn, doneText: allowFor.line, rule: true } : turn));
      return () => {
        clearTimeout(a);
        clearTimeout(b);
      };
    }
    if (turn.phase === 'error') {
      // Red only here: Hatch gave up or could not reach Claude (owner decision 2).
      h.error();
      if (turn.from === appId) kept.current = keepWords(turn, Date.now());
      const long = (turn.error ?? '').length > 40;
      const id = setTimeout(() => engine.dismiss(turn.requestId), retryKind(turn) ? ERROR_RETRY_MS : long ? 4000 : B.errorTintFor);
      return () => clearTimeout(id);
    }
    if (turn.phase === 'needs') {
      h.needsYou();
      if (turn.from === appId) kept.current = keepWords(turn, Date.now());
      setLimitIdle(false);
      if (turn.needs?.kind === 'limit') {
        const id = setTimeout(() => setLimitIdle(true), B.limitCollapseAfter);
        return () => clearTimeout(id);
      }
    }
    if (turn.phase === 'working' && turn.isNew && turn.appId) {
      setMaking(turn.appId, 'making');
      // Home: a drop flies from the bar to the new icon, once per new app.
      if (appId === null && !bornFor.current.has(turn.appId)) {
        bornFor.current.add(turn.appId);
        setBirth(turn.appId);
      }
    }
  }, [turn?.phase, turn?.requestId, turn?.appId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Undo lives in the pill for 10 s; its line drains with the time left. This app removed
  // ("delete it", hatchd REMOVE APP): Done and Undo show here, then the window closes.
  React.useEffect(() => {
    if (!undoFor) return;
    const id = setTimeout(() => {
      setUndoFor(null);
      closeIfRemoved(undoFor.turn);
    }, Math.max(0, undoFor.until - Date.now()));
    return () => clearTimeout(id);
  }, [undoFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const drain = useSharedValue(1);
  React.useEffect(() => {
    if (!undoFor) return;
    drain.value = Math.max(0, (undoFor.until - Date.now()) / B.undoChipFor);
    drain.value = withTiming(0, { duration: Math.max(0, undoFor.until - Date.now()), easing: Easing.linear });
  }, [undoFor, drain]);
  const drainStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: drain.value }] }));
  return { allowFor, finish, undoFor, setUndoFor, drainStyle, limitIdle, birth, setBirth };
}
