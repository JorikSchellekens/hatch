// The conversation sheet (SPEC 4.2, design/DESIGN.md 6): swipe up on the Hatch
// bar. Inside an app: the chat with this app (the owner's messages, Claude's
// replies, steps collapsed into plain lines, "Go back to here" per turn), the
// running turn live with Stop, New conversation, and History. On home:
// "Recently made".
import React from 'react';
import { BackHandler, Image, PanResponder, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Button, Dialog, Divider, IconButton, Text, tokens, useHaptics, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import { S } from '../strings';

export type SheetMode = 'chat' | 'history' | 'recent';

function clock(ms: number) {
  try {
    const d = new Date(ms);
    const today = new Date().toDateString() === d.toDateString();
    return today
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return '';
  }
}

export default function Sheet({
  appId,
  name,
  mode: initialMode,
  onClose,
}: {
  appId: string | null;
  name: string;
  mode: SheetMode;
  onClose: () => void;
}) {
  const t = useTheme();
  const h = useHaptics();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const st = useEngine();
  const [mode, setMode] = React.useState<SheetMode>(initialMode);
  const [chat, setChat] = React.useState<engine.ChatItem[] | null>(null);
  const [hist, setHist] = React.useState<engine.HistoryItem[] | null>(null);
  const [recent, setRecent] = React.useState<engine.RecentItem[] | null>(null);
  const [confirmNew, setConfirmNew] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);

  const live = appId ? st.turns.find((x) => x.appId === appId && x.phase === 'working') ?? null : null;

  const refresh = React.useCallback(() => {
    if (mode === 'recent') engine.recent().then((r) => r && setRecent(r));
    else if (appId && mode === 'chat') engine.chat(appId).then((r) => r && setChat(r));
    else if (appId && mode === 'history') engine.history(appId).then((r) => r && setHist(r));
  }, [appId, mode]);

  React.useEffect(refresh, [refresh]);

  // Refresh when a turn for this app ends, or after Go back / New conversation.
  React.useEffect(
    () =>
      engine.onMessage((m) => {
        if (['done', 'error', 'restored', 'newConversation', 'appCreated'].includes(m.type) && (m.appId === appId || mode === 'recent')) {
          setTimeout(refresh, 100);
        }
      }),
    [appId, mode, refresh]
  );

  // Open: slide up (emphasizedDecelerate, medium). Close: slide down, then unmount.
  const y = useSharedValue(height);
  React.useEffect(() => {
    y.value = withTiming(0, { duration: tokens.motion.duration.medium, easing: Easing.bezier(...tokens.motion.easing.emphasizedDecelerate) });
  }, [y]);
  const close = React.useCallback(() => {
    y.value = withTiming(height, { duration: tokens.motion.duration.short, easing: Easing.bezier(...tokens.motion.easing.emphasizedAccelerate) }, (fin) => {
      if (fin) runOnJS(onClose)();
    });
  }, [height, onClose, y]);
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode === 'history' && appId) setMode('chat');
      else close();
      return true;
    });
    return () => sub.remove();
  }, [appId, close, mode]);

  // Drag the handle down to close; release springs back otherwise (DESIGN 4: spatial).
  const drag = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => {
          y.value = Math.max(0, g.dy);
        },
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 120 || g.vy > 0.8) close();
          else y.value = withSpring(0, tokens.motion.spring.spatial);
        },
      }),
    [close, y]
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 0.32 * Math.max(0, 1 - y.value / height) }));

  const goBack = (commit: string, time: number) => {
    if (!appId) return;
    h.tap();
    engine.restoreTo(appId, commit);
    setNote(S.sheetWentBack(clock(time)));
    setTimeout(() => setNote(null), 3000);
  };

  const title = mode === 'recent' ? S.sheetRecent : mode === 'history' ? S.historyTitle : name;

  let content: React.ReactNode;
  if (mode === 'recent') {
    content =
      recent && recent.length === 0 ? (
        <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetRecentEmpty}</Text>
      ) : (
        (recent ?? []).map((a) => {
          const px = 40 * 3;
          let uri: string | null = null;
          try {
            uri = HatchRuntime.appIcon(a.appId, px);
          } catch {}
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
              {uri ? <Image source={{ uri }} style={{ width: 40, height: 40 }} /> : <View style={{ width: 40, height: 40 }} />}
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
  } else if (mode === 'history') {
    content =
      hist && hist.length === 0 ? (
        <Text color="onSurfaceVariant" style={styles.empty}>{S.historyEmpty}</Text>
      ) : (
        (hist ?? []).map((it, i) => (
          <View key={it.commit} style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md }]}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2}>{it.message}</Text>
              <Text variant="small" color="onSurfaceVariant">{clock(it.time)}</Text>
            </View>
            {i > 0 ? <Button title={S.sheetGoBack} variant="text" onPress={() => goBack(it.commit, it.time)} /> : null}
          </View>
        ))
      );
  } else {
    const items = chat ?? [];
    const liveInLog = live ? items.some((x) => x.kind === 'turn' && x.requestId === live.requestId) : false;
    const turns = items.filter((x) => x.kind === 'turn');
    const lastCommit = [...turns].reverse().find((x) => x.kind === 'turn' && x.commit) as Extract<engine.ChatItem, { kind: 'turn' }> | undefined;
    content = (
      <>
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
          return (
            <Turn
              key={it.requestId ?? `t${i}`}
              prompt={it.prompt}
              steps={isLive ? live.steps : it.steps}
              answer={isLive ? live.answer : it.answer || (it.status === 'stopped' ? S.stopped : it.status === 'error' ? S.errorShort : '')}
              running={!!isLive}
              onStop={isLive ? () => engine.cancel(live.requestId) : undefined}
              onGoBack={it.commit && it !== lastCommit ? () => goBack(it.commit as string, it.t) : undefined}
            />
          );
        })}
        {live && !liveInLog ? (
          <Turn prompt={live.text} steps={live.steps} answer={live.answer} running onStop={() => engine.cancel(live.requestId)} />
        ) : null}
      </>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }, scrimStyle]}>
        <Pressable style={styles.fill} onPress={close} accessibilityLabel={S.crashClose} />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          sheetStyle,
          {
            maxHeight: height * 0.85,
            backgroundColor: t.colors.surfaceContainerHigh,
            borderTopLeftRadius: t.radius.lg,
            borderTopRightRadius: t.radius.lg,
            paddingBottom: insets.bottom + t.space.md,
            elevation: tokens.elevation[3].androidElevation,
          },
        ]}
      >
        <View {...drag.panHandlers} style={{ paddingTop: t.space.sm }}>
          <View style={[styles.handle, { backgroundColor: t.colors.onSurfaceVariant }]} />
          <View style={[styles.row, { paddingHorizontal: t.space.lg, minHeight: 56, gap: t.space.xs }]}>
            {mode === 'history' && appId ? <IconButton icon="arrow-left" onPress={() => setMode('chat')} accessibilityLabel={S.back} /> : null}
            <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
              {title}
            </Text>
            {mode === 'chat' && appId ? (
              <>
                <Button title={S.history} variant="text" onPress={() => setMode('history')} />
                <Button title={S.sheetNewConversation} variant="text" onPress={() => setConfirmNew(true)} />
              </>
            ) : null}
          </View>
        </View>
        <ScrollView
          ref={scroll}
          contentContainerStyle={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.lg }}
          onContentSizeChange={() => mode === 'chat' && scroll.current?.scrollToEnd({ animated: false })}
        >
          {content}
        </ScrollView>
        {note ? (
          <Text variant="label" color="onSurfaceVariant" style={{ textAlign: 'center', paddingTop: t.space.sm }}>
            {note}
          </Text>
        ) : null}
      </Animated.View>
      <Dialog
        visible={confirmNew}
        title={S.sheetNewTitle}
        body={S.sheetNewBody}
        cancel={{ label: S.sheetNewNo, onPress: () => setConfirmNew(false) }}
        confirm={{
          label: S.sheetNewYes,
          onPress: () => {
            setConfirmNew(false);
            if (appId) engine.newConversation(appId).then(refresh);
          },
        }}
        onDismiss={() => setConfirmNew(false)}
      />
    </View>
  );
}

function Turn({
  prompt,
  steps,
  answer,
  running,
  onStop,
  onGoBack,
}: {
  prompt: string;
  steps: string[];
  answer: string;
  running?: boolean;
  onStop?: () => void;
  onGoBack?: () => void;
}) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.space.lg, gap: t.space.xs }}>
      <View style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: t.colors.primaryContainer, borderRadius: t.radius.md, paddingHorizontal: t.space.md, paddingVertical: t.space.sm }}>
        <Text style={{ color: t.colors.onPrimaryContainer }}>{prompt}</Text>
      </View>
      {steps.map((line, i) => (
        <Text key={i} variant="label" color="onSurfaceVariant">
          {line}
        </Text>
      ))}
      {answer ? <Text>{answer}</Text> : null}
      <View style={[styles.row, { justifyContent: 'flex-start', gap: t.space.sm }]}>
        {running && onStop ? <Button title={S.stop} variant="tonal" onPress={onStop} /> : null}
        {onGoBack ? <Button title={S.sheetGoBack} variant="text" onPress={onGoBack} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 2, opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  empty: { textAlign: 'center', paddingVertical: 32 },
});
