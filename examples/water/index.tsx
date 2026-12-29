// A water counter: a private log in this app's personal records, synced to
// the owner's other devices (SPEC 6.6), with a bar action (SPEC 6.8): "add a
// glass" in the Hatch bar adds one without opening the app.
// Reference for sdk/miniapp-CLAUDE.md ("Design"): one signature interaction
// (tap the glass, it fills with a spring), the app's own colour, a drawn
// visual instead of a stock widget, and every state designed. Not shipped as a
// default app.
import React from 'react';
import { View } from 'react-native';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import Animated, { useAnimatedProps, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { Press, Screen, Text, ThemeProvider, useData, useHaptics, useList, useTheme, useTotals } from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';
import knobs from './knobs.json';

type Glass = { ml: number };

/** The app's own colour: the same hex as app.json `color`, the only hex in the app. */
const COLOR = '#2B8CB5';
/** Glasses of 250 ml a day; "set the goal to 10" changes it (knobs.json). */
const GOAL = knobs.goal.value;
const DAY = 86400000;

const line = (n: number) => `${n} ${n === 1 ? 'glass' : 'glasses'} today`;
const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0)).getTime();

export const actions: Actions = {
  addGlass: async ({ count = 1 }) => {
    const db = hatch.data();
    const added: DataRecord<Glass>[] = [];
    for (let i = 0; i < Math.min(Math.max(1, Number(count) || 1), 20); i++) added.push(await db.add('glasses', { ml: 250 }));
    // The engine counts (a walk of today's part of the time index), never the app.
    const today = await db.totals('glasses', { since: startOfToday() });
    return {
      text: line(today.count),
      undo: async () => {
        for (const r of added) await db.del('glasses', r.id);
      },
    };
  },
};

export default function Water() {
  return (
    <ThemeProvider seed={COLOR}>
      <Today />
    </ThemeProvider>
  );
}

function Today() {
  const t = useTheme();
  const h = useHaptics();
  const db = useData();
  const since = React.useMemo(startOfToday, []);
  const today = useTotals('glasses', { since });
  const recent = useList<Glass>('glasses', { limit: 20 });
  const shown = recent.items.filter((r) => r.at >= since);
  const n = today.count;
  const left = GOAL - n;
  const add = () => {
    // Reaching the goal is the moment of the app: it gets its own haptic.
    if (n + 1 === GOAL) h.done();
    void db.add('glasses', { ml: 250 });
  };
  return (
    <Screen top>
      <View style={{ paddingTop: t.space.xl, gap: t.space.xs }}>
        <Text variant="label" color="onSurfaceVariant">
          Today
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
          <Text variant="hero" color="primary" style={{ fontVariant: ['tabular-nums'] }}>
            {n}
          </Text>
          <Text variant="title" color="onSurfaceVariant">
            of {GOAL} glasses
          </Text>
        </View>
        <Text color="onSurfaceVariant">
          {!today.ready ? ' ' : n === 0 ? 'Tap the glass after each one.' : left > 0 ? `${left} to go, ${left * 250} ml.` : n === GOAL ? 'That is your goal. Nicely done.' : `${n - GOAL} past your goal.`}
        </Text>
      </View>

      <Press onPress={add} haptic={n + 1 === GOAL ? false : 'tap'} accessibilityLabel="Add a glass" style={{ alignItems: 'center', paddingVertical: t.space.lg }}>
        <GlassArt level={Math.min(1, n / GOAL)} />
      </Press>

      <DayLine glasses={shown} onUndo={shown.length ? () => void db.del('glasses', shown[0].id) : undefined} />
      <Week />
    </Screen>
  );
}

/** A drawn glass whose water rises with a spring; the Press around it adds a glass. */
const W = 168;
const H = 208;
const GLASS = `M14 8 H${W - 14} L${W - 30} ${H - 18} Q${W - 31} ${H - 4} ${W - 46} ${H - 4} H46 Q31 ${H - 4} 30 ${H - 18} Z`;
const AnimatedPath = Animated.createAnimatedComponent(Path);

function GlassArt({ level }: { level: number }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? level : 0);
  React.useEffect(() => {
    p.value = reduced ? level : withSpring(level, t.motion.spring.spatial);
  }, [level]); // eslint-disable-line react-hooks/exhaustive-deps
  // The water's top is a soft wave; empty, it sits below the glass.
  const water = useAnimatedProps(() => {
    const y = 12 + (1 - p.value) * (H - 12) + (p.value <= 0.001 ? 12 : 0);
    return { d: `M0 ${y} C${W * 0.3} ${y - 9} ${W * 0.55} ${y + 9} ${W} ${y - 2} V${H} H0 Z` };
  });
  return (
    <Svg width={W} height={H} accessibilityLabel={`The glass is ${Math.round(level * 100)} percent full`}>
      <Defs>
        <ClipPath id="glass">
          <Path d={GLASS} />
        </ClipPath>
      </Defs>
      <Path d={GLASS} fill={t.colors.primary} fillOpacity={0.08} />
      <G clipPath="url(#glass)">
        <AnimatedPath animatedProps={water} fill={t.colors.primary} fillOpacity={0.85} />
        <Rect x={W * 0.22} y={20} width={10} height={H * 0.55} rx={5} fill={t.colors.surface} fillOpacity={0.35} />
      </G>
      <Path d={GLASS} fill="none" stroke={t.colors.primary} strokeOpacity={0.35} strokeWidth={3} strokeLinejoin="round" />
    </Svg>
  );
}

/** Today as a line from 6:00 to midnight with a dot at each glass. */
function DayLine({ glasses, onUndo }: { glasses: DataRecord<Glass>[]; onUndo?: () => void }) {
  const t = useTheme();
  const [w, setW] = React.useState(0);
  const start = startOfToday() + 6 * 3600000;
  const span = 18 * 3600000;
  const x = (at: number) => Math.max(0, Math.min(1, (at - start) / span)) * w;
  return (
    <View style={{ gap: t.space.sm, marginTop: t.space.md }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 }}>
        <Text variant="label" color="onSurfaceVariant">
          Your day
        </Text>
        {onUndo ? (
          <Press onPress={onUndo} haptic="undo" accessibilityLabel="Take back the last glass" style={{ paddingVertical: t.space.sm, paddingLeft: t.space.lg }}>
            <Text variant="label" color="primary">
              Take back the last one
            </Text>
          </Press>
        ) : null}
      </View>
      <View style={{ height: 28, justifyContent: 'center' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: t.colors.primary, opacity: 0.14 }} />
        {w > 0 &&
          glasses.map((g) => (
            <View key={g.id} style={{ position: 'absolute', left: x(g.at) - 8, width: 16, height: 16, borderRadius: 8, backgroundColor: t.colors.primary, borderWidth: 3, borderColor: t.colors.surface }} />
          ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {['6:00', '12:00', '18:00', '24:00'].map((l) => (
          <Text key={l} variant="small" color="onSurfaceVariant">
            {l}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** The last seven days as small glasses, each filled to its share of the goal. */
function Week() {
  const t = useTheme();
  const today = startOfToday();
  return (
    <View style={{ gap: t.space.sm, marginTop: t.space.lg }}>
      <Text variant="label" color="onSurfaceVariant">
        This week
      </Text>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {[6, 5, 4, 3, 2, 1, 0].map((d) => (
          <DayGlass key={d} from={today - d * DAY} today={d === 0} />
        ))}
      </View>
    </View>
  );
}

function DayGlass({ from, today }: { from: number; today: boolean }) {
  const t = useTheme();
  const { count, ready } = useTotals('glasses', { since: from, until: from + DAY - 1 });
  const f = ready ? Math.min(1, count / GOAL) : 0;
  const label = new Date(from).toLocaleDateString([], { weekday: 'narrow' });
  return (
    <View style={{ alignItems: 'center', gap: t.space.xs }} accessibilityLabel={`${label}: ${count} glasses`}>
      <View style={{ width: 28, height: 40, borderRadius: 8, borderBottomLeftRadius: 12, borderBottomRightRadius: 12, backgroundColor: t.colors.primary + '1f', overflow: 'hidden', justifyContent: 'flex-end' }}>
        <View style={{ height: `${f * 100}%`, backgroundColor: t.colors.primary, opacity: f >= 1 ? 1 : 0.7 }} />
      </View>
      <Text variant="small" color={today ? 'primary' : 'onSurfaceVariant'}>
        {label}
      </Text>
    </View>
  );
}
