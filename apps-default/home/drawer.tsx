// The app drawer (SPEC 3.2): the A-Z list of every app, searchable from the
// Hatch bar. It lives here, in home, not in the kit, so everything about how
// it looks and moves can be changed by asking (SPEC 0, the malleability rule):
// sorting and letter headers, columns, the grab handle, the letter scrubber,
// and how it closes.
//
// Every open starts at the top of the list: once the drawer has closed the
// list scrolls back to its top, out of sight (justClosed in drawerPull.ts).
//
// Closing: drag the handle down, or drag the list down when it is at its top
// (drawerPull.ts decides when the drawer starts following; drawerMotion.ts
// how far it moves and where it settles). Back and Home close it too
// (index.tsx).
import React from 'react';
import { SectionList, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedScrollHandler, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, GestureStateManager, ScrollView as GestureScrollView, usePanGesture } from 'react-native-gesture-handler';
import { ItemCell, LetterScroller, Text, matchesQuery, useSwipeArea, useTheme, type ItemHandlers, type LauncherItem } from '@hatch/kit';
import { dragProgress } from './drawerMotion';
import { PULL_NEVER, PULL_START, justClosed, listOffset, pullAnchor, pullVerdict } from './drawerPull';

/** The list, with its scroll offset also read on the UI thread (useAnimatedScrollHandler). */
const AnimatedSectionList = Animated.createAnimatedComponent(SectionList) as unknown as typeof SectionList;

/** Show the letter scrubber when the list has more letters than this. */
const SCRUBBER_MIN_LETTERS = 6;
/** Height of the grab handle strip at the top (dp). */
const HANDLE_H = 28;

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
};

export function HomeDrawer<T extends LauncherItem>(props: HomeDrawerProps<T>) {
  const { items, query, columns, renderItem, handlers, footer, emptyText, bottomInset, progress, height, onHandleDrag, onPullEnd } = props;
  const t = useTheme();

  const filtered = React.useMemo(() => {
    const list = items.filter((i) => matchesQuery(i.label, query));
    list.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    if (query.trim()) {
      const q = query.trim().toLocaleLowerCase();
      list.sort((a, b) => rank(a.label, q) - rank(b.label, q));
    }
    return list;
  }, [items, query]);

  const sections = React.useMemo(() => {
    if (query.trim()) return [{ title: '', data: chunk(filtered, columns) }];
    const by = new Map<string, T[]>();
    for (const it of filtered) {
      const k = letterOf(it.label);
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(it);
    }
    return [...by.entries()].map(([title, list]) => ({ title, data: chunk(list, columns) }));
  }, [filtered, query, columns]);

  const list = React.useRef<SectionList<T[]>>(null);
  const letters = sections.map((s) => s.title).filter(Boolean);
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
      touch.value = { ...touch.value, from: e.translationY };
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

  // ---- every open starts at the top -------------------------------------
  // Once the drawer is fully closed (off screen), the list goes back to its
  // top and its offsets to 0, so the next open shows the top of the list and a
  // pull there closes.
  const toTop = React.useCallback(() => {
    list.current?.getScrollResponder()?.scrollTo({ x: 0, y: 0, animated: false });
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
    <View style={styles.fill}>
      <View style={{ height: HANDLE_H, alignItems: 'center', justifyContent: 'center' }} {...handle}>
        <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: t.colors.onSurfaceVariant, opacity: 0.4 }} />
      </View>
      <GestureDetector gesture={pan}>
        <View style={styles.fill}>
          <AnimatedSectionList
            ref={list}
            sections={sections}
            keyExtractor={(row, i) => row.map((r) => r.key).join(',') || String(i)}
            stickySectionHeadersEnabled={false}
            keyboardShouldPersistTaps="handled"
            overScrollMode="never"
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
            renderSectionHeader={({ section }) =>
              section.title ? (
                <Text variant="label" style={{ color: t.colors.primary, paddingHorizontal: t.space.lg, paddingTop: t.space.md, paddingBottom: t.space.xs }}>
                  {section.title}
                </Text>
              ) : null
            }
            renderItem={({ item: row }) => (
              <View style={{ flexDirection: 'row', paddingHorizontal: t.space.sm, paddingVertical: t.space.sm }}>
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
            onScrollToIndexFailed={() => {}}
          />
        </View>
      </GestureDetector>
      {!query.trim() && letters.length > SCRUBBER_MIN_LETTERS ? (
        <LetterScroller
          letters={letters}
          onLetter={(l) => {
            const idx = sections.findIndex((s) => s.title === l);
            if (idx >= 0) list.current?.scrollToLocation({ sectionIndex: idx, itemIndex: 0, animated: false, viewOffset: 0 });
          }}
          bottomInset={bottomInset}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
