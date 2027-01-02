// Every app on home's sheet, and the answers above the keyboard (SPEC 3.5). Home says what is on it (kit
// AppSheet). The sheet they stand on is Stand.tsx.
//
// Every icon is mounted while home is quiet and stays. Opening moves one view.
import React from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, Image } from 'react-native';
import Animated, { ReduceMotion, scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { AppIcon, ItemCell, Text, WaveMark, bootCache, useHaptics, useTheme, type LauncherItem } from '@hatch/kit';
import type { AppSheetProps } from '../../../packages/kit/src/appSheet';
import { barGlass, useGlassOn } from '../glass/barGlass';
import { emit } from '../runtime/bus';
import { S } from '../strings';
import { columnsOf, foundFor, ready } from './apps';
import { seat } from './find';
import { SPRINGS, letterAt, letterScroll, listHeight, smooth, spring, stand, tiles, topFor, type Tiles } from './motion';
import { openInside, useInsideFound, type Inside } from './inside';
import { usePages } from './page';
import { useRoom } from './room';
import { HANDLE, SheetScroll } from './SheetScroll';
import Stand from './Stand';
import { useSheetInk } from './ink';
import { fieldTop, setPlaces, setSaid, sheetHeight, sheetMotion, sheetTop, useSaid, useSheetHeight, go } from './state';

/** The strip for the letters: as wide as the room beside the last column. */
const STRIP = 28;
/** Letters show when the list has at least this many. */
const LETTERS_FROM = 6;
const ROW = 56;
const PULLED = 'home.sheetPulled';

const move = (kind: readonly [number, number], calm: boolean) => {
  'worklet';
  return { ...spring(kind[0], kind[1], calm), reduceMotion: ReduceMotion.Never };
};

/** A home whose way of drawing an app fails keeps its list: Hatch draws it plainly until home is right again. */
class Drawn extends React.Component<{ item: LauncherItem; size: number; children: React.ReactNode; of: unknown }, { bad: unknown }> {
  state = { bad: null as unknown };
  static getDerivedStateFromError = () => ({ bad: true });
  componentDidCatch(e: Error) {
    console.warn(`[hatch] home could not draw ${this.props.item.label}: ${e.message}`);
  }
  componentDidUpdate(was: { of: unknown }) {
    if (this.state.bad && was.of !== this.props.of) this.setState({ bad: null });
  }
  render() {
    return this.state.bad ? <AppIcon item={this.props.item} look={{ size: this.props.size }} holdsFirstFrame={false} /> : this.props.children;
  }
}

type TileProps = { item: LauncherItem; apps: AppSheetProps; t: Tiles; x: number; y: number; on: boolean; calm: boolean; letter: number; dim: Dim };
type Dim = { on: SharedValue<number>; letter: SharedValue<number> };

const Tile = React.memo(function Tile({ item, apps, t, x, y, on, calm, letter, dim }: TileProps) {
  const px = useSharedValue(x);
  const py = useSharedValue(y);
  const a = useSharedValue(on ? 1 : 0);
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) return void (first.current = false);
    px.value = withSpring(x, move(SPRINGS.move, calm));
    py.value = withSpring(y, move(SPRINGS.move, calm));
    a.value = withSpring(on ? 1 : 0, move(on ? SPRINGS.in : SPRINGS.out, calm));
  }, [x, y, on]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({
    opacity: a.value * (dim.letter.value === letter ? 1 : 1 - 0.78 * dim.on.value),
    transform: [{ translateX: px.value - t.cell / 2 }, { translateY: py.value - t.icon / 2 }],
  }), [letter, t]);
  return (
    <Animated.View pointerEvents={on ? 'auto' : 'none'} style={[styles.tile, { width: t.cell, height: t.row }, style]} accessibilityElementsHidden={!on} importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}>
      <Cell item={item} apps={apps} t={t} />
    </Animated.View>
  );
});

function Cell({ item, apps, t }: { item: LauncherItem; apps: AppSheetProps; t: Tiles }) {
  const { ink } = useSheetInk();
  return (
    <ItemCell item={item} handlers={apps.handlers} style={t.one ? { width: t.cell, height: t.row, flexDirection: 'row', paddingHorizontal: 20, gap: 16 } : { width: t.cell, height: t.row, alignItems: 'center' }}>
      {(state) => {
        const drawn = (
          <Drawn item={item} size={t.icon} of={apps.renderItem}>
            {apps.renderItem(item, state)}
          </Drawn>
        );
        if (!t.one) return drawn;
        // One app a row: home's own icon, cut above its name, and the name beside it.
        return (
          <>
            <View style={{ width: t.icon, height: t.icon, overflow: 'hidden', alignItems: 'center' }}>{drawn}</View>
            <View style={{ flex: 1, height: t.icon, justifyContent: 'center' }}>
              <Text numberOfLines={1} importantForAccessibility="no" style={{ color: ink, fontSize: 15.5, lineHeight: 20, fontWeight: '500' }}>{item.label}</Text>
            </View>
          </>
        );
      }}
    </ItemCell>
  );
}

/** An answer above the field. `from`: where the same app stands in the list now, so it walks there instead of appearing. */
function Answer({ item, apps, t, x, y, on, i, calm, from, below, scroll }: { item: LauncherItem; apps: AppSheetProps; t: Tiles; x: number; y: number; on: boolean; i: number; calm: boolean; from: { x: number; y: number } | null; /** The field's top in the view they stand in. */ below: number; scroll: SharedValue<number> }) {
  const px = useSharedValue(x);
  const py = useSharedValue(y + 14);
  const a = useSharedValue(0);
  React.useEffect(() => {
    const { pill } = barGlass();
    const m = sheetMotion();
    scheduleOnUI(() => {
      'worklet';
      if (from && a.value === 0) {
        const above = sheetTop(m, pill) + from.y - scroll.value - fieldTop(pill);
        if (above < -t.icon && fieldTop(pill) + above > sheetTop(m, pill)) {
          px.value = from.x;
          py.value = below + above;
          a.value = 1;
        }
      }
      px.value = withSpring(x, move(SPRINGS.move, calm));
      py.value = withSpring(y, move(SPRINGS.move, calm));
      a.value = on ? withDelay(calm ? 0 : 12 * i, withSpring(1, move(SPRINGS.in, calm))) : withSpring(0, move(SPRINGS.out, calm));
    });
  }, [x, y, on]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ opacity: a.value, transform: [{ translateX: px.value - t.cell / 2 }, { translateY: py.value - t.icon / 2 }] }), [t]);
  return (
    <Animated.View pointerEvents={on ? 'auto' : 'none'} style={[styles.tile, { width: t.cell, height: t.row }, style]}>
      <Cell item={item} apps={apps} t={t} />
    </Animated.View>
  );
}

export default function AppGrid({ apps, filled, children }: { apps: AppSheetProps; filled: boolean; /** The page over them, if any. */ children: React.ReactNode }) {
  const theme = useTheme();
  const { ink } = useSheetInk();
  const h = useHaptics();
  const { width, height, fontScale, full, rest: restTop } = useRoom();
  const glass = useGlassOn();
  const stands = useSheetHeight();
  const { text: said, yours } = useSaid();
  // Under a page they wait, and nothing is searched.
  const paged = usePages().length > 0;
  const text = paged ? '' : said;
  const calm = useReducedMotion();
  const m = sheetMotion();
  const { pill } = barGlass();
  const t = React.useMemo(() => tiles(width, columnsOf(apps), apps.iconSize ?? 60, fontScale), [width, apps, fontScale]);
  const { columns } = t;
  const rowHeight = Math.round(ROW * Math.max(1, 1 + (fontScale - 1) * 0.54));

  // ---- what is on it ----------------------------------------------------
  useInsideFound();
  const found = foundFor(apps, text);
  const typed = found.verb !== null;
  const rested = React.useMemo(() => ready(apps), [apps, stands === 'rest']); // eslint-disable-line react-hooks/exhaustive-deps
  const seats = React.useRef(new Map<string, number>());
  const answers = React.useMemo(() => {
    const list = t.one ? (typed ? found.apps.slice(0, 4) : rested.slice(0, 3)) : typed ? seat(found.apps, columns, seats.current) : rested;
    seats.current = new Map(list.map((item, i) => [item.key, i % columns]));
    return list;
  }, [typed, found, rested, t.one, columns]);
  const place = stand(answers.length, found.wish ? 1 : found.inside.length, columns, t, rowHeight);
  const mine = React.useCallback((i: LauncherItem) => (apps.yours ? apps.yours(i) : i.type === 'mini'), [apps]);
  const list = yours ? apps.items.filter(mine) : apps.items;
  const spots = new Map(list.map((item, i) => [item.key, { x: t.side + t.cell * ((i % columns) + 0.5), y: t.first + Math.floor(i / columns) * t.row }]));

  // ---- where it stands --------------------------------------------------
  const at = { full: yours ? topFor(list.length, columns, t, restTop, full) : full, half: place.height, rest: restTop };
  React.useEffect(() => {
    if (!paged) setPlaces(at);
  }, [at.full, at.half, at.rest, paged]); // eslint-disable-line react-hooks/exhaustive-deps
  const lit = typed ? (found.apps.length ? [t.side + t.cell / 2, place.at[0].y + (t.one ? 0 : 8), t.one ? t.cell / 2 - 10 : Math.min(40, t.cell / 2 - 4), t.one ? t.row / 2 : t.foot / 2 + 21, 26] : [width / 2, place.rowAt[0] + rowHeight / 2, width / 2 - 18, rowHeight / 2, 22]) : null;
  React.useEffect(() => {
    const was = m.lit.value;
    if (!lit) return void (m.lit.value = withSpring([was[0], was[1], was[2], was[3], was[4], 0], move(SPRINGS.in, calm)));
    if (was[5] < 0.02) m.lit.value = [...lit, 0];
    m.lit.value = withSpring([...lit, 1], move(SPRINGS.lit, calm));
  }, [String(lit)]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the list ---------------------------------------------------------
  const scroller = useAnimatedRef<React.ComponentRef<typeof SheetScroll>>();
  const scroll = useSharedValue(0);
  useAnimatedReaction(
    () => (paged ? -1 : typed ? 0 : scroll.value),
    (y) => {
      if (y >= 0) m.scroll.value = y;
    },
    [paged, typed]
  );
  const view = restTop + 2 - full;
  const contentHeight = Math.max(view, listHeight(list.length, columns, t));
  // Down out of sight, the list goes back to its top.
  useAnimatedReaction(
    () => m.height.value === 0 && m.open.value === 0,
    (gone, was) => {
      if (!gone || was === null) return;
      scrollTo(scroller, 0, 0, false);
      scroll.value = 0;
    }
  );
  React.useEffect(() => {
    if (stands === 'full' && !paged) AccessibilityInfo.announceForAccessibility(S.sheetApps);
    if (stands !== 'rest') bootCache.set(PULLED, true);
    else setSaid({ yours: false });
    emit('sheet:height', stands);
  }, [stands]);

  // ---- letters along the edge -------------------------------------------
  const letterOf = apps.letterOf === undefined ? firstLetter : apps.letterOf;
  const letters = React.useMemo(() => {
    const rows = new Map<string, number>();
    if (letterOf) apps.items.forEach((item, i) => void (rows.has(letterOf(item)) || rows.set(letterOf(item), Math.floor(i / columns))));
    return { names: [...rows.keys()], rows: [...rows.values()] };
  }, [apps.items, letterOf, columns]);
  const index = React.useMemo(() => new Map(letters.names.map((l, i) => [l, i])), [letters]);
  const [letter, setLetter] = React.useState('');
  const dim: Dim = { on: useSharedValue(0), letter: useSharedValue(-1) };
  const goal = useSharedValue(-1);
  useAnimatedReaction(
    () => goal.value,
    (y) => {
      if (y >= 0) scrollTo(scroller, 0, y, false);
    }
  );
  const names = letters.names;
  const showLetter = (i: number) => {
    setLetter(names[i] ?? '');
    h.toggle();
  };
  const strip = full + 64;
  const stripEnd = restTop - 52;
  const max = contentHeight - view;
  const point = (y: number, fresh: boolean) => {
    'worklet';
    const i = letterAt(y, strip, stripEnd, names.length);
    const to = Math.max(full + 60, Math.min(restTop - 60, y));
    m.letterY.value = fresh ? to : withSpring(to, move([0.12, 1], calm));
    if (i === dim.letter.value && !fresh) return;
    dim.letter.value = i;
    if (fresh) goal.value = scroll.value;
    goal.value = withSpring(letterScroll(letters.rows[i], t.row, view, max), move(SPRINGS.list, calm));
    scheduleOnRN(showLetter, i);
  };
  const lettersOn = names.length >= LETTERS_FROM && stands === 'full' && !typed && !yours && !paged;
  const edge = usePanGesture({
    minDistance: 0,
    enabled: lettersOn,
    onBegin: (e) => {
      'worklet';
      point(e.absoluteY, true);
      dim.on.value = withSpring(1, move([0.24, 1], calm));
      m.letter.value = withSpring(1, move(SPRINGS.letter, calm));
    },
    onUpdate: (e) => {
      'worklet';
      point(e.absoluteY, false);
    },
    onFinalize: () => {
      'worklet';
      goal.value = -1;
      dim.on.value = withSpring(0, move([0.24, 1], calm));
      m.letter.value = withSpring(0, move(SPRINGS.letter, calm));
    },
  });

  // ---- a first hint: the glass gives a little ----------------------------
  React.useEffect(() => {
    if (!filled || calm || bootCache.get(PULLED)) return;
    const id = setTimeout(() => {
      if (sheetHeight() === 'rest') m.lift.value = withSequence(withSpring(9, move([0.36, 0.9], false)), withSpring(0, move([0.5, 0.7], false)));
    }, 900);
    return () => clearTimeout(id);
  }, [filled, calm, m]);

  // ---- styles -----------------------------------------------------------
  const shownList = useSharedValue(1);
  React.useEffect(() => {
    shownList.value = withSpring(typed ? 0 : 1, move(typed ? SPRINGS.out : SPRINGS.in, calm));
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const listStyle = useAnimatedStyle(() => ({ opacity: smooth(0, 0.4, m.open.value) * m.list.value * shownList.value * (1 - m.page.value) }));
  // Answers measure up from the field, in a view as high as the screen.
  const stood = useAnimatedStyle(() => ({ transform: [{ translateY: fieldTop(pill) - height - sheetTop(m, pill) }], opacity: smooth(0.35, 0.95, m.open.value) * (1 - m.list.value * shownList.value) * (1 - m.page.value) }), [height]);
  const litBox = React.useRef(lit ?? [0, 0, 40, 46, 26]);
  if (lit) litBox.current = lit;
  const litStyle = useAnimatedStyle(() => ({ opacity: m.lit.value[5], transform: [{ translateY: height + m.lit.value[1] - m.lit.value[3] }] }), [height]);
  const bubble = useAnimatedStyle(() => ({ opacity: Math.min(1, m.letter.value * 2), transform: [{ translateY: m.letterY.value - 33 }, { translateX: 70 * (1 - m.letter.value) }] }));

  const leaving = useLeaving(answers);
  const lettersAt = (
    <>
      {lettersOn ? (
        <GestureDetector gesture={edge}>
          <View collapsable={false} style={{ position: 'absolute', right: 0, width: STRIP, top: full + 40, bottom: height - restTop }} importantForAccessibility="no-hide-descendants" />
        </GestureDetector>
      ) : null}
      <Animated.View pointerEvents="none" style={[styles.bubble, glass ? null : { backgroundColor: theme.colors.surfaceContainerHighest }, bubble]}>
        <Text style={{ color: ink, fontSize: 28, lineHeight: 34, fontWeight: '600' }}>{letter}</Text>
      </Animated.View>
    </>
  );
  return (
    <Stand over={lettersAt}>
      {filled ? (
        <Animated.View pointerEvents={typed || paged || stands !== 'full' ? 'none' : 'auto'} importantForAccessibility={typed || paged || stands !== 'full' ? 'no-hide-descendants' : 'auto'} style={[{ height: view }, listStyle]}>
          <SheetScroll
            ref={scroller}
            y={scroll}
            height={view}
            length={contentHeight - HANDLE}
            contentContainerStyle={{ height: contentHeight - HANDLE }}
          >
            {apps.items.map((item) => {
              const spot = spots.get(item.key);
              return <Tile key={item.key} item={item} apps={apps} t={t} x={spot?.x ?? width / 2} y={(spot?.y ?? t.first) - HANDLE} on={!!spot} calm={calm} letter={letterOf ? index.get(letterOf(item)) ?? -1 : -1} dim={dim} />;
            })}
          </SheetScroll>
        </Animated.View>
      ) : null}
      <Animated.View pointerEvents={typed || (stands === 'half' && !paged) ? 'box-none' : 'none'} importantForAccessibility={typed || (stands === 'half' && !paged) ? 'auto' : 'no-hide-descendants'} style={[styles.answers, { height }, stood]}>
        {glass ? null : <Animated.View pointerEvents="none" style={[styles.lit, { left: litBox.current[0] - litBox.current[2], width: 2 * litBox.current[2], height: 2 * litBox.current[3], borderRadius: litBox.current[4], backgroundColor: theme.colors.surfaceContainerHighest }, litStyle]} />}
        {leaving.map(({ item, i, on }) => (
          <Answer key={item.key} item={item} apps={apps} t={t} x={on ? place.at[i].x : t.side + t.cell * ((i % columns) + 0.5)} y={height + (on ? place.at[i].y : -62)} on={on} i={i} calm={calm} from={typed && stands === 'full' ? spots.get(item.key) ?? null : null} below={height} scroll={scroll} />
        ))}
        {found.wish ? <WishRow wish={found.wish} top={height + place.rowAt[0]} height={rowHeight} /> : null}
        {found.wish ? null : found.inside.map((it, i) => <InsideRow key={`${it.package}/${it.id}/${it.user}`} it={it} top={height + place.rowAt[i]} height={rowHeight} />)}
        {/* Said aloud as it changes: what Enter will do. */}
        <Text accessibilityLiveRegion="polite" style={styles.aloud}>{found.verb ? `${found.verb} ${found.apps[0]?.label ?? found.inside[0]?.label ?? ''}` : ''}</Text>
      </Animated.View>
      {children}
    </Stand>
  );
}

const firstLetter = (item: LauncherItem) => {
  const c = item.label.trim().charAt(0).toLocaleUpperCase();
  return /\p{L}/u.test(c) ? c : '#';
};
/** Answers that are on their way out stay for the moment that takes. */
function useLeaving(answers: LauncherItem[]) {
  const was = React.useRef<{ item: LauncherItem; i: number }[]>([]);
  const [, again] = React.useReducer((n: number) => n + 1, 0);
  const now = answers.map((item, i) => ({ item, i, on: true }));
  const keys = new Set(answers.map((a) => a.key));
  const gone = was.current.filter((w) => !keys.has(w.item.key)).map((w) => ({ ...w, on: false }));
  React.useEffect(() => {
    was.current = [...now, ...gone];
    if (!gone.length) return;
    const id = setTimeout(() => {
      was.current = was.current.filter((w) => keys.has(w.item.key));
      again();
    }, 220);
    return () => clearTimeout(id);
  }, [answers]); // eslint-disable-line react-hooks/exhaustive-deps
  return [...now, ...gone];
}

function WishRow({ wish, top, height }: { wish: { title: string; detail: string }; top: number; height: number }) {
  const { ink, soft, quiet } = useSheetInk();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${wish.title}. ${wish.detail}`} onPress={() => emit('bar:enter', null)} style={[styles.row, { top, height }]}>
      <View style={[styles.mark, { backgroundColor: quiet }]}>
        <WaveMark width={28} height={20} color={ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: ink, fontSize: 15.5, lineHeight: 20, fontWeight: '500' }}>{wish.title}</Text>
        <Text numberOfLines={1} style={{ color: soft, fontSize: 13, lineHeight: 18 }}>{wish.detail}</Text>
      </View>
    </Pressable>
  );
}

/** Somebody or something inside another app, by the name that app gives it. */
function InsideRow({ it, top, height }: { it: Inside; top: number; height: number }) {
  const { ink, soft, quiet } = useSheetInk();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${it.label}, ${S.insideOf(it.app)}`} onPress={() => openInside(it) && go('rest')} style={[styles.row, { top, height }]}>
      {it.icon ? <Image source={{ uri: it.icon }} style={styles.mark} /> : <View style={[styles.mark, { backgroundColor: quiet }]} />}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: ink, fontSize: 15.5, lineHeight: 20, fontWeight: '500' }}>{it.label}</Text>
        <Text numberOfLines={1} style={{ color: soft, fontSize: 13, lineHeight: 18 }}>{S.insideOf(it.app)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', left: 0, top: 0 },
  row: { position: 'absolute', left: 28, right: 18, flexDirection: 'row', alignItems: 'center', gap: 16 },
  mark: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  bubble: { position: 'absolute', top: 0, right: 45, width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center' },
  answers: { position: 'absolute', left: 0, right: 0, top: 0 },
  lit: { position: 'absolute', top: 0 },
  aloud: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
