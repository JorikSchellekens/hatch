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
// Gestures on the idle pill (and on the resting line, which acts as the bar):
// tap = type; hold 250 ms = talk; drag up while talking = point at; slide
// 64 dp sideways = cancel; swipe up = the conversation sheet (a chat turn,
// as hatchd decides at its start, opens it by itself). On home a silent
// hold opens home options at 3 s. A hold ends on release, a tap on the
// listening pill, a system cancel, focus or app loss, or the 10 minute cap
// (hold.ts); one GestureDetector stays mounted through the whole hold.
//
// This file holds what is typed, sent and kept, and puts the parts together: what shows (view.ts), how a
// turn ends (useTurnFlow.ts), talking (useTalk.ts), the finger (usePress.ts), the pill (usePill.ts,
// usePlace.ts, useRest.ts), other apps' news (useAway.ts) and one file per row in rows/.
//
// Every animation runs on the UI thread (Reanimated, Skia). The gesture is a
// Gesture Handler pan whose callbacks are worklets; JS hears only the
// discrete changes (listen, cancel, point, release).
//
// Bus events in: 'bar:open' (appId: open Typing; two-finger long-press, Change it),
// 'bar:sheet' ({appId, mode, target?, targetName?}: open the sheet),
// 'bar:touch' ({appId, x, y}: a touch in the app; wakes the resting bar).
//
// An Android app ("android:<package>"): the same bar, in the sheet the Hatch
// bubble opens over that app (bubble/BubbleSheet.tsx). Its requests start a
// change to the app (runtime/androidTurn.ts) instead of a Claude turn on a
// Hatch app; there is no point-at, no resting line and no "open ...".
import React from 'react';
import { AppState, Keyboard, StyleSheet, View, useWindowDimensions, type TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { tokens, useHaptics, useKeyboardInset, useTheme, type AppStatusItem } from '@hatch/kit';
import { S } from '../strings';
import * as engine from '../engine/client';
import { useEngineSlice } from '../engine/useEngine';
import { barSlice, barSliceEqual } from '../engine/select';
import { emit, on } from '../runtime/bus';
import { trackAppVisible } from '../runtime/appVisibility';
import { interceptSubmit } from '../runtime/barSearch';
import { changeAndroidApp } from '../runtime/androidTurn';
import { installDataReport } from '../runtime/dataReport';
import { installActions } from '../runtime/actionHost';
import { useHatchUi } from '../ui/useHatchUi';
import { openFound, useHomeApps } from '../sheet/apps';
import { FieldDrag } from '../sheet/Field';
import { useSheetInk } from '../sheet/ink';
import { usePages } from '../sheet/page';
import { go, useSaid, useSheetHeight } from '../sheet/state';
import { useFieldOnSheet } from '../sheet/useFieldOnSheet';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import { isBarAside, onBarAside } from '../../../packages/kit/src/barAside';
import BarWave from './BarWave';
import Birth from './Birth';
import { opensChat } from './conversations';
import { useDictation } from './Dictate';
import { AFTER_LOGIN_MS, prefillFrom, type Kept } from './keptWords';
import LimitDialog from './LimitDialog';
import { lineMoves } from './lineMoves';
import { openNamed } from './open';
import { Heard, VoiceGlow, useHeldLine } from './pieces';
import { PointAtLayer } from './PointAt';
import RestingLine from './RestingLine';
import { restScrim, withAlpha } from './restScrim';
import { Choices } from './rows/choosing';
import { fieldRow, saidRow } from './rows/field';
import { awayRow, idleRow } from './rows/idle';
import type { Row, RowOf } from './rows/Row';
import { doneRow, errorRow, messageRow, workingRow } from './rows/turn';
import { typingRow } from './rows/typing';
import { voiceRow } from './rows/voice';
import Sheet, { type SheetMode } from './Sheet';
import { useAway, useAwayNews } from './useAway';
import { usePill } from './usePill';
import { usePlace } from './usePlace';
import { usePress } from './usePress';
import { restingZone, useRest } from './useRest';
import { useTalk } from './useTalk';
import { useTurnFlow } from './useTurnFlow';
import { useWaveTargets } from './useWaveTargets';
import { viewOf } from './view';
import { voiceLook as VL } from './voiceLook';

const B = tokens.bar;
const R = tokens.wave.resting;
/** The bubble's sheet waits this long after the bar went quiet (a new state may follow at once). */
const QUIET_MS = 300;
/** A chat turn's conversation window reaches this far back from when the sheet opens for it. */
const FOLLOW_BACK_MS = 30_000;
/** ui.json bar.align to the dock's alignItems. */
const ALIGN = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

/** The turn this bar shows: the newest one started here, or running in this app. */
function useTurn(appId: string | null) {
  // Only this bar's turns: a step of a turn in another app does not re-render it (engine/select.ts).
  const st = useEngineSlice((s) => barSlice(s, appId), [appId], barSliceEqual);
  return { st, turn: st.mine[st.mine.length - 1] ?? null };
}

function useBarVisible(appId: string | null, isHome: boolean) {
  const [visible, setVisible] = React.useState(true);
  React.useEffect(() => {
    // Switching between local mini-apps can leave React Native's AppState active.
    // An Android app's bar lives in the bubble's sheet: it shows while that window is active.
    if (appId !== null && !engine.isAndroidApp(appId)) return trackAppVisible(appId, HatchRuntime, setVisible);
    const appState = AppState.addEventListener('change', (state) => setVisible(state === 'active'));
    const shown = isHome ? HatchLauncher?.addListener('onHomeShown', () => setVisible(true)) : undefined;
    const hidden = isHome ? HatchLauncher?.addListener('onHomeHidden', () => setVisible(false)) : undefined;
    if (AppState.currentState) setVisible(AppState.currentState === 'active');
    return () => {
      appState.remove();
      shown?.remove();
      hidden?.remove();
    };
  }, [appId, isHome]);
  return visible;
}

export default function HatchBar({
  appId,
  onOpenSetup,
  hidden = false,
  name,
  onHomeOptions,
  onQuiet,
}: {
  appId: string | null;
  onOpenSetup?: () => void;
  /** app.json "bar": "hidden": nothing shows while idle (two-finger long-press opens it). */
  hidden?: boolean;
  /** The app's name, for the sheet's title. */
  name?: string;
  /** Home only: a silent 3 s hold on the bar opens home options (safe mode). */
  onHomeOptions?: () => void;
  /**
   * The bubble's sheet: called once the bar has nothing more for the person (back to idle,
   * or a change working on its own), after it had something (typing, a question, the sheet).
   */
  onQuiet?: () => void;
}) {
  const t = useTheme();
  const h = useHaptics();
  const ui = useHatchUi();
  const visible = useBarVisible(appId, onHomeOptions !== undefined);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // On home the bar is the field of the sheet every app stands on (SPEC 3.5), unless this home has a list of its own.
  const onWall = appId === null && !!onHomeOptions;
  const homeApps = useHomeApps();
  // A page needs the field too (sheet/page.ts), whatever home does with its list.
  const paged = usePages().length > 0;
  const onSheet = onWall && (homeApps !== null || paged);
  const stands = useSheetHeight();
  const fieldOpen = onSheet && stands !== 'rest';
  const { yours } = useSaid();
  const paper = useSheetInk();
  const [sheet, setSheet] = React.useState<{ mode: SheetMode; target?: string; targetName?: string; since?: number; follow?: number } | null>(null);
  const [resting, setResting] = React.useState(false);
  // The app (home's drawer search) asked the idle pill to step aside (kit useHatchBarAside).
  const aside = React.useSyncExternalStore(onBarAside, () => isBarAside(appId ?? 'home'));
  const [touchedAt, setTouchedAt] = React.useState(0);
  const { st, turn } = useTurn(appId);
  const news = useAwayNews({ appId, turn, status: st.appStatus as AppStatusItem[], line: ui.status.bar });
  const { away } = news;
  const [typing, setTyping] = React.useState<false | 'plain' | 'point'>(false);
  const [text, setText] = React.useState('');
  const [resizedBy, setResizedBy] = React.useState(0);
  const [heard, setHeard] = React.useState<string | null>(null);
  const [limitDialog, setLimitDialog] = React.useState(false);
  const maxH = React.useRef(0);
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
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

  // Keyboard: ride on top of it, whether or not the window resized for it. Its height is what
  // this window has now, never another window's (kit keyboard.tsx).
  const [kb, keyboardProbe] = useKeyboardInset(`bar ${appId ?? 'home'}`, () => {
    setTyping(false);
    emit('bar:query', '');
  });

  React.useEffect(() => {
    installDataReport(appId === null ? 'home' : 'app');
    installActions();
    engine.connect();
  }, []);

  // Never lose what was said (keptWords.ts): the words of a request that failed, hit the limit or
  // needed sign-in come back in the field at the next tap; one that needed sign-in goes by itself after it.
  const kept = React.useRef<Kept | null>(null);
  const afterLogin = React.useRef<engine.Turn | null>(null);
  const [prefilled, setPrefilled] = React.useState(false);
  const textRef = React.useRef(text);
  textRef.current = text;
  const android = engine.isAndroidApp(appId);
  const send = (q: string, target?: engine.PointTarget | null) => {
    kept.current = null;
    setHeard(q);
    if (!st.connected) engine.connect();
    if (android) {
      const pkg = engine.androidPackage(appId as string);
      changeAndroidApp({ pkg, name: name ?? pkg, text: q, from: appId });
      return;
    }
    engine.ask(q, appId, undefined, target ?? null);
  };

  const openTyping = React.useCallback(
    (kind: 'plain' | 'point' = 'plain') => {
      h.tap();
      engine.warm(appId);
      setResting(false);
      setTyping(kind);
      setTimeout(() => input.current?.focus(), 50);
    },
    [h, appId]
  );

  const voice = useTalk({ appId, android, onHomeOptions, later, send, openTyping, setText, setResting });
  const { talk, review, ctl, point } = voice;

  const openSheet = React.useCallback(
    (mode?: SheetMode, target?: string, targetName?: string, since?: number) => {
      Keyboard.dismiss();
      setTyping(false);
      setResting(false);
      if (onSheet) go('rest');
      setSheet({ mode: mode ?? (appId === null && !target ? 'recent' : 'chat'), target, targetName, since });
    },
    [appId, onSheet]
  );

  // Chat or dispatch (the agent decides by what it does): a turn asked from this bar that ends
  // with only an answer opens the conversation sheet, on the turn's app. Dispatch stays in the bar.
  const chatOpened = React.useRef(new Set<string>());
  React.useEffect(() => {
    for (const tn of st.mine) {
      if (!opensChat(tn, appId, engine.isVisible(appId ?? 'home'), chatOpened.current)) continue;
      chatOpened.current.add(tn.requestId);
      // Open already: the reply was typed in the sheet, which shows it live.
      if (sheet) continue;
      Keyboard.dismiss();
      setTyping(false);
      setResting(false);
      const target = tn.appId && tn.appId !== appId ? tn.appId : undefined;
      setSheet({
        mode: 'chat',
        target,
        targetName: target === 'home' ? S.sheetHomeTitle : tn.name ?? target,
        // Home: only the conversation this turn is in (it may have started a little before now).
        follow: appId === null ? Date.now() - FOLLOW_BACK_MS : undefined,
      });
    }
  }, [st.mine, sheet, appId]);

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

  const { allowFor, finish, undoFor, setUndoFor, drainStyle, limitIdle, birth, setBirth } = useTurnFlow({ appId, turn, kept });

  // The app under it stays as it is for a keyboard that is the bar's (runtime/KeyboardRoom.tsx).
  const barTyping = !!typing || !!sheet;
  React.useEffect(() => emit('bar:typing', { appId, on: barTyping }), [appId, barTyping]);

  const view = viewOf({
    appId, st, turn, talk, review, note: voice.note, flash: voice.flash, typing, finish, allowFor, limitIdle, onSheet, fieldOpen, onOpenSetup, signIn,
    openLimit: () => setLimitDialog(true),
  });
  const limitTurn = turn?.phase === 'needs' && turn.needs?.kind === 'limit' ? turn : null;
  // The bubble's sheet closes once the bar is quiet again (onQuiet), never before it was busy.
  const quiet = (view.kind === 'idle' || view.kind === 'working') && !typing && !review && !sheet && !undoFor && !limitDialog;
  const wasBusy = React.useRef(false);
  if (!quiet) wasBusy.current = true;
  React.useEffect(() => {
    if (!onQuiet || !quiet || !wasBusy.current) return;
    const id = setTimeout(onQuiet, QUIET_MS);
    return () => clearTimeout(id);
  }, [quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stepped aside: only the plain idle pill fades; Undo, the sheet and every other state still show.
  // The app's own text field has the keyboard (not the bar's): the idle bar steps aside too.
  // Riding the keyboard, its pill (or the resting line's invisible touch area) sat over the
  // app's content just above the keys and took taps meant for the app's buttons (owner, Shelf).
  const appKeyboard = kb > 0 && !typing && !sheet;
  const asideNow = (aside || appKeyboard) && view.kind === 'idle' && !undoFor && !sheet;
  const awayFree = view.kind === 'idle' && !undoFor && !sheet && !hidden && !asideNow;
  const { aw, lineOn, dismissAway, openAway } = useAway({
    ...news,
    free: awayFree,
    resting,
    putBack: (words) => {
      setText(words);
      openTyping();
    },
  });

  /** Not signed in: a wish stays in the field, and goes by itself after signing in. */
  const signFirst = onSheet && st.loggedIn === false;
  const afterSignIn = React.useRef<{ text: string; t: number } | null>(null);
  function signIn(tn: engine.Turn | null) {
    if (tn) {
      // The request goes by itself once sign-in finishes.
      if (tn.kind === 'ask' && tn.from === appId) afterLogin.current = tn;
      engine.dismiss(tn.requestId);
    }
    engine.startLogin();
  }
  React.useEffect(() => {
    if (st.loggedIn !== true) return;
    const wish = afterSignIn.current;
    afterSignIn.current = null;
    // Still the words in the field: not sent when they were changed or taken back in the meantime.
    if (wish && wish.text === textRef.current.trim() && Date.now() - wish.t < AFTER_LOGIN_MS) return submit(wish.text);
    const tn = afterLogin.current;
    if (!tn) return;
    afterLogin.current = null;
    if (Date.now() - tn.t > AFTER_LOGIN_MS) return;
    kept.current = null;
    setHeard(tn.text);
    engine.retryTurn(tn);
  }, [st.loggedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Try again on a failed request: the same words again, or back in the field to say it another way. */
  const retry = (tn: engine.Turn, how: 'again' | 'reword') => {
    h.tap();
    kept.current = null;
    if (how === 'again') {
      setHeard(tn.text);
      engine.retryTurn(tn);
      return;
    }
    engine.dismiss(tn.requestId);
    setText(tn.text);
    setPrefilled(true);
    openTyping();
  };
  /** A tap on the idle bar opens typing; kept words come back in it, selected, so typing replaces them. */
  const openTypingKept = () => {
    const words = prefillFrom(kept.current, Date.now(), textRef.current);
    kept.current = null;
    if (words) {
      setText(words);
      setPrefilled(true);
    }
    openTyping();
  };

  // Open the sign-in page in a Custom Tab as soon as hatchd has the URL. Every window hears it: the one in front opens it.
  React.useEffect(() => {
    if (st.login.stage === 'url' && st.login.url && AppState.currentState === 'active') {
      WebBrowser.openBrowserAsync(st.login.url, { showTitle: false, enableBarCollapsing: true }).catch(() => {});
    }
  }, [st.login.stage, st.login.url]);

  // Resting: an announced ready or working line keeps the pill awake until it settles; needs you lets it rest
  // (the resting dot says it).
  const canRest = appId !== null && !android && !hidden && !asideNow && view.kind === 'idle' && !undoFor && !sheet && !limitTurn && !(lineOn && away?.tone !== 'needs');
  const { asideV, pillRest, lineRest } = useRest({ can: canRest, touchedAt, resting, setResting, aside: asideNow });
  // Something new about another app: an app's bar wakes from resting, so the line shows.
  React.useEffect(() => {
    if (away && appId !== null) setTouchedAt(Date.now());
  }, [away?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const scrim = React.useMemo(() => restScrim(insets.bottom, ui.bar.restScrim), [insets.bottom, ui.bar.restScrim]);

  useWaveTargets({ ctl, view, finish, visible, limitTurn });
  const look = usePill({ appId, view, talk, voiceWordsH: voice.voiceWordsH, undo: !!undoFor, line: lineOn && away ? away.key : null, onWall, onSheet, fieldOpen });
  const { expanded, glassOn, asField, setLines, idleH, fullHeight, pillW, pillH, pill, pillEdge, idleInk, clear, wordsStyle, pillTone } = look;

  const submit = (said: string = text) => {
    const q = said.trim();
    if (!q) return;
    const target = typing === 'point' ? point.pointed() : null;
    if (field?.say) {
      setText('');
      setTyping(false);
      Keyboard.dismiss();
      return field.say(q);
    }
    // The sheet lit an app: Enter opens it (sheet/find.ts). Anything else goes on as words.
    const opened = onSheet && !target && openFound(q);
    if (signFirst && !opened) {
      setText(q);
      Keyboard.dismiss();
      setTyping(false);
      afterSignIn.current = { text: q, t: Date.now() };
      return engine.startLogin();
    }
    setText('');
    setTyping(false);
    emit('bar:query', '');
    Keyboard.dismiss();
    point.end(false);
    if (opened) return;
    if (target || android) return send(q, target);
    if (onSheet) return void (interceptSubmit(q, appId) || send(q));
    // "open gym" opens it at once (runtime/openIntent.ts); then home search: an exact app match launches (A4, barSearch.ts).
    openNamed(q).then((opened) => opened || interceptSubmit(q, appId) || send(q));
  };

  // Voice in the typing field (Dictate.tsx): tap the mic to talk into it, hold it to talk and send.
  // Its notes (didn't catch that, no microphone) show as the field's placeholder for a moment.
  const [fieldNote, setFieldNote] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!fieldNote) return;
    const id = setTimeout(() => setFieldNote(null), VL.timings.noteFor);
    return () => clearTimeout(id);
  }, [fieldNote]);
  const setTyped = (v: string) => {
    setText(v);
    if (typing !== 'point') emit('bar:query', v);
  };
  const dict = useDictation({ text, setText: setTyped, onSend: submit, onNote: setFieldNote });
  // The field closed (keyboard down, back): the mic never stays on without the field showing it.
  React.useEffect(() => {
    if (typing) return;
    dict.cancel();
    setPrefilled(false);
  }, [typing]); // eslint-disable-line react-hooks/exhaustive-deps

  const { searched, found, field } = useFieldOnSheet({ onSheet, homeApps, stands, typing, setTyping, textRef, setText, dict, setLines });

  const showPill = !(hidden && view.kind === 'idle' && !undoFor);
  // The pill's place, over the keyboard or at the foot.
  const { bottom, rideStyle, pillTop, pillMid, threadX } = usePlace({ appId, kb, resizedBy, onSheet, busy: view.kind === 'working', ctl, asideV, look });
  const awayCanGo = !!away && view.kind === 'idle' && aw.show !== 'none';
  // Enabled on the idle (or resting) bar and for the whole hold; the detector below never unmounts
  // mid-hold (it did once: the listening pill then ignored release and taps).
  // Working too (device 2026-12-07: a hold while a change ran did nothing): the hold queues the next request.
  // Stepped aside, the faded pill takes no touches (they reach the app under it).
  const panOn = (view.kind === 'idle' && !asideNow) || view.kind === 'working' || talk !== null;
  const stopShown = view.kind === 'working' && !(view.turn.kind === 'undo' || view.turn.kind === 'goBack' || view.turn.kind === 'action');
  const listUp = stands === 'full' && !searched && !paged;
  const endWidth = 56 + (listUp ? 68 : 0) + (fieldOpen && searched ? 40 : 0);
  const { pan, swipe } = usePress({
    appId, voice, view, enabled: panOn, asField, onSheet, awayCanGo, pillTop, pillMid, dismissAway, openSheet,
    canPoint: appId !== null && !android,
    // The Undo chip at the pill's right end keeps its own press, and so do Stop on the Working bar and the
    // working-away line's Open (or Try again). On the sheet the microphone and "Yours" do too.
    hitSlop:
      onSheet && view.kind === 'idle' && !undoFor && !lineOn ? { right: -endWidth } : (undoFor || (lineOn && away?.actionLabel)) && view.kind === 'idle' ? { right: -(B.undoChip.w + 8) } : stopShown ? { right: -(tokens.touch.min + 8) } : undefined,
    wake: () => {
      setResting(false);
      setTouchedAt(Date.now());
    },
    tap: openTypingKept,
  });

  // The line shown in the pill: status lines hold at least 1.2 s each.
  const statusRaw =
    view.kind === 'working'
      ? view.status
      : view.kind === 'done' || view.kind === 'flash' || view.kind === 'needs' || view.kind === 'error' || view.kind === 'note'
        ? view.text
        : view.kind === 'choosing'
          ? view.question
          : '';
  const line = useHeldLine(statusRaw, view.kind !== 'working');
  const clip = (s: string) => (s.length > B.statusMaxChars ? s.slice(0, B.statusMaxChars - 1) + '…' : s);

  const row: Row = {
    t, h, ui, paper, look, voice, view, appId, onWall, onSheet, fieldOpen, line, clip,
    typing, text, input, dict, prefilled, fieldNote, openTypingKept,
    searched, found, placeholder: field?.placeholder ?? S.barPlaceholderHome, yours, listUp, signFirst, signingIn: st.login.stage === 'starting' || st.login.stage === 'url',
    undoFor, drainStyle, limitDot: !!limitTurn && limitIdle,
    takeUndo: () => {
      if (!undoFor) return;
      h.undo();
      engine.undo(undoFor.turn, undoFor.turn.kind === 'action' ? S.actionUndone : undoFor.turn.name ? S.undone(undoFor.turn.name) : undefined);
      setUndoFor(null);
    },
    away, awayShown: aw.show, lineOn, visible, dismissAway, openAway,
    stopShown, retry, openSheet,
  };

  /** Home's field can be pulled: up is every app, down is home again. */
  const grip = (bar: React.ReactElement) =>
    onWall ? (
      <FieldDrag on={onSheet && !asideNow && talk === null} held={voice.holdOn} beside={pan} onDown={awayCanGo ? dismissAway : undefined}>
        <View collapsable={false}>{bar}</View>
      </FieldDrag>
    ) : (
      bar
    );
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
      {keyboardProbe}
      {/* Mounted only while needed, so nothing runs per frame otherwise. */}
      {talk ? <VoiceGlow level={ctl.lvl} visible={voice.glowOn} width={width} /> : null}
      {talk === 'point' || typing === 'point' ? <PointAtLayer p={point} from={{ x: threadX, y: pillTop }} t={ctl.t} /> : null}
      {resting && scrim ? (
        // The line's backdrop (restScrim.ts): app content under the line fades into the surface, never struck through.
        <Animated.View pointerEvents="none" style={[styles.scrim, { height: scrim.height }, lineRest]}>
          <LinearGradient
            colors={scrim.stops.map((s) => withAlpha(t.colors.surface, s.alpha)) as [string, string, ...string[]]}
            locations={scrim.stops.map((s) => s.at) as [number, number, ...number[]]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
      {resting ? (
        <Animated.View pointerEvents="none" style={[styles.dock, { bottom: insets.bottom + R.gapAboveNavInset }, lineRest]}>
          <View>
            <RestingLine visible={visible} moving={lineMoves({ working: away?.tone === 'working', listening: !!talk })} />
            {/* Another app is ready or needs you: a quiet dot at the line's right end (touch near it for the line). */}
            {away && away.tone !== 'working' ? <View style={[styles.restDot, { backgroundColor: away.tone === 'needs' ? t.colors.attention : t.colors.primary }]} /> : null}
          </View>
        </Animated.View>
      ) : null}
      {birth ? <Birth key={birth} appId={birth} from={{ x: width / 2, y: height - bottom - tokens.wave.barCyFromBottom }} onDone={() => setBirth(null)} /> : null}
      {heard ? <Heard key={heard} text={heard} bottom={bottom + (expanded ? fullHeight : idleH) + B.heard.gap} onDone={() => setHeard(null)} /> : null}
      {/* The dock and the root of each state's content are always real Android views (collapsable): a View that is one
          in some states only makes Android move its children to another parent in the middle of an animation. */}
      <Animated.View collapsable={false} pointerEvents="box-none" style={[styles.dock, { bottom: 0, alignItems: ALIGN[ui.bar.align], paddingHorizontal: B.sideMargin }, rideStyle]} {...(onSheet || view.kind === 'idle' || view.kind === 'listening' ? {} : swipe.panHandlers)}>
        {view.kind === 'choosing' ? <Choices {...(row as RowOf<'choosing'>)} /> : null}
        {/* One detector for the idle pill, the resting line and the whole hold: it never unmounts mid-hold. */}
        {grip(
        <GestureDetector gesture={pan}>
          <View collapsable={false} pointerEvents={asideNow ? 'none' : 'auto'} style={[styles.touch, resting ? restingZone : null]}>
            {showPill ? (
              <Animated.View
                style={[
                  styles.pill,
                  pill,
                  pillRest,
                  pillTone,
                  {
                    elevation: view.kind === 'idle' || clear || onSheet ? 0 : 2,
                  },
                ]}
              >
                {/* A hairline keeps the pill's shape on a wallpaper as dark as its glass. */}
                {(view.kind === 'idle' || onSheet) && onWall && !glassOn ? <Animated.View style={[StyleSheet.absoluteFill, { borderWidth: StyleSheet.hairlineWidth, borderColor: idleInk }, pillEdge]} /> : null}
                {(expanded && !(clear && glassOn)) || talk ? <BarWave c={ctl} w={pillW} h={pillH} /> : null}
                <Animated.View collapsable={false} style={[styles.inner, wordsStyle]}>
                  {drawn(row)}
                </Animated.View>
                {/* Review: a real countdown to sending (INTERACTION 2, no fake progress). */}
                {view.kind === 'review' && review?.auto && !review.waiting ? <Animated.View pointerEvents="none" style={[styles.drain, { backgroundColor: t.colors.primary }, voice.reviewDrainStyle]} /> : null}
              </Animated.View>
            ) : null}
          </View>
        </GestureDetector>
        )}
      </Animated.View>
      {sheet ? (
        <Sheet
          appId={sheet.target ?? appId}
          name={sheet.target ? sheet.targetName ?? sheet.target : name ?? appId ?? ''}
          mode={sheet.mode}
          since={sheet.since}
          follow={sheet.follow}
          list={appId === null}
          kb={kb}
          resizedBy={resizedBy}
          onClose={() => setSheet(null)}
          from={appId}
        />
      ) : null}
      {limitTurn?.needs ? <LimitDialog turn={limitTurn} open={limitDialog} onClose={() => setLimitDialog(false)} /> : null}
    </View>
  );
}

/** The row for what the bar shows now. */
function drawn(row: Row): React.ReactNode {
  const { view, onSheet, lineOn, fieldOpen, away } = row;
  const kind = view.kind;
  if (onSheet && (kind === 'typing' || (kind === 'idle' && !(lineOn && !fieldOpen)))) return fieldRow(row);
  if (onSheet && (kind === 'working' || kind === 'done' || kind === 'flash')) return saidRow(row as RowOf<'working' | 'done' | 'flash'>);
  if (kind === 'idle') return lineOn && away ? awayRow(row, away) : idleRow(row);
  if (kind === 'typing') return typingRow(row);
  if (kind === 'listening' || kind === 'review') return voiceRow(row as RowOf<'listening' | 'review'>);
  if (kind === 'working') return workingRow(row as RowOf<'working'>);
  if (kind === 'done') return doneRow(row as RowOf<'done'>);
  if (kind === 'error') return errorRow(row as RowOf<'error'>);
  return messageRow(row as RowOf<'needs' | 'note' | 'flash' | 'choosing'>);
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pill: { overflow: 'hidden', justifyContent: 'center' },
  inner: { flex: 1, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  touch: { alignItems: 'center', justifyContent: 'flex-end' },
  restDot: { position: 'absolute', right: 2, top: R.canvas.height / 2 - 3, width: 6, height: 6, borderRadius: 3 },
  drain: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, opacity: 0.6, transformOrigin: 'left' },
});
