// The Hatch bar (SPEC 4.0, design/next/SYSTEM.md): the one AI control, drawn by the host over every surface and
// outside the mini-app's tree, so an app cannot restyle, hide or break it.
//
// It is one field everywhere. On home it is the lower edge of the sheet of glass. In an app it is a small solid mark
// that opens into the field when somebody touches it or when it has something to say, and draws itself together again
// (usePresence.ts). What Hatch says stands in the field's place with one thing you can do about it (say.ts). What is
// longer stands over it: a talk, the list of them, a question, your own words while you talk (sheet/talk/).
//
// Tap = type; hold 250 ms = talk; drag up while talking = point at; slide 64 dp sideways = cancel; swipe up = what you
// asked. On home a silent hold opens home options at 3 s. A hold ends on release, a tap on the bar, a system cancel,
// focus or app loss, or the 10 minute cap (hold.ts); one GestureDetector stays mounted through the whole hold.
//
// This file holds what is typed, sent and kept, and puts the parts together: what shows (view.ts), how a
// turn ends (useTurnFlow.ts), talking (useTalk.ts), the finger (usePress.ts), the field's body (usePill.ts,
// usePlace.ts), other apps' news (useAway.ts) and one file per row in rows/.
//
// Bus events in: 'bar:open' (appId: type here; two-finger long-press, Change it),
// 'bar:sheet' ({appId, mode, target?, targetName?, since?, see?}: open a talk, the talks, or the changes; mode 'people': who has it together).
//
// An Android app ("android:<package>"): the same bar, in the sheet the Hatch bubble opens over that app
// (bubble/BubbleSheet.tsx). Its requests start a change to the app (runtime/androidTurn.ts) instead of a Claude turn
// on a Hatch app; there is no point-at, no small mark and no "open ...".
import React from 'react';
import { AppState, Keyboard, StyleSheet, View, useWindowDimensions, type TextInput } from 'react-native';
import Animated from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import * as WebBrowser from 'expo-web-browser';
import { WaveMark, tokens, useHaptics, useKeyboardInset, useTheme, type AppStatusItem } from '@hatch/kit';
import { setPeopleHost } from '../../../packages/kit/src/groupUi';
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
import { appSheetStore } from '../../../packages/kit/src/appSheet';
import { openFound, useHomeApps } from '../sheet/apps';
import { FieldDrag } from '../sheet/Field';
import { useSheetInk } from '../sheet/ink';
import { useSaid, useSheetHeight } from '../sheet/state';
import { PRESENCE } from '../sheet/tokens';
import { useFieldOnSheet } from '../sheet/useFieldOnSheet';
import hearPage, { setHeard } from '../sheet/talk/Hear';
import limitPage from '../sheet/talk/Limit';
import { useStand } from '../sheet/talk/nav';
import Panel, { useLift } from '../sheet/talk/Panel';
import placePage from '../sheet/place/Place';
import { PeoplePage } from '../sheet/place/People';
import { focusOn } from '../sheet/focus';
import questionPage from '../sheet/talk/Question';
import { Talk } from '../sheet/talk/conversation';
import talkPage from '../sheet/talk/Talk';
import talksPage from '../sheet/talk/Talks';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import { isBarAside, onBarAside } from '../../../packages/kit/src/barAside';
import { homeOver, useOverStore } from '../../../packages/kit/src/homeOver';
import { allowNow } from './allow';
import Birth from './Birth';
import { opensChat } from './conversations';
import { useDictation } from './Dictate';
import { AFTER_LOGIN_MS, prefillFrom, type Kept } from './keptWords';
import Light from './Light';
import { scheduleLimitBack } from './notify';
import { openNamed } from './open';
import { choosePicture, PictureLead, sendPicture, type Picture } from './picture';
import { useHeldLine } from './pieces';
import { PointAtLayer } from './PointAt';
import { fieldRow } from './rows/field';
import type { Row } from './rows/Row';
import { saidRow, voiceRow } from './rows/said';
import { restsAfter } from './restsAfter';
import { FIELD } from '../sheet/motion';
import { fit, grown } from '../sheet/fit';
import { endOf, sayingOf, type Act } from './say';
import { useAway, useAwayNews } from './useAway';
import { usePill } from './usePill';
import { useKeyboardSoon } from './keyboardSoon';
import { usePlace } from './usePlace';
import { usePresence } from './usePresence';
import { usePress } from './usePress';
import { useTalk } from './useTalk';
import { rulesNative, useTurnFlow } from './useTurnFlow';
import { timeOf, viewOf } from './view';
import { voiceLook as VL } from './voiceLook';
import { withAlpha } from './withAlpha';

const B = tokens.bar;
/** The bubble's sheet waits this long after the bar went quiet (a new state may follow at once). */
const QUIET_MS = 300;
/** A talk opened for a turn covers what was asked this long before. */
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

// The kit's "Add someone" in any app: its people, over that app.
setPeopleHost((appId, group) => emit('bar:sheet', { appId: appId === 'home' ? null : appId, target: appId, mode: 'people', group }));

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
  const { height, fontScale } = useWindowDimensions();
  // On home the bar is the field of the sheet every app stands on (SPEC 3.5), unless this home has a list of its own.
  const onWall = appId === null && !!onHomeOptions;
  const android = engine.isAndroidApp(appId);
  const homeApps = useHomeApps();
  // What stands over the field: on home's sheet, or in an app on a panel of its own.
  const nav = useStand(onWall);
  const lift = useLift();
  const { stack } = nav;
  const up = stack.length > 0;
  const onSheet = onWall && (homeApps !== null || up);
  const stands = useSheetHeight();
  const fieldOpen = onSheet && stands !== 'rest';
  const { yours } = useSaid();
  const paper = useSheetInk();
  // The app (home's drawer search) asked the bar to step aside (kit useHatchBarAside).
  const aside = React.useSyncExternalStore(onBarAside, () => isBarAside(appId ?? 'home'));
  const [touchedAt, setTouchedAt] = React.useState(0);
  const { st, turn } = useTurn(appId);
  const news = useAwayNews({ appId, turn, status: st.appStatus as AppStatusItem[], line: ui.status.bar });
  const { away } = news;
  const [typing, setTyping] = React.useState<false | 'plain' | 'point'>(false);
  const [text, setText] = React.useState('');
  const [resizedBy, setResizedBy] = React.useState(0);
  const maxH = React.useRef(0);
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };
  React.useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    },
    []
  );

  // Keyboard: ride on top of it, whether or not the window resized for it. Its height is what
  // this window has now, never another window's (kit keyboard.tsx).
  const [kb, keyboardProbe] = useKeyboardInset(`bar ${appId ?? 'home'}`, () => {
    setTyping(false);
    emit('bar:query', '');
  });
  const toField = () => {
    Keyboard.dismiss();
    setTyping(false);
  };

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
  const [picture, setPicture] = React.useState<Picture | null>(null);
  const send = (q: string, target?: engine.PointTarget | null) => {
    kept.current = null;
    if (!st.connected) engine.connect();
    if (android) {
      const pkg = engine.androidPackage(appId as string);
      changeAndroidApp({ pkg, name: name ?? pkg, text: q, from: appId });
      return;
    }
    engine.ask(q, appId, undefined, target ?? null, picture ? sendPicture(appId ?? 'home', picture) : undefined);
    setPicture(null);
  };

  const openTyping = React.useCallback(
    (kind: 'plain' | 'point' = 'plain') => {
      h.tap();
      engine.warm(appId);
      setTyping(kind);
      setTimeout(() => input.current?.focus(), 50);
    },
    [h, appId]
  );

  // What stands over the field, but for the words you are saying: those are only there while you talk.
  const under = stack.filter((s) => s.page !== hearPage).at(-1);
  const pageField = under?.page.field?.(under.props) ?? null;
  const pageSay = React.useRef<((words: string) => void) | null>(null);
  pageSay.current = pageField?.say
    ? (words) => {
        pageField.say?.(words, picture);
        setPicture(null);
      }
    : null;
  const voice = useTalk({ appId, android, onHomeOptions, later, send, openTyping, setText, page: pageSay });
  const { talk, review, finger, point, speech, hint } = voice;

  // ---- what stands over it ----------------------------------------------
  const nameOf = (id: string, known?: string | null) => (id === 'home' ? S.sheetHomeTitle : known ?? (id === appId ? name : null) ?? id);
  const openTalk = (id: string, known?: string | null, since?: number) => {
    toField();
    nav.open(talkPage, { talk: new Talk({ appId: id, name: nameOf(id, known), from: appId, since }), named: id !== 'home' });
  };
  // On home only the conversation this turn is in: it may have started a little before now.
  const openTurn = (tn: engine.Turn) => openTalk(tn.appId ?? 'home', tn.name, appId === null ? Date.now() - FOLLOW_BACK_MS : undefined);
  const openPlace = (id: string | null, known?: string | null, at?: { commit?: string; since?: number }, requestId?: string) => {
    toField();
    nav.open(placePage, { appId: id, requestId, name: id ? nameOf(id, known) : known ?? S.placeNew, from: appId, at });
  };
  /** What Hatch works on: a thing that is made or changed has its place from the first moment, anything else its talk. */
  const watch = (tn: engine.Turn) => {
    const makes = (tn.isNew || tn.style === 'dispatch') && tn.appId !== 'home' && !engine.isAndroidApp(tn.appId);
    if (!makes) return openTurn(tn);
    // A new thing asked for in an app has that app's id until hatchd gave it its own.
    openPlace(tn.isNew && tn.appId === appId ? null : tn.appId, tn.name, undefined, tn.requestId);
  };
  /** What you asked: in an app its talk, on home all of them. */
  const openTalks = () => {
    if (appId !== null) return openTalk(appId, name);
    toField();
    nav.open(talksPage, { appId: null, name: S.sheetHomeTitle, from: null });
  };

  // Chat or dispatch (the agent decides by what it does): a turn asked from this bar that ends
  // with only an answer opens its talk. Dispatch stays in the field.
  const answered = React.useRef(new Set<string>());
  React.useEffect(() => {
    for (const tn of st.mine) {
      if (!opensChat(tn, appId, engine.isVisible(appId ?? 'home'), answered.current)) continue;
      answered.current.add(tn.requestId);
      // In front already: the words were said to it.
      if (under && under.page === talkPage && under.props.talk.of.appId === (tn.appId ?? 'home')) continue;
      openTurn(tn);
    }
  }, [st.mine, under, appId]); // eslint-disable-line react-hooks/exhaustive-deps

  // A question about something you asked here comes by itself, if nothing is in front.
  const asking = turn?.phase === 'choosing' && turn.choose ? turn : null;
  const openQuestion = () => {
    if (!asking) return;
    toField();
    nav.open(questionPage, { turn: asking });
  };
  React.useEffect(() => {
    if (asking && !up && !typing && !asking.remote) openQuestion();
    if (!asking && under?.page === questionPage) nav.close();
  }, [asking?.choose?.ask]); // eslint-disable-line react-hooks/exhaustive-deps

  const onBus = React.useRef<(e: { appId: string | null; mode?: 'chat' | 'history' | 'recent' | 'people'; group?: string; target?: string; targetName?: string; since?: number; see?: string }) => void>(() => undefined);
  onBus.current = (e) => {
    if (e?.appId !== appId) return;
    const target = e.target ?? appId;
    if (e.mode === 'history' && target) {
      return openPlace(target, e.targetName, { commit: e.see, since: e.since });
    }
    if (e.mode === 'people' && target) {
      toField();
      return nav.open(PeoplePage, { appId: target, name: nameOf(target, e.targetName), from: appId, group: e.group });
    }
    if (target && e.mode !== 'recent') openTalk(target, e.targetName);
    else openTalks();
  };
  React.useEffect(() => {
    const offs = [on('bar:open', (id: string | null) => id === appId && openTyping()), on('bar:sheet', (e) => onBus.current(e))];
    return () => offs.forEach((o) => o());
  }, [appId, openTyping]);

  const { allowFor, finish, undoFor, setUndoFor, limitIdle, birth, setBirth } = useTurnFlow({ appId, turn, kept });

  // A page went: TalkBack goes to the field it stood on.
  const fieldRef = React.useRef<React.ComponentRef<typeof View>>(null);
  const paged = nav.stack.length > 0;
  const wasPaged = React.useRef(paged);
  React.useEffect(() => {
    const before = wasPaged.current;
    wasPaged.current = paged;
    if (before && !paged) focusOn(fieldRef);
  }, [paged]);

  // The app under it stays as it is for a keyboard that is the bar's (runtime/KeyboardRoom.tsx).
  const barTyping = !!typing;
  React.useEffect(() => emit('bar:typing', { appId, on: barTyping }), [appId, barTyping]);

  // Something taken off home by hand: said here with its Undo for a while (kit homeOver). Typing goes before it.
  const over = useOverStore().note;
  const homeNote = onWall && !typing && !fieldOpen && !up ? over : null;
  React.useEffect(() => {
    if (!onWall || !over) return;
    const id = setTimeout(() => homeOver.hush(), PRESENCE.noteFor);
    return () => clearTimeout(id);
  }, [over?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = viewOf({ appId, st, turn, talk, review, note: voice.note ?? homeNote, flash: voice.flash, typing, finish, allowFor, limitIdle, onSheet, fieldOpen: fieldOpen || (up && !onWall), onOpenSetup, signIn });
  const limitTurn = turn?.phase === 'needs' && turn.needs?.kind === 'limit' ? turn : null;
  // The bubble's sheet closes once the bar is quiet again (onQuiet), never before it was busy.
  const nothing = (view.kind === 'idle' || view.kind === 'working') && !up && !undoFor;
  const wasBusy = React.useRef(false);
  if (!nothing) wasBusy.current = true;
  React.useEffect(() => {
    if (!onQuiet || !nothing || !wasBusy.current) return;
    const id = setTimeout(onQuiet, QUIET_MS);
    return () => clearTimeout(id);
  }, [nothing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stepped aside: only the plain field fades; Undo, what stands on it and every other state still show.
  // The app's own text field has the keyboard (not the bar's): the bar is out of its way too. Riding the
  // keyboard it sat over the app's content and took taps meant for the app's buttons (owner, Shelf).
  const appKeyboard = kb > 0 && !typing && !up;
  const asideNow = (aside || appKeyboard) && view.kind === 'idle' && !undoFor && !up;
  const { aw, lineOn, dismissAway, openAway } = useAway({
    ...news,
    free: view.kind === 'idle' && !undoFor && !up && !hidden && !asideNow,
    putBack: (words) => {
      setText(words);
      openTyping();
    },
  });

  /** Not signed in: a wish stays in the field, and goes by itself after signing in. */
  const signFirst = onSheet && st.loggedIn === false;
  const signingIn = st.login.stage === 'starting' || st.login.stage === 'url';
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
    engine.retryTurn(tn);
  }, [st.loggedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Try again on a failed request: the same words again, or back in the field to say it another way. */
  const retry = (tn: engine.Turn, how: 'again' | 'reword') => {
    kept.current = null;
    if (how === 'again') return void engine.retryTurn(tn);
    engine.dismiss(tn.requestId);
    setText(tn.text);
    setPrefilled(true);
    openTyping();
  };
  /** A tap on the bar opens typing; kept words come back in it, selected, so typing replaces them. */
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

  // ---- what Hatch says ----------------------------------------------------
  // What is in front of you is not said twice.
  const infront = (view.kind === 'choosing' && under?.page === questionPage) || (!!limitTurn && under?.page === limitPage);
  const said = infront ? null : sayingOf(view, { undo: undoFor?.turn ?? null, away: lineOn ? away : null });
  // Steps come fast: each stands long enough to read.
  const line = useHeldLine(said?.text ?? '', view.kind !== 'working');
  const saying = said && { ...said, text: line || said.text };
  const remind = () => {
    const until = limitTurn?.needs?.resetsAt;
    if (!limitTurn || !until) return;
    void scheduleLimitBack(until);
    engine.dismiss(limitTurn.requestId);
  };
  const limitTime = limitTurn ? timeOf(limitTurn.needs?.resetsAt) : null;
  const act = (what: Act) => {
    if (what === 'undo' && view.kind === 'note') {
      h.undo();
      view.undo?.();
      return homeOver.hush();
    }
    if (what === 'undo' && undoFor) {
      h.undo();
      engine.undo(undoFor.turn, undoFor.turn.kind === 'action' ? S.actionUndone : undoFor.turn.name ? S.undone(undoFor.turn.name) : undefined);
      return setUndoFor(null);
    }
    h.tap();
    if (what === 'stop' && view.kind === 'working') engine.cancel(view.requestId);
    else if (what === 'allow' && view.kind === 'done' && view.allow) allowNow(rulesNative, view.allow);
    else if (what === 'again' && view.kind === 'error' && view.retry) retry(view.turn, view.retry);
    else if (what === 'answer') openQuestion();
    else if (what === 'away') openAway();
    else if (what === 'remind') remind();
    else if (what === 'press' && (view.kind === 'note' || view.kind === 'needs')) view.onPress?.();
  };
  /** A touch on the words: the talk behind them, or the words themselves to change them. */
  const press =
    view.kind === 'working' ? () => watch(view.turn)
      : view.kind === 'error' && view.retry ? () => retry(view.turn, 'reword')
        : view.kind === 'choosing' ? openQuestion
          : view.kind === 'needs' && limitTime ? () => nav.open(limitPage, { time: limitTime, onRemind: remind })
          : (view.kind === 'needs' || view.kind === 'note') && view.onPress ? view.onPress
            : undefined;

  // ---- the small mark -----------------------------------------------------
  const inApp = appId !== null && !android && !hidden;
  const after = restsAfter({ inApp, busy: up || asideNow || !visible, kind: view.kind, undo: !!undoFor, line: lineOn });
  // A new state or somebody else's news opens it; the next step of the same work does not.
  const { asleep, quiet, asideV } = usePresence({ after, news: `${view.kind}|${away?.key ?? ''}`, touchedAt, aside: asideNow });

  const look = usePill({ view, saying: !!saying, words: saying ? `said ${view.kind}` : view.kind, onWall, onPanel: up && !onWall, quiet });
  const { glassOn, setLines, fieldH, pillW, pillH, radius, pill, groundStyle, groundLook, wordsStyle, markStyle } = look;

  const submit = (words: string = text) => {
    const q = words.trim();
    if (!q) return;
    const target = typing === 'point' ? point.pointed() : null;
    if (pageSay.current && !target) {
      setText('');
      toField();
      return pageSay.current(q);
    }
    // The sheet lit an app: Enter opens it (sheet/find.ts). Anything else goes on as words.
    const opened = onSheet && !target && !picture && openFound(q);
    if (signFirst && !opened) {
      setText(q);
      toField();
      afterSignIn.current = { text: q, t: Date.now() };
      return engine.startLogin();
    }
    setText('');
    emit('bar:query', '');
    toField();
    point.end(false);
    if (opened) return;
    if (target || android || picture) return send(q, target);
    if (onSheet) return void (interceptSubmit(q, appId) || send(q));
    // "open gym" opens it at once (runtime/openIntent.ts); then home search: an exact app match launches (A4, barSearch.ts).
    openNamed(q).then((went) => went || interceptSubmit(q, appId) || send(q));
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
    // Not to a home without a list on the sheet: it would open its own drawer over this one.
    if (typing !== 'point' && (!onWall || appSheetStore.fromHome())) emit('bar:query', v);
  };
  const dict = useDictation({ text, setText: setTyped, onSend: submit, onNote: setFieldNote });
  // The field closed (keyboard down, back): the mic never stays on without the field showing it.
  React.useEffect(() => {
    if (typing) return;
    dict.cancel();
    setPrefilled(false);
  }, [typing]); // eslint-disable-line react-hooks/exhaustive-deps

  const { searched, found } = useFieldOnSheet({ onSheet, homeApps, stands, typing, setTyping, textRef, setText, dict, setLines });
  const pick = () =>
    void choosePicture().then((p) => {
      if (p === 'failed') setFieldNote(S.pictureFailed);
      else if (p) setPicture(p);
      // Android's picker was in front: back to the words.
      openTyping(typing || 'plain');
    });

  // ---- talking ------------------------------------------------------------
  // Your words stand large over the field from the moment you talk until they went. Not while pointing: then the app is what counts.
  const hearing = (talk !== null && talk !== 'point') || (!!review && !review.target);
  React.useEffect(() => {
    if (hearing) {
      if (under) nav.deeper(hearPage, {});
      else nav.open(hearPage, {});
    } else if (stack.at(-1)?.page === hearPage && !nav.back()) nav.close();
  }, [hearing]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancelling = talk === 'cancel';
  const voiceWord = talk ? (cancelling ? VL.copy.cancel : VL.copy.listening) : review?.waiting ? VL.copy.finishing : review?.auto ? VL.copy.sending : VL.copy.stopped;
  const editReview = React.useRef(voice.editReview);
  editReview.current = voice.editReview;
  const [change] = React.useState(() => () => editReview.current());
  React.useEffect(() => {
    if (!hearing) return;
    setHeard(
      talk
        ? { words: speech.partial, hint, small: cancelling ? VL.copy.cancel : speech.latched ? VL.copy.tapToSend : VL.copy.letGo }
        : { words: review?.text ?? '', hint: null, small: VL.copy.change, onWords: change }
    );
  });

  // The field's place, over the keyboard or at the foot.
  const { bottom, rideStyle, pillTop, pillMid, x } = usePlace({ appId, kb: useKeyboardSoon(kb, !!typing, onWall), resizedBy, onWall, busy: view.kind === 'working', finger, asideV, look });
  const showPill = !(hidden && view.kind === 'idle' && !undoFor && !up);
  const awayCanGo = !!away && view.kind === 'idle' && aw.show !== 'none';
  // Enabled on the bar at rest and for the whole hold; the detector below never unmounts
  // mid-hold (it did once: the listening pill then ignored release and taps).
  // Working too (device 2026-12-07: a hold while a change ran did nothing): the hold queues the next request.
  // Stepped aside, the faded bar takes no touches (they reach the app under it).
  const panOn = (view.kind === 'idle' && !asideNow) || (view.kind === 'note' && !!view.undo) || view.kind === 'working' || talk !== null;
  const listUp = stands === 'full' && !searched && !up && onSheet;
  /** What Enter does, said on the button. */
  const verb = ((): string | null => {
    if (!searched.trim() || !(typing || fieldOpen || up)) return null;
    if (pageField?.say) return pageField.verb;
    if (onSheet) return !found?.verb ? null : signFirst && found.verb !== S.verbOpen ? (signingIn ? S.verbSigningIn : S.verbSignIn) : found.verb;
    return appId === null ? S.verbAsk : S.verbChange;
  })();
  // What stands at the field's end keeps its own press.
  const endWidth = asleep ? 0 : saying ? (!saying.act ? 0 : saying.act === 'stop' ? 56 : 56 + (saying.word?.length ?? 0) * 9) : verb ? 56 + verb.length * 9 : 56 + (listUp ? 68 : 0);
  const { pan, swipe } = usePress({
    appId, voice, view, enabled: panOn, onWall, onSheet, awayCanGo, pillTop, pillMid, dismissAway,
    openUp: () => (up ? undefined : inApp ? openPlace(appId) : openTalks()),
    lift: inApp && !up ? lift : null,
    putDown: () => nav.close(),
    canPoint: appId !== null && !android,
    hitSlop: talk || !endWidth ? undefined : { right: -endWidth },
    wake: () => setTouchedAt(Date.now()),
    tap: openTypingKept,
    watch: () => view.kind === 'working' && watch(view.turn),
  });

  const row: Row = {
    t, paper, look, voice, view, onSheet, fieldOpen, visible,
    typing, input, dict, prefilled, fieldNote, openTypingKept, fieldRef, searched, verb, yours, listUp, paged, openTalks,
    // An app that was found is not a wish: at rest its letters are gone.
    words: fieldOpen || !found?.apps.length ? searched : '',
    rest: onSheet && !pageField?.say ? found?.rest ?? '' : '',
    placeholder: typing === 'point' ? S.placeholderPointAt : pageField?.placeholder ?? (appId !== null ? S.barPlaceholderApp : typing || fieldOpen ? S.barPlaceholderHome : ui.bar.idleLabel || S.barPlaceholderHome),
    short: pageField || appId !== null || typing === 'point' || (!typing && !fieldOpen && ui.bar.idleLabel !== S.barPlaceholderHome) ? undefined : S.barPlaceholderShort,
    lead: picture ? <PictureLead picture={picture} onRemove={() => setPicture(null)} /> : undefined,
    pick: android || picture ? undefined : pick,
    saying, act, press,
    saidFit: fit(saying ? [saying.name, saying.text].filter(Boolean).join(' ') : '', { width: look.fieldW - FIELD.mark - (saying ? endOf(saying, grown(fontScale)) : 0), text: fontScale, one: look.oneLine }),
    actLabel: saying?.act === 'away' && away ? (away.action === 'show' ? S.heldA11yShow : S.awayA11yOpen(away.text)) : undefined,
    away, awayShown: aw.show, lineOn, dismissAway, dismissLabel: S.awayDismiss,
    limitDot: !!limitTurn && limitIdle,
    voiceWord, sendLabel: S.barA11ySend,
  };
  const newsDot = limitTurn && limitIdle ? t.colors.attention : away && away.tone !== 'working' ? (away.tone === 'needs' ? t.colors.attention : t.colors.primary) : null;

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
      {talk === 'point' || typing === 'point' ? <PointAtLayer p={point} from={{ x, y: pillTop }} /> : null}
      {birth ? <Birth key={birth} appId={birth} from={{ x, y: height - bottom - fieldH / 2 }} onDone={() => setBirth(null)} /> : null}
      {onWall ? null : <Panel nav={nav} lift={lift} fieldH={fieldH} bottom={bottom} ride={rideStyle} />}
      {/* The dock and the root of each state's content are always real Android views (collapsable): a View that is one
          in some states only makes Android move its children to another parent in the middle of an animation. */}
      <Animated.View collapsable={false} pointerEvents="box-none" style={[styles.dock, { alignItems: ALIGN[ui.bar.align], paddingHorizontal: B.sideMargin }, rideStyle]} {...(onSheet || view.kind === 'idle' || view.kind === 'listening' ? {} : swipe.panHandlers)}>
        {/* One detector for the field, the small mark and the whole hold: it never unmounts mid-hold. */}
        {grip(
          <GestureDetector gesture={pan}>
            <View collapsable={false} pointerEvents={asideNow ? 'none' : 'auto'} style={styles.touch}>
              {showPill ? (
                <Animated.View style={[styles.pill, pill, asideNow && !glassOn ? styles.gone : null]}>
                  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius }, groundLook, groundStyle]} />
                  {glassOn ? null : <Light f={finger} w={pillW} h={pillH} working={view.kind === 'working'} />}
                  <Animated.View collapsable={false} importantForAccessibility={asleep ? 'no-hide-descendants' : 'auto'} pointerEvents={asleep ? 'none' : 'auto'} style={[styles.inner, wordsStyle]}>
                    {view.kind === 'listening' || view.kind === 'review' ? voiceRow(row) : saying ? saidRow(row) : fieldRow(row)}
                  </Animated.View>
                  {/* It can be pulled up: this app's place (home's sheet draws its own). */}
                  {inApp && !up ? <Animated.View pointerEvents="none" style={[styles.pull, { backgroundColor: withAlpha(paper.ink, 0.34) }, wordsStyle]} /> : null}
                  {inApp ? (
                    <Animated.View pointerEvents="none" accessible={asleep} accessibilityRole="button" accessibilityLabel={saying ? `${saying.name ?? ''} ${saying.text}`.trim() : S.barA11y} onAccessibilityTap={openTypingKept} style={[styles.mark, markStyle]}>
                      <WaveMark width={24} height={18} color={paper.ink} />
                      {newsDot ? <View style={[styles.dot, { backgroundColor: newsDot }]} /> : null}
                    </Animated.View>
                  ) : null}
                  {/* Review: a real countdown to sending (INTERACTION 2, no fake progress). */}
                  {view.kind === 'review' && review?.auto && !review.waiting ? <Animated.View pointerEvents="none" style={[styles.drain, { backgroundColor: paper.ink }, voice.reviewDrainStyle]} /> : null}
                </Animated.View>
              ) : null}
            </View>
          </GestureDetector>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pill: { overflow: 'hidden', justifyContent: 'center' },
  gone: { opacity: 0 },
  inner: { flex: 1, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  // The mark is 36 high: what is above it is part of it for a finger.
  touch: { minHeight: 48, alignItems: 'center', justifyContent: 'flex-end' },
  mark: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', right: 8, top: 8, width: 7, height: 7, borderRadius: 3.5 },
  pull: { position: 'absolute', top: 5, alignSelf: 'center', width: 30, height: 4, borderRadius: 2 },
  drain: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, opacity: 0.6, transformOrigin: 'left' },
});
