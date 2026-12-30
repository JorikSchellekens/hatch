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
// This file is the sheet itself: opening, dragging, what is loaded and the reply box. What stands in it is
// conversation/ (Recent, Chat with its Turns, Changes with its cards and what Hatch learns).
import React from 'react';
import { BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { Dialog, IconButton, Text, tokens, useHaptics, useKeyboardRide, useTheme } from '@hatch/kit';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useEngineSlice } from '../engine/useEngine';
import { S } from '../strings';
import { useHatchUi } from '../ui/useHatchUi';
import { runningConversation, updateWindow, windowFor, windowRange, type ChatWindow } from './conversations';
import { Changes } from './conversation/Changes';
import { Chat } from './conversation/Chat';
import { clock } from './conversation/clock';
import { Recent } from './conversation/Recent';
import { FieldTrail, useDictation } from './Dictate';

/** Days of chat an app's sheet shows (the engine's conversations list uses the same 7). */
const CHAT_DAYS = 7;

export type SheetMode = 'chat' | 'history' | 'recent';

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
  const { height } = useWindowDimensions();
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
    engine.takeOut(appId, S.historyRemoveAsk(it.summary || it.message), it.commit, from === undefined ? appId : from);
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
  const content =
    mode === 'recent' ? (
      <Recent name={name} convs={convs} recent={recent} removed={removed} appList={appList} older={older} onOlder={() => setOlder(true)} onForget={() => setConfirmForget(true)} open={openConversation} close={() => close()} />
    ) : mode === 'history' ? (
      <Changes
        appId={appId}
        name={name}
        hist={hist}
        since={since}
        waiting={waiting}
        trying={trying}
        onTry={(id) => {
          setTrying(true);
          engine.retryDefault(id);
        }}
        seeCommit={seeCommit}
        onListTop={setListY}
        onFound={setNightY}
        goBack={goBack}
        remove={remove}
      />
    ) : (
      <Chat appId={appId} chat={chat} live={live} wentBackTo={wentBackTo} goBack={goBack} seeChange={seeChange} sendReply={sendReply} />
    );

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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  reply: { minHeight: 48, maxHeight: 140, overflow: 'hidden' },
});
