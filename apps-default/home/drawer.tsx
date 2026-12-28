// The app drawer (SPEC 3.2): the A-Z list of every app, searchable from the
// Hatch bar. It lives here, in home, not in the kit, so everything about how
// it looks and moves can be changed by asking (SPEC 0, the malleability rule):
// sorting, columns, the grab handle and how it closes. The letter strip is the
// kit's LetterScroller.
//
// Every open starts at the top of the list: once the drawer has closed the
// list scrolls back to its top, out of sight (justClosed in drawerPull.ts).
//
// Closing: drag the handle down, or drag the list down when it is at its top
// (drawerPull.ts decides when the drawer starts following; drawerMotion.ts
// how far it moves and where it settles). Back and Home close it too
// (index.tsx).
//
// Search: the field at the top acts like the Hatch bar (SearchField below).
// Opening the drawer focuses it with the keyboard up, so you can type an app
// name at once; dragging the list puts the keyboard away.
import React from 'react';
import { FlatList, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedScrollHandler, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, GestureStateManager, ScrollView as GestureScrollView, usePanGesture } from 'react-native-gesture-handler';
import { Icon, ItemCell, LetterScroller, Text, matchesQuery, useSwipeArea, useTheme, type ItemHandlers, type LauncherItem } from '@hatch/kit';
import { dragDistance, dragProgress } from './drawerMotion';
import { PULL_NEVER, PULL_START, justClosed, listFilled, listOffset, pullAnchor, pullVerdict } from './drawerPull';

const CLOSE_LABEL = 'Close apps'; // drawer.close.a11y

/** Show the letter scrubber when the list has more letters than this. */
const SCRUBBER_MIN_LETTERS = 6;
/** Height of the search field (dp). */
const FIELD_H = 48;
/** Height of the grab handle strip at the top (dp). */
const HANDLE_H = 28;
/** Width of the letter scrubber's strip on the right edge (dp); the icons keep clear of it. */
const SCRUBBER_W = 24;
/** Keep one screen of rows on either side so keyboard resizes lay out fewer views. */
const WINDOW_SCREENS = 3;

const compareLabels = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare;

/** Sort key and letter header (locale-aware). */
function letterOf(label: string): string {
  const c = label.trim().charAt(0).toLocaleUpperCase();
  return /[A-ZÀ-ɏ]/i.test(c) ? c.normalize('NFD').charAt(0) : '#';
}

/** While searching: exact, then prefix, then word-prefix matches first, so Enter opens the right one. */
function rank(label: string, q: string) {
  const l = label.toLocaleLowerCase();
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  if (l.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  return 3;
}

function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

export type HomeDrawerProps<T extends LauncherItem> = {
  /**
   * Fill the list after Home's first frame, or as soon as the drawer opens.
   * Optional: a customised home whose index.tsx predates it (updates merge per
   * file) leaves it out, and then the list is always filled.
   */
  prepared?: boolean;
  items: T[];
  /** Filter text (typed into the Hatch bar). */
  query: string;
  columns: number;
  renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
  handlers: ItemHandlers<T>;
  /** Drawn after the results while searching ("Make: ..."). */
  footer?: React.ReactNode;
  emptyText?: string;
  bottomInset: number;
  /** Drawer progress, 0 closed to 1 open (index.tsx springs it). */
  progress: SharedValue<number>;
  /** Window height in dp, for drawerMotion's curve. */
  height: number;
  /** A drag on the grab handle (any scroll position): dy down is positive. */
  onHandleDrag: (phase: 'move' | 'end', dy: number, vy: number) => void;
  /** A pull on the list at its top ended: `dist` dp down from where it started, `vy` dp/s. */
  onPullEnd: (dist: number, vy: number) => void;
  /**
   * The search field at the top. `open` focuses it with the keyboard up;
   * false puts its own keyboard away (never the Hatch bar's). Leave it out to
   * hide the field (index.tsx does while the person types in the Hatch bar).
   */
  search?: SearchFieldProps;
};

export function HomeDrawer<T extends LauncherItem>(props: HomeDrawerProps<T>) {
  const { items, query, columns, renderItem, handlers, footer, emptyText, bottomInset, progress, height, onHandleDrag, onPullEnd, search } = props;
  const t = useTheme();

  const prepared = listFilled(props.prepared);
  const sorted = React.useMemo(() => prepared ? [...items].sort((a, b) => compareLabels(a.label, b.label)) : [], [items, prepared]);
  const filtered = React.useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return sorted;
    const ranked: T[][] = [[], [], [], []];
    for (const item of sorted) {
      if (matchesQuery(item.label, q)) ranked[rank(item.label, q)].push(item);
    }
    return ranked.flat();
  }, [sorted, query]);

  const rows = React.useMemo(() => chunk(filtered, columns), [filtered, columns]);

  const list = React.useRef<FlatList<T[]>>(null);
  // Every letter there is, and the row its first app is in.
  const places = React.useMemo(() => {
    const rows = new Map<string, number>();
    filtered.forEach((it, i) => rows.has(letterOf(it.label)) || rows.set(letterOf(it.label), Math.floor(i / columns)));
    return rows;
  }, [filtered, columns]);
  const letters = React.useMemo(() => [...places.keys()], [places]);
  const handle = useSwipeArea(onHandleDrag);

  // ---- pull down at the top closes (drawerPull.ts) -----------------------
  // The list scrolls natively; this pan runs alongside it and only takes
  // over (manual activation) once the list is at its top and the finger
  // moves down.
  // The list's scroll offset twice: from the native scroll event on the UI
  // thread, and from the JS onScroll (lags while JS is busy, e.g. during a
  // fling). The pull rule reads listOffset(ui, js), never stale "at the top".
  const uiY = useSharedValue(0);
  const jsY = useSharedValue(0);
  const onScrollUI = useAnimatedScrollHandler({
    onScroll: (e) => {
      uiY.value = e.contentOffset.y;
    },
  });
  const touch = useSharedValue({ x0: 0, y0: 0, t0: 0, anchor: 0, moved: 0, from: 0 });
  const pan = usePanGesture({
    manualActivation: true,
    // An icon being long-pressed or dragged out keeps its touch.
    cancelsJSResponder: false,
    onTouchesDown: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (!f) return;
      touch.value = { x0: f.absoluteX, y0: f.absoluteY, t0: Date.now(), anchor: f.absoluteY, moved: 0, from: 0 };
    },
    onTouchesMove: (e) => {
      'worklet';
      if (e.numberOfTouches > 1) {
        GestureStateManager.fail(e.handlerTag);
        return;
      }
      const f = e.allTouches[0];
      if (!f) return;
      const s = touch.value;
      const moved = Math.max(s.moved, Math.hypot(f.absoluteX - s.x0, f.absoluteY - s.y0));
      const at = listOffset(uiY.value, jsY.value);
      const anchor = pullAnchor(at, f.absoluteY, s.anchor);
      touch.value = { ...s, anchor, moved };
      const v = pullVerdict(at, f.absoluteY, anchor, moved, Date.now() - s.t0);
      if (v === PULL_START) GestureStateManager.activate(e.handlerTag);
      else if (v === PULL_NEVER) GestureStateManager.fail(e.handlerTag);
    },
    onActivate: (e) => {
      'worklet';
      // Caught while it is still opening: carry on from where it is.
      touch.value = { ...touch.value, from: e.translationY - dragDistance(1 - progress.value, height) };
    },
    onUpdate: (e) => {
      'worklet';
      const dist = Math.max(0, e.translationY - touch.value.from);
      progress.value = 1 - dragProgress(dist, height);
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(onPullEnd, Math.max(0, e.translationY - touch.value.from), e.velocityY);
    },
  });

  // ---- the letter scrubber jumps the list (letterScrub.ts) ---------------
  // A row far down may not be laid out yet (the list renders in batches): then
  // the jump fails, so scroll to an estimate and try it once more after the
  // rows there have rendered.
  const pending = React.useRef<{ index: number; retried: boolean } | null>(null);
  const jump = React.useCallback((index: number) => list.current?.scrollToIndex({ index, animated: false }), []);
  const onLetter = (l: string) => {
    const index = places.get(l);
    if (index === undefined) return;
    pending.current = { index, retried: false };
    jump(index);
  };
  const onJumpFailed = React.useCallback(
    (info: { index: number; averageItemLength: number }) => {
      const p = pending.current;
      list.current?.scrollToOffset({ offset: info.index * info.averageItemLength, animated: false });
      if (!p || p.retried) return;
      p.retried = true;
      setTimeout(() => {
        if (pending.current === p) jump(p.index);
      }, 60);
    },
    [jump]
  );

  // ---- every open starts at the top -------------------------------------
  // Once the drawer is fully closed (off screen), the list goes back to its
  // top and its offsets to 0, so the next open shows the top of the list and a
  // pull there closes.
  const toTop = React.useCallback(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, []);
  useAnimatedReaction(
    () => progress.value,
    (p, prev) => {
      if (!justClosed(p, prev)) return;
      uiY.value = 0;
      jsY.value = 0;
      scheduleOnRN(toTop);
    }
  );

  return (
    <View collapsable={false} style={styles.fill}>
      <View
        style={{ height: HANDLE_H, alignItems: 'center', justifyContent: 'center' }}
        accessible
        accessibilityRole="button"
        accessibilityLabel={CLOSE_LABEL}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => onHandleDrag('end', height, 0)}
        {...handle}
      >
        <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: t.colors.onSurfaceVariant, opacity: 0.4 }} />
      </View>
      {search ? <SearchField {...search} /> : null}
      <GestureDetector gesture={pan}>
        <View collapsable={false} style={styles.fill}>
          <Animated.FlatList
            ref={list}
            data={rows}
            keyExtractor={(row, i) => row.map((r) => r.key).join(',') || String(i)}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onScrollBeginDrag={() => Keyboard.dismiss()}
            overScrollMode="never"
            windowSize={WINDOW_SCREENS}
            scrollEventThrottle={16}
            onScroll={onScrollUI}
            renderScrollComponent={(p) => (
              <GestureScrollView
                {...p}
                onScroll={(e) => {
                  p.onScroll?.(e);
                  jsY.value = e.nativeEvent.contentOffset.y;
                }}
                simultaneousWith={pan}
              />
            )}
            renderItem={({ item: row }) => (
              <View style={{ flexDirection: 'row', paddingLeft: t.space.sm, paddingRight: SCRUBBER_W - t.space.xs, paddingVertical: t.space.sm }}>
                {row.map((item) => (
                  <ItemCell key={item.key} item={item} handlers={handlers} style={{ flex: 1, alignItems: 'center' }}>
                    {(state) => renderItem(item, state)}
                  </ItemCell>
                ))}
                {Array.from({ length: columns - row.length }, (_, i) => (
                  <View key={i} style={{ flex: 1 }} />
                ))}
              </View>
            )}
            ListEmptyComponent={emptyText ? <Text color="onSurfaceVariant" style={{ padding: t.space.lg, textAlign: 'center' }}>{emptyText}</Text> : undefined}
            ListFooterComponent={<View style={{ paddingBottom: bottomInset }}>{footer}</View>}
            onScrollToIndexFailed={onJumpFailed}
          />
        </View>
      </GestureDetector>
      {!query.trim() && letters.length > SCRUBBER_MIN_LETTERS ? (
        <LetterScroller letters={letters} onLetter={onLetter} top={HANDLE_H + (search ? FIELD_H + t.space.sm : 0)} bottomInset={bottomInset} />
      ) : null}
    </View>
  );
}

type SearchFieldProps = {
  open: boolean;
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  placeholder: string;
  clearLabel: string;
};

/**
 * The drawer's search field. It works like the Hatch bar: apps filter as you
 * type, and Enter opens the best match or else sends the words to Hatch
 * (index.tsx). `open` focuses it; closing puts away only its own keyboard, so
 * typing in the Hatch bar is never interrupted.
 */
function SearchField({ open, value, onChange, onSubmit, placeholder, clearLabel }: SearchFieldProps) {
  const t = useTheme();
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  React.useEffect(() => {
    if (open) {
      // Already focused (a personalised home that focuses it early, during the
      // swipe): leave it, so the keyboard is not asked for twice.
      const id = setTimeout(() => {
        if (!input.current?.isFocused()) input.current?.focus();
      }, 60);
      return () => clearTimeout(id);
    }
    if (input.current?.isFocused()) {
      input.current.blur();
      Keyboard.dismiss();
    }
    return undefined;
  }, [open]);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: t.space.lg,
        marginBottom: t.space.sm,
        paddingLeft: t.space.lg,
        paddingRight: t.space.xs,
        minHeight: FIELD_H,
        borderRadius: 999,
        backgroundColor: t.colors.surfaceContainerHigh,
      }}
    >
      <Icon name="magnify" size={22} color="onSurfaceVariant" />
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={t.colors.onSurfaceVariant}
        returnKeyType="go"
        autoCorrect={false}
        autoCapitalize="none"
        selectionColor={t.colors.primary}
        style={{ flex: 1, color: t.colors.onSurface, fontSize: t.type.body.fontSize, paddingHorizontal: t.space.md, paddingVertical: t.space.sm }}
      />
      {value ? (
        <Pressable
          onPress={() => onChange('')}
          accessibilityRole="button"
          accessibilityLabel={clearLabel}
          style={{ width: FIELD_H, height: FIELD_H, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="close" size={20} color="onSurfaceVariant" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
