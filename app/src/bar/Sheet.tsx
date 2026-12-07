// The conversation sheet (SPEC 4.2, design/DESIGN.md 6): swipe up on the Hatch
// bar. Inside an app: the chat with this app (the owner's messages, Claude's
// replies, steps collapsed into plain lines, "Go back to here" per turn), the
// running turn live with Stop, New conversation, and History. On home:
// "Recently made".
// A5 (INTERACTION 4.11): chat and timeline are one view. Each turn hangs on a
// rail with a small picture of the app after it (bar/snaps.ts); the newest
// is "Now". Go back to here happens at once (it can be undone), dims the
// later turns, closes the sheet and runs Going back in the bar.
import React from 'react';
import { BackHandler, Image, PanResponder, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Button, Dialog, Divider, Icon, IconButton, Switch, Text, Wave, tokens, useHaptics, useTheme } from '@hatch/kit';
import { beforeUri, hasBefore, hasSnap, snapInfo, snapUri } from './snaps';
import { cardText, focusFor, placeCrop, type Focus } from './historyFocus';
import HatchRuntime from '../../../modules/hatch-runtime';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import { S } from '../strings';
import { useHatchUi } from '../ui/useHatchUi';
import { clearUsage, setRecording } from '../runtime/usage';
import InviteSheet, { usesGroups } from '../groups/InviteSheet';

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
  from,
  since,
}: {
  appId: string | null;
  name: string;
  mode: SheetMode;
  /** History: scroll to the overnight changes made after this time (the morning notification). */
  since?: number;
  onClose: () => void;
  /** The window whose bar runs Going back (the app itself, or home for a home menu's History). */
  from?: string | null;
}) {
  const t = useTheme();
  const h = useHaptics();
  const ui = useHatchUi();
  const insets = useSafeAreaInsets();
  const { height, width: winW } = useWindowDimensions();
  const st = useEngine();
  const [mode, setMode] = React.useState<SheetMode>(initialMode);
  const [chat, setChat] = React.useState<engine.ChatItem[] | null>(null);
  const [hist, setHist] = React.useState<engine.HistoryItem[] | null>(null);
  // A Hatch update that waits for Try again (hatchd defaults.mjs), and whether it is being tried.
  const [waiting, setWaiting] = React.useState<engine.WaitingUpdate | null>(null);
  const [trying, setTrying] = React.useState(false);
  const [recent, setRecent] = React.useState<engine.RecentItem[] | null>(null);
  const [confirmNew, setConfirmNew] = React.useState(false);
  // "Add someone" for apps that use groups (SPEC 6.10).
  const [groupy, setGroupy] = React.useState(false);
  const [inviting, setInviting] = React.useState(false);
  React.useEffect(() => {
    if (!appId) return;
    let live = true;
    (async () => {
      let manifest: { groups?: boolean } | null = null;
      try {
        const entry = (await HatchRuntime.listApps()).find((a) => a.id === appId);
        manifest = entry?.manifest ? JSON.parse(entry.manifest) : null;
      } catch {}
      const yes = await usesGroups(appId, manifest);
      if (live) setGroupy(yes);
    })();
    return () => {
      live = false;
    };
  }, [appId]);
  const [note, setNote] = React.useState<string | null>(null);
  const [wentBackTo, setWentBackTo] = React.useState<string | null>(null);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);

  const live = appId ? st.turns.find((x) => x.appId === appId && x.phase === 'working') ?? null : null;

  const refresh = React.useCallback(() => {
    if (mode === 'recent') engine.recent().then((r) => r && setRecent(r));
    else if (appId && mode === 'chat') engine.chat(appId).then((r) => r && setChat(r));
    else if (appId && mode === 'history')
      engine.historyFull(appId).then((r) => {
        if (!r) return;
        setHist(r.items);
        setWaiting(r.waiting);
      });
  }, [appId, mode]);

  React.useEffect(refresh, [refresh]);

  // Refresh when a turn for this app ends, or after Go back / New conversation.
  React.useEffect(
    () =>
      engine.onMessage((m) => {
        if (m.type === 'defaultRetried' && m.appId === appId) setTrying(false);
        if (['done', 'error', 'restored', 'newConversation', 'appCreated', 'summary', 'defaultRetried'].includes(m.type) && (m.appId === appId || (Array.isArray(m.apps) && m.apps.includes(appId)) || mode === 'recent')) {
          setTimeout(refresh, 100);
        }
      }),
    [appId, mode, refresh]
  );

  // Open: slide up (emphasizedDecelerate, medium). Close: slide down, then unmount.
  const y = useSharedValue(height);
  React.useEffect(() => {
    y.value = withTiming(0, { duration: tokens.motion.duration.long, easing: Easing.bezier(...tokens.motion.easing.emphasizedDecelerate) });
  }, [y]);
  const close = React.useCallback(() => {
    y.value = withTiming(height, { duration: tokens.motion.duration.medium, easing: Easing.bezier(...tokens.motion.easing.emphasizedAccelerate) }, (fin) => {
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

  // No confirm: Go back can itself be undone from the bar (INTERACTION 4.11).
  const goBack = (commit: string, time: number) => {
    if (!appId) return;
    h.tap();
    setWentBackTo(commit);
    engine.restoreTo(appId, commit, { from: from === undefined ? appId : from, kind: 'goBack', doneText: S.sheetWentBack(clock(time)) });
    setTimeout(close, 250);
  };

  // Remove (SPEC 4.4): not a revert; a normal turn that takes the feature out, with Undo.
  const remove = (it: engine.HistoryItem) => {
    if (!appId) return;
    h.tap();
    engine.askFor(appId, S.historyRemoveAsk(it.summary || it.message, it.commit), from === undefined ? appId : from);
    setTimeout(close, 250);
  };

  // Opened from the morning notification: scroll to last night's changes.
  const [nightY, setNightY] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (mode === 'history' && nightY != null) scroll.current?.scrollTo({ y: Math.max(0, nightY - 8), animated: true });
  }, [mode, nightY]);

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
    // The visual history (SPEC 4.4): every change as a card, newest first.
    const list = hist ?? [];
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
        <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.sm } : undefined}>
        {list.map((it, i) => (
          <View
            key={it.commit}
            style={grid ? { width: cardW } : undefined}
            onLayout={i === firstNight ? (e) => setNightY(e.nativeEvent.layout.y) : undefined}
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
              now={i === 0}
              onGoBack={i > 0 ? () => goBack(it.commit, it.time) : undefined}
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
    const lastCommit = [...turns].reverse().find((x) => x.kind === 'turn' && x.commit) as Extract<engine.ChatItem, { kind: 'turn' }> | undefined;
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
          return (
            <Turn
              key={it.requestId ?? `t${i}`}
              appId={appId}
              commit={it.commit ?? null}
              now={!live && it === lastCommit}
              dim={backIdx >= 0 && i > backIdx}
              time={it.t}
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
          <Turn appId={appId} commit={null} time={live.t} prompt={live.text} steps={live.steps} answer={live.answer} running onStop={() => engine.cancel(live.requestId)} />
        ) : null}
      </View>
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
            borderTopLeftRadius: t.radius[ui.sheet.radius],
            borderTopRightRadius: t.radius[ui.sheet.radius],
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
                {groupy ? <IconButton icon="account-plus" onPress={() => setInviting(true)} accessibilityLabel={S.groupInviteButton} /> : null}
                <Button title={S.history} variant="text" onPress={() => setMode('history')} />
                <Button title={S.sheetNewConversation} variant="text" onPress={() => setConfirmNew(true)} />
              </>
            ) : null}
          </View>
        </View>
        {/* One scroll view per mode: History opens at the newest change, never at the
            conversation's scroll position. */}
        <ScrollView
          key={mode}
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
      {inviting && appId ? <InviteSheet appId={appId} appName={name} onClose={() => setInviting(false)} /> : null}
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
  running,
  onStop,
  onGoBack,
}: {
  appId: string | null;
  commit: string | null;
  now?: boolean;
  dim?: boolean;
  time: number;
  prompt: string;
  steps: string[];
  answer: string;
  running?: boolean;
  onStop?: () => void;
  onGoBack?: () => void;
}) {
  const t = useTheme();
  const [open, setOpen] = React.useState(false);
  const pic = appId && commit && hasSnap(appId, commit) ? snapUri(appId, commit) : null;
  const summary = steps.length ? steps[steps.length - 1] : '';
  return (
    <View style={[styles.turn, { marginTop: t.space.lg, opacity: dim ? 0.45 : 1 }]}>
      {/* Rail node: the live wave, or the picture of the app after this turn. */}
      <View style={styles.node}>
        {running ? (
          <View style={[styles.liveNode, { backgroundColor: t.colors.surfaceContainerHigh }]}>
            <Wave width={28} height={16} amplitude={2} />
          </View>
        ) : (
          <Pressable
            disabled={!onGoBack}
            onPress={onGoBack}
            accessibilityRole={onGoBack ? 'button' : undefined}
            accessibilityLabel={onGoBack ? S.sheetGoBack : undefined}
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
          <Text style={{ color: t.colors.onPrimaryContainer }}>{prompt}</Text>
        </View>
        {answer ? <Text>{answer}</Text> : null}
        {running ? (
          steps.map((line, i) => (
            <Animated.View key={i} entering={stepIn} style={[styles.row, { gap: t.space.sm }]}>
              {i === steps.length - 1 ? <Wave width={16} height={12} amplitude={1.5} /> : <Icon name="check" size={16} color="primary" />}
              <Text variant="label" color="onSurfaceVariant" style={{ flex: 1 }}>
                {line}
              </Text>
            </Animated.View>
          ))
        ) : summary ? (
          <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" style={[styles.row, { gap: t.space.xs }]}>
            <Text variant="label" color="onSurfaceVariant" numberOfLines={1} style={{ flex: 1 }}>
              {steps.length > 1 ? steps.slice(1).join(' · ') : summary}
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
        <View style={[styles.row, { justifyContent: 'flex-start', gap: t.space.sm }]}>
          {running && onStop ? <Button title={S.stop} variant="tonal" onPress={onStop} /> : null}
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
  waiting: { alignItems: 'flex-start', gap: 4 },
});
