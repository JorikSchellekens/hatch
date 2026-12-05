// The Hatch bar (SPEC 4.0, design/DESIGN.md 5): the one AI control, drawn by
// the host above every surface (the grid and each mini-app), outside the
// mini-app's tree, so an app cannot restyle, hide or break it.
// States: Idle, Resting (in apps: a living wave line after 3 s untouched),
// Typing, Working (live status + wave; tap to watch in the sheet), Done (Undo
// chip for 10 s), Needs you, Error (then "Fixing it…" when auto-fix runs) and
// Choosing. Swipe up: the conversation sheet (on home: Recently made).
// Bus events in: 'bar:open' (appId: open Typing; the two-finger long-press),
// 'bar:sheet' ({appId, mode, target?, targetName?}: open the sheet; `target`
//   shows another app's chat or History, e.g. History from a home long-press menu),
// 'bar:touch' ({appId, x, y}: a touch somewhere in the app; wakes the resting bar).
// Voice and point-at arrive in A5.
import React from 'react';
import { Keyboard, PanResponder, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import * as WebBrowser from 'expo-web-browser';
import { Chip, IconButton, Text, Wave, tokens, useHaptics, useTheme } from '@hatch/kit';
import { S } from '../strings';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import { emit, on } from '../runtime/bus';
import RestingLine from './RestingLine';
import Sheet, { type SheetMode } from './Sheet';
import { interceptSubmit } from '../runtime/barSearch';

const B = tokens.bar;
const R = tokens.wave.resting;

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

export default function HatchBar({
  appId,
  onOpenSetup,
  hidden = false,
  name,
}: {
  appId: string | null;
  onOpenSetup?: () => void;
  /** app.json "bar": "hidden": nothing shows while idle (two-finger long-press opens it). */
  hidden?: boolean;
  /** The app's name, for the sheet's title. */
  name?: string;
}) {
  const t = useTheme();
  const h = useHaptics();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [sheet, setSheet] = React.useState<{ mode: SheetMode; target?: string; targetName?: string } | null>(null);
  const [resting, setResting] = React.useState(false);
  const [touchedAt, setTouchedAt] = React.useState(0);
  const { st, turn } = useTurn(appId);
  const [typing, setTyping] = React.useState(false);
  const [text, setText] = React.useState('');
  const [undoFor, setUndoFor] = React.useState<engine.Turn | null>(null);
  const [kb, setKb] = React.useState(0);
  const [resizedBy, setResizedBy] = React.useState(0);
  const maxH = React.useRef(0);
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);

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
    engine.connect();
  }, []);

  // Done -> pulse -> collapse to idle with an Undo chip for 10 s (DESIGN 5.3).
  React.useEffect(() => {
    if (!turn) return;
    if (turn.phase === 'done') {
      h.done();
      const id = setTimeout(() => {
        if (turn.commit) setUndoFor(turn);
        engine.dismiss(turn.requestId);
      }, 1400);
      return () => clearTimeout(id);
    }
    if (turn.phase === 'error') {
      h.error();
      // Auto-fix is starting: the client turns this into Working "Fixing it…".
      if (turn.fixing) return;
      const id = setTimeout(() => engine.dismiss(turn.requestId), turn.error && turn.error.length > 40 ? 5000 : B.errorTintFor);
      return () => clearTimeout(id);
    }
    if (turn.phase === 'needs') h.tap();
  }, [turn?.phase, turn?.requestId, turn?.fixing]); // eslint-disable-line react-hooks/exhaustive-deps

  const openTyping = React.useCallback(() => {
    h.tap();
    setResting(false);
    setTyping(true);
    setTimeout(() => input.current?.focus(), 50);
  }, [h]);

  const openSheet = React.useCallback(
    (mode?: SheetMode, target?: string, targetName?: string) => {
      Keyboard.dismiss();
      setTyping(false);
      setResting(false);
      setSheet({ mode: mode ?? (appId === null && !target ? 'recent' : 'chat'), target, targetName });
    },
    [appId]
  );

  // Bus: two-finger long-press, History from a menu, touches in the app.
  React.useEffect(() => {
    const offs = [
      on('bar:open', (id: string | null) => id === appId && openTyping()),
      on('bar:sheet', (e: { appId: string | null; mode?: SheetMode; target?: string; targetName?: string }) => {
        if (e?.appId === appId) openSheet(e.mode, e.target, e.targetName);
      }),
      on('bar:touch', (e: { appId: string; x: number; y: number }) => {
        if (e?.appId !== appId) return;
        // Within touchZone dp of the bar's area at the bottom centre (DESIGN 5.2a).
        const halfW = Math.max(R.canvas.width, B.idleWidthApp) / 2 + R.touchZone;
        const top = height - insets.bottom - B.bottomGap - B.touchHeight - R.touchZone;
        if (Math.abs(e.x - width / 2) <= halfW && e.y >= top) setTouchedAt(Date.now());
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [appId, openTyping, openSheet, width, height, insets.bottom]);

  React.useEffect(() => {
    if (!undoFor) return;
    const id = setTimeout(() => setUndoFor(null), B.undoChipFor);
    return () => clearTimeout(id);
  }, [undoFor]);

  // What the bar shows, by priority.
  type View_ =
    | { kind: 'idle' }
    | { kind: 'typing' }
    | { kind: 'working'; status: string; kicks: number; requestId: string }
    | { kind: 'done'; text: string }
    | { kind: 'needs'; text: string; onPress?: () => void }
    | { kind: 'error'; text: string }
    | { kind: 'choosing'; question: string; options: { pick: string; label: string }[]; turn: engine.Turn };
  let view: View_;
  if (turn?.phase === 'working') view = { kind: 'working', status: turn.status || S.statusStart, kicks: turn.kicks, requestId: turn.requestId };
  else if (turn?.phase === 'done')
    view = { kind: 'done', text: turn.isNew && turn.name ? S.doneNewApp(turn.name) : turn.answer && turn.answer.length <= 60 ? turn.answer : S.done };
  else if (turn?.phase === 'choosing' && turn.choose) view = { kind: 'choosing', question: turn.choose.question, options: turn.choose.options, turn };
  else if (turn?.phase === 'needs' && turn.needs) {
    const needs = turn.needs;
    if (needs.kind === 'login') view = { kind: 'needs', text: S.needsSignIn, onPress: () => signIn(turn) };
    else {
      const time = timeOf(needs.resetsAt);
      view = { kind: 'needs', text: time ? S.needsLimit(time) : S.needsLimitNoTime, onPress: () => engine.dismiss(turn.requestId) };
    }
  } else if (turn?.phase === 'error') view = { kind: 'error', text: turn.error || S.errorShort };
  else if (typing) view = { kind: 'typing' };
  else if (st.loggedIn === false) view = { kind: 'needs', text: S.needsSignIn, onPress: () => signIn(null) };
  else if (st.down)
    view = onOpenSetup
      ? { kind: 'needs', text: S.needsNoEngine, onPress: onOpenSetup }
      : { kind: 'needs', text: S.needsEngineDown, onPress: () => engine.restartEngine() };
  else view = { kind: 'idle' };

  async function signIn(tn: engine.Turn | null) {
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
  const canRest = appId !== null && !hidden && view.kind === 'idle' && !undoFor && !sheet;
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
    rest.value = withTiming(resting ? 1 : 0, { duration: R.morph, easing: Easing.bezier(...tokens.motion.easing.emphasized) });
  }, [resting, rest]);
  const pillRest = useAnimatedStyle(() => ({
    opacity: 1 - rest.value,
    transform: [{ scaleX: 1 - rest.value * (1 - R.width / B.idleWidthApp) }, { scaleY: 1 - rest.value * 0.9 }],
  }));
  const lineRest = useAnimatedStyle(() => ({ opacity: rest.value }));

  // Swipe up on the bar: the conversation sheet (SPEC 4.0).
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

  const expanded = view.kind !== 'idle';
  const idleWidth = appId === null ? B.idleWidthHome : B.idleWidthApp;
  const fullWidth = width - 2 * B.sideMargin;
  const w = useSharedValue<number>(idleWidth);
  const hgt = useSharedValue<number>(B.idleHeight);
  React.useEffect(() => {
    w.value = withSpring(expanded ? fullWidth : idleWidth, tokens.motion.spring.spatial);
    hgt.value = withSpring(expanded ? B.expandedHeight : B.idleHeight, tokens.motion.spring.spatial);
  }, [expanded, fullWidth, idleWidth, w, hgt]);
  const pill = useAnimatedStyle(() => ({ width: w.value, height: hgt.value }));
  const fade = useSharedValue(1);
  React.useEffect(() => {
    fade.value = 0;
    fade.value = withTiming(1, { duration: tokens.motion.duration.short });
  }, [view.kind, fade]);
  const content = useAnimatedStyle(() => ({ opacity: fade.value }));

  const fill =
    view.kind === 'needs'
      ? t.colors.attentionContainer
      : view.kind === 'error'
        ? t.colors.errorContainer
        : t.colors.surfaceContainerHigh;
  const ink = view.kind === 'needs' ? t.colors.onAttentionContainer : view.kind === 'error' ? t.colors.onErrorContainer : t.colors.onSurface;

  const submit = () => {
    const q = text.trim();
    if (!q) return;
    setText('');
    setTyping(false);
    emit('bar:query', '');
    Keyboard.dismiss();
    // Home search: an exact app match launches instead of prompting (A4, barSearch.ts).
    if (interceptSubmit(q, appId)) return;
    if (!st.connected) engine.connect();
    engine.ask(q, appId);
  };

  const keyboardUp = kb > 0;
  const showPill = !(hidden && view.kind === 'idle');
  const bottom = keyboardUp ? Math.max(0, kb - resizedBy) + B.bottomGap : insets.bottom + B.bottomGap;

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
      {/* Mounted only while resting, so its frame loop never runs otherwise. */}
      {resting ? (
        <Animated.View pointerEvents="none" style={[styles.dock, { bottom: insets.bottom + R.gapAboveNavInset }, lineRest]}>
          <RestingLine />
        </Animated.View>
      ) : null}
      <View pointerEvents={resting ? 'none' : 'box-none'} style={[styles.dock, { bottom }]} {...swipe.panHandlers}>
        {undoFor && view.kind === 'idle' ? (
          <Chip
            label={S.undo}
            icon="undo"
            onPress={() => {
              h.tap();
              engine.undo(undoFor);
              setUndoFor(null);
            }}
            style={{ marginBottom: t.space.sm, backgroundColor: t.colors.secondaryContainer }}
          />
        ) : null}
        {view.kind === 'choosing' ? (
          <View style={[styles.row, { gap: t.space.sm, marginBottom: t.space.sm }]}>
            {view.options.map((o) => (
              <Chip
                key={o.pick}
                label={o.label}
                onPress={() => engine.ask(view.turn.text, null, o.pick as 'new' | 'home', view.turn.requestId)}
              />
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
              borderRadius: t.radius.full,
              // Idle: the fill alone sits at 40 % (label and mark stay opaque), drawn by the child below.
              backgroundColor: view.kind === 'idle' ? 'transparent' : fill,
              elevation: view.kind === 'idle' ? 0 : 2,
            },
          ]}
        >
          {view.kind === 'idle' ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: fill, opacity: B.idleFillOpacity, borderRadius: t.radius.full }]} />
          ) : null}
          {view.kind === 'working' ? (
            <Wave width={fullWidth} height={B.expandedHeight} kick={view.kicks} alpha={tokens.wave.alphaUnderText} style={StyleSheet.absoluteFill} />
          ) : null}
          <Animated.View style={[styles.inner, content]}>
            {view.kind === 'idle' ? (
              <Pressable accessibilityRole="button" accessibilityLabel={S.barA11y} style={styles.fill} onPress={openTyping}>
                <View style={[styles.row, styles.center, { gap: t.space.sm }]}>
                  <Wave width={28} height={20} amplitude={2.5} breathe={false} />
                  {appId === null ? <Text variant="label">{S.barIdleHome}</Text> : null}
                </View>
              </Pressable>
            ) : view.kind === 'typing' ? (
              <View style={[styles.row, { flex: 1, paddingLeft: t.space.lg }]}>
                <TextInput
                  ref={input}
                  value={text}
                  onChangeText={(v) => {
                    setText(v);
                    emit('bar:query', v);
                  }}
                  onBlur={() => emit('bar:query', '')}
                  placeholder={appId === null ? S.barPlaceholderHome : S.barPlaceholderApp}
                  placeholderTextColor={t.colors.onSurfaceVariant}
                  style={[t.type.body as object, { flex: 1, color: t.colors.onSurface }]}
                  returnKeyType="send"
                  onSubmitEditing={submit}
                  autoFocus
                  blurOnSubmit
                />
                <IconButton icon="arrow-up" variant={text.trim() ? 'filled' : 'standard'} onPress={submit} accessibilityLabel={S.barA11ySend} />
              </View>
            ) : view.kind === 'working' ? (
              <View style={[styles.row, { flex: 1, paddingLeft: t.space.lg }]}>
                {/* Tap while Working: watch it live in the sheet (DESIGN 5.6). */}
                <Pressable style={styles.fill} onPress={() => openSheet(appId === null ? 'recent' : 'chat')} accessibilityRole="button">
                  <Text numberOfLines={1} style={{ color: ink }}>
                    {view.status.length > B.statusMaxChars ? view.status.slice(0, B.statusMaxChars - 1) + '…' : view.status}
                  </Text>
                </Pressable>
                <IconButton icon="stop" onPress={() => engine.cancel(view.requestId)} accessibilityLabel={S.stop} />
              </View>
            ) : view.kind === 'choosing' ? (
              <Text numberOfLines={1} style={{ color: ink, paddingHorizontal: t.space.lg }}>
                {view.question}
              </Text>
            ) : (
              <Pressable
                style={[styles.fill, { paddingHorizontal: t.space.lg }]}
                onPress={view.kind === 'needs' ? view.onPress : undefined}
                accessibilityRole={view.kind === 'needs' ? 'button' : undefined}
              >
                <Text numberOfLines={2} style={{ color: ink, textAlign: 'center' }}>
                  {view.text}
                </Text>
              </Pressable>
            )}
          </Animated.View>
        </Animated.View>
        ) : null}
      </View>
      {sheet ? (
        <Sheet
          appId={sheet.target ?? appId}
          name={sheet.target ? sheet.targetName ?? sheet.target : name ?? appId ?? ''}
          mode={sheet.mode}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center' },
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { overflow: 'hidden', justifyContent: 'center' },
  inner: { flex: 1, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { justifyContent: 'center' },
});
