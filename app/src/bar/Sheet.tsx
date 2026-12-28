// The conversation sheet (SPEC 4.2, design/DESIGN.md 6): swipe up on the Hatch
// bar. Inside an app: the chat with this app (the owner's messages, Claude's
// replies, steps collapsed into plain lines, "Go back to here" per turn), the
// running turn live with Stop, New conversation, and History, and a reply
// field so a chat goes on without closing the sheet. On home: the
// conversations of the last week (tap one to open it here, back arrow to the
// list), then "Recently made". A chat turn (hatchd decides: chat or dispatch)
// opens this sheet at once on the turn's conversation (HatchBar).
// A5 (INTERACTION 4.11): chat and timeline are one view. Each turn hangs on a
// rail with a small picture of the app after it (bar/snaps.ts); the newest
// is "Now". Tapping the picture opens that change in Changes. Go back to here
// happens at once (it can be undone), dims the later turns, closes the sheet
// and runs Going back in the bar.
// UX pass (design/UX_PASS.md): the header has three icons (Conversations,
// Changes, New conversation); New conversation starts at once; Forget
// everything is last in an app's Conversations; the reply box has a mic.
import React from 'react';
import { BackHandler, Image, PanResponder, PixelRatio, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { Button, Chip, Dialog, Divider, Icon, IconButton, Switch, Text, Wave, tokens, useHaptics, useKeyboardRide, useTheme } from '@hatch/kit';
import { beforeUri, hasBefore, hasSnap, snapInfo, snapUri } from './snaps';
import { cardText, currentRow, focusFor, placeCrop, wentBackIn, type Focus } from './historyFocus';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useEngineSlice } from '../engine/useEngine';
import { S } from '../strings';
import { useHatchUi } from '../ui/useHatchUi';
import { clearUsage, setRecording } from '../runtime/usage';
import { conversationSub, failLine, runningConversation, updateWindow, windowFor, windowRange, type ChatWindow } from './conversations';
import { FieldTrail, useDictation } from './Dictate';

/** Days of chat an app's sheet shows (the engine's conversations list uses the same 7). */
const CHAT_DAYS = 7;

export type SheetMode = 'chat' | 'history' | 'recent';

function RecentAppIcon({ app }: { app: engine.RecentItem }) {
  const [uri, setUri] = React.useState<string | null>(null);
  const size = PixelRatio.getPixelSizeForLayoutSize(40);
  React.useEffect(() => {
    let mounted = true;
    HatchRuntime.appIconAsync(app.appId, size).then(
      (next) => { if (mounted) setUri(next); },
      () => { if (mounted) setUri(null); }
    );
    return () => { mounted = false; };
  }, [app, size]);
  return uri ? <Image source={{ uri }} style={styles.recentIcon} /> : <View style={styles.recentIcon} />;
}

function clock(ms: number) {
  try {
    const d = new Date(ms);
    const today = new Date().toDateString() === d.toDateString();
    return today
      ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  } catch {
    return '';
  }
}

export default function Sheet({
  appId: appIdProp,
  name: nameProp,
  mode: initialMode,
  onClose,
  from,
  since,
  list = false,
  follow,
  kb = 0,
  resizedBy = 0,
}: {
  appId: string | null;
  name: string;
  mode: SheetMode;
  /** History: scroll to the overnight changes made after this time (the morning notification). */
  since?: number;
  onClose: () => void;
  /** The window whose bar runs Going back (the app itself, or home for a home menu's History). */
  from?: string | null;
  /** Home: a chat has a back arrow to the conversations list. */
  list?: boolean;
  /** Opened for a live chat turn (about this time): show only the conversation it is in. */
  follow?: number;
  /** Keyboard height, and how much of it the window already resized away (adjustResize). */
  kb?: number;
  resizedBy?: number;
}) {
  const t = useTheme();
  const h = useHaptics();
  const ui = useHatchUi();
  const insets = useSafeAreaInsets();
  const { height, width: winW } = useWindowDimensions();
  const [mode, setMode] = React.useState<SheetMode>(initialMode);
  // A conversation opened from the home list: its app, and the window of the app's chat it covers.
  const [focus, setFocus] = React.useState<{ appId: string; name: string } | null>(null);
  const [win, setWinState] = React.useState<ChatWindow | null>(follow != null ? { id: null, start: follow, end: follow, open: true } : null);
  const winRef = React.useRef(win);
  const setWin = (w: ChatWindow | null) => {
    winRef.current = w;
    setWinState(w);
  };
  const appId = focus?.appId ?? appIdProp;
  const name = focus?.name ?? nameProp;
  const [convs, setConvs] = React.useState<engine.ConversationItem[] | null>(null);
  const [reply, setReply] = React.useState('');
  const [chat, setChat] = React.useState<engine.ChatItem[] | null>(null);
  const [hist, setHist] = React.useState<engine.HistoryItem[] | null>(null);
  // A Hatch update that waits for Try again (hatchd defaults.mjs), and whether it is being tried.
  const [waiting, setWaiting] = React.useState<engine.WaitingUpdate | null>(null);
  const [trying, setTrying] = React.useState(false);
  const [recent, setRecent] = React.useState<engine.RecentItem[] | null>(null);
  // Removed apps that can come back ("Bring back <name>").
  const [removed, setRemoved] = React.useState<engine.RemovedItem[]>([]);
  const [confirmForget, setConfirmForget] = React.useState(false);
  // An app's own list of its conversations (owner 2026-12-08: go back to an earlier one and carry on).
  const [appList, setAppList] = React.useState(false);
  // Home's list: every conversation the phone keeps, not only the last week (power users).
  const [older, setOlder] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [wentBackTo, setWentBackTo] = React.useState<string | null>(null);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);

  const live = useEngineSlice((s) => (appId ? s.turns.find((x) => x.appId === appId && (x.phase === 'working' || x.phase === 'choosing')) ?? null : null), [appId], Object.is);

  // Answers from an earlier view (another conversation, another mode) are dropped.
  const gen = React.useRef(0);
  const winId = win?.id ?? null;
  const refresh = React.useCallback(() => {
    const g = ++gen.current;
    if (mode === 'recent' && appList && appIdProp) {
      engine.conversations(appIdProp).then((r) => r && g === gen.current && setConvs(r));
    } else if (mode === 'recent') {
      engine.recentAndRemoved().then((r) => {
        if (!r) return;
        setRecent(r.items);
        setRemoved(r.removed);
      });
      engine.conversations(null, older).then((r) => r && g === gen.current && setConvs(r));
    } else if (appId && mode === 'chat' && winRef.current) {
      // One conversation: follow it by id as it grows, then ask for its window only.
      engine
        .conversations()
        .then((items) => {
          let w = winRef.current;
          if (!w || g !== gen.current) return null;
          if (items) {
            const running = !w.id && w.open ? runningConversation(items, appId) : null;
            w = running ? { ...windowFor(running), start: Math.min(w.start, running.start), open: true } : updateWindow(w, items, appId);
            setWin(w);
          }
          return engine.chat(appId, windowRange(w, Date.now()), w.sid ?? null);
        })
        .then((r) => r && g === gen.current && setChat(r));
    } else if (appId && mode === 'chat') {
      // Old chats do not linger (owner 2026-12-07): an app's sheet shows the last week; changes stay in History.
      // The app's conversation now (one Claude session); an app older than sessions shows its last week.
      engine.chat(appId, { start: Date.now() - CHAT_DAYS * 24 * 3600_000, end: Date.now() + 24 * 3600_000 }, 'current').then((r) => r && g === gen.current && setChat(r));
    }
    else if (appId && mode === 'history')
      engine.historyFull(appId).then((r) => {
        if (!r) return;
        setHist(r.items);
        setWaiting(r.waiting);
      });
  }, [appId, mode, winId, appList, older]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(refresh, [refresh]);

  // Open a conversation from the home list, and back to the list.
  // Back returns to the list only from a chat the person opened from it; a sheet that
  // opened straight into a chat (an answer, a running turn) closes on Back (device 2026-12-07).
  const fromList = React.useRef(false);
  const openConversation = (c: engine.ConversationItem) => {
    h.tap();
    fromList.current = true;
    setChat(null);
    setFocus({ appId: c.appId, name: c.name });
    setWin(windowFor(c));
    setMode('chat');
  };
  const backToList = () => {
    fromList.current = false;
    setChat(null);
    setFocus(null);
    setWin(null);
    setReply('');
    setMode('recent');
  };
  const canList = (list || appList) && mode === 'chat';

  // Reply without closing: a chat turn in this app ("home" for home conversations).
  const sendReply = (said: string = reply) => {
    const q = said.trim();
    if (!q || !appId) return;
    h.tap();
    setReply('');
    // The reply belongs to this conversation: its window now reaches up to now.
    if (winRef.current) setWin({ ...winRef.current, open: true });
    engine.askChat(appId, q, from === undefined ? appId : from, winRef.current?.sid ?? null);
  };
  // A short line under the reply box (a voice note: didn't catch that, no microphone...).
  const [fieldNote, setFieldNote] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!fieldNote) return;
    const id = setTimeout(() => setFieldNote(null), 3000);
    return () => clearTimeout(id);
  }, [fieldNote]);
  // Voice in the reply box: tap the mic to talk into it, hold it to talk and send (Dictate.tsx).
  const dict = useDictation({ text: reply, setText: setReply, onSend: sendReply, onNote: setFieldNote });

  // New conversation: at once. The last one stays in Conversations, to read or carry on.
  const startNew = () => {
    if (!appId) return;
    h.tap();
    if (winRef.current) setWin({ id: null, start: Date.now(), end: Date.now(), open: true });
    setChat([]);
    setFieldNote(S.sheetNewDone);
    engine.newConversation(appId).then(refresh);
  };

  // Refresh when a turn for this app ends, or after Go back / New conversation.
  React.useEffect(
    () =>
      engine.onMessage((m) => {
        if (m.type === 'defaultRetried' && m.appId === appId) setTrying(false);
        if (['started', 'done', 'error', 'restored', 'newConversation', 'appCreated', 'appRemoved', 'summary', 'defaultRetried'].includes(m.type) && (m.appId === appId || (Array.isArray(m.apps) && m.apps.includes(appId)) || mode === 'recent')) {
          setTimeout(refresh, 100);
        }
      }),
    [appId, mode, refresh]
  );

  // Opens and closes on springs that can be caught at any moment (DESIGN 4); `v` is the finger's speed, dp/s.
  const y = useSharedValue(height);
  React.useEffect(() => {
    y.value = withSpring(0, { ...tokens.motion.spring.spatial, overshootClamping: true });
  }, [y]);
  const close = React.useCallback((v = 0) => {
    y.value = withSpring(height, { ...tokens.motion.spring.spatialFast, velocity: v, overshootClamping: true }, (fin) => {
      if (fin) runOnJS(onClose)();
    });
  }, [height, onClose, y]);
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode === 'history' && appId) setMode('chat');
      else if (canList && fromList.current) backToList();
      else close();
      return true;
    });
    // Home pressed while the sheet is open (on home): close it, like any launcher's overlays.
    let home: { remove(): void } | undefined;
    try {
      home = HatchLauncher?.addListener('onHomePressed', () => close());
    } catch {}
    return () => {
      sub.remove();
      home?.remove();
    };
  }, [appId, close, mode, canList]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag the handle: the sheet stays under the finger from wherever it was caught. On release it goes
  // where it was heading: down past 120 dp (with its speed counted in) closes, anything else comes back.
  const grip = useSharedValue<number | null>(null);
  // When the finger last moved: PanResponder keeps the speed of that move, however long the finger then rests.
  const moved = React.useRef(0);
  const drag = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => {
          moved.current = Date.now();
          scheduleOnUI((dy: number) => {
            'worklet';
            grip.value ??= y.value - dy;
            y.value = Math.max(0, grip.value + dy);
          }, g.dy);
        },
        onPanResponderRelease: (_e, g) => letGo(Date.now() - moved.current > 60 ? 0 : g.vy * 1000),
        onPanResponderTerminate: () => letGo(0),
      }),
    [close, grip, y] // eslint-disable-line react-hooks/exhaustive-deps
  );
  function letGo(v: number) {
    scheduleOnUI((vy: number) => {
      'worklet';
      grip.value = null;
      if (y.value + vy * 0.15 > 120) scheduleOnRN(close, vy);
      else y.value = withSpring(0, { ...tokens.motion.spring.spatial, velocity: vy, overshootClamping: true });
    }, v);
  }

  // Keyboard up: the sheet's lower edge rides on it and its top stays below the status bar, both with it as it moves.
  const ride = useKeyboardRide(kb);
  const sheetStyle = useAnimatedStyle(() => {
    const k = ride.value;
    return {
      transform: [{ translateY: y.value }],
      bottom: Math.max(0, k - resizedBy),
      maxHeight: Math.min(height * 0.85, height - k - insets.top - t.space.lg),
      // A clear gap above the keyboard: the owner saw the Reply field's edge clipped by it.
      paddingBottom: t.space.md + Math.max(0, insets.bottom - k),
    };
  }, [resizedBy, height, insets.top, insets.bottom, t.space.lg, t.space.md]);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 0.32 * Math.max(0, 1 - y.value / height) }));

  // No confirm: Go back can itself be undone from the bar (INTERACTION 4.11).
  const goBack = (commit: string, time: number) => {
    if (!appId) return;
    h.tap();
    setWentBackTo(commit);
    engine.restoreTo(appId, commit, { from: from === undefined ? appId : from, kind: 'goBack', doneText: S.sheetWentBack(clock(time)) });
    setTimeout(() => close(), 250);
  };

  // Remove (SPEC 4.4): not a revert; a normal turn that takes the feature out, with Undo.
  const remove = (it: engine.HistoryItem) => {
    if (!appId) return;
    h.tap();
    engine.askFor(appId, S.historyRemoveAsk(it.summary || it.message, it.commit), from === undefined ? appId : from);
    setTimeout(() => close(), 250);
  };

  // A list opens at its top: the same scroll view kept the last chat's offset, so the
  // home list opened past its conversations (device 2026-12-07).
  React.useEffect(() => {
    if (mode !== 'chat') scroll.current?.scrollTo({ y: 0, animated: false });
  }, [mode, winId]);

  // A conversation opens at its newest turn and follows it while it grows (owner 2026-12-08:
  // it opened at the top). Android drops a scrollToEnd made before the ScrollView has its own
  // height, so it waits for both sizes and goes on the next frame. Scrolling up by hand stops
  // the following until the person comes back to the bottom.
  const stick = React.useRef(true);
  const sizes = React.useRef({ view: 0, content: 0 });
  const toEnd = React.useCallback(() => {
    if (mode !== 'chat' || !stick.current || !sizes.current.view || !sizes.current.content) return;
    requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }));
  }, [mode]);
  React.useEffect(() => {
    stick.current = true;
    toEnd();
  }, [mode, winId, appId, toEnd]);

  // Opened from the morning notification: scroll to last night's changes. A turn's picture
  // opens Changes at that change (seeCommit).
  const [nightY, setNightY] = React.useState<number | null>(null);
  // Where the cards start in the scroll view (below What Hatch learns and any update note).
  const [listY, setListY] = React.useState(0);
  const [seeCommit, setSeeCommit] = React.useState<string | null>(null);
  const seeChange = (commit: string) => {
    h.tap();
    setNightY(null);
    setSeeCommit(commit);
    setMode('history');
  };
  React.useEffect(() => {
    if (mode === 'history' && nightY != null) scroll.current?.scrollTo({ y: Math.max(0, listY + nightY - 8), animated: true });
  }, [mode, nightY, listY]);

  const hasConvs = !!convs && convs.length > 0;
  const title = mode === 'recent' ? (hasConvs || appList ? S.sheetConversations : S.sheetRecent) : mode === 'history' ? S.historyTitle : name;

  // Nothing in this conversation yet: the reply box reads like the bar, not "Reply".
  const chatEmpty = mode === 'chat' && !live && (!chat || chat.length === 0);
  let content: React.ReactNode;
  if (mode === 'recent') {
    const now = Date.now();
    const made =
      recent && recent.length === 0 ? (
        hasConvs || removed.length ? null : <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetRecentEmpty}</Text>
      ) : (
        (recent ?? []).map((a) => {
          return (
            <Pressable
              key={a.appId}
              accessibilityRole="button"
              android_ripple={{ color: t.colors.surfaceContainerHighest }}
              onPress={() => {
                close();
                HatchRuntime.openApp(a.appId, a.name, a.color);
              }}
              style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md }]}
            >
              <RecentAppIcon app={a} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1}>{a.name}</Text>
                {a.time ? (
                  <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                    {clock(a.time)}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })
      );
    content = (
      <View>
        {/* Conversations of the last week (hatchd drops older ones): title, then app and when. */}
        {(convs ?? []).map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            android_ripple={{ color: t.colors.surfaceContainerHighest }}
            onPress={() => openConversation(c)}
            style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md, minHeight: 56 }]}
          >
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1}>{c.title || c.name}</Text>
              <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                {conversationSub(c, now)}
              </Text>
            </View>
            {c.running ? (
              <View accessible accessibilityLabel={S.sheetRunning}>
                <Wave width={28} height={14} amplitude={2} />
              </View>
            ) : null}
          </Pressable>
        ))}
        {appList && !hasConvs && convs ? <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetNoConversations}</Text> : null}
        {!appList && convs && !older ? (
          <View style={{ alignItems: 'flex-start' }}>
            <Button title={S.sheetOlder} variant="text" onPress={() => setOlder(true)} />
          </View>
        ) : null}
        {/* Forget everything lives with the conversations it forgets: last, quiet, behind a question. */}
        {appList && convs ? (
          <View style={{ marginTop: t.space.lg, alignItems: 'flex-start' }}>
            <Button title={S.sheetForgetRow(name)} variant="text" onPress={() => setConfirmForget(true)} />
          </View>
        ) : null}
        {!appList && hasConvs && recent && recent.length ? (
          <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.lg, marginBottom: t.space.xs }}>
            {S.sheetRecent}
          </Text>
        ) : null}
        {appList ? null : made}
        {!appList && removed.length ? (
          <>
            <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.lg, marginBottom: t.space.xs }}>
              {S.sheetRemoved}
            </Text>
            {removed.map((a) => (
              <Pressable
                key={`removed-${a.appId}`}
                accessibilityRole="button"
                android_ripple={{ color: t.colors.surfaceContainerHighest }}
                onPress={() => {
                  close();
                  // Going back to just before the removal brings the app, its chat and its saved things back.
                  engine.restoreTo(a.appId, `${a.commit}^`, { from: null, doneText: S.broughtBack(a.name) });
                }}
                style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md, minHeight: 48 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1}>{S.bringBack(a.name)}</Text>
                  <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                    {clock(a.time)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </>
        ) : null}
      </View>
    );
  } else if (mode === 'history') {
    // The visual history (SPEC 4.4): every change as a card, newest first.
    const list = hist ?? [];
    const nowAt = currentRow(list.map((x) => ({ commit: x.commit, to: wentBackIn(x.message) })));
    const firstNight = since ? list.findIndex((it) => it.auto && it.time >= since) : -1;
    // ui.json changes.layout (SPEC 3.4): one card per row, or two.
    const grid = ui.changes.layout === 'grid';
    const listW = winW - 2 * t.space.lg; // the sheet's padding
    const cardW = grid ? (listW - t.space.sm) / 2 : listW;
    content = (
      <View>
        {appId ? <Learns appId={appId} name={name} /> : null}
        {appId && waiting ? (
          <View style={[styles.waiting, { backgroundColor: t.colors.surfaceContainer, borderRadius: t.radius.md, padding: t.space.md, marginBottom: t.space.md }]}>
            <Text color="onSurfaceVariant">{S.historyUpdateWaiting}</Text>
            {waiting.reason ? (
              <Text variant="small" color="onSurfaceVariant" style={{ marginTop: t.space.xs }} selectable numberOfLines={6}>
                {S.historyUpdateWhy(waiting.reason)}
              </Text>
            ) : null}
            <Button
              title={trying ? S.historyUpdateTrying : S.historyUpdateTry}
              variant="text"
              disabled={trying}
              onPress={() => {
                setTrying(true);
                engine.retryDefault(appId);
              }}
            />
          </View>
        ) : null}
        {hist && hist.length === 0 ? <Text color="onSurfaceVariant" style={styles.empty}>{S.historyEmpty}</Text> : null}
        <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.sm } : undefined} onLayout={(e) => setListY(e.nativeEvent.layout.y)}>
        {list.map((it, i) => (
          <View
            key={it.commit}
            style={grid ? { width: cardW } : undefined}
            onLayout={i === firstNight || (seeCommit && (it.commit.startsWith(seeCommit) || seeCommit.startsWith(it.commit))) ? (e) => setNightY(e.nativeEvent.layout.y) : undefined}
          >
            {i === firstNight ? (
              <Text variant="label" style={{ color: t.colors.primary, marginBottom: t.space.sm }}>
                {S.historyLastNight}
              </Text>
            ) : null}
            <ChangeCard
              appId={appId as string}
              item={it}
              prev={list[i + 1] ?? null}
              now={i === nowAt}
              onGoBack={i > 0 && i !== nowAt ? () => goBack(it.commit, it.time) : undefined}
              onRemove={i < list.length - 1 && removable(it.message) ? () => remove(it) : undefined}
              width={cardW}
              pictures={ui.changes.pictures}
            />
          </View>
        ))}
        </View>
      </View>
    );
  } else {
    const items = chat ?? [];
    const liveInLog = live ? items.some((x) => x.kind === 'turn' && x.requestId === live.requestId) : false;
    const turns = items.filter((x) => x.kind === 'turn');
    const changes = items.filter((x) => x.kind === 'restore' || (x.kind === 'turn' && x.commit)).reverse();
    const nowItem = changes[currentRow(changes.map((x) => (x.kind === 'restore' ? { commit: x.commit, to: x.to } : { commit: x.kind === 'turn' ? x.commit ?? null : null, to: null })))];
    const backIdx = wentBackTo ? items.findIndex((x) => x.kind === 'turn' && x.commit === wentBackTo) : -1;
    content = (
      <View>
        {/* The timeline rail. */}
        {items.length || live ? <View style={[styles.rail, { backgroundColor: t.colors.outlineVariant }]} /> : null}
        {items.length === 0 && !live ? <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetEmpty}</Text> : null}
        {items.map((it, i) => {
          if (it.kind === 'newConversation') return <Divider key={`n${i}`} style={{ marginVertical: t.space.md }} />;
          if (it.kind === 'restore') {
            return (
              <Text key={`r${i}`} variant="label" color="onSurfaceVariant" style={{ marginVertical: t.space.sm }}>
                {S.sheetWentBack(clock(it.t))}
              </Text>
            );
          }
          const isLive = live && it.requestId === live.requestId;
          const failed = isLive ? null : failLine(it);
          return (
            <Turn
              key={it.requestId ?? `t${i}`}
              appId={appId}
              commit={it.commit ?? null}
              now={!live && it === nowItem}
              dim={backIdx >= 0 && i > backIdx}
              time={it.t}
              prompt={it.prompt}
              steps={isLive ? live.steps : it.steps}
              answer={isLive ? live.answer : it.answer}
              failed={failed}
              detail={!isLive && it.status === 'error' ? it.error ?? null : null}
              // Try again on the newest turn only: the same words, in this same conversation.
              onRetry={failed && it === turns[turns.length - 1] && !live ? () => sendReply(it.prompt) : undefined}
              running={!!isLive}
              onStop={isLive ? () => engine.cancel(live.requestId) : undefined}
              asking={isLive ? live : undefined}
              onGoBack={it.commit && it !== nowItem ? () => goBack(it.commit as string, it.t) : undefined}
              onSee={it.commit ? () => seeChange(it.commit as string) : undefined}
            />
          );
        })}
        {live && !liveInLog ? (
          <Turn appId={appId} commit={null} time={live.t} prompt={live.text} steps={live.steps} answer={live.answer} running onStop={() => engine.cancel(live.requestId)} asking={live} />
        ) : null}
      </View>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }, scrimStyle]}>
        <Pressable style={styles.fill} onPress={() => close()} accessibilityLabel={S.crashClose} />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          sheetStyle,
          {
            backgroundColor: t.colors.surfaceContainerHigh,
            borderTopLeftRadius: t.radius[ui.sheet.radius],
            borderTopRightRadius: t.radius[ui.sheet.radius],
            elevation: tokens.elevation[3].androidElevation,
          },
        ]}
      >
        <View {...drag.panHandlers} style={{ paddingTop: t.space.sm }}>
          <View style={[styles.handle, { backgroundColor: t.colors.onSurfaceVariant }]} />
          <View style={[styles.row, { paddingHorizontal: t.space.lg, minHeight: 56, gap: t.space.xs }]}>
            {mode === 'history' && appId ? <IconButton icon="arrow-left" onPress={() => setMode('chat')} accessibilityLabel={S.back} /> : null}
            {canList ? <IconButton icon="arrow-left" onPress={backToList} accessibilityLabel={S.sheetConversationsBack} /> : null}
            {mode === 'recent' && appList ? (
              <IconButton
                icon="arrow-left"
                onPress={() => {
                  setAppList(false);
                  setWin(null);
                  setChat(null);
                  setMode('chat');
                }}
                accessibilityLabel={S.back}
              />
            ) : null}
            <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
              {title}
            </Text>
            {/* Three quiet icons, so the title keeps its room: this app's conversations, its changes, a new conversation. */}
            {mode === 'chat' && appId ? (
              <>
                {!canList ? (
                  <IconButton
                    icon="forum-outline"
                    onPress={() => {
                      setAppList(true);
                      setChat(null);
                      setMode('recent');
                    }}
                    accessibilityLabel={S.sheetEarlier}
                  />
                ) : null}
                <IconButton icon="history" onPress={() => setMode('history')} accessibilityLabel={S.historyTitle} />
                {/* Nothing is lost (every conversation stays in Conversations), so no question first.
                    Not while a turn runs here, and not on a conversation that is still empty. */}
                {!live && !chatEmpty ? <IconButton icon="message-plus-outline" onPress={startNew} accessibilityLabel={S.sheetNewConversation} /> : null}
              </>
            ) : null}
          </View>
        </View>
        {/* One scroll view per mode: History opens at the newest change, never at the
            conversation's scroll position. */}
        <ScrollView
          key={mode}
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.lg }}
          onLayout={(e) => {
            sizes.current.view = e.nativeEvent.layout.height;
            toEnd();
          }}
          onContentSizeChange={(_w, hgt) => {
            sizes.current.content = hgt;
            toEnd();
          }}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            stick.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 48;
          }}
          scrollEventThrottle={64}
        >
          {content}
        </ScrollView>
        {mode === 'chat' && appId ? (
          <View style={[styles.row, styles.reply, { marginHorizontal: t.space.lg, marginTop: t.space.sm, paddingLeft: t.space.lg, borderRadius: t.radius.full, backgroundColor: t.colors.surfaceContainerHighest }]}>
            <TextInput
              value={dict.value}
              onChangeText={dict.onChangeText}
              onPressIn={dict.hold}
              onFocus={() => engine.warm(appId, true)}
              placeholder={dict.listening ? S.voiceFieldListening : chatEmpty ? (appId === 'home' ? S.barPlaceholderHome : S.barPlaceholderApp) : S.sheetReply}
              placeholderTextColor={t.colors.onSurfaceVariant}
              style={[t.type.body as object, { flex: 1, color: t.colors.onSurface, paddingVertical: t.space.sm }]}
              multiline
              maxLength={4000}
              submitBehavior="submit"
              returnKeyType="send"
              onSubmitEditing={dict.send}
            />
            <FieldTrail d={dict} canSend={!!dict.value.trim()} sendLabel={S.sheetReplySend} />
            {dict.drain}
          </View>
        ) : null}
        {fieldNote || note ? (
          <Text variant="label" color="onSurfaceVariant" style={{ textAlign: 'center', paddingTop: t.space.sm }}>
            {fieldNote || note}
          </Text>
        ) : null}
      </Animated.View>
      <Dialog
        visible={confirmForget}
        title={S.sheetForgetTitle(name ?? '')}
        body={S.sheetForgetBody}
        cancel={{ label: S.sheetForgetNo, onPress: () => setConfirmForget(false) }}
        confirm={{
          label: S.sheetForgetYes,
          onPress: () => {
            setConfirmForget(false);
            if (!appId) return;
            engine.forgetApp(appId).then((r) => {
              if (!r.ok) return setNote(r.busy ? S.sheetForgetBusy : S.sheetForgetFailed);
              setNote(null);
              if (winRef.current) setWin({ id: null, start: Date.now(), end: Date.now(), open: true });
              refresh();
            });
          },
        }}
        onDismiss={() => setConfirmForget(false)}
      />
    </View>
  );
}

function Turn({
  appId,
  commit,
  now,
  dim,
  time,
  prompt,
  steps,
  answer,
  failed,
  detail,
  onRetry,
  running,
  onStop,
  asking,
  onGoBack,
  onSee,
}: {
  appId: string | null;
  commit: string | null;
  now?: boolean;
  dim?: boolean;
  time: number;
  prompt: string;
  steps: string[];
  answer: string;
  /** It did not finish: one calm line with why (conversations.failLine). */
  failed?: string | null;
  /** The raw reason, under Details (power users). */
  detail?: string | null;
  onRetry?: () => void;
  running?: boolean;
  onStop?: () => void;
  /** The running turn: its question, while it asks one, is answered here too. */
  asking?: engine.Turn;
  onGoBack?: () => void;
  /** The picture: this change in Changes, before and after (never a Go back: that is its own button). */
  onSee?: () => void;
}) {
  const t = useTheme();
  const [open, setOpen] = React.useState(false);
  const pic = appId && commit && hasSnap(appId, commit) ? snapUri(appId, commit) : null;
  const summary = steps.length ? steps[steps.length - 1] : '';
  const ask = asking?.phase === 'choosing' ? asking.choose : null;
  return (
    <View collapsable={false} style={[styles.turn, { marginTop: t.space.lg, opacity: dim ? 0.45 : 1 }]}>
      {/* Rail node: the live wave, or the picture of the app after this turn. */}
      <View style={styles.node}>
        {running ? (
          <View style={[styles.liveNode, { backgroundColor: t.colors.surfaceContainerHigh }]}>
            <Wave width={28} height={16} amplitude={2} />
          </View>
        ) : !commit ? (
          // Nothing changed in this turn (a question, a talk): a quiet dot, not an empty picture frame.
          <View style={[styles.dot, { backgroundColor: now ? t.colors.primary : t.colors.outlineVariant }]} />
        ) : (
          <Pressable
            disabled={!onSee}
            onPress={onSee}
            accessibilityRole={onSee ? 'button' : undefined}
            accessibilityLabel={onSee ? S.sheetSeeChange : undefined}
            style={[
              styles.pic,
              {
                borderColor: now ? t.colors.primary : t.colors.outlineVariant,
                backgroundColor: t.colors.surfaceContainerHighest,
                boxShadow: now ? `0 0 0 3px ${t.colors.primary}40` : undefined,
              } as object,
            ]}
          >
            {pic ? <Image source={{ uri: pic }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
          </Pressable>
        )}
        {now ? (
          <Text variant="small" style={{ color: t.colors.primary, marginTop: 2 }}>
            {S.sheetNow}
          </Text>
        ) : null}
      </View>
      <View style={{ flex: 1, gap: t.space.xs }}>
        <View style={{ alignSelf: 'flex-end', maxWidth: '90%', backgroundColor: t.colors.primaryContainer, borderRadius: t.radius.md, paddingHorizontal: t.space.md, paddingVertical: t.space.sm }}>
          <Text selectable style={{ color: t.colors.onPrimaryContainer }}>{prompt}</Text>
        </View>
        {answer ? <RichAnswer text={answer} /> : null}
        {failed ? <Text color="onSurfaceVariant">{failed}</Text> : null}
        {running ? (
          steps.map((line, i) => (
            <Animated.View key={i} entering={stepIn} style={[styles.row, { gap: t.space.sm }]}>
              {i === steps.length - 1 ? <Wave width={16} height={12} amplitude={1.5} /> : <Icon name="check" size={16} color="primary" />}
              <Text variant="label" color="onSurfaceVariant" style={{ flex: 1 }}>
                {line}
              </Text>
            </Animated.View>
          ))
        ) : summary || detail ? (
          <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" style={[styles.row, { gap: t.space.xs }]}>
            <Text variant="label" color="onSurfaceVariant" numberOfLines={1} style={{ flex: 1 }}>
              {!summary ? S.sheetDetails : steps.length > 1 ? steps.slice(1).join(' · ') : summary}
            </Text>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
          </Pressable>
        ) : null}
        {open && !running
          ? steps.map((line, i) => (
              <View key={i} style={[styles.row, { gap: t.space.sm }]}>
                <Icon name="check" size={16} color="primary" />
                <Text variant="label" color="onSurfaceVariant" style={{ flex: 1 }}>
                  {line}
                </Text>
              </View>
            ))
          : null}
        {open && !running && detail ? (
          <Text variant="small" color="onSurfaceVariant" selectable numberOfLines={8} style={{ fontFamily: 'monospace' }}>
            {detail}
          </Text>
        ) : null}
        {ask ? (
          <View style={{ gap: t.space.sm, marginTop: t.space.sm }}>
            <Text>{ask.question}</Text>
            <View style={[styles.row, { justifyContent: 'flex-start', flexWrap: 'wrap', gap: t.space.sm }]}>
              {ask.options.map((o) => (
                <Chip key={o.pick} label={o.label} onPress={() => asking && engine.answer(asking, o.pick)} />
              ))}
            </View>
          </View>
        ) : null}
        <View style={[styles.row, { justifyContent: 'flex-start', gap: t.space.sm }]}>
          {running && onStop ? <Button title={ask ? S.stopChange : S.stop} variant={ask ? 'text' : 'tonal'} onPress={onStop} /> : null}
          {onRetry ? <Button title={S.sheetTryAgain} variant="tonal" onPress={onRetry} /> : null}
          {!running ? (
            <Text variant="small" color="onSurfaceVariant">
              {clock(time)}
            </Text>
          ) : null}
          {onGoBack ? <Button title={S.sheetGoBack} variant="text" onPress={onGoBack} /> : null}
        </View>
      </View>
    </View>
  );
}

/** Changes that Remove makes sense for: not Go back, not an earlier Remove of a whole app. */
function removable(message: string) {
  return !/^(Go back to |Remove [a-z0-9-]+$)/.test(message);
}

const CARD_PIC_H = 176;

/**
 * One change in the visual history: a picture zoomed to the changed part
 * (Before and After when an earlier picture exists), one line, and actions.
 */
function ChangeCard({
  appId,
  item,
  prev,
  now,
  onGoBack,
  onRemove,
  width,
  pictures = true,
}: {
  appId: string;
  item: engine.HistoryItem;
  prev: engine.HistoryItem | null;
  now: boolean;
  onGoBack?: () => void;
  onRemove?: () => void;
  /** The card's width (ui.json changes.layout: full, or half in a grid). */
  width: number;
  /** ui.json changes.pictures. */
  pictures?: boolean;
}) {
  const t = useTheme();
  const pics = React.useMemo(() => {
    if (!pictures) return { after: null, before: null, focus: null, aspect: 2.1 };
    const after = hasSnap(appId, item.commit) ? snapUri(appId, item.commit) : null;
    const info = after ? snapInfo(appId, item.commit) : null;
    const focus = focusFor(info, item.lines);
    // Before: the overnight run's own picture, else the picture after the previous change.
    const before = hasBefore(appId, item.commit) ? beforeUri(appId, item.commit) : prev && hasSnap(appId, prev.commit) ? snapUri(appId, prev.commit) : null;
    const aspect = info && info.w ? info.h / info.w : 2.1;
    return { after, before: focus ? before : null, focus, aspect };
  }, [appId, item.commit, item.lines, prev, pictures]);
  // What changed (Claude's line, or hatchd's for older changes); the request under it.
  const { line, asked } = cardText(item, S.historyLineOvernight);
  const inner = width - 2 * t.space.lg; // card padding
  const half = (inner - t.space.sm) / 2;
  return (
    <View
      style={{
        marginBottom: t.space.md,
        padding: t.space.lg,
        gap: t.space.md,
        borderRadius: t.radius.md,
        backgroundColor: t.colors.surfaceContainerLow,
        borderWidth: now ? 1 : 0,
        borderColor: t.colors.primary,
      }}
    >
      {pics.after ? (
        pics.before ? (
          <View style={[styles.row, { gap: t.space.sm }]}>
            <Crop uri={pics.before} focus={pics.focus} aspect={pics.aspect} w={half} h={CARD_PIC_H} label={S.historyBefore} dim />
            <Crop uri={pics.after} focus={pics.focus} aspect={pics.aspect} w={half} h={CARD_PIC_H} label={S.historyAfter} />
          </View>
        ) : pics.focus ? (
          <Crop uri={pics.after} focus={pics.focus} aspect={pics.aspect} w={inner} h={CARD_PIC_H} />
        ) : (
          // No changed part to zoom to: the whole screen, as a small phone.
          <View style={{ alignItems: 'center', backgroundColor: t.colors.surfaceContainer, borderRadius: t.radius.sm, paddingVertical: t.space.sm }}>
            <Crop uri={pics.after} focus={null} aspect={pics.aspect} w={(CARD_PIC_H - 2 * t.space.sm) / pics.aspect} h={CARD_PIC_H - 2 * t.space.sm} />
          </View>
        )
      ) : null}
      <View style={{ gap: t.space.xs }}>
        <Text numberOfLines={3}>{line}</Text>
        {asked ? (
          <Text variant="small" color="onSurfaceVariant" numberOfLines={2}>
            {S.historyAsked(asked)}
          </Text>
        ) : null}
      </View>
      <View style={[styles.row, { gap: t.space.sm, flexWrap: 'wrap' }]}>
        {item.auto ? (
          <View style={[styles.row, { gap: t.space.xs, paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.sm, backgroundColor: t.colors.tertiaryContainer }]}>
            <Text variant="small" style={{ color: t.colors.onTertiaryContainer }}>
              {S.historyOvernight}
            </Text>
          </View>
        ) : null}
        <Text variant="small" color="onSurfaceVariant" style={{ flex: 1 }}>
          {now ? `${S.sheetNow} · ${clock(item.time)}` : clock(item.time)}
        </Text>
        {onRemove ? <Button title={S.historyRemove} variant="text" onPress={onRemove} /> : null}
        {onGoBack ? <Button title={S.sheetGoBack} variant="text" onPress={onGoBack} /> : null}
      </View>
    </View>
  );
}

/** A picture of the app in a w x h box, zoomed so `focus` fills it. */
function Crop({ uri, focus, aspect, w, h, label, dim }: { uri: string; focus: Focus | null; aspect: number; w: number; h: number; label?: string; dim?: boolean }) {
  const t = useTheme();
  const p = placeCrop(focus, aspect, w, h);
  return (
    <View style={{ width: w, height: h, borderRadius: t.radius.sm, overflow: 'hidden', backgroundColor: t.colors.surfaceContainerHighest, borderWidth: 1, borderColor: t.colors.outlineVariant }}>
      <Image source={{ uri }} style={{ position: 'absolute', width: p.width, height: p.height, left: p.left, top: p.top, opacity: dim ? 0.85 : 1 }} resizeMode="stretch" />
      {label ? (
        <View style={{ position: 'absolute', left: t.space.sm, bottom: t.space.sm, paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.sm, backgroundColor: dim ? t.colors.surfaceContainerHigh : t.colors.primaryContainer }}>
          <Text variant="small" style={{ color: dim ? t.colors.onSurfaceVariant : t.colors.onPrimaryContainer }}>
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * What Hatch learns from this app (SPEC 4.4): the per-app switch, what is kept
 * (the same digest an improve prompt would carry) and Clear.
 */
function Learns({ appId, name }: { appId: string; name: string }) {
  const t = useTheme();
  const [data, setData] = React.useState<engine.Learns | null>(null);
  const [cleared, setCleared] = React.useState(false);
  React.useEffect(() => {
    engine.learns(appId).then((r) => r && setData(r));
  }, [appId]);
  const enabled = data?.enabled ?? true;
  return (
    <View style={{ marginTop: t.space.sm, marginBottom: t.space.lg, padding: t.space.md, gap: t.space.sm, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceContainerHighest }}>
      <View style={[styles.row, { gap: t.space.md }]}>
        <View style={{ flex: 1 }}>
          <Text>{S.learnsImprove}</Text>
          <Text variant="small" color="onSurfaceVariant">{S.learnsImproveBody(name)}</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={(v) => {
            setData((d) => ({ lines: d?.lines ?? [], enabled: v }));
            setRecording(appId, v);
            engine.improveSet(appId, v).then((r) => r && setData(r));
          }}
        />
      </View>
      <Divider />
      <Text variant="label">{S.learnsTitle}</Text>
      <Text variant="small" color="onSurfaceVariant">{S.learnsBody}</Text>
      {data && data.lines.length ? (
        data.lines.map((l, i) => (
          <Text key={i} variant="small">
            {l}
          </Text>
        ))
      ) : data ? (
        <Text variant="small" color="onSurfaceVariant">{cleared ? S.learnsCleared : S.learnsEmpty(name)}</Text>
      ) : null}
      {data && data.lines.length ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <Button
            title={S.learnsClear}
            variant="text"
            onPress={() => {
              clearUsage(appId);
              setCleared(true);
              engine.learnsClear(appId).then((r) => r && setData(r));
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

/** Live steps rise 8 dp and fade in over `medium`. */
const stepIn = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 8 }] },
    animations: {
      opacity: withTiming(1, { duration: tokens.motion.duration.medium }),
      transform: [{ translateY: withTiming(0, { duration: tokens.motion.duration.medium, easing: Easing.bezier(...tokens.motion.easing.emphasizedDecelerate) }) }],
    },
  };
};

const styles = StyleSheet.create({
  recentIcon: { width: 40, height: 40 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 10 },
  fill: { flex: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  turn: { flexDirection: 'row', alignItems: 'flex-start' },
  node: { width: 64, alignItems: 'center' },
  rail: { position: 'absolute', left: 31, top: 0, bottom: 0, width: 2 },
  pic: { width: 34, height: 70, borderRadius: 7, borderWidth: 1, overflow: 'hidden' },
  liveNode: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', paddingVertical: 32 },
  reply: { minHeight: 48, maxHeight: 140, overflow: 'hidden' },
  waiting: { alignItems: 'flex-start', gap: 4 },
});

/**
 * Claude's replies use a little Markdown ("**Sleep check-in:**", "- " bullets).
 * Shown as plain characters they look broken (device 2026-12-07): draw bold and
 * bullet lines; everything else stays plain text.
 */
function RichAnswer({ text }: { text: string }) {
  const t = useTheme();
  const lines = text.replace(/\r/g, '').split('\n');
  return (
    <View style={{ gap: 2 }}>
      {lines.map((raw, i) => {
        const bullet = /^\s*([-*\u2022]|\d+[.)])\s+/.exec(raw);
        const body = bullet ? raw.slice(bullet[0].length) : raw;
        if (!body.trim()) return <View key={i} style={{ height: t.space.xs }} />;
        const inline = boldParts(body.replace(/^#{1,6}\s+/, ''));
        return bullet ? (
          <View key={i} style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: t.space.xs }}>
            <Text>{/^\d/.test(bullet[1]) ? bullet[1] : '\u2022'}</Text>
            <Text selectable style={{ flex: 1 }}>{inline}</Text>
          </View>
        ) : (
          // Long-press to select and copy (power users).
          <Text key={i} selectable>{inline}</Text>
        );
      })}
    </View>
  );
}

function boldParts(line: string): React.ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*|__[^_]+__)/g).map((part, i) =>
    /^(\*\*|__).+(\*\*|__)$/.test(part) ? (
      <Text key={i} style={{ fontWeight: '600' }}>
        {part.slice(2, -2)}
      </Text>
    ) : (
      part.replace(/(^|\s)[*_]([^*_\s][^*_]*)[*_](?=\s|$|[.,;:!?])/g, '$1$2').replace(/`([^`]+)`/g, '$1')
    )
  );
}
