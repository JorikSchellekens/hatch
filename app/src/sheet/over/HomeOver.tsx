// The menu, the open folder and the icon in the hand, over everything on home (HomeHost). Home says what they hold
// (packages/kit/src/homeOver.tsx); how they look and move is here. Numbers: design/next/tokens.json.
import React from 'react';
import { AccessibilityInfo, Image, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, ItemCell, Text, useHaptics, useTheme } from '@hatch/kit';
import { HoldDrag, hand, holdAgain, holdOver, holdTaken, homeOver, overStore, useOverStore, type FolderThing, type Lift, type OverFolder, type OverMenu, type OverRow } from '../../../../packages/kit/src/homeOver';
import Glass from '../../glass/Glass';
import { frosted, glassFrosting, useStage } from '../../glass/stage';
import { S } from '../../strings';
import { SHEET, mix, smooth, spring } from '../motion';
import { useRoom } from '../room';
import { useSheetInk } from '../ink';
import { FOLDER, MENU, folderAt, folderBox, inside, menuAt, menuBox, previewAt, rowIn, seatAt, type Box } from './place';
import '../settings';
import { barTouched } from '../../glass/barGlass';
import { NO_LIT, NO_RUN, NO_TOUCH, overMotion, setOver } from './state';
import WallInk from './WallInk';
import { bringBack, askName } from './asks';

const go = (to: number, response: number, ratio: number, calm: boolean, done?: () => void) => {
  'worklet';
  return withSpring(to, { ...spring(response, ratio, calm), reduceMotion: ReduceMotion.Never }, (finished) => {
    'worklet';
    if (finished) done?.();
  });
};
/** On its way out something takes no touches, and it is gone after this even if its movement was cut off. */
const OUT_MS = 900;
const inCase = (fn: () => void) => {
  const id = setTimeout(fn, OUT_MS);
  return () => clearTimeout(id);
};
/** Keeps what was there while it goes away. */
function useKept<T>(now: T | null): [T | null, () => void] {
  const [kept, keep] = React.useState(now);
  if (now && now !== kept) keep(now);
  const latest = React.useRef(now);
  latest.current = now;
  const [drop] = React.useState(() => () => {
    if (!latest.current) keep(null);
  });
  return [now ?? kept, drop];
}

export default function HomeOver() {
  const { menu, folder, lift } = useOverStore();
  const m = overMotion();
  const calm = useReducedMotion();
  const [shownMenu, dropMenu] = useKept(menu);
  const [shownFolder, dropFolder] = useKept(folder);
  React.useEffect(() => {
    overStore.setHost(true);
    overStore.setBringBack(bringBack);
    overStore.setAsker(askName);
    return () => overStore.setHost(false);
  }, []);
  const menuOn = !!menu;
  React.useEffect(() => {
    if (!shownMenu) return;
    m.menu.value = menuOn ? go(1, 0.36, 0.78, calm) : go(0, 0.36, 1, calm, () => {
      'worklet';
      scheduleOnRN(dropMenu);
    });
    return menuOn ? undefined : inCase(dropMenu);
  }, [menuOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const folderOn = !!folder;
  const [shut] = React.useState(() => () => {
    dropFolder();
    overStore.shut();
  });
  React.useEffect(() => {
    if (!shownFolder) return;
    m.folder.value = folderOn ? go(1, 0.42, 0.82, calm) : go(0, 0.34, 1, calm, () => {
      'worklet';
      scheduleOnRN(shut);
    });
    return folderOn ? undefined : inCase(shut);
  }, [folderOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const any = !!(shownMenu || shownFolder);
  React.useEffect(() => {
    setOver(any);
    // Icons may have moved since the glass last looked at home. If none did, this costs nothing.
    if (any) barTouched();
  }, [any]);
  React.useEffect(() => () => setOver(false), []);
  if (!any && !lift) return <WallInk />;
  return (
    <>
      <WallInk />
      <HoldDrag style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: menuOn || folderOn ? 'auto' : 'none' }}>
        {shownFolder ? <OpenFolder folder={shownFolder} live={folderOn} /> : null}
        {shownMenu ? <Behind menu={shownMenu} live={menuOn} lift={lift} /> : null}
        {shownMenu ? <Menu menu={shownMenu} live={menuOn} /> : null}
      </HoldDrag>
      {lift ? <InHand key={lift.thing.key} lift={lift} /> : null}
    </>
  );
}

/** Beside the menu: a tap puts it away, a finger back on the lifted icon takes it along. It stays as long as the menu is seen: a press that began on it ends on it. */
function Behind({ menu, live, lift }: { menu: OverMenu; live: boolean; lift: Lift | null }) {
  const again = React.useRef(false);
  return (
    <View
      pointerEvents={live ? 'auto' : 'none'}
      accessible={live}
      accessibilityRole="button"
      accessibilityLabel={S.close}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={menu.onClose}
      style={StyleSheet.absoluteFill}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: GestureResponderEvent) => {
        const { pageX: x, pageY: y } = e.nativeEvent;
        again.current = !!lift && Math.hypot(x - menu.x, y - menu.y) < 44;
        if (again.current) holdAgain({ x, y });
      }}
      onResponderRelease={() => {
        if (holdTaken()) return;
        if (again.current) holdOver();
        menu.onClose();
      }}
    />
  );
}

// ---- the glass --------------------------------------------------------------------------------------

/** One piece of Hatch's glass, or its solid twin where there is no glass. `box` moves on the UI thread. */
function Pane({ box, shown, power = 2 }: { box: SharedValue<Box>; shown: SharedValue<number>; power?: number }) {
  const stage = useStage();
  const t = useTheme();
  const style = useAnimatedStyle(() => ({ opacity: shown.value }));
  const solid = useAnimatedStyle(() => {
    const { x, y, width, height, radius } = box.value;
    return { width, height, borderRadius: radius, transform: [{ translateX: x - width / 2 }, { translateY: y - height / 2 }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      {stage ? <Clear box={box} stage={stage} power={power} /> : <Animated.View style={[styles.solid, { backgroundColor: t.colors.surfaceContainerHigh, borderColor: t.colors.outlineVariant }, solid]} />}
    </Animated.View>
  );
}
function Clear({ box, stage, power }: { box: SharedValue<Box>; stage: NonNullable<ReturnType<typeof useStage>>; power: number }) {
  const { backdrop, light, colours } = stage;
  const more = glassFrosting();
  const none = useSharedValue(0);
  const [touch, run, lit] = [useSharedValue(NO_TOUCH), useSharedValue(NO_RUN), useSharedValue(NO_LIT)];
  const tint = useDerivedValue(() => [frosted(Math.min(0.93, stage.tint + 0.05), more.value), frosted(stage.tint, more.value)], [stage.tint]);
  const sheet = useDerivedValue(() => {
    const { x, y, width, height, radius } = box.value;
    return [x, y, width, height, radius, power, 1];
  }, [power]);
  return <Glass {...backdrop} light={light} colours={colours} motion={{ sheet, focus: none, full: none, tint, touch, run, lit }} />;
}

// ---- the menu ---------------------------------------------------------------------------------------

function Menu({ menu, live }: { menu: OverMenu; live: boolean }) {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { press } = useSheetInk();
  const m = overMotion();
  const h = useHaptics();
  const { x, y, rows } = menu;
  const two = rows.map((r) => !!r.detail).join();
  const at = React.useMemo(
    () => menuAt({ x, y }, rows.map((r) => !!r.detail), fontScale, { width, height, head: insets.top + 8, foot: insets.bottom + 60 }),
    [x, y, two, fontScale, width, height, insets.top, insets.bottom] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const box = useDerivedValue(() => menuBox({ x, y }, at, m.menu.value), [x, y, at]);
  const shown = useDerivedValue(() => smooth(0, 0.06, m.menu.value));
  const words = useAnimatedStyle(() => ({ transform: [{ translateX: box.value.x - at.width / 2 }, { translateY: box.value.y - at.height / 2 }] }), [at]);

  // One finger over the rows: the one under it is lit, letting go chooses it.
  const [lit, setLit] = React.useState(-1);
  const strip = useSharedValue(0);
  const seen = useSharedValue(0);
  const tops = React.useMemo(() => at.heights.reduce<number[]>((all, _, i) => [...all, i ? all[i - 1] + at.heights[i - 1] : MENU.pad], []), [at]);
  const light = (i: number) => {
    if (i === lit) return;
    if (i >= 0) {
      strip.value = lit < 0 ? tops[i] : withSpring(tops[i], spring(0.22, 0.9));
      if (lit >= 0) h.toggle();
    }
    seen.value = withSpring(i < 0 ? 0 : 1, spring(0.2, 1));
    setLit(i);
  };
  const rowAt = (e: GestureResponderEvent) => {
    const dx = e.nativeEvent.pageX - at.left;
    const dy = e.nativeEvent.pageY - at.top;
    if (dx < 0 || dx > at.width) return -1;
    const i = tops.findIndex((top, j) => dy >= top && dy < top + at.heights[j]);
    return i >= 0 && !rows[i].off ? i : -1;
  };
  const choose = (row: OverRow) => {
    h.tap();
    row.onPress();
  };
  const strips = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateY: strip.value }] }));

  const first = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useEffect(() => {
    if (live && first.current) AccessibilityInfo.sendAccessibilityEvent(first.current, 'focus');
  }, [live]);
  const list = rows.map((row, i) => (
    <Row key={`${row.icon}${row.label}`} ref={i ? undefined : first} row={row} height={at.heights[i]} from={at.up ? rows.length - 1 - i : i} onPress={() => choose(row)} />
  ));
  return (
    <View collapsable={false} pointerEvents={live ? 'box-none' : 'none'} style={StyleSheet.absoluteFill}>
      <Pane box={box} shown={shown} />
      <Animated.View
        accessibilityRole="menu"
        accessibilityLabel={menu.title}
        accessibilityViewIsModal
        onAccessibilityEscape={menu.onClose}
        style={[styles.menu, { width: at.width, height: at.height }, words]}
        // Rows that all fit are chosen by one sliding finger; a list that scrolls takes plain taps.
        onStartShouldSetResponderCapture={() => !at.scrolls}
        onResponderGrant={(e) => light(rowAt(e))}
        onResponderMove={(e) => light(rowAt(e))}
        onResponderRelease={(e) => {
          const i = rowAt(e);
          light(-1);
          if (i >= 0) choose(rows[i]);
        }}
        onResponderTerminate={() => light(-1)}
      >
        <Animated.View pointerEvents="none" style={[styles.lit, { height: (at.heights[Math.max(0, lit)] ?? MENU.row) - 2, backgroundColor: press }, strips]} />
        {at.scrolls ? <ScrollView contentContainerStyle={styles.rows}>{list}</ScrollView> : <View style={styles.rows}>{list}</View>}
      </Animated.View>
    </View>
  );
}
function Row({ ref, row, height, from, onPress }: { ref?: React.Ref<React.ComponentRef<typeof View>>; row: OverRow; height: number; from: number; onPress: () => void }) {
  const { ink, soft, remove } = useSheetInk();
  const { fontScale } = useWindowDimensions();
  const m = overMotion();
  const style = useAnimatedStyle(() => ({ opacity: rowIn(m.menu.value, from) }), [from]);
  const color = row.remove ? remove : ink;
  return (
    <Animated.View style={style}>
      <Pressable ref={ref} disabled={row.off} accessibilityRole="menuitem" accessibilityState={{ disabled: !!row.off }} onPress={onPress} style={[styles.row, { height, opacity: row.off ? 0.55 : 1 }]}>
        {row.image ? <Image source={{ uri: row.image }} style={styles.image} /> : <Icon name={row.icon} size={20 * Math.min(1.4, fontScale)} color={color as never} />}
        <View style={styles.fill}>
          <Text numberOfLines={1} style={[styles.word, { color }]}>{row.label}</Text>
          {row.detail ? <Text numberOfLines={2} style={[styles.detail, { color: soft }]}>{row.detail}</Text> : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

// ---- an open folder ---------------------------------------------------------------------------------

function OpenFolder({ folder, live }: { folder: OverFolder; live: boolean }) {
  const room = useRoom();
  const insets = useSafeAreaInsets();
  const m = overMotion();
  const { ink } = useSheetInk();
  const { x, y, size, items } = folder;
  // Between the status bar and the dock's foot, clear of the field.
  const at = React.useMemo(
    () => folderAt({ x, y }, items.length, { width: room.width, height: room.height, head: insets.top + 26, foot: room.height - room.rest + 14 }),
    [x, y, items.length, room.width, room.height, room.rest, insets.top]
  );
  const latest = React.useRef(folder);
  latest.current = folder;
  // Dragged out past its edge: it closes and the icon goes on over home.
  const away = React.useRef(false);
  React.useEffect(() => {
    if (live) away.current = false;
  }, [live]);
  const [handlers] = React.useState(() => ({
    onPress: (i: FolderThing) => latest.current.onPress(i),
    onLongPress: (i: FolderThing, rect: { x: number; y: number; width: number }) => latest.current.onHold(i, { x: rect.x + rect.width / 2, y: rect.y + 34 }),
    onDragStart: (i: FolderThing, p: { x: number; y: number }) => latest.current.onDragStart(i, p),
    onDragMove: (i: FolderThing, p: { x: number; y: number }) => {
      if (!away.current) {
        if (inside(p, box.current, 14)) return;
        away.current = true;
        latest.current.onClose();
      }
      latest.current.onDragMove(i, p);
    },
    onDragEnd: (i: FolderThing, p: { x: number; y: number }) => latest.current.onDragEnd(i, p),
    onDragCancel: (i: FolderThing) => latest.current.onDragCancel(i),
    onSwipe: (phase: 'move' | 'end', dy: number, vy: number) => {
      if (phase === 'end' && (dy > 60 || vy > 500)) latest.current.onClose();
    },
  }));
  const box = React.useRef(at);
  box.current = at;
  const pane = useDerivedValue(() => folderBox({ x, y }, at, size, m.folder.value), [x, y, at, size]);
  const shown = useDerivedValue(() => smooth(0, 0.1, m.folder.value));
  const top = useAnimatedStyle(() => ({ opacity: smooth(0.55, 0.95, m.folder.value), transform: [{ translateX: pane.value.x - at.width / 2 }, { translateY: pane.value.y - pane.value.height / 2 }] }), [at]);
  const start = React.useRef(0);
  const cells = items.map((item, i) => <Seat key={item.key} item={item} i={i} folder={folder} at={at} handlers={handlers} />);
  return (
    <View pointerEvents={live ? 'auto' : 'none'} accessibilityViewIsModal onAccessibilityEscape={folder.onClose} style={StyleSheet.absoluteFill}>
      <Pressable accessibilityRole="button" accessibilityLabel={S.close} onPress={folder.onClose} style={StyleSheet.absoluteFill} />
      <Pane box={pane} shown={shown} power={SHEET.power} />
      {/* The folder's own ground: a tap beside an icon stays here, a swipe down closes it. */}
      <View
        style={{ position: 'absolute', left: at.x - at.width / 2, top: at.y - at.height / 2, width: at.width, height: at.height }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => void (start.current = e.nativeEvent.pageY)}
        onResponderRelease={(e) => void (e.nativeEvent.pageY - start.current > 60 && folder.onClose())}
      />
      {at.scrolls ? (
        <View style={{ position: 'absolute', left: at.x - at.width / 2, top: at.y - at.height / 2 + FOLDER.head, width: at.width, height: at.height - FOLDER.head, overflow: 'hidden' }}>
          <ScrollView contentContainerStyle={{ height: Math.ceil(items.length / 3) * FOLDER.row + FOLDER.foot }}>
            <View style={{ position: 'absolute', left: at.width / 2 - at.x, top: at.height / 2 - at.y - FOLDER.head }}>{cells}</View>
          </ScrollView>
        </View>
      ) : (
        cells
      )}
      <Animated.View style={[styles.title, { width: at.width }, top]}>
        <Pressable accessibilityRole="button" accessibilityLabel={S.folderRename(folder.name)} disabled={!folder.onRename} onPress={folder.onRename} style={styles.name}>
          <Text numberOfLines={1} style={[styles.nameWord, { color: ink }]}>{folder.name}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}
const CELL = { width: FOLDER.step, height: FOLDER.row } as const;
function Seat({ item, i, folder, at, handlers }: { item: FolderThing; i: number; folder: OverFolder; at: { x: number; y: number; width: number; height: number }; handlers: React.ComponentProps<typeof ItemCell<FolderThing>>['handlers'] }) {
  const m = overMotion();
  const { ink } = useSheetInk();
  const { lift } = useOverStore();
  const { x, y, size } = folder;
  const seat = seatAt(i, at.width);
  const sx = at.x - at.width / 2 + seat.x;
  const sy = at.y - at.height / 2 + seat.y;
  const style = useAnimatedStyle(() => {
    const e = m.folder.value;
    const p = previewAt(i, size);
    return { opacity: i > 3 ? smooth(0.15, 0.6, e) : smooth(0, 0.1, e), transform: [{ translateX: mix(x + p.x, sx, e) - CELL.width / 2 }, { translateY: mix(y + p.y, sy, e) - 34 }, { scale: mix(p.scale, 1, e) }] };
  }, [i, size, x, y, sx, sy]);
  const word = useAnimatedStyle(() => ({ opacity: smooth(0.55, 0.95, m.folder.value) }));
  const out = lift?.thing.key === item.key;
  return (
    <Animated.View style={[styles.seat, CELL, { transformOrigin: [CELL.width / 2, 34, 0] }, style]}>
      <ItemCell item={item} handlers={handlers} style={[CELL, styles.center, { paddingTop: 34 - size / 2, opacity: out ? 0 : 1 }]}>
        {(state) => (
          <View accessible accessibilityRole="button" accessibilityLabel={item.label} style={[styles.center, { transform: [{ scale: state.pressed ? 0.915 : 1 }] }]}>
            {folder.draw(item)}
            <Animated.View style={word}>
              <Text numberOfLines={1} style={[styles.under, { color: ink, maxWidth: CELL.width - 4 }]}>{item.label}</Text>
            </Animated.View>
          </View>
        )}
      </ItemCell>
    </Animated.View>
  );
}

// ---- the icon in the hand ---------------------------------------------------------------------------

function InHand({ lift }: { lift: Lift }) {
  const { thing, stage, small, to } = lift;
  const calm = useReducedMotion();
  const x = useSharedValue(thing.x);
  const y = useSharedValue(thing.y);
  const up = useSharedValue(0);
  const scale = useSharedValue(1);
  /** From the finger to the middle of the icon. */
  const off = useSharedValue({ x: 0, y: 0, on: false });
  const goal = useSharedValue<{ x: number; y: number; scale: number } | null>(null);
  const { hold, finger } = hand();
  React.useEffect(() => {
    const { x: tx, y: ty } = thing;
    const next = stage === 'land' ? to : null;
    scheduleOnUI(() => {
      'worklet';
      goal.value = next;
      up.value = next ? go(0, 0.26, 1, calm) : go(1, 0.26, 0.62, calm);
      if (next) {
        off.value = { ...off.value, on: false };
        x.value = go(next.x, 0.34, 1, calm);
        y.value = go(next.y, 0.34, 1, calm);
        scale.value = go(next.scale, 0.28, 1, calm);
      } else if (stage === 'drag') off.value = { x: tx - hold.value.x, y: ty - hold.value.y, on: true };
    });
  }, [stage, to]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (stage !== 'land') scale.value = go(small ? 0.56 : 1, 0.28, 0.82, calm);
  }, [small]); // eslint-disable-line react-hooks/exhaustive-deps
  useAnimatedReaction(
    () => (off.value.on ? [finger.value.x + off.value.x, finger.value.y + off.value.y] : null),
    (p, was) => {
      if (!p || (was && p[0] === was[0] && p[1] === was[1])) return;
      x.value = go(p[0], 0.075, 1, false);
      y.value = go(p[1], 0.075, 1, false);
    }
  );
  const [there] = React.useState(() => () => overStore.landed(thing.key));
  useAnimatedReaction(
    () => {
      const g = goal.value;
      return !!g && Math.hypot(x.value - g.x, y.value - g.y) < 0.5 && Math.abs(up.value) < 0.02 && Math.abs(scale.value - g.scale) < 0.01;
    },
    (done, was) => {
      if (done && !was) scheduleOnRN(there);
    }
  );
  const width = thing.width ?? thing.size;
  const height = thing.height ?? thing.size;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - width / 2 }, { translateY: y.value - height / 2 }, { scale: scale.value * (1 + (thing.width ? 0.03 : 0.13) * up.value) }] }), [width, height]);
  return (
    <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[styles.hand, { width, height }, style]}>
      {thing.draw()}
    </Animated.View>
  );
}

// ---- what was just done, and the way back --------------------------------------------------------------

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center' },
  solid: { position: 'absolute', left: 0, top: 0, borderWidth: StyleSheet.hairlineWidth },
  menu: { position: 'absolute', left: 0, top: 0, borderRadius: MENU.radius, overflow: 'hidden' },
  rows: { paddingVertical: MENU.pad },
  lit: { position: 'absolute', left: MENU.pad, right: MENU.pad, top: 1, borderRadius: MENU.radius - MENU.pad },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18, paddingRight: 14 },
  image: { width: 20, height: 20 },
  word: { fontSize: 15.5, lineHeight: 20, fontWeight: '500' },
  detail: { fontSize: 13, lineHeight: 17 },
  strong: { fontWeight: '600' },
  title: { position: 'absolute', left: 0, top: 0, alignItems: 'center' },
  name: { marginTop: 8, height: 48, minWidth: 120, maxWidth: 280, justifyContent: 'center', paddingHorizontal: 14 },
  nameWord: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
  seat: { position: 'absolute', left: 0, top: 0 },
  under: { marginTop: 5, fontSize: 12, lineHeight: 16, fontWeight: '500', textAlign: 'center' },
  hand: { position: 'absolute', left: 0, top: 0 },
  undo: { minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
});
