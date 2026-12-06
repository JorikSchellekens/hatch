// The Hatch bar (SPEC 4.0, design/DESIGN.md 5, design/interaction/INTERACTION.md 4):
// the one AI control, drawn by the host above every surface (the grid and
// each mini-app), outside the mini-app's tree, so an app cannot restyle, hide
// or break it.
//
// States: Idle (with Undo inside the pill for 10 s after a change), Resting
// (in apps, a living line after 3 s untouched), Typing, Listening (hold),
// Point-at (hold and drag up, apps only), Working (status lines roll, a spark
// per step), Done (settle, sweep, check, hold: about 1.8 s), Needs you
// (sign in; usage limit lies down as dots, then an amber dot on idle), Error
// (red only when Hatch gave up) and Choosing.
//
// Gestures on the idle pill: tap = type; hold 250 ms = talk; drag up while
// talking = point at; slide 64 dp sideways = cancel; swipe up = the
// conversation sheet. On home a silent hold opens home options at 3 s.
//
// Every animation runs on the UI thread (Reanimated, Skia). The gesture is a
// Gesture Handler pan whose callbacks are worklets; JS hears only the
// discrete changes (listen, cancel, point, release).
//
// Bus events in: 'bar:open' (appId: open Typing; two-finger long-press, Change it),
// 'bar:sheet' ({appId, mode, target?, targetName?}: open the sheet),
// 'bar:touch' ({appId, x, y}: a touch in the app; wakes the resting bar).
import React from 'react';
import { Keyboard, PanResponder, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import * as WebBrowser from 'expo-web-browser';
import { Chip, Dialog, Icon, IconButton, Text, Wave, setMaking, tokens, useHaptics, useTheme } from '@hatch/kit';
import { S } from '../strings';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import { emit, on } from '../runtime/bus';
import RestingLine from './RestingLine';
import Sheet, { type SheetMode } from './Sheet';
import { interceptSubmit } from '../runtime/barSearch';
import { installDataReport } from '../runtime/dataReport';
import { installActions } from '../runtime/actionHost';
import BarWave, { useWaveCtl, useWaveLoop } from './BarWave';
import { DrawnCheck, Heard, StatusRoll, VoiceGlow, useHeldLine } from './pieces';
import { PointAtLayer, usePointAt } from './PointAt';
import { useSpeech } from './useSpeech';
import { speakReply } from './tts';
import { scheduleLimitBack } from './notify';
import { takeSnap } from './snaps';
import Birth from './Birth';
import { useHatchUi } from '../ui/useHatchUi';
import { idleCenterX } from '../ui/hatchUi';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';

const B = tokens.bar;
const R = tokens.wave.resting;
const DN = tokens.wave.done;
/** Done lines that must be read (an automation answer, or one on two lines) hold 80 ms a character, up to 7 s. */
const READ_MS_PER_CHAR = 80;
const READ_HOLD_MAX = 7000;
function readHold(tn: { appId: string | null; doneText: string | null }): number {
  const text = tn.doneText ?? '';
  if (tn.appId !== 'automations' && text.length <= tokens.bar.statusMaxChars) return DN.hold;
  return Math.max(DN.hold, Math.min(READ_HOLD_MAX, text.length * READ_MS_PER_CHAR));
}
const M = tokens.motion;
/** ui.json bar.align to the dock's alignItems. */
const ALIGN = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

function timeOf(ms: number | null | undefined) {
  if (!ms) return null;
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return null;
  }
}

/** The turn this bar shows: the newest one started here, or running in this app. */
function useTurn(appId: string | null) {
  const st = useEngine();
  const mine = st.turns.filter((t) => (appId === null ? t.from === null : t.from === appId || t.appId === appId));
  return { st, turn: mine[mine.length - 1] ?? null };
}

/** Times the point-at hint has shown (INTERACTION 4.4 step 7: first 3 times only). */
let pointHintsShown = 0;

// Gesture modes, shared with the UI thread.
const G_NONE = 0;
const G_PENDING = 1; // finger down, not yet a hold
const G_LISTEN = 2;
const G_CANCEL = 3;
const G_POINT = 4;
const G_SWIPE = 5;

export default function HatchBar({
  appId,
  onOpenSetup,
  hidden = false,
  name,
  onHomeOptions,
}: {
  appId: string | null;
  onOpenSetup?: () => void;
  /** app.json "bar": "hidden": nothing shows while idle (two-finger long-press opens it). */
  hidden?: boolean;
  /** The app's name, for the sheet's title. */
  name?: string;
  /** Home only: a silent 3 s hold on the bar opens home options (safe mode). */
  onHomeOptions?: () => void;
}) {
  const t = useTheme();
  const h = useHaptics();
  const ui = useHatchUi();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [sheet, setSheet] = React.useState<{ mode: SheetMode; target?: string; targetName?: string; since?: number } | null>(null);
  const [resting, setResting] = React.useState(false);
  const [touchedAt, setTouchedAt] = React.useState(0);
  const { st, turn } = useTurn(appId);
  const [typing, setTyping] = React.useState<false | 'plain' | 'point'>(false);
  const [text, setText] = React.useState('');
  const [undoFor, setUndoFor] = React.useState<{ turn: engine.Turn; until: number } | null>(null);
  const [kb, setKb] = React.useState(0);
  const [resizedBy, setResizedBy] = React.useState(0);
  const [heard, setHeard] = React.useState<string | null>(null);
  const [talk, setTalk] = React.useState<null | 'listen' | 'cancel' | 'point'>(null);
  const [flash, setFlash] = React.useState<string | null>(null);
  const [hint, setHint] = React.useState<string | null>(null);
  const [finish, setFinish] = React.useState<{ id: string; stage: 'settle' | 'show' } | null>(null);
  const [limitIdle, setLimitIdle] = React.useState(false);
  const [limitDialog, setLimitDialog] = React.useState(false);
  const [birth, setBirth] = React.useState<string | null>(null);
  const bornFor = React.useRef<Set<string>>(new Set());
  const maxH = React.useRef(0);
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const pendingTarget = React.useRef<engine.PointTarget | null>(null);
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };
  const clearLater = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  React.useEffect(() => clearLater, []);

  // Keyboard: ride on top of it, whether or not the window resized for it.
  React.useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const b = Keyboard.addListener('keyboardDidHide', () => {
      setKb(0);
      setTyping(false);
      emit('bar:query', '');
    });
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  React.useEffect(() => {
    installDataReport(appId === null ? 'home' : 'app');
    installActions();
    engine.connect();
  }, []);

  const speech = useSpeech({
    onFinal: (words) => {
      const target = pendingTarget.current;
      pendingTarget.current = null;
      point.end(false);
      send(words, target);
    },
    onError: () => {
      // Pointed but said nothing: keep the outline and ask in words (INTERACTION 4.10 step 5).
      if (pendingTarget.current) {
        point.end(true);
        openTyping('point');
        return;
      }
      point.end(false);
      setFlash(S.didntCatch);
      later(() => setFlash(null), B.didntCatchFor);
    },
  });
  const ctl = useWaveCtl(speech.level);
  const partialRef = React.useRef('');
  partialRef.current = speech.partial;
  const point = usePointAt(appId);

  const send = (q: string, target?: engine.PointTarget | null) => {
    setHeard(q);
    if (!st.connected) engine.connect();
    engine.ask(q, appId, undefined, undefined, target ?? null);
  };

  const openTyping = React.useCallback(
    (kind: 'plain' | 'point' = 'plain') => {
      h.tap();
      setResting(false);
      setTyping(kind);
      setTimeout(() => input.current?.focus(), 50);
    },
    [h]
  );

  const openSheet = React.useCallback(
    (mode?: SheetMode, target?: string, targetName?: string, since?: number) => {
      Keyboard.dismiss();
      setTyping(false);
      setResting(false);
      setSheet({ mode: mode ?? (appId === null && !target ? 'recent' : 'chat'), target, targetName, since });
    },
    [appId]
  );

  // Bus: two-finger long-press and Change it, History from a menu, touches in the app.
  React.useEffect(() => {
    const offs = [
      on('bar:open', (id: string | null) => id === appId && openTyping()),
      on('bar:sheet', (e: { appId: string | null; mode?: SheetMode; target?: string; targetName?: string; since?: number }) => {
        if (e?.appId === appId) openSheet(e.mode, e.target, e.targetName, e.since);
      }),
      on('bar:touch', (e: { appId: string; x: number; y: number }) => {
        if (e?.appId !== appId) return;
        const halfW = Math.max(R.canvas.width, B.idleWidthApp) / 2 + R.touchZone;
        const top = height - insets.bottom - B.bottomGap - B.touchHeight - R.touchZone;
        if (Math.abs(e.x - width / 2) <= halfW && e.y >= top) setTouchedAt(Date.now());
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [appId, openTyping, openSheet, width, height, insets.bottom]);

  // Done: settle (280 ms), sweep + check + haptic, hold, collapse with Undo (INTERACTION 4.9).
  React.useEffect(() => {
    if (!turn) return;
    if (turn.phase === 'done') {
      if (turn.stopped) {
        const id = setTimeout(() => engine.dismiss(turn.requestId), B.stoppedFor);
        return () => clearTimeout(id);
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
        engine.dismiss(turn.requestId);
      }, DN.settle + DN.sweep + readHold(turn));
      return () => {
        clearTimeout(a);
        clearTimeout(b);
      };
    }
    if (turn.phase === 'error') {
      // Red only here: Hatch gave up or could not reach Claude (owner decision 2).
      h.error();
      const long = (turn.error ?? '').length > 40;
      const id = setTimeout(() => engine.dismiss(turn.requestId), long ? 4000 : B.errorTintFor);
      return () => clearTimeout(id);
    }
    if (turn.phase === 'needs') {
      h.needsYou();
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

  // Undo lives in the pill for 10 s; its line drains with the time left.
  React.useEffect(() => {
    if (!undoFor) return;
    const id = setTimeout(() => setUndoFor(null), Math.max(0, undoFor.until - Date.now()));
    return () => clearTimeout(id);
  }, [undoFor]);
  const drain = useSharedValue(1);
  React.useEffect(() => {
    if (!undoFor) return;
    drain.value = Math.max(0, (undoFor.until - Date.now()) / B.undoChipFor);
    drain.value = withTiming(0, { duration: Math.max(0, undoFor.until - Date.now()), easing: Easing.linear });
  }, [undoFor, drain]);
  const drainStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: drain.value }] }));

  // What the bar shows, by priority.
  type View_ =
    | { kind: 'idle' }
    | { kind: 'typing' }
    | { kind: 'listening' }
    | { kind: 'flash'; text: string }
    | { kind: 'working'; status: string; requestId: string; turn: engine.Turn }
    | { kind: 'done'; text: string; check: boolean; reverse: boolean }
    | { kind: 'needs'; text: string; onPress?: () => void; limit?: boolean }
    | { kind: 'error'; text: string }
    | { kind: 'choosing'; question: string; options: { pick: string; label: string }[]; turn: engine.Turn };
  let view: View_;
  const doneText = (tn: engine.Turn) =>
    tn.doneText ?? (tn.isNew && tn.name ? S.doneNewApp(tn.name) : tn.answer && tn.answer.length <= 60 ? tn.answer : S.done);
  if (talk) view = { kind: 'listening' };
  else if (turn?.phase === 'working') view = { kind: 'working', status: turn.status || S.statusStart, requestId: turn.requestId, turn };
  else if (turn?.phase === 'done' && turn.stopped) view = { kind: 'flash', text: S.stoppedKept };
  else if (turn?.phase === 'done') {
    const show = finish?.id === turn.requestId && finish.stage === 'show';
    // During the settle the last status stays; then the done line rolls in.
    view = show ? { kind: 'done', text: doneText(turn), check: true, reverse: turn.reverse } : { kind: 'working', status: turn.status || S.statusStart, requestId: turn.requestId, turn };
  } else if (turn?.phase === 'choosing' && turn.choose) view = { kind: 'choosing', question: turn.choose.question, options: turn.choose.options, turn };
  else if (turn?.phase === 'needs' && turn.needs) {
    const needs = turn.needs;
    if (needs.kind === 'login') view = { kind: 'needs', text: S.needsSignIn, onPress: () => signIn(turn) };
    else if (limitIdle) view = { kind: 'idle' };
    else {
      const time = timeOf(needs.resetsAt);
      view = { kind: 'needs', text: time ? S.needsLimit(time) : S.needsLimitNoTime, onPress: () => setLimitDialog(true), limit: true };
    }
  } else if (turn?.phase === 'error') view = { kind: 'error', text: turn.error || S.errorShort };
  else if (flash) view = { kind: 'flash', text: flash };
  else if (typing) view = { kind: 'typing' };
  else if (st.loggedIn === false) view = { kind: 'needs', text: st.login.stage === 'url' || st.login.stage === 'starting' ? S.signingIn : S.needsSignIn, onPress: () => signIn(null) };
  else if (st.down)
    view = onOpenSetup
      ? { kind: 'needs', text: S.needsNoEngine, onPress: onOpenSetup }
      : { kind: 'needs', text: S.needsEngineDown, onPress: () => engine.restartEngine() };
  else view = { kind: 'idle' };
  const limitTurn = turn?.phase === 'needs' && turn.needs?.kind === 'limit' ? turn : null;

  function signIn(tn: engine.Turn | null) {
    if (tn) engine.dismiss(tn.requestId);
    engine.startLogin();
  }

  // Open the sign-in page in a Custom Tab as soon as hatchd has the URL.
  React.useEffect(() => {
    if (st.login.stage === 'url' && st.login.url) {
      WebBrowser.openBrowserAsync(st.login.url, { showTitle: false, enableBarCollapsing: true }).catch(() => {});
    }
  }, [st.login.stage, st.login.url]);

  // Resting (DESIGN 5.2a): inside an app, after restAfter ms idle and untouched.
  const canRest = appId !== null && !hidden && view.kind === 'idle' && !undoFor && !sheet && !limitTurn;
  React.useEffect(() => {
    if (!canRest) {
      setResting(false);
      return;
    }
    setResting(false);
    const id = setTimeout(() => setResting(true), B.restAfter);
    return () => clearTimeout(id);
  }, [canRest, touchedAt]);
  const rest = useSharedValue(0);
  React.useEffect(() => {
    rest.value = withTiming(resting ? 1 : 0, { duration: R.morph, easing: Easing.bezier(...M.easing.emphasized) });
  }, [resting, rest]);
  const pillRest = useAnimatedStyle(() => ({
    opacity: 1 - rest.value,
    transform: [{ scaleX: 1 - rest.value * (1 - R.width / B.idleWidthApp) }, { scaleY: 1 - rest.value * 0.9 }],
  }));
  const lineRest = useAnimatedStyle(() => ({ opacity: rest.value }));

  // The wave's targets for this view (the frame loop does the rest on the UI thread).
  const expanded = view.kind !== 'idle';
  React.useEffect(() => {
    const k = view.kind;
    ctl.listen.value = k === 'listening' ? 1 : 0;
    ctl.breathe.value = k === 'working' ? 1 : 0;
    ctl.tauA.value = 200;
    if (k === 'listening') {
      ctl.mode.value = 1;
      ctl.alphaT.value = 1;
      ctl.dir.value = 1;
    } else if (k === 'working') {
      ctl.mode.value = 1;
      ctl.At.value = finish ? 0 : tokens.wave.working.A;
      ctl.tauA.value = finish ? 90 : 200;
      ctl.alphaT.value = finish ? 0 : 1;
      ctl.dir.value = view.turn.reverse ? -1 : 1;
    } else if (k === 'choosing') {
      ctl.mode.value = 1;
      ctl.At.value = tokens.wave.choosing.A;
      ctl.alphaT.value = tokens.wave.choosing.alpha;
    } else if (k === 'done') {
      ctl.mode.value = 1;
      ctl.At.value = 0;
      ctl.alphaT.value = 0;
    } else if (k === 'needs' && view.limit) {
      ctl.mode.value = 2;
    } else {
      ctl.mode.value = 0;
      ctl.At.value = 0;
    }
  }, [view.kind, finish, (view as { turn?: engine.Turn }).turn?.reverse, (view as { limit?: boolean }).limit]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (view.kind === 'working') ctl.kicks.value = view.turn.kicks;
  }, [view.kind === 'working' ? view.turn.kicks : -1]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (view.kind !== 'done') return;
    ctl.sweepDir.value = view.reverse ? -1 : 1;
    ctl.sweepColor.value = view.reverse ? 1 : 0;
    ctl.sweepReq.value += 1;
  }, [view.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // Home: the new app's first look opens out of the pill (clip reveal), and the bar there carries on.
  React.useEffect(() => {
    if (appId !== null) return;
    engine.setAppOpener((id) => {
      const w0 = pillW.value;
      const h0 = pillH.value;
      const rect = { x: (width - w0) / 2, y: pillTop.value, width: w0, height: h0 };
      if (HatchLauncher) HatchLauncher.launchMiniApp(id, { rect, reveal: 'clip' });
      else HatchRuntime.openApp(id, null, null);
    });
    return () => engine.setAppOpener(null);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Usage limit: the dots fill with the time passed (checked every few seconds; the breathing is on the UI thread).
  React.useEffect(() => {
    if (!limitTurn?.needs) return;
    const from = limitTurn.t;
    const to = limitTurn.needs.resetsAt ?? 0;
    const tick = () => {
      ctl.dotsFrac.value = to > from ? Math.min(1, (Date.now() - from) / (to - from)) : 0;
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [limitTurn?.requestId, limitTurn?.needs?.resetsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useWaveLoop(ctl, expanded || talk !== null);

  // Pill size: idle (wider with Undo in it), expanded, or two lines for a long error.
  const twoLine = (view.kind === 'error' || view.kind === 'done') && view.text.length > B.statusMaxChars;
  // Size, place, words and fill of the idle pill come from home/ui.json (SPEC 3.4).
  const idleBase = Math.round((appId === null ? B.idleWidthHome : B.idleWidthApp) * ui.bar.size);
  const idleWidth = idleBase + (undoFor && view.kind === 'idle' ? B.undoExtraWidth : 0);
  const idleH = Math.round(B.idleHeight * ui.bar.size);
  const fullWidth = width - 2 * B.sideMargin;
  const pillW = useSharedValue<number>(idleWidth);
  const pillH = useSharedValue<number>(idleH);
  const radius = useSharedValue<number>(idleH / 2);
  React.useEffect(() => {
    pillW.value = withSpring(expanded ? fullWidth : idleWidth, M.spring.spatial);
    pillH.value = withSpring(twoLine ? B.twoLine.height : expanded ? B.expandedHeight : idleH, M.spring.spatial);
    radius.value = withSpring(twoLine ? B.twoLine.radius : (expanded ? B.expandedHeight : idleH) / 2, M.spring.spatial);
  }, [expanded, fullWidth, idleWidth, idleH, twoLine, pillW, pillH, radius]);
  const pill = useAnimatedStyle(() => ({ width: pillW.value, height: pillH.value, borderRadius: radius.value }));

  // Fill colour: amber for Needs you, red only for Error, a darker grey while "Let go to cancel".
  const fill =
    view.kind === 'needs'
      ? t.colors.attentionContainer
      : view.kind === 'error'
        ? t.colors.errorContainer
        : talk === 'cancel'
          ? t.colors.surfaceContainerHighest
          : t.colors.surfaceContainerHigh;
  const ink = view.kind === 'needs' ? t.colors.onAttentionContainer : view.kind === 'error' ? t.colors.onErrorContainer : t.colors.onSurface;

  const submit = () => {
    const q = text.trim();
    if (!q) return;
    const target = typing === 'point' ? point.pointed() : null;
    setText('');
    setTyping(false);
    emit('bar:query', '');
    Keyboard.dismiss();
    point.end(false);
    // Home search: an exact app match launches instead of prompting (A4, barSearch.ts).
    if (!target && interceptSubmit(q, appId)) return;
    send(q, target);
  };

  const keyboardUp = kb > 0;
  const showPill = !(hidden && view.kind === 'idle' && !undoFor);
  const bottom = keyboardUp ? Math.max(0, kb - resizedBy) + B.bottomGap : insets.bottom + B.bottomGap;

  // Where the pill is on screen, for the gesture worklets (window coordinates).
  const pillTop = useSharedValue(0);
  const pillMid = useSharedValue(0);
  const threadX = useSharedValue(width / 2);
  React.useEffect(() => {
    const barH = expanded ? B.expandedHeight : idleH;
    pillTop.value = height - bottom - barH;
    pillMid.value = height - bottom - barH / 2;
    threadX.value = expanded ? width / 2 : idleCenterX(ui.bar.align, width, idleWidth, B.sideMargin);
  }, [height, width, bottom, expanded, idleH, idleWidth, ui.bar.align, pillTop, pillMid, threadX]);

  // --- Hold to talk, point at, swipe up (INTERACTION 4.4, 4.10) ---
  const gMode = useSharedValue(G_NONE);
  const canPoint = appId !== null;
  const glowOn = useSharedValue(0);
  const silentHold = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearSilent = () => {
    silentHold.current.forEach(clearTimeout);
    silentHold.current = [];
    setHint(null);
  };

  const jsBegin = () => {
    later(() => {
      if (gMode.value !== G_PENDING) return;
      gMode.value = G_LISTEN;
      beginListening();
    }, B.holdToTalkAfter);
  };
  const beginListening = async () => {
    h.talkStart();
    setResting(false);
    setTalk('listen');
    glowOn.value = withTiming(1, { duration: M.duration.medium });
    pendingTarget.current = null;
    // No recognizer or no mic: pointing still works, and release opens typing (jsEnd).
    await speech.start();
    // Home: a silent hold opens home options (owner decision 4).
    if (appId === null && onHomeOptions) {
      silentHold.current.push(
        setTimeout(() => {
          if (!partialRef.current) setHint(S.safeHint);
        }, B.safeHint),
        setTimeout(() => {
          if (partialRef.current || gMode.value === G_NONE) return;
          gMode.value = G_SWIPE; // swallow the release
          speech.cancel();
          endTalk();
          h.safeMode();
          onHomeOptions();
        }, B.safeModeHold)
      );
    } else if (pointHintsShown < B.pointHintTimes) {
      silentHold.current.push(
        setTimeout(() => {
          if (partialRef.current || gMode.value === G_NONE) return;
          pointHintsShown++;
          setHint(S.pointHint);
        }, B.pointHintAfter)
      );
    }
  };
  const endTalk = () => {
    clearSilent();
    setTalk(null);
    glowOn.value = withTiming(0, { duration: M.duration.short });
  };
  const jsPoint = () => {
    setTalk('point');
    setHint(null);
    glowOn.value = withTiming(0, { duration: M.duration.short });
    point.start();
  };
  const jsCancel = (on: boolean) => setTalk((v) => (v === null ? v : on ? 'cancel' : gMode.value === G_POINT ? 'point' : 'listen'));
  const jsEnd = (mode: number, cancel: boolean) => {
    if (mode === G_PENDING) {
      openTyping();
      return;
    }
    if (mode === G_SWIPE || mode === G_NONE) return;
    endTalk();
    if (cancel) {
      speech.cancel();
      point.end(false);
      pendingTarget.current = null;
      return;
    }
    h.talkSend();
    if (mode === G_POINT) pendingTarget.current = point.pointed();
    if (speech.listening) speech.stop();
    else if (pendingTarget.current) {
      point.end(true);
      openTyping('point');
    } else point.end(false);
  };
  const jsSwipe = () => {
    openSheet();
  };

  const cancelFlag = useSharedValue(false);
  const chargeFade = () => {
    'worklet';
    ctl.chargeA.value = withTiming(0, { duration: M.duration.short });
  };
  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      'worklet';
      gMode.value = G_PENDING;
      cancelFlag.value = false;
      ctl.chargeX.value = e.x;
      ctl.chargeY.value = e.y;
      ctl.charge.value = 0;
      ctl.chargeA.value = 1;
      ctl.charge.value = withTiming(1, { duration: tokens.charge.dur, easing: Easing.linear });
      scheduleOnRN(jsBegin);
    },
    onUpdate: (e) => {
      'worklet';
      const m = gMode.value;
      if (m === G_PENDING) {
        if (e.translationY < -30) {
          gMode.value = G_SWIPE;
          chargeFade();
          scheduleOnRN(jsSwipe);
        }
        return;
      }
      if (m === G_LISTEN || m === G_CANCEL || m === G_POINT) {
        if (m !== G_POINT && canPoint && e.absoluteY < pillTop.value - tokens.point.enterAbove) {
          gMode.value = G_POINT;
          chargeFade();
          scheduleOnRN(jsPoint);
        }
        let cancel: boolean;
        if (gMode.value === G_POINT) {
          const over = point.move(e.absoluteX, e.absoluteY);
          cancel = !over || e.absoluteY > pillMid.value;
        } else cancel = Math.abs(e.translationX) > B.cancelDragDistance;
        if (cancel !== cancelFlag.value) {
          cancelFlag.value = cancel;
          if (gMode.value !== G_POINT) gMode.value = cancel ? G_CANCEL : G_LISTEN;
          scheduleOnRN(jsCancel, cancel);
        }
      }
    },
    onFinalize: () => {
      'worklet';
      const m = gMode.value;
      gMode.value = G_NONE;
      chargeFade();
      scheduleOnRN(jsEnd, m, cancelFlag.value);
    },
  });

  // Swipe up on an expanded bar (Working, Done...): the conversation sheet.
  const swipe = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => g.dy < -12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
        onPanResponderRelease: (_e, g) => {
          if (g.dy < -30 || g.vy < -0.5) openSheet();
        },
        onPanResponderTerminationRequest: () => true,
      }),
    [openSheet]
  );

  // The line shown in the pill: status lines hold at least 1.2 s each.
  const statusRaw =
    view.kind === 'working'
      ? view.status
      : view.kind === 'done' || view.kind === 'flash' || view.kind === 'needs' || view.kind === 'error'
        ? view.text
        : view.kind === 'choosing'
          ? view.question
          : '';
  const line = useHeldLine(statusRaw, view.kind !== 'working');
  const clip = (s: string) => (s.length > B.statusMaxChars ? s.slice(0, B.statusMaxChars - 1) + '…' : s);

  const lead =
    view.kind === 'done' ? (
      <DrawnCheck color={t.colors.primary} />
    ) : view.kind === 'listening' ? (
      <Icon name="microphone" size={22} color="primary" />
    ) : view.kind === 'working' && view.turn.isNew && view.turn.name ? (
      <View style={[styles.tile, { backgroundColor: t.colors.primaryContainer }]}>
        <Text variant="label" style={{ color: t.colors.onPrimaryContainer }}>
          {view.turn.name.slice(0, 1).toUpperCase()}
        </Text>
      </View>
    ) : null;

  let content: React.ReactNode;
  if (view.kind === 'idle') {
    content = (
      <View style={[styles.row, styles.fill]}>
        <GestureDetector gesture={pan}>
          <View accessible accessibilityRole="button" accessibilityLabel={S.barA11y} style={[styles.row, styles.center, styles.fill, { gap: t.space.sm }]}>
            <Wave width={28} height={20} amplitude={2.5} still />
            {appId === null && !undoFor && ui.bar.idleLabel ? <Text variant="label">{ui.bar.idleLabel}</Text> : null}
            {limitTurn && limitIdle ? <View style={[styles.dot, { backgroundColor: t.colors.attention }]} /> : null}
          </View>
        </GestureDetector>
        {undoFor ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={S.undoA11y(Math.max(1, Math.round((undoFor.until - Date.now()) / 1000)))}
            onPress={() => {
              h.undo();
              engine.undo(undoFor.turn, undoFor.turn.kind === 'action' ? S.actionUndone : undoFor.turn.name ? S.undone(undoFor.turn.name) : undefined);
              setUndoFor(null);
            }}
            style={[styles.undo, { backgroundColor: t.colors.secondaryContainer }]}
          >
            <Icon name="undo" size={18} color="onSurface" />
            <Text variant="label" style={{ color: t.colors.onSecondaryContainer }}>
              {S.undo}
            </Text>
            <Animated.View style={[styles.drain, { backgroundColor: t.colors.onSecondaryContainer }, drainStyle]} />
          </Pressable>
        ) : null}
      </View>
    );
  } else if (view.kind === 'typing') {
    content = (
      <View style={[styles.row, { flex: 1, paddingLeft: t.space.lg }]}>
        <TextInput
          ref={input}
          value={text}
          onChangeText={(v) => {
            setText(v);
            if (typing !== 'point') emit('bar:query', v);
          }}
          onBlur={() => {
            emit('bar:query', '');
            if (typing === 'point' && !text.trim()) point.end(false);
          }}
          placeholder={typing === 'point' ? S.placeholderPointAt : appId === null ? S.barPlaceholderHome : S.barPlaceholderApp}
          placeholderTextColor={t.colors.onSurfaceVariant}
          style={[t.type.body as object, { flex: 1, color: t.colors.onSurface }]}
          returnKeyType="send"
          onSubmitEditing={submit}
          autoFocus
          blurOnSubmit
        />
        <IconButton icon="arrow-up" variant={text.trim() ? 'filled' : 'standard'} onPress={submit} accessibilityLabel={S.barA11ySend} />
      </View>
    );
  } else if (view.kind === 'listening') {
    const words = talk === 'cancel' ? S.cancelHint : speech.partial || hint || S.listening;
    content = (
      <View style={[styles.row, styles.fill, { paddingHorizontal: t.space.lg, gap: t.space.sm }]}>
        {lead}
        <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, textAlign: 'right', color: speech.partial && talk !== 'cancel' ? t.colors.onSurface : t.colors.onSurfaceVariant }}>
          {words}
        </Text>
      </View>
    );
  } else if (view.kind === 'working') {
    content = (
      <View style={[styles.row, styles.fill, { paddingLeft: t.space.lg, gap: t.space.sm }]}>
        {lead}
        {/* Tap while Working: watch it live in the sheet (INTERACTION 4.11). */}
        <Pressable style={[styles.fill, { alignSelf: 'stretch' }]} onPress={() => openSheet(appId === null ? 'recent' : 'chat')} accessibilityRole="button">
          <StatusRoll line={clip(line)} color={ink} />
        </Pressable>
        {view.turn.kind === 'undo' || view.turn.kind === 'goBack' || view.turn.kind === 'action' ? <View style={{ width: t.space.lg }} /> : <IconButton icon="stop" onPress={() => engine.cancel(view.requestId)} accessibilityLabel={S.stop} />}
      </View>
    );
  } else if (view.kind === 'done') {
    content = (
      <View style={[styles.row, styles.fill, { paddingHorizontal: t.space.lg, gap: t.space.sm }]}>
        {lead}
        {twoLine ? <StatusRoll line={line.length > 2 * B.statusMaxChars ? line.slice(0, 2 * B.statusMaxChars - 1) + '…' : line} color={ink} lines={2} /> : <StatusRoll line={clip(line)} color={ink} />}
      </View>
    );
  } else {
    const press = view.kind === 'needs' ? view.onPress : undefined;
    content = (
      <Pressable style={[styles.fill, { paddingHorizontal: t.space.lg, alignSelf: 'stretch' }]} onPress={press} accessibilityRole={press ? 'button' : undefined}>
        <StatusRoll line={line} color={ink} align="center" lines={twoLine ? 2 : 1} />
      </Pressable>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const hh = e.nativeEvent.layout.height;
        if (hh > maxH.current) maxH.current = hh;
        setResizedBy(maxH.current - hh);
      }}
    >
      {/* Mounted only while needed, so nothing runs per frame otherwise. */}
      {talk ? <VoiceGlow level={ctl.lvl} visible={glowOn} width={width} /> : null}
      {talk === 'point' || typing === 'point' ? <PointAtLayer p={point} from={{ x: threadX, y: pillTop }} t={ctl.t} /> : null}
      {resting ? (
        <Animated.View pointerEvents="none" style={[styles.dock, { bottom: insets.bottom + R.gapAboveNavInset }, lineRest]}>
          <RestingLine />
        </Animated.View>
      ) : null}
      {birth ? <Birth key={birth} appId={birth} from={{ x: width / 2, y: height - bottom - tokens.wave.barCyFromBottom }} onDone={() => setBirth(null)} /> : null}
      {heard ? <Heard key={heard} text={heard} bottom={bottom + (expanded ? B.expandedHeight : idleH) + B.heard.gap} onDone={() => setHeard(null)} /> : null}
      <View pointerEvents={resting ? 'none' : 'box-none'} style={[styles.dock, { bottom, alignItems: ALIGN[ui.bar.align], paddingHorizontal: B.sideMargin }]} {...(view.kind === 'idle' ? {} : swipe.panHandlers)}>
        {view.kind === 'choosing' ? (
          <View style={[styles.row, { gap: t.space.sm, marginBottom: B.chipsGap }]}>
            {view.options.map((o) => (
              <Chip key={o.pick} label={o.label} onPress={() => engine.ask(view.turn.text, null, o.pick as 'new' | 'home', view.turn.requestId)} />
            ))}
          </View>
        ) : null}
        {showPill ? (
          <Animated.View
            style={[
              styles.pill,
              pill,
              pillRest,
              {
                // Idle: the fill alone sits at 40 % (label and mark stay opaque), drawn by the child below.
                backgroundColor: view.kind === 'idle' ? 'transparent' : fill,
                elevation: view.kind === 'idle' ? 0 : 2,
              },
            ]}
          >
            {view.kind === 'idle' ? <View style={[StyleSheet.absoluteFill, { backgroundColor: fill, opacity: ui.bar.idleOpacity }]} /> : null}
            {expanded || talk ? <BarWave c={ctl} w={pillW} h={pillH} /> : null}
            <View style={styles.inner}>{content}</View>
          </Animated.View>
        ) : null}
      </View>
      {sheet ? (
        <Sheet appId={sheet.target ?? appId} name={sheet.target ? sheet.targetName ?? sheet.target : name ?? appId ?? ''} mode={sheet.mode} since={sheet.since} onClose={() => setSheet(null)} from={appId} />
      ) : null}
      {limitTurn?.needs ? (
        <Dialog
          visible={limitDialog}
          title={S.limitTitle}
          body={S.limitDetail(timeOf(limitTurn.needs.resetsAt) ?? '')}
          confirm={{
            label: S.limitRemind,
            onPress: () => {
              setLimitDialog(false);
              if (limitTurn.needs?.resetsAt) scheduleLimitBack(limitTurn.needs.resetsAt);
              engine.dismiss(limitTurn.requestId);
            },
          }}
          cancel={{
            label: S.limitOk,
            onPress: () => {
              setLimitDialog(false);
              engine.dismiss(limitTurn.requestId);
            },
          }}
          onDismiss={() => setLimitDialog(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center' },
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { overflow: 'hidden', justifyContent: 'center' },
  inner: { flex: 1, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { justifyContent: 'center' },
  tile: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: B.limitDot, height: B.limitDot, borderRadius: B.limitDot / 2 },
  undo: {
    width: B.undoChip.w,
    height: B.undoChip.h,
    borderRadius: B.undoChip.h / 2,
    marginRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  drain: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, opacity: 0.6, transformOrigin: 'left' },
});
