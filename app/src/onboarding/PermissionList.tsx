// The permissions step's list (SPEC 5, onboarding screen 5). One row per
// permission: a glyph on a tonal tile, the name, a one-line reason, and the
// state on the right: nothing (to do), a turning ring (its system screen
// is up now), or a filled tick that pops in (done). Rows sit on one
// surfaceContainerLow card that scrolls when the phone is short, and the row in
// progress scrolls into view. Motion runs on the UI thread (Reanimated).
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, tokens, useTheme } from '@hatch/kit';
import { PERM_ITEMS, splitLabel, type PermId, type PermItem } from './permissions';
import { O } from './strings';

type State = 'todo' | 'working' | 'done';

const M = tokens.motion;
/** Glyph tile and state mark sizes, dp. */
const TILE = 36;
const MARK = 24;

export default function PermissionList({ ticks, current, items = PERM_ITEMS }: { ticks: Partial<Record<PermId, boolean>>; current: PermId[]; items?: PermItem[] }) {
  const t = useTheme();
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const rowY = React.useRef<Partial<Record<PermId, number>>>({});

  // Keep the row whose system screen is up in view.
  const first = current[0];
  React.useEffect(() => {
    const y = first ? rowY.current[first] : undefined;
    if (y != null) scroll.current?.scrollTo({ y: Math.max(0, y - t.space.sm), animated: true });
  }, [first, t.space.sm]);

  return (
    <ScrollView
      ref={scroll}
      style={[styles.scroll, { borderRadius: t.radius.md, backgroundColor: t.colors.surfaceContainerLow }]}
      contentContainerStyle={{ paddingVertical: t.space.sm }}
      fadingEdgeLength={t.space.xl}
      showsVerticalScrollIndicator={false}
    >
      {items.map((p) => {
        const state: State = ticks[p.id] ? 'done' : current.includes(p.id) ? 'working' : 'todo';
        return (
          <View key={p.id} onLayout={(e) => (rowY.current[p.id] = e.nativeEvent.layout.y)}>
            <Row glyph={p.glyph} label={p.label} state={state} />
          </View>
        );
      })}
    </ScrollView>
  );
}

function Row({ glyph, label, state }: { glyph: string; label: string; state: State }) {
  const t = useTheme();
  const { name, reason } = splitLabel(label);
  const tile = state === 'done' ? t.colors.primaryContainer : state === 'working' ? t.colors.secondaryContainer : t.colors.surfaceContainerHighest;
  const ink = state === 'done' ? t.colors.onPrimaryContainer : state === 'working' ? t.colors.onSecondaryContainer : t.colors.onSurfaceVariant;
  const said = state === 'done' ? O.permsStateDone : state === 'working' ? O.permsStateWorking : O.permsStateTodo;
  return (
    <View
      style={[styles.row, { paddingHorizontal: t.space.md, paddingVertical: t.space.xs + 2, gap: t.space.md }]}
      accessible
      accessibilityLabel={`${name}. ${reason}. ${said}`}
    >
      <View style={[styles.tile, { backgroundColor: tile, borderRadius: t.radius.sm + 2 }]}>
        <MaterialCommunityIcons name={glyph as never} size={20} color={ink} />
      </View>
      <View style={styles.words}>
        <Text variant="label" numberOfLines={1}>
          {name}
        </Text>
        {/* Two lines at most: the longest reason (Location) may not fit one line on a 360 dp phone. */}
        <Text variant="small" color="onSurfaceVariant" numberOfLines={2}>
          {reason}
        </Text>
      </View>
      <Mark state={state} />
    </View>
  );
}

/** The state on the right: nothing yet, a turning ring, or a filled tick that pops in. */
function Mark({ state }: { state: State }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  const pop = useSharedValue(state === 'done' ? 1 : 0);
  // Nothing to do here with a finger, so no empty ring: that reads as a box to tick.
  const shown = useSharedValue(state === 'working' ? 1 : 0);
  const first = React.useRef(true);

  React.useEffect(() => {
    if (state === 'working' && !reduced) {
      turn.value = 0;
      turn.value = withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1, false);
    } else {
      cancelAnimation(turn);
      turn.value = 0;
    }
    shown.value = state === 'todo' ? 0 : 1;
    // Already done when the screen opens: no pop. Done later: spring in.
    const to = state === 'done' ? 1 : 0;
    pop.value = first.current || reduced ? to : withSpring(to, M.spring.spatialFast);
    first.current = false;
  }, [state, reduced, turn, pop, shown]);

  const ring = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }], opacity: shown.value * (1 - pop.value) }));
  const tick = useAnimatedStyle(() => ({ opacity: pop.value, transform: [{ scale: 0.5 + 0.5 * pop.value }] }));

  const working = state === 'working';
  return (
    <View style={styles.mark}>
      <Animated.View
        style={[
          styles.ring,
          {
            borderColor: working ? t.colors.primary : t.colors.outlineVariant,
            // The turning ring has a gap, so the turn reads as movement.
            borderTopColor: working && !reduced ? 'transparent' : working ? t.colors.primary : t.colors.outlineVariant,
          },
          ring,
        ]}
      />
      <Animated.View style={[styles.tick, { backgroundColor: t.colors.primary }, tick]}>
        <MaterialCommunityIcons name="check" size={16} color={t.colors.onPrimary} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { alignSelf: 'stretch', flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.touch.min },
  tile: { width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0 },
  mark: { width: MARK, height: MARK },
  ring: { position: 'absolute', width: MARK, height: MARK, borderRadius: MARK / 2, borderWidth: 2 },
  tick: { position: 'absolute', width: MARK, height: MARK, borderRadius: MARK / 2, alignItems: 'center', justifyContent: 'center' },
});
