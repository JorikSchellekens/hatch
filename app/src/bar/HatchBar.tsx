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
import { AppState, Keyboard, Linking, PanResponder, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, interpolateColor, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import * as WebBrowser from 'expo-web-browser';
import { Button, Chip, Dialog, Icon, IconButton, Text, WaveMark, setMaking, tokens, useHaptics, useTheme, useWallpaperInk, useKeyboardInset, useKeyboardRide, type AppStatusItem } from '@hatch/kit';
import { S } from '../strings';
import * as engine from '../engine/client';
import { useEngineSlice } from '../engine/useEngine';
import { barSlice, barSliceEqual } from '../engine/select';
import { emit, on } from '../runtime/bus';
import { trackAppVisible } from '../runtime/appVisibility';
import { lineMoves } from './lineMoves';
import RestingLine from './RestingLine';
import { restScrim, withAlpha } from './restScrim';
import { LinearGradient } from 'expo-linear-gradient';
import Sheet, { type SheetMode } from './Sheet';
import { interceptSubmit } from '../runtime/barSearch';
import { changeAndroidApp, openAndroidApp } from '../runtime/androidTurn';
import { openTarget, type OpenTarget } from '../runtime/openIntent';
import { installDataReport } from '../runtime/dataReport';
import { installActions } from '../runtime/actionHost';
import BarWave, { useWaveCtl, useWaveLoop } from './BarWave';
import { DrawnCheck, Heard, StatusRoll, VoiceGlow, useHeldLine } from './pieces';
import { PointAtLayer, usePointAt } from './PointAt';
import { useSpeech } from './useSpeech';
import { afterHold, HoldEnd, noteFor, pressCheck, pressEnded, reasonFromGesture, reasonFromNative, restingTouch, voicePillHeight, type AfterHold, type EndReason, type VoiceNote } from './hold';
import { voiceLook } from './voiceLook';
import { speakReply } from './tts';
import { scheduleLimitBack } from './notify';
import { takeSnap } from './snaps';
import Birth from './Birth';
import AwayDot from './AwayDot';
import { awayLine, awayShow, heldLine, isDismissFling, type AwayLine } from './awayLine';
import { heldFor, onHeld } from '../runtime/heldVersions';
import { allowNow, nextAllow, type AllowItem } from './allow';
import { requireOptionalNativeModule } from 'expo';
import { isBarAside, onBarAside } from '../../../packages/kit/src/barAside';
import { doneSeen } from './doneSeen';
import { useAppStatusSync } from './appStatusSync';
import { opensChat } from './conversations';
import { FieldTrail, useDictation } from './Dictate';
import { AFTER_LOGIN_MS, keepWords, prefillFrom, retryKind, type Kept } from './keptWords';
import { useHatchUi } from '../ui/useHatchUi';
import { idleCenterX } from '../ui/hatchUi';
import { barGlass, barTouched, useGlassOn } from '../glass/barGlass';
import { foundFor, openFound, useHomeApps } from '../sheet/apps';
import { FieldDrag, FieldInput, FieldRow, FIELD_TEXT, Mic, Verb, Yours } from '../sheet/Field';
import { useSheetInk } from '../sheet/ink';
import { FIELD, SLOP, fieldHeight } from '../sheet/motion';
import { go, onSheet as onSheetMoved, setSaid, sheetHeight, sheetMotion, useSaid, useSheetHeight } from '../sheet/state';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchUpdate from '../../../modules/hatch-engine/update';

/** Every app "open ..." can name: the owner's Hatch apps, and the phone's apps when Hatch is the launcher. */
async function openables(): Promise<OpenTarget[]> {
  const out: OpenTarget[] = [];
  for (const a of await HatchRuntime.listApps().catch(() => [])) {
    if (a.id === 'home' || !a.hasBundle) continue;
    let name: unknown = null;
    try {
      name = a.manifest ? JSON.parse(a.manifest).name : null;
    } catch {}
    out.push({ kind: 'hatch', id: a.id, label: typeof name === 'string' && name.trim() ? name : a.id });
  }
  if (HatchLauncher) {
    for (const a of await HatchLauncher.listApps().catch(() => [])) {
      if (a.hatch || a.paused) continue;
      out.push({ kind: 'android', key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label });
    }
  }
  return out;
}

/** "open gym": opens the app the words name, with no Claude turn (runtime/openIntent.ts). True when it opened one. */
async function openNamed(text: string): Promise<boolean> {
  const hit = await openTarget(text, openables);
  if (!hit) return false;
  try {
    if (hit.kind === 'hatch') engine.openAppNow(hit.id);
    else if (!HatchLauncher?.launch(hit.package, { activity: hit.activity, user: hit.user })) return false;
  } catch {
    return false;
  }
  return true;
}

const B = tokens.bar;
/** Android settings and rule grants (HatchRulesModule): the Done card's Allow. */
const rulesNative = requireOptionalNativeModule<{ has(kind: string): boolean; openSettings(kind: string): boolean; askPending(app: string, key: string | null): Promise<string> }>('HatchRules');
const phoneHas = (kind: string) => (rulesNative ? rulesNative.has(kind) : true);
const R = tokens.wave.resting;
const DN = tokens.wave.done;
/** Done lines that must be read (a rule's answer, or one on two lines) hold 80 ms a character, up to 7 s. */
const READ_MS_PER_CHAR = 80;
const READ_HOLD_MAX = 7000;
function readHold(tn: { appId: string | null; doneText: string | null; rule?: boolean }): number {
  const text = tn.doneText ?? '';
  if (!tn.rule && text.length <= tokens.bar.statusMaxChars) return DN.hold;
  return Math.max(DN.hold, Math.min(READ_HOLD_MAX, text.length * READ_MS_PER_CHAR));
}
const M = tokens.motion;
/** A failed request with Try again stays this long (long enough to reach for the button); its words are kept after. */
const ERROR_RETRY_MS = 6000;
/** The bubble's sheet waits this long after the bar went quiet (a new state may follow at once). */
const QUIET_MS = 300;
/** A chat turn's conversation window reaches this far back from when the sheet opens for it. */
const FOLLOW_BACK_MS = 30_000;
/** ui.json bar.align to the dock's alignItems. */
const ALIGN = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;
const VL = voiceLook;

function timeOf(ms: number | null | undefined) {
  if (!ms) return null;
  try {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return null;
  }
}

/** The turn this bar shows: the newest one started here, or running in this app. */
function useTurn(appId: string | null) {
  // Only this bar's turns: a step of a turn in another app does not re-render it (engine/select.ts).
  const st = useEngineSlice((s) => barSlice(s, appId), [appId], barSliceEqual);
  return { st, turn: st.mine[st.mine.length - 1] ?? null };
}

/** Times the point-at hint has shown (INTERACTION 4.4 step 7: first 3 times only). */
let pointHintsShown = 0;
/** Working away: which lines were announced and when (awayLine.ts awayShow), shared by every bar in this JS instance. */
const ANNOUNCED = new Map<string, number>();

// Gesture modes, shared with the UI thread.
const G_NONE = 0;
const G_PENDING = 1; // finger down, not yet a hold
const G_LISTEN = 2;
const G_CANCEL = 3;
const G_POINT = 4;
const G_SWIPE = 5;
const G_STOPTAP = 6; // a new touch while a hold is listening: a tap that stops it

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
  const { width, height, fontScale } = useWindowDimensions();
  // On home the bar is the field of the sheet every app stands on (SPEC 3.5), unless this home has a list of its own.
  const onWall = appId === null && !!onHomeOptions;
  const homeApps = useHomeApps();
  const onSheet = onWall && homeApps !== null;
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
  useAppStatusSync();
  // Working away (owner request 2026-12-06): another app being changed, ready, or needing
  // you. Never the app on screen, never the turn this bar already shows.
  // A finished change that waits for a calm moment comes first: it is about the app on screen (runtime/versions.ts).
  const held = React.useSyncExternalStore(onHeld, () => heldFor(appId ?? 'home'));
  const heldAt = React.useMemo(() => (held ? Date.now() : 0), [held]);
  const away: AwayLine | null = held ? heldLine(appId ?? 'home', heldAt) : ui.status.bar ? awayLine(st.appStatus as AppStatusItem[], (e) => e.appId === appId || (!!turn && e.appId === turn.appId)) : null;
  // News is announced only while this bar's window is in front (home: "home").
  const front = React.useSyncExternalStore(engine.onVisibleChange, () => engine.isVisible(appId ?? 'home'));
  const [, setAwayTick] = React.useState(0);
  const [typing, setTyping] = React.useState<false | 'plain' | 'point'>(false);
  const [text, setText] = React.useState('');
  const [undoFor, setUndoFor] = React.useState<{ turn: engine.Turn; until: number } | null>(null);
  // A turn that removed this bar's own app: its window goes once Undo is no longer offered.
  const closeIfRemoved = (done: engine.Turn) => {
    if (!appId || !done.removedApps?.includes(appId)) return;
    try {
      HatchRuntime.closeApp(appId);
    } catch {}
  };
  const [resizedBy, setResizedBy] = React.useState(0);
  const [heard, setHeard] = React.useState<string | null>(null);
  const [talk, setTalk] = React.useState<null | 'listen' | 'cancel' | 'point'>(null);
  const [flash, setFlash] = React.useState<string | null>(null);
  const [hint, setHint] = React.useState<string | null>(null);
  const [finish, setFinish] = React.useState<{ id: string; stage: 'settle' | 'show' } | null>(null);
  const [limitIdle, setLimitIdle] = React.useState(false);
  const [limitDialog, setLimitDialog] = React.useState(false);
  const [birth, setBirth] = React.useState<string | null>(null);
  /** After a hold: the words, shown before sending (auto: a short countdown) or kept until the person chooses. */
  const [review, setReview] = React.useState<{ text: string; auto: boolean; waiting: boolean; target: engine.PointTarget | null } | null>(null);
  /** A one-line voice note (no mic, mic busy...); onPress when it can be acted on. */
  const [note, setNote] = React.useState<{ text: string; onPress?: () => void; needs?: boolean } | null>(null);
  const [voiceWordsH, setVoiceWordsH] = React.useState(0);
  const holdEnd = React.useRef(new HoldEnd());
  const after = React.useRef<AfterHold>({ kind: 'review', auto: true });
  const talkRef = React.useRef<null | 'listen' | 'cancel' | 'point'>(null);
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

  /** The hold ended on the native side by itself (an error, a lost mic): the bar leaves Listening too. */
  const endedUnderUs = () => {
    if (talkRef.current === null) return;
    if (holdEnd.current.end('systemCancel')) after.current = afterHold('systemCancel');
    endTalk();
  };
  const speech = useSpeech({
    onFinal: (words) => {
      endedUnderUs();
      const target = pendingTarget.current;
      pendingTarget.current = null;
      const a = after.current;
      if (a.kind === 'drop') {
        setReview(null);
        point.end(false);
        return;
      }
      // The words show in the pill: sent after a short countdown, or kept until the person chooses.
      setReview({ text: words, auto: a.auto, waiting: false, target });
    },
    onError: (code) => {
      endedUnderUs();
      setReview(null);
      // Pointed but said nothing: keep the outline and ask in words (INTERACTION 4.10 step 5).
      if (pendingTarget.current) {
        point.end(true);
        openTyping('point');
        return;
      }
      point.end(false);
      showNote(noteFor(code));
    },
    onReleased: (how) => finishHold(reasonFromNative(how, talkRef.current)),
  });
  const ctl = useWaveCtl(speech.level);
  const partialRef = React.useRef('');
  partialRef.current = speech.partial;
  const point = usePointAt(appId);
  const wordsScroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);

  const noteTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNote = (kind: VoiceNote | 'askingMic') => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = null;
    if (kind === 'didntCatch') {
      setFlash(VL.copy.didntCatch);
      later(() => setFlash(null), B.didntCatchFor);
      return;
    }
    const n =
      kind === 'askingMic'
        ? { text: VL.copy.askingMic, needs: true }
        : kind === 'micNeeded'
          ? { text: VL.copy.micNeeded, needs: true, onPress: () => Linking.openSettings().catch(() => {}) }
          : kind === 'unavailable'
            ? { text: VL.copy.unavailable, onPress: () => openTyping() }
            : { text: kind === 'micBusy' ? VL.copy.micBusy : kind === 'language' ? VL.copy.language : VL.copy.trouble };
    setNote(n);
    if (kind !== 'askingMic') noteTimer.current = setTimeout(() => setNote(null), VL.timings.noteFor);
  };
  const clearNote = () => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = null;
    setNote(null);
  };
  // Hatch just updated itself (SPEC 10): one quiet note, once, in the first bar that opens.
  React.useEffect(() => {
    let v: number | null = null;
    try {
      v = HatchUpdate?.takeUpdatedNote() ?? null;
    } catch {}
    if (!v) return;
    setNote({ text: S.barUpdated });
    noteTimer.current = setTimeout(() => setNote(null), VL.timings.noteFor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // After a hold: send the words, or open them in the typing field to change them.
  const sendReview = () => {
    if (!review || review.waiting) return;
    const r = review;
    setReview(null);
    point.end(false);
    if (r.target || android) return send(r.text, r.target);
    openNamed(r.text).then((opened) => opened || interceptSubmit(r.text, appId, 'voice') || send(r.text));
  };
  const editReview = () => {
    if (!review) return;
    const r = review;
    setReview(null);
    if (r.waiting) speech.cancel(); // the last words are not in yet: what is shown is what you get
    setText(r.text);
    if (r.target) point.end(true);
    openTyping(r.target ? 'point' : 'plain');
  };
  const reviewDrain = useSharedValue(1);
  React.useEffect(() => {
    if (!review || !review.auto || review.waiting) return;
    reviewDrain.value = 1;
    reviewDrain.value = withTiming(0, { duration: VL.timings.sendAfter, easing: Easing.linear });
    const id = setTimeout(sendReview, VL.timings.sendAfter);
    return () => clearTimeout(id);
  }, [review]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewDrainStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: reviewDrain.value }] }));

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

  // The app under it stays as it is for a keyboard that is the bar's (runtime/KeyboardRoom.tsx).
  const barTyping = !!typing || !!sheet;
  React.useEffect(() => emit('bar:typing', { appId, on: barTyping }), [appId, barTyping]);

  // What the bar shows, by priority.
  type View_ =
    | { kind: 'idle' }
    | { kind: 'typing' }
    | { kind: 'listening' }
    | { kind: 'review' }
    | { kind: 'note'; text: string; onPress?: () => void; needs?: boolean }
    | { kind: 'flash'; text: string }
    | { kind: 'working'; status: string; requestId: string; turn: engine.Turn }
    | { kind: 'done'; text: string; check: boolean; reverse: boolean; allow?: AllowItem | null }
    | { kind: 'needs'; text: string; onPress?: () => void; limit?: boolean }
    | { kind: 'error'; text: string; turn: engine.Turn; retry: 'again' | 'reword' | null }
    | { kind: 'choosing'; question: string; options: { pick: string; label: string }[]; turn: engine.Turn };
  let view: View_;
  const doneText = (tn: engine.Turn) =>
    tn.doneText ?? (tn.isNew && tn.name ? S.doneNewApp(tn.name) : tn.answer && tn.answer.length <= 60 ? tn.answer : S.done);
  if (talk) view = { kind: 'listening' };
  else if (review) view = { kind: 'review' };
  else if (note) view = { kind: 'note', ...note };
  else if (turn?.phase === 'working' && st.down && engine.unsent(turn.requestId))
    view = { kind: 'needs', text: onOpenSetup ? S.needsNoEngine : S.needsEngineDown, onPress: onOpenSetup ?? (() => engine.restartEngine()) };
  else if (turn?.phase === 'working') view = { kind: 'working', status: engine.gettingReady(turn.requestId) ? S.barGettingReady : turn.status || S.statusStart, requestId: turn.requestId, turn };
  else if (turn?.phase === 'done' && turn.stopped) view = { kind: 'flash', text: S.stoppedKept };
  else if (turn?.phase === 'done') {
    const show = finish?.id === turn.requestId && finish.stage === 'show';
    // During the settle the last status stays; then the done line rolls in.
    view = show ? { kind: 'done', text: allowFor ? allowFor.line : doneText(turn), check: true, reverse: turn.reverse, allow: allowFor } : { kind: 'working', status: turn.status || S.statusStart, requestId: turn.requestId, turn };
  } else if (turn?.phase === 'choosing' && turn.choose) view = { kind: 'choosing', question: turn.choose.question, options: turn.choose.options, turn };
  else if (turn?.phase === 'needs' && turn.needs) {
    const needs = turn.needs;
    if (needs.kind === 'login') view = { kind: 'needs', text: S.needsSignIn, onPress: () => signIn(turn) };
    else if (limitIdle) view = { kind: 'idle' };
    else {
      const time = timeOf(needs.resetsAt);
      view = { kind: 'needs', text: time ? S.needsLimit(time) : S.needsLimitNoTime, onPress: () => setLimitDialog(true), limit: true };
    }
  } else if (turn?.phase === 'error') view = { kind: 'error', text: turn.error || S.errorShort, turn, retry: turn.from === appId ? retryKind(turn) : null };
  else if (flash) view = { kind: 'flash', text: flash };
  else if (typing) view = { kind: 'typing' };
  // The sheet finds and opens apps whatever Claude is doing: there, signing in waits for the first wish (`signFirst`).
  else if (onSheet) view = { kind: 'idle' };
  else if (st.loggedIn === false) view = { kind: 'needs', text: st.login.stage === 'url' || st.login.stage === 'starting' ? S.signingIn : S.needsSignIn, onPress: () => signIn(null) };
  else if (st.down)
    view = onOpenSetup
      ? { kind: 'needs', text: S.needsNoEngine, onPress: onOpenSetup }
      : { kind: 'needs', text: S.needsEngineDown, onPress: () => engine.restartEngine() };
  else view = { kind: 'idle' };
  // While the sheet is up its lower edge is the field. What Hatch was saying is there again when it goes down.
  if (fieldOpen && (view.kind === 'working' || view.kind === 'done' || view.kind === 'flash')) view = { kind: typing ? 'typing' : 'idle' };
  // What the bar shows now, for gesture callbacks that outlive this render.
  const viewKind = React.useRef(view.kind);
  viewKind.current = view.kind;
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
  // Working away (READY_PILL_AUDIT.md): the line lives inside the idle pill, so it never
  // covers the dock or the grid. Ready and working show for awayAnnounce, then a dot.
  // Stepped aside: only the plain idle pill fades; Undo, the sheet and every other state still show.
  // The app's own text field has the keyboard (not the bar's): the idle bar steps aside too.
  // Riding the keyboard, its pill (or the resting line's invisible touch area) sat over the
  // app's content just above the keys and took taps meant for the app's buttons (owner, Shelf).
  const appKeyboard = kb > 0 && !typing && !sheet;
  const asideNow = (aside || appKeyboard) && view.kind === 'idle' && !undoFor && !sheet;
  const awayFree = view.kind === 'idle' && !undoFor && !sheet && !hidden && !asideNow;
  const aw = awayFree && !resting ? awayShow(away, ANNOUNCED, front, Date.now()) : { show: away ? ('dot' as const) : ('none' as const), until: null };
  const lineOn = !!away && aw.show === 'line';
  // The line just left: the idle label waits for it to fade out, so the two never overlap.
  React.useEffect(() => {
    if (aw.until === null) return;
    const id = setTimeout(() => setAwayTick((n) => n + 1), Math.max(0, aw.until - Date.now()) + 16);
    return () => clearTimeout(id);
  }, [aw.until]);
  /** A sideways or downward swipe on the pill: ready and needs lines are dismissed (all apps the line names); a working line settles into its dot. */
  const dismissAway = () => {
    if (!away) return;
    h.tap();
    if (away.tone === 'working' || away.action === 'show') {
      ANNOUNCED.set(away.key, -Infinity);
      setAwayTick((n) => n + 1);
      return;
    }
    for (const id of away.appIds) engine.dismissStatus(id);
  };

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

  // Resting (DESIGN 5.2a): inside an app, after restAfter ms idle and untouched.
  // An announced ready or working line keeps the pill awake until it settles; needs you lets it rest (the resting dot says it).
  const canRest = appId !== null && !android && !hidden && !asideNow && view.kind === 'idle' && !undoFor && !sheet && !limitTurn && !(lineOn && away?.tone !== 'needs');
  React.useEffect(() => {
    if (!canRest) {
      setResting(false);
      return;
    }
    setResting(false);
    const id = setTimeout(() => setResting(true), B.restAfter);
    return () => clearTimeout(id);
  }, [canRest, touchedAt]);
  // Something new about another app: an app's bar wakes from resting, so the line shows.
  React.useEffect(() => {
    if (away && appId !== null) setTouchedAt(Date.now());
  }, [away?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const openAway = () => {
    if (!away) return;
    h.tap();
    if (away.action === 'show') return held?.();
    if (away.action === 'retry') {
      // An Android app whose first copy failed: the change runs again, as Try again on a failed turn.
      if (engine.isAndroidApp(away.appId) && engine.retryAndroidApp(away.appId, away.name, away.retryText)) return;
      // A new app that never worked has no icon: put the words back to try again.
      engine.dismissStatus(away.appId);
      setText(away.retryText);
      openTyping();
      return;
    }
    // A changed Android app opens itself (its copy), and its line goes, as for Hatch apps.
    if (engine.isAndroidApp(away.appId)) {
      openAndroidApp(away.appId);
      return;
    }
    try {
      HatchRuntime.openApp(away.appId, null, null);
    } catch {}
  };
  const rest = useSharedValue(0);
  React.useEffect(() => {
    rest.value = withTiming(resting ? 1 : 0, { duration: R.morph, easing: Easing.bezier(...M.easing.emphasized) });
  }, [resting, rest]);
  const asideV = useSharedValue(0);
  React.useEffect(() => {
    // Out of the way at once, back at its ease.
    asideV.value = withTiming(asideNow ? 1 : 0, { duration: asideNow ? M.duration.short / 3 : M.duration.short, easing: Easing.bezier(...M.easing.standard) });
  }, [asideNow, asideV]);
  const pillRest = useAnimatedStyle(() => ({
    opacity: (1 - rest.value) * (1 - asideV.value),
    transform: [{ scaleX: 1 - rest.value * (1 - R.width / B.idleWidthApp) }, { scaleY: 1 - rest.value * 0.9 }],
  }));
  const lineRest = useAnimatedStyle(() => ({ opacity: rest.value }));
  const scrim = React.useMemo(() => restScrim(insets.bottom, ui.bar.restScrim), [insets.bottom, ui.bar.restScrim]);
  // The resting line acts as the bar (DESIGN 5.2a): its touch area takes the same tap and hold.
  const rt = restingTouch({ canvasWidth: R.canvas.width, touchZone: R.touchZone }, { idleWidthApp: B.idleWidthApp, touchHeight: B.touchHeight });
  const restingZone = { minWidth: rt.width, minHeight: rt.height };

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
    if (!visible || !limitTurn?.needs) return;
    const from = limitTurn.t;
    const to = limitTurn.needs.resetsAt ?? 0;
    const tick = () => {
      ctl.dotsFrac.value = to > from ? Math.min(1, (Date.now() - from) / (to - from)) : 0;
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [visible, limitTurn?.requestId, limitTurn?.needs?.resetsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const animates = view.kind === 'listening' || view.kind === 'working' || view.kind === 'choosing' ||
    view.kind === 'done' || (view.kind === 'needs' && view.limit === true);
  useWaveLoop(ctl, visible && animates);

  // Pill size: idle (wider with Undo in it), expanded, or two lines for a long error.
  const twoLine = view.kind === 'choosing' ? view.question.length > B.statusMaxChars : (view.kind === 'error' || view.kind === 'done' || view.kind === 'note' || view.kind === 'needs') && view.text.length > B.statusMaxChars;
  // Listening and review grow with the words, up to voiceLook.layout.maxLines (then they scroll).
  const voiceH = view.kind === 'listening' || view.kind === 'review' ? voicePillHeight(voiceWordsH, VL.layout, B.expandedHeight) : 0;
  // Size, place, words and fill of the idle pill come from home/ui.json (SPEC 3.4).
  // On home the pill may be glass (glass/GlassStage.tsx draws it): then it is as wide as a field.
  const glassOn = useGlassOn() && onWall;
  /** The bar as a field: on glass, and on any sheet. Its width stays; the ends of what is in it move (sheet/Field.tsx). */
  const asField = glassOn || onSheet;
  const oneLine = fieldHeight(ui.bar.size, fontScale);
  const [lines, setLines] = React.useState(1);
  const idleBase = asField ? Math.min(1, ui.bar.size) * (width - 2 * FIELD.margin) : Math.round((appId === null ? B.idleWidthHome : B.idleWidthApp) * ui.bar.size);
  const idleWidth = lineOn && !asField ? Math.max(idleBase, width - 2 * B.sideMargin) : idleBase + (undoFor && !asField && view.kind === 'idle' ? B.undoExtraWidth : 0);
  const idleH = asField ? (fieldOpen ? fieldHeight(ui.bar.size, fontScale, lines) : oneLine) : Math.round(B.idleHeight * ui.bar.size);
  const fullWidth = onSheet ? idleBase : width - 2 * B.sideMargin;
  const fullHeight = onSheet ? idleH : B.expandedHeight;
  const pillW = useSharedValue<number>(idleWidth);
  const pillH = useSharedValue<number>(idleH);
  const radius = useSharedValue<number>(idleH / 2);
  React.useEffect(() => {
    pillW.value = withSpring(expanded ? fullWidth : idleWidth, M.spring.settle);
    pillH.value = withSpring(voiceH || (twoLine ? B.twoLine.height : expanded ? fullHeight : idleH), M.spring.settle);
    radius.value = withSpring(voiceH ? B.twoLine.radius : twoLine ? B.twoLine.radius : (onSheet ? oneLine : expanded ? B.expandedHeight : idleH) / 2, M.spring.settle);
  }, [expanded, fullWidth, fullHeight, oneLine, onSheet, idleWidth, idleH, twoLine, voiceH, pillW, pillH, radius]);
  const pill = useAnimatedStyle(() => ({ width: pillW.value, height: pillH.value, borderRadius: radius.value }));

  // The solid field's own edge goes as the sheet's comes.
  const rising = onWall ? sheetMotion() : null;
  const pillEdge = useAnimatedStyle(() => ({ borderRadius: radius.value, opacity: 0.3 * (1 - Math.min(1, (rising?.open.value ?? 0) / 0.12)) }));

  // Fill colour: amber for Needs you, red only for Error, a darker grey while "Let go to cancel".
  // Listening is tinted (voiceLook.colors) so it can never be mistaken for Working.
  const colors = t.colors as unknown as Record<string, string>;
  const needsTone = view.kind === 'needs' || (view.kind === 'note' && view.needs);
  const fill = needsTone
    ? t.colors.attentionContainer
    : view.kind === 'error'
      ? t.colors.errorContainer
      : talk === 'cancel'
        ? colors[VL.colors.cancelFill]
        : view.kind === 'listening'
          ? colors[VL.colors.listeningFill]
          : view.kind === 'review'
            ? colors[VL.colors.reviewFill]
            : t.colors.surfaceContainerHigh;
  // On home the idle pill sits on the wallpaper, not on a screen: smoked glass with the wallpaper's
  // ink, so its words read on any picture in either theme.
  const wallInk = useWallpaperInk();
  const idleFill = onSheet ? t.colors.surfaceContainer : onWall ? (wallInk.dark ? '#FFFFFF' : '#0B0B0D') : fill;
  const idleInk = onWall && !asField ? wallInk.color : onSheet ? paper.ink : t.colors.onSurface;
  // The pill's colour follows its state on `effects` (ahead of its words), from whatever colour it has at that moment.
  // At rest only the fill is see-through (home/ui.json idleOpacity); label and mark stay opaque.
  // Glass shows through while idle and typing; a state with a colour of its own covers it.
  const plain = ['idle', 'typing', 'working', 'done', 'flash', 'choosing'].includes(view.kind) || (view.kind === 'note' && !view.needs);
  const clear = plain && (glassOn || fieldOpen);
  const tone = clear ? withAlpha(onSheet ? idleFill : fill, 0) : onSheet && plain ? idleFill : view.kind === 'idle' ? withAlpha(idleFill, ui.bar.idleOpacity) : fill;
  // The words of a new state fade in while the pill takes its shape. Listening and review are one, and so are
  // working and done: their line rolls (StatusRoll). Only opacity moves, on a view that stays mounted: taking
  // views out and putting them back under the gesture detector made Android lose the bar's native view.
  const words = view.kind === 'review' ? 'listening' : view.kind === 'done' ? 'working' : view.kind === 'idle' && lineOn && away ? `line ${away.key}` : onSheet && view.kind === 'idle' ? 'typing' : view.kind;
  const wordsIn = useSharedValue(1);
  const wordsWere = React.useRef(words);
  React.useLayoutEffect(() => {
    if (wordsWere.current === words) return;
    wordsWere.current = words;
    wordsIn.value = 0;
    wordsIn.value = withDelay(M.duration.short / 3, withTiming(1, { duration: M.duration.short }));
  }, [words, wordsIn]);
  const wordsStyle = useAnimatedStyle(() => ({ opacity: wordsIn.value }));
  const tones = useSharedValue({ from: tone, to: tone });
  const toned = useSharedValue(1);
  React.useEffect(() => {
    scheduleOnUI((to: string) => {
      'worklet';
      tones.value = { from: interpolateColor(toned.value, [0, 1], [tones.value.from, tones.value.to]), to };
      toned.value = 0;
      toned.value = withSpring(1, M.spring.effects);
    }, tone);
  }, [tone, tones, toned]);
  const pillTone = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(toned.value, [0, 1], [tones.value.from, tones.value.to]) }));
  const ink = needsTone
    ? t.colors.onAttentionContainer
    : view.kind === 'error'
      ? t.colors.onErrorContainer
      : view.kind === 'listening' && talk !== 'cancel'
        ? colors[VL.colors.listeningInk]
        : onSheet && plain
          ? paper.ink
          : t.colors.onSurface;

  const submit = (said: string = text) => {
    const q = said.trim();
    if (!q) return;
    const target = typing === 'point' ? point.pointed() : null;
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

  // --- The sheet and the field are one thing: what moves one tells the other. ---
  const searched = dict.value;
  React.useEffect(() => {
    if (!onSheet) return;
    if (typing && sheetHeight() === 'rest') go('half');
    if (!typing && sheetHeight() === 'half') go('rest');
  }, [onSheet, typing]);
  React.useEffect(
    () =>
      onSheet
        ? onSheetMoved((now, was) => {
            // Pulled up from the keyboard, or down: the keyboard goes. It only ever comes for a tap on the field.
            if (now === 'rest' || (now === 'full' && was === 'half')) {
              Keyboard.dismiss();
              setTyping(false);
            }
          })
        : undefined,
    [onSheet]
  );
  React.useEffect(() => {
    if (!onSheet) return;
    if (stands !== 'rest') return setSaid({ text: searched });
    // Down: a search is over, a wish that was not sent stays in the field.
    const id = setTimeout(() => {
      setSaid({ text: '' });
      if (foundFor(homeApps, textRef.current).apps.length) setText('');
    }, 300);
    return () => clearTimeout(id);
  }, [onSheet, stands, searched, homeApps]);
  React.useEffect(() => {
    if (!searched) setLines(1);
  }, [searched]);
  const enter = React.useRef(dict.send);
  enter.current = dict.send;
  React.useEffect(() => on('bar:enter', () => onSheet && enter.current()), [onSheet]);
  const found = onSheet ? foundFor(homeApps, searched) : null;

  const keyboardUp = kb > 0;
  const showPill = !(hidden && view.kind === 'idle' && !undoFor);
  const bottom = keyboardUp ? Math.max(0, kb - resizedBy) + (onSheet ? FIELD.keys : B.bottomGap) : insets.bottom + (asField ? FIELD.gap : B.bottomGap);
  // It moves there with the keyboard. From the window's full height, so a window that resizes does not add to it.
  const ride = useKeyboardRide(bottom + resizedBy);
  const rideStyle = useAnimatedStyle(() => ({ transform: [{ translateY: resizedBy - ride.value }] }), [resizedBy]);

  // Where the pill is on screen, for the gesture worklets (window coordinates).
  const pillTop = useSharedValue(0);
  const pillMid = useSharedValue(0);
  const threadX = useSharedValue(width / 2);
  React.useEffect(() => {
    const barH = expanded ? fullHeight : idleH;
    pillTop.value = height - bottom - barH;
    pillMid.value = height - bottom - barH / 2;
    threadX.value = expanded ? width / 2 : idleCenterX(ui.bar.align, width, idleWidth, B.sideMargin);
  }, [height, width, bottom, expanded, fullHeight, idleH, idleWidth, ui.bar.align, pillTop, pillMid, threadX]);

  // Home's sheet follows the pill, the finger and the keyboard on the UI thread (glass/barGlass.ts).
  const g = asField ? barGlass() : null;
  const glassAlign = ui.bar.align;
  useAnimatedReaction(
    () => {
      if (!asField) return null;
      const w = pillW.value;
      const h0 = pillH.value;
      const x = idleCenterX(glassAlign, width, w, B.sideMargin);
      const y = height - ride.value - h0 / 2;
      return { pill: [x, y, w, h0, radius.value], finger: [x - w / 2 + ctl.chargeX.value, y - h0 / 2 + ctl.chargeY.value, ctl.chargeA.value > 0.5 ? 1 : 0], aside: asideV.value };
    },
    (now) => {
      if (!now || !g) return;
      g.pill.value = now.pill;
      g.finger.value = now.finger;
      g.aside.value = now.aside;
    },
    [asField, glassAlign, width, height]
  );
  const busy = view.kind === 'working';
  React.useEffect(() => {
    if (g) g.busy.value = busy ? 1 : 0;
  }, [g, busy]);

  // --- Hold to talk, point at, swipe up (INTERACTION 4.4, 4.10) ---
  const gMode = useSharedValue(G_NONE);
  const canPoint = appId !== null && !android;
  const glowOn = useSharedValue(0);
  /** A hold is listening (UI-thread copy): a new touch on the pill is a tap that stops it. */
  const holdOn = useSharedValue(false);
  const silentHold = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const capTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSilent = () => {
    silentHold.current.forEach(clearTimeout);
    silentHold.current = [];
    setHint(null);
  };
  const setTalkState = (v: null | 'listen' | 'cancel' | 'point') => {
    talkRef.current = v;
    holdOn.value = v !== null;
    setTalk(v);
  };

  /** The press began on the Working bar: a tap there watches it live, a hold still talks. */
  const pressOnWorking = React.useRef(false);
  const jsBegin = () => {
    if (asField) barTouched();
    pressOnWorking.current = viewKind.current === 'working';
    // The resting line acts as the bar: the morph back to the pill is part of this press.
    setResting(false);
    setTouchedAt(Date.now());
    engine.warm(appId);
    checkPress(false);
  };

  /**
   * Tap or hold, from the touch's own down and up times (hold.ts pressCheck),
   * not from when JS got here: a tap handled late by a busy JS thread still
   * types, and only a finger still down past holdToTalkAfter listens.
   */
  const checkPress = (waited: boolean) => {
    const step = pressCheck({ pending: gMode.value === G_PENDING, touch: speech.touch(), waited }, VL.timings.holdToTalkAfter);
    if (step.kind === 'wait') {
      later(() => checkPress(true), step.ms);
      return;
    }
    if (step.kind !== 'listen') return;
    gMode.value = G_LISTEN;
    beginListening(true);
  };

  /** held: the finger is down now. False after the permission prompt, or when the press ended before listening began. */
  const beginListening = async (held: boolean) => {
    if (!speech.available()) {
      if (held) gMode.value = G_SWIPE; // swallow the release
      showNote('unavailable');
      return;
    }
    if (!speech.hasPermission()) {
      // The system prompt takes the touch: listening starts after it, and a tap sends.
      gMode.value = G_SWIPE;
      showNote('askingMic');
      const ok = await speech.requestPermission();
      clearNote();
      if (!ok) {
        showNote('micNeeded');
        return;
      }
      held = false;
    }
    clearNote();
    setReview(null);
    holdEnd.current.begin();
    after.current = { kind: 'review', auto: true };
    h.talkStart();
    setResting(false);
    setTalkState('listen');
    glowOn.value = withTiming(1, { duration: M.duration.medium });
    pendingTarget.current = null;
    speech.start(held);
    // The native module caps a hold too; this ends the bar's side even if native never answers.
    if (capTimer.current) clearTimeout(capTimer.current);
    capTimer.current = setTimeout(() => finishHold('cap'), VL.timings.maxHold + 2000);
    if (!held) return;
    // Home: a silent hold opens home options (owner decision 4).
    if (appId === null && onHomeOptions) {
      silentHold.current.push(
        setTimeout(() => {
          if (!partialRef.current && talkRef.current) setHint(S.safeHint);
        }, B.safeHint),
        setTimeout(() => {
          if (partialRef.current || !talkRef.current || speech.latched) return;
          gMode.value = G_SWIPE; // swallow the release
          finishHold('safeMode');
          h.safeMode();
          onHomeOptions();
        }, B.safeModeHold)
      );
    } else if (pointHintsShown < B.pointHintTimes) {
      silentHold.current.push(
        setTimeout(() => {
          if (partialRef.current || !talkRef.current) return;
          pointHintsShown++;
          setHint(S.pointHint);
        }, B.pointHintAfter)
      );
    }
  };
  const endTalk = () => {
    clearSilent();
    if (capTimer.current) clearTimeout(capTimer.current);
    capTimer.current = null;
    setTalkState(null);
    glowOn.value = withTiming(0, { duration: M.duration.short });
  };

  /** Every end path of a hold comes here (hold.ts); only the first one counts. */
  const finishHold = (reason: EndReason) => {
    if (!holdEnd.current.end(reason)) return;
    const talkWas = talkRef.current;
    const a = afterHold(reason);
    after.current = a;
    endTalk();
    if (a.kind === 'drop') {
      speech.cancel();
      point.end(false);
      pendingTarget.current = null;
      return;
    }
    h.talkSend();
    if (talkWas === 'point') pendingTarget.current = point.pointed();
    if (speech.active()) {
      // The last words are on their way (at most a couple of seconds): show what we have now.
      setReview({ text: partialRef.current, auto: a.auto, waiting: true, target: pendingTarget.current });
      speech.stop();
    } else if (pendingTarget.current) {
      point.end(true);
      openTyping('point');
    } else point.end(false);
  };

  // The app leaves the screen: the hold ends (native ends it too), the words wait for a choice.
  const finishRef = React.useRef(finishHold);
  finishRef.current = finishHold;
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && talkRef.current) finishRef.current('background');
    });
    return () => sub.remove();
  }, []);

  const jsPoint = () => {
    setTalkState('point');
    setHint(null);
    glowOn.value = withTiming(0, { duration: M.duration.short });
    point.start();
  };
  const jsCancel = (on: boolean) => {
    if (talkRef.current === null) return;
    setTalkState(on ? 'cancel' : gMode.value === G_POINT ? 'point' : 'listen');
  };
  const jsEnd = (mode: number, cancel: boolean) => {
    if (mode === G_STOPTAP) {
      finishHold('tap');
      return;
    }
    if (mode === G_PENDING) {
      // The finger lifted before listening began: typing, however late this runs (never the mic).
      if (pressEnded(talkRef.current !== null || holdEnd.current.active) === 'type') {
        if (pressOnWorking.current) openSheet(appId === null ? 'recent' : 'chat');
        else openTypingKept();
      }
      else finishHold('release');
      return;
    }
    if (mode === G_SWIPE || mode === G_NONE) return;
    finishHold(reasonFromGesture(cancel));
  };
  const jsSwipe = () => {
    openSheet();
  };
  const jsDismissAway = () => dismissAway();
  /** The idle pill has a working-away line or dot a swipe can put away (UI-thread copy). */
  const awayOn = useSharedValue(false);
  const awayCanGo = !!away && view.kind === 'idle' && aw.show !== 'none';
  React.useEffect(() => {
    awayOn.value = awayCanGo;
  }, [awayCanGo, awayOn]);

  const cancelFlag = useSharedValue(false);
  const chargeFade = () => {
    'worklet';
    ctl.chargeA.value = withTiming(0, { duration: M.duration.short });
  };
  // Enabled on the idle (or resting) bar and for the whole hold; the detector below never unmounts
  // mid-hold (it did once: the listening pill then ignored release and taps).
  // Working too (device 2026-12-07: a hold while a change ran did nothing): the hold queues the next request.
  // Stepped aside, the faded pill takes no touches (they reach the app under it).
  const panOn = (view.kind === 'idle' && !asideNow) || view.kind === 'working' || talk !== null;
  const stopShown = view.kind === 'working' && !(view.turn.kind === 'undo' || view.turn.kind === 'goBack' || view.turn.kind === 'action');
  const listUp = stands === 'full' && !searched;
  const endWidth = 56 + (listUp ? 68 : 0) + (fieldOpen && searched ? 40 : 0);
  const pan = usePanGesture({
    minDistance: 0,
    enabled: panOn,
    // The Undo chip at the pill's right end keeps its own press.
    // The Stop button on the Working bar keeps its own press too.
    // So does the working-away line's Open (or Try again).
    // On the sheet the microphone and "Yours" do too.
    hitSlop:
      onSheet && view.kind === 'idle' && !undoFor && !lineOn ? { right: -endWidth } : (undoFor || (lineOn && away?.actionLabel)) && view.kind === 'idle' ? { right: -(B.undoChip.w + 8) } : stopShown ? { right: -(tokens.touch.min + 8) } : undefined,
    onBegin: (e) => {
      'worklet';
      if (holdOn.value) {
        // Listening already (latched, or a hold that lost its finger): this touch stops it.
        gMode.value = G_STOPTAP;
        return;
      }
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
        if (onSheet && Math.abs(e.translationY) > SLOP && Math.abs(e.translationY) > Math.abs(e.translationX)) {
          // Up or down: the sheet has it (FieldDrag).
          gMode.value = G_SWIPE;
          chargeFade();
        } else if (e.translationY < -30) {
          gMode.value = G_SWIPE;
          chargeFade();
          scheduleOnRN(jsSwipe);
        } else if (awayOn.value && isDismissFling(e.translationX, e.translationY, B.cancelDragDistance)) {
          // Working away: slide the pill sideways or down to put the line away (never stuck).
          gMode.value = G_SWIPE;
          chargeFade();
          scheduleOnRN(jsDismissAway);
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
      if (m !== G_STOPTAP) chargeFade();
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
      : view.kind === 'done' || view.kind === 'flash' || view.kind === 'needs' || view.kind === 'error' || view.kind === 'note'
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

  const undoChip = () =>
    undoFor ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={S.undoA11y(Math.max(1, Math.round((undoFor.until - Date.now()) / 1000)))}
            onPress={() => {
              h.undo();
              engine.undo(undoFor.turn, undoFor.turn.kind === 'action' ? S.actionUndone : undoFor.turn.name ? S.undone(undoFor.turn.name) : undefined);
              setUndoFor(null);
            }}
            style={[styles.undo, onSheet ? { height: 40, borderRadius: 20, marginRight: 8, backgroundColor: paper.quiet } : { backgroundColor: t.colors.secondaryContainer }]}
          >
            <Icon name="undo" size={18} color="onSurface" />
            <Text variant="label" style={{ color: onSheet ? paper.ink : t.colors.onSecondaryContainer }}>
              {S.undo}
            </Text>
            <Animated.View style={[styles.drain, { backgroundColor: onSheet ? paper.ink : t.colors.onSecondaryContainer }, drainStyle]} />
          </Pressable>
    ) : null;
  let content: React.ReactNode;
  const conversation = () => openSheet('recent');
  const drained = undoFor && !fieldOpen;
  if (onSheet && (view.kind === 'typing' || (view.kind === 'idle' && !(lineOn && !fieldOpen)))) {
    // The field, at every height of the sheet. At rest it is the bar; the wave mark opens what was asked.
    const words = fieldOpen || !found?.apps.length ? searched : '';
    content = (
      <FieldRow
        one={oneLine}
        onMark={fieldOpen ? conversation : undefined}
        end={
          drained ? undoChip() : (
            <>
              {fieldOpen ? <Yours on={yours} shown={listUp} onPress={() => setSaid({ yours: !yours })} /> : null}
              {fieldOpen && searched && found?.verb && !dict.listening ? <Verb word={signFirst && found.verb !== S.verbOpen ? (st.login.stage === 'starting' || st.login.stage === 'url' ? S.verbSigningIn : S.verbSignIn) : found.verb} onPress={dict.send} /> : typing ? dict.mic : <Mic onPress={() => void beginListening(false)} />}
            </>
          )
        }
      >
        {view.kind === 'typing' ? (
          <FieldInput
            input={input}
            d={dict}
            rest={lines === 1 && !dict.listening ? found?.rest ?? '' : ''}
            placeholder={dict.listening ? S.voiceFieldListening : fieldNote ?? S.barPlaceholderHome}
            selected={prefilled}
            onLines={setLines}
            onBlur={() => emit('bar:query', '')}
          />
        ) : (
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={S.barA11y}
            onAccessibilityTap={openTypingKept}
            accessibilityActions={[{ name: 'apps', label: S.sheetApps }, { name: 'talk', label: S.sheetTalk }]}
            onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'apps' ? go(fieldOpen ? 'rest' : 'full') : e.nativeEvent.actionName === 'talk' ? conversation() : undefined)}
            style={[styles.row, { gap: t.space.sm }]}
          >
            <Text numberOfLines={fieldOpen ? lines : 1} style={[FIELD_TEXT, { color: words ? paper.ink : withAlpha(paper.ink, 0.8), flexShrink: 1 }]}>
              {words || (fieldOpen ? S.barPlaceholderHome : ui.bar.idleLabel)}
            </Text>
            {fieldOpen ? null : limitTurn && limitIdle ? (
              <View style={[styles.dot, { backgroundColor: t.colors.attention }]} />
            ) : away && aw.show === 'dot' && !undoFor ? (
              <AwayDot tone={away.tone} visible={visible} accessibilityLabel={away.text} />
            ) : null}
          </View>
        )}
        {dict.drain}
      </FieldRow>
    );
  } else if (onSheet && (view.kind === 'working' || view.kind === 'done' || view.kind === 'flash')) {
    // What Hatch says stands in the field's own place, with one thing you can do about it.
    content = (
      <FieldRow
        one={oneLine}
        end={
          view.kind === 'working' && stopShown ? (
            <IconButton icon="stop" onPress={() => engine.cancel(view.kind === 'working' ? view.requestId : '')} accessibilityLabel={S.stop} />
          ) : view.kind === 'done' && view.allow ? (
            <Verb word={S.barAllow} onPress={() => view.kind === 'done' && view.allow && allowNow(rulesNative, view.allow)} />
          ) : null
        }
      >
        <View accessible accessibilityLiveRegion="polite" accessibilityRole={view.kind === 'working' ? 'button' : 'text'} onAccessibilityTap={view.kind === 'working' ? conversation : undefined} style={{ alignSelf: 'stretch', flex: 1, justifyContent: 'center' }}>
          <StatusRoll line={twoLine ? line : clip(line)} color={paper.ink} align="left" lines={twoLine ? 2 : 1} />
        </View>
      </FieldRow>
    );
  } else if (view.kind === 'idle') {
    content = lineOn && away ? (
      // Working away, inside the pill: mark, lead dot, the line, and Open at the right end (like Undo).
      // It fades in with `wordsStyle`, as every other state's words do, in the same view.
      <View collapsable={false} style={[styles.row, styles.fill]}>
        <View style={[styles.row, styles.fill, { gap: t.space.sm, paddingLeft: t.space.md, paddingRight: away.actionLabel ? 0 : t.space.md }]}>
          <View accessible accessibilityRole="button" accessibilityLabel={S.barA11y}>
            <WaveMark width={28} height={20} color={onWall ? idleInk : undefined} />
          </View>
          <AwayDot tone={away.tone} visible={visible} />
          <Text
            variant="label"
            numberOfLines={1}
            style={{ flexShrink: 1, color: idleInk }}
            accessibilityLabel={away.text}
            accessibilityActions={[{ name: 'dismiss', label: S.awayDismiss }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'dismiss' && dismissAway()}
          >
            {away.text}
          </Text>
        </View>
        {away.actionLabel ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={away.action === 'show' ? S.heldA11yShow : S.awayA11yOpen(away.text)}
            onPress={openAway}
            style={[styles.undo, { backgroundColor: t.colors.secondaryContainer }]}
          >
            <Text variant="label" style={{ color: t.colors.onSecondaryContainer }}>
              {away.actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    ) : (
      <View collapsable={false} style={[styles.row, styles.fill]}>
        <View accessible accessibilityRole="button" accessibilityLabel={S.barA11y} style={[styles.row, styles.center, styles.fill, { gap: t.space.sm }]}>
          <WaveMark width={28} height={20} color={onWall ? idleInk : undefined} />
          {appId === null && !undoFor && ui.bar.idleLabel ? <Text variant="label" style={{ color: idleInk }}>{ui.bar.idleLabel}</Text> : null}
          {limitTurn && limitIdle ? (
            <View style={[styles.dot, { backgroundColor: t.colors.attention }]} />
          ) : away && aw.show === 'dot' && !undoFor ? (
            // The line settled: a quiet dot says there is news (the icon has its own mark). A swipe puts it away.
            <AwayDot tone={away.tone} visible={visible} accessibilityLabel={away.text} />
          ) : null}
        </View>
        {undoChip()}
      </View>
    );
  } else if (view.kind === 'typing') {
    content = (
      <View collapsable={false} style={[styles.row, { flex: 1, paddingLeft: t.space.lg }]}>
        <TextInput
          ref={input}
          value={dict.value}
          onChangeText={dict.onChangeText}
          onPressIn={dict.hold}
          onBlur={() => {
            emit('bar:query', '');
            if (typing === 'point' && !text.trim()) point.end(false);
          }}
          placeholder={dict.listening ? S.voiceFieldListening : fieldNote ?? (typing === 'point' ? S.placeholderPointAt : appId === null ? S.barPlaceholderHome : S.barPlaceholderApp)}
          placeholderTextColor={clear ? withAlpha(t.colors.onSurface, 0.9) : t.colors.onSurfaceVariant}
          style={[t.type.body as object, { flex: 1, color: t.colors.onSurface }]}
          returnKeyType="send"
          onSubmitEditing={dict.send}
          autoFocus
          // Kept words come back selected: typing replaces them, send sends them.
          selectTextOnFocus={prefilled}
          blurOnSubmit
        />
        <FieldTrail d={dict} canSend={!!dict.value.trim()} sendLabel={S.barA11ySend} />
        {dict.drain}
      </View>
    );
  } else if (view.kind === 'listening' || view.kind === 'review') {
    // Listening: tinted pill, mic, "Listening", what to do to finish, and every word heard so far.
    // Review: the same words on a grey pill, "Sending..." with a draining line; tap them to change.
    const listeningNow = view.kind === 'listening';
    const cancelNow = talk === 'cancel';
    const words = listeningNow ? speech.partial : review?.text ?? '';
    const accent = listeningNow && !cancelNow ? colors[VL.colors.listeningAccent] : t.colors.onSurfaceVariant;
    const title = listeningNow
      ? cancelNow
        ? VL.copy.cancel
        : VL.copy.listening
      : review?.waiting
        ? VL.copy.finishing
        : review?.auto
          ? VL.copy.sending
          : VL.copy.stopped;
    const right = listeningNow ? (cancelNow ? '' : speech.latched ? VL.copy.tapToSend : VL.copy.letGo) : VL.copy.change;
    const body = (
      <View style={[styles.fill, { paddingVertical: VL.layout.padV }]}>
        <View style={[styles.row, { height: VL.layout.headerHeight, gap: t.space.sm }]}>
          <Icon name={listeningNow ? 'microphone' : 'arrow-up'} size={18} color={listeningNow && !cancelNow ? 'primary' : 'onSurfaceVariant'} />
          <Text variant="label" style={{ color: accent }}>
            {title}
          </Text>
          <View style={styles.fill} />
          <Text variant="label" style={{ color: t.colors.onSurfaceVariant }}>
            {right}
          </Text>
        </View>
        <ScrollView
          ref={wordsScroll}
          style={{ maxHeight: VL.layout.maxLines * VL.layout.lineHeight }}
          scrollEnabled={!listeningNow}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={(_w, hh) => {
            setVoiceWordsH(hh);
            wordsScroll.current?.scrollToEnd({ animated: false });
          }}
        >
          <Text style={{ lineHeight: VL.layout.lineHeight, color: words ? ink : t.colors.onSurfaceVariant }}>{words || (listeningNow ? hint || VL.copy.talkNow : '')}</Text>
        </ScrollView>
      </View>
    );
    content = listeningNow ? (
      // A tap here stops listening (the pan sees it as G_STOPTAP); this label is for screen readers.
      <View collapsable={false} accessible accessibilityRole="button" accessibilityLabel={`${VL.copy.listening}. ${speech.latched ? VL.copy.tapToSend : VL.copy.letGo}`} onAccessibilityTap={() => finishHold('tap')} style={[styles.row, styles.fill, { paddingHorizontal: t.space.lg }]}>
        {body}
      </View>
    ) : (
      <View collapsable={false} style={[styles.row, styles.fill, { paddingLeft: t.space.lg }]}>
        <Pressable style={[styles.fill, { alignSelf: 'stretch' }]} onPress={editReview} accessibilityRole="button" accessibilityLabel={VL.copy.reviewA11y}>
          {body}
        </Pressable>
        <IconButton icon="arrow-up" variant="filled" onPress={sendReview} accessibilityLabel={S.barA11ySend} />
      </View>
    );
  } else if (view.kind === 'working') {
    content = (
      <View collapsable={false} style={[styles.row, styles.fill, { paddingLeft: t.space.lg, gap: t.space.sm }]}>
        {lead}
        {/* Tap while Working: watch it live in the sheet (INTERACTION 4.11). */}
        {/* The bar's own gesture takes the press here: a tap opens the sheet, a hold talks. */}
        <View style={[styles.fill, { alignSelf: 'stretch', justifyContent: 'center' }]} accessible accessibilityRole="button" onAccessibilityTap={() => openSheet(appId === null ? 'recent' : 'chat')}>
          <StatusRoll line={clip(line)} color={ink} />
        </View>
        {view.turn.kind === 'undo' || view.turn.kind === 'goBack' || view.turn.kind === 'action' ? <View style={{ width: t.space.lg }} /> : <IconButton icon="stop" onPress={() => engine.cancel(view.requestId)} accessibilityLabel={S.stop} />}
      </View>
    );
  } else if (view.kind === 'done') {
    content = (
      <View collapsable={false} style={[styles.row, styles.fill, { paddingHorizontal: t.space.lg, gap: t.space.sm }]}>
        {lead}
        {/* In the same place as Working's line, so the last status rolls into it. */}
        <View style={[styles.fill, { alignSelf: 'stretch' }]}>
          <StatusRoll line={twoLine ? (line.length > 2 * B.statusMaxChars ? line.slice(0, 2 * B.statusMaxChars - 1) + '…' : line) : clip(line)} color={ink} lines={twoLine ? 2 : 1} />
        </View>
        {view.allow ? (
          <Chip
            label={S.barAllow}
            onPress={() => {
              h.tap();
              if (view.allow) allowNow(rulesNative, view.allow);
            }}
          />
        ) : null}
      </View>
    );
  } else if (view.kind === 'error') {
    // Tap the words to change them; Try again sends them as they were.
    const tn = view.turn;
    const canRetry = view.retry;
    content = (
      <View collapsable={false} style={[styles.row, styles.fill, { paddingLeft: t.space.lg, paddingRight: canRetry ? t.space.sm : t.space.lg, gap: t.space.sm }]}>
        <Pressable
          style={[styles.fill, { alignSelf: 'stretch' }]}
          onPress={canRetry ? () => retry(tn, 'reword') : undefined}
          accessibilityRole={canRetry ? 'button' : undefined}
          accessibilityHint={canRetry ? S.barErrorEditA11y : undefined}
        >
          <StatusRoll line={line} color={ink} align={canRetry ? 'left' : 'center'} lines={twoLine ? 2 : 1} />
        </Pressable>
        {canRetry ? <Chip label={S.barTryAgain} onPress={() => retry(tn, canRetry)} /> : null}
      </View>
    );
  } else {
    const press = view.kind === 'needs' || view.kind === 'note' ? view.onPress : undefined;
    content = (
      <Pressable style={[styles.fill, { paddingHorizontal: t.space.lg, alignSelf: 'stretch' }]} onPress={press} accessibilityRole={press ? 'button' : undefined}>
        <StatusRoll line={line} color={ink} align="center" lines={twoLine ? 2 : 1} />
      </Pressable>
    );
  }

  /** Home's field can be pulled: up is every app, down is home again. */
  const grip = (bar: React.ReactElement) =>
    onWall ? (
      <FieldDrag on={onSheet && !asideNow && talk === null} held={holdOn} beside={pan} onDown={awayCanGo ? dismissAway : undefined}>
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
      {talk ? <VoiceGlow level={ctl.lvl} visible={glowOn} width={width} /> : null}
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
        {view.kind === 'choosing' && view.question.length > B.statusMaxChars ? (
          // What a change to an Android app adds can be longer than the pill: all of it, before the answer.
          <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.4, marginBottom: B.chipsGap, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }} contentContainerStyle={{ padding: t.space.md }}>
            <Text>{view.question}</Text>
          </ScrollView>
        ) : null}
        {view.kind === 'choosing' ? (
          // On a card as wide as the bar: the answers never lie across the dock's icons, and long ones wrap.
          <Animated.View style={[{ alignSelf: 'stretch', marginBottom: B.chipsGap, paddingTop: t.space.lg, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }, wordsStyle]}>
            <View style={[styles.row, styles.center, { flexWrap: 'wrap', gap: t.space.sm, paddingHorizontal: t.space.lg }]}>
              {view.options.map((o) => (
                <Chip key={o.pick} label={o.label} onPress={() => engine.answer(view.turn, o.pick)} />
              ))}
            </View>
            {/* Not an answer: it ends the whole change, so it sits apart from them and is quiet. */}
            <Button title={S.stopChange} variant="text" onPress={() => engine.cancel(view.turn.requestId)} style={{ alignSelf: 'center', marginVertical: t.space.xs }} />
          </Animated.View>
        ) : null}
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
                  {content}
                </Animated.View>
                {/* Review: a real countdown to sending (INTERACTION 2, no fake progress). */}
                {view.kind === 'review' && review?.auto && !review.waiting ? <Animated.View pointerEvents="none" style={[styles.drain, { backgroundColor: t.colors.primary }, reviewDrainStyle]} /> : null}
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
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pill: { overflow: 'hidden', justifyContent: 'center' },
  inner: { flex: 1, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { justifyContent: 'center' },
  touch: { alignItems: 'center', justifyContent: 'flex-end' },
  tile: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: B.limitDot, height: B.limitDot, borderRadius: B.limitDot / 2 },
  restDot: { position: 'absolute', right: 2, top: R.canvas.height / 2 - 3, width: 6, height: 6, borderRadius: 3 },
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
