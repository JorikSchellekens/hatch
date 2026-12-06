import React from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import * as Speech from 'expo-speech';
import {
  AppBar, Screen, Text, Button, Card, Hero, StatCard, Grid, Section, List, ListItem, Switch,
  Chip, FAB, IconButton, Icon, Dialog, EmptyState, BarChart, Ring, Appear, Wave,
  useTheme, useHaptics, useShared, useStore, useCollection,
} from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';

// ---- model --------------------------------------------------------------------

type Plan = { work: number; rest: number; rounds: number };
/** One record per finished (or ended early) interval workout, in workouts.sessions. */
type Session = {
  kind: 'intervals';
  rounds: number; // rounds of work actually done
  plannedRounds: number;
  workSec: number;
  restSec: number;
  seconds: number; // active time, without the get-ready countdown
  finished: boolean;
};

const COLLECTION = 'workouts.sessions';
const sessions = hatch.data.collection<Session>(COLLECTION);

const DEFAULT_PLAN: Plan = { work: 40, rest: 20, rounds: 8 };
const READY_SEC = 5;
const SPRING_MOVE = { mass: 1, stiffness: 380, damping: 31 };
const SPRING_FADE = { mass: 1, stiffness: 1600, damping: 80 };

const PRESETS: { label: string; plan: Plan }[] = [
  { label: '40/20 × 8', plan: { work: 40, rest: 20, rounds: 8 } },
  { label: 'Tabata 20/10', plan: { work: 20, rest: 10, rounds: 8 } },
  { label: '45/15 × 10', plan: { work: 45, rest: 15, rounds: 10 } },
  { label: '30/30 × 10', plan: { work: 30, rest: 30, rounds: 10 } },
  { label: '60/30 × 6', plan: { work: 60, rest: 30, rounds: 6 } },
];

type SegKind = 'ready' | 'work' | 'rest';
type Seg = { kind: SegKind; round: number; dur: number };

function buildSegments(p: Plan): Seg[] {
  const segs: Seg[] = [{ kind: 'ready', round: 1, dur: READY_SEC }];
  for (let r = 1; r <= p.rounds; r++) {
    segs.push({ kind: 'work', round: r, dur: p.work });
    if (r < p.rounds && p.rest > 0) segs.push({ kind: 'rest', round: r, dur: p.rest });
  }
  return segs;
}

function totalSec(p: Plan): number {
  return p.rounds * p.work + Math.max(0, p.rounds - 1) * p.rest;
}

function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function dur(sec: number): string {
  if (sec < 60) return `${sec} s`;
  return sec % 60 === 0 ? `${sec / 60} min` : clock(sec);
}

function describe(p: Plan): string {
  if (p.rest === 0) return `${p.rounds} rounds of ${dur(p.work)}, no rest`;
  return `${p.rounds} rounds of ${dur(p.work)} on, ${dur(p.rest)} off`;
}

function samePlan(a: Plan, b: Plan) {
  return a.work === b.work && a.rest === b.rest && a.rounds === b.rounds;
}

/** The last 7 days, today last. */
function weekStats(records: DataRecord<Session>[]) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = hatch.data.daysAgo(6 - i);
    return { start, label: i === 6 ? 'Today' : names[new Date(start).getDay()], value: 0 };
  });
  let seconds = 0;
  for (const r of records) {
    seconds += r.seconds || 0;
    for (let i = 6; i >= 0; i--) {
      if (r.at >= days[i].start) { days[i].value += Math.round((r.seconds || 0) / 60); break; }
    }
  }
  return { days: days.map(({ label, value }) => ({ label, value })), count: records.length, minutes: Math.round(seconds / 60) };
}

function weekLine(count: number, minutes: number): string {
  if (count === 0) return 'No workouts yet this week.';
  return `${count} ${count === 1 ? 'workout' : 'workouts'} this week, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} in total.`;
}

// ---- actions: work from the Hatch bar -------------------------------------------

export const actions: Actions = {
  logWorkout: async ({ rounds = 0 }) => {
    const [last] = await sessions.query({ newestFirst: true, limit: 1 });
    const plan: Plan = last
      ? { work: last.workSec, rest: last.restSec, rounds: last.plannedRounds }
      : DEFAULT_PLAN;
    const n = rounds > 0 ? Math.round(rounds) : plan.rounds;
    const rec = await sessions.add({
      kind: 'intervals',
      rounds: n,
      plannedRounds: n,
      workSec: plan.work,
      restSec: plan.rest,
      seconds: totalSec({ ...plan, rounds: n }),
      finished: true,
    });
    const count = await sessions.count({ since: hatch.data.daysAgo(6) });
    return {
      text: `${count} ${count === 1 ? 'workout' : 'workouts'} this week`,
      undo: async () => { await sessions.remove(rec.id); },
    };
  },
  workoutsThisWeek: async () => {
    const week = await sessions.query({ since: hatch.data.daysAgo(6) });
    const { count, minutes } = weekStats(week);
    return weekLine(count, minutes);
  },
};

// ---- the running timer ------------------------------------------------------------

/** Saved on this phone, so a workout keeps going if the app is closed and reopened. */
type Run = { plan: Plan; startedAt: number; pausedAt: number | null };

function position(run: Run, now: number) {
  const segs = buildSegments(run.plan);
  const elapsed = ((run.pausedAt ?? now) - run.startedAt) / 1000;
  let t = 0;
  for (let i = 0; i < segs.length; i++) {
    if (elapsed < t + segs[i].dur) {
      return { segs, idx: i, seg: segs[i], remaining: t + segs[i].dur - elapsed, elapsed, done: false };
    }
    t += segs[i].dur;
  }
  return { segs, idx: segs.length, seg: null as Seg | null, remaining: 0, elapsed, done: true };
}

/** Rounds of work completed before segment `idx`. */
function roundsDone(segs: Seg[], idx: number): number {
  let n = 0;
  for (let i = 0; i < Math.min(idx, segs.length); i++) if (segs[i].kind === 'work') n++;
  return n;
}

const PHASE_TITLE: Record<SegKind, string> = { ready: 'Get ready', work: 'Work', rest: 'Rest' };

function PhaseBackdrop({ kind }: { kind: SegKind }) {
  const { colors } = useTheme();
  const layers: { k: SegKind; color: string }[] = [
    { k: 'ready', color: colors.surfaceContainerHigh },
    { k: 'work', color: colors.primaryContainer },
    { k: 'rest', color: colors.tertiaryContainer },
  ];
  return (
    <>
      {layers.map((l) => <Layer key={l.k} color={l.color} on={l.k === kind} />)}
    </>
  );
}

function Layer({ color, on }: { color: string; on: boolean }) {
  const o = useSharedValue(on ? 1 : 0);
  React.useEffect(() => { o.value = withSpring(on ? 1 : 0, SPRING_FADE); }, [on]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }, style]} />;
}

function Running({ run, setRun, voice, onFinish }: {
  run: Run;
  setRun: (r: Run | null) => void;
  voice: boolean;
  onFinish: (s: Session) => void;
}) {
  const theme = useTheme();
  const { colors, space, radius, type } = theme;
  const haptics = useHaptics();
  const { width } = useWindowDimensions();
  const [now, setNow] = React.useState(Date.now());
  const [confirmEnd, setConfirmEnd] = React.useState(false);

  const paused = run.pausedAt != null;
  React.useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [paused]);

  React.useEffect(() => {
    hatch.device.keepAwake(true).catch(() => {});
    return () => { hatch.device.keepAwake(false).catch(() => {}); };
  }, []);

  const pos = position(run, now);
  const { plan } = run;

  const say = React.useCallback((text: string) => {
    if (!voice) return;
    Speech.stop();
    Speech.speak(text, { rate: 1.05 });
  }, [voice]);

  const finish = React.useCallback((finished: boolean) => {
    const p = position(run, Date.now());
    const done = finished ? plan.rounds : roundsDone(p.segs, p.idx);
    const seconds = Math.max(0, Math.round(p.elapsed - READY_SEC));
    onFinish({
      kind: 'intervals',
      rounds: done,
      plannedRounds: plan.rounds,
      workSec: plan.work,
      restSec: plan.rest,
      seconds: finished ? totalSec(plan) : seconds,
      finished,
    });
  }, [run, plan, onFinish]);

  // Cues: a new phase, and 3-2-1 before each change.
  const lastIdx = React.useRef(-1);
  const lastSec = React.useRef(-1);
  React.useEffect(() => {
    if (pos.done) {
      haptics.done();
      say('Done. Nice work.');
      finish(true);
      return;
    }
    const seg = pos.seg!;
    if (pos.idx !== lastIdx.current) {
      const first = lastIdx.current === -1;
      lastIdx.current = pos.idx;
      lastSec.current = Math.ceil(pos.remaining);
      if (!first || seg.kind === 'ready') {
        haptics.done();
        if (seg.kind === 'ready') say('Get ready');
        else if (seg.kind === 'rest') say('Rest');
        else if (seg.round === plan.rounds && plan.rounds > 1) say('Last round. Go');
        else say(seg.round === 1 ? 'Go' : `Round ${seg.round}. Go`);
      }
      return;
    }
    const sec = Math.ceil(pos.remaining);
    if (sec !== lastSec.current) {
      lastSec.current = sec;
      if (sec <= 3 && sec >= 1 && seg.dur >= 5 && !paused) {
        haptics.tap();
        say(String(sec));
      }
    }
  }, [pos.idx, Math.ceil(pos.remaining), pos.done]);

  if (pos.done || !pos.seg) return null;
  const seg = pos.seg;

  const togglePause = () => {
    haptics.tap();
    if (paused) setRun({ ...run, startedAt: run.startedAt + (Date.now() - run.pausedAt!), pausedAt: null });
    else { Speech.stop(); setRun({ ...run, pausedAt: Date.now() }); }
    setNow(Date.now());
  };
  const skip = () => {
    haptics.tap();
    const shift = pos.remaining * 1000 + 1;
    setRun({ ...run, startedAt: run.startedAt - shift, pausedAt: run.pausedAt });
    setNow(Date.now());
  };

  const onColor = seg.kind === 'work' ? colors.onPrimaryContainer
    : seg.kind === 'rest' ? colors.onTertiaryContainer : colors.onSurface;
  const ringColor = seg.kind === 'rest' ? 'tertiary' : 'primary';
  const secs = Math.ceil(pos.remaining);
  const big = secs >= 60 ? clock(secs) : String(secs);
  const ringSize = Math.min(width - space.lg * 4, 320);
  const scale = big.length > 2 ? 1.5 : 2.2;
  const next = pos.segs[pos.idx + 1];
  const nextText = next
    ? `Next: ${next.kind === 'work' ? (next.round === plan.rounds && plan.rounds > 1 ? 'last round' : `round ${next.round}`) : 'rest'}, ${dur(next.dur)}`
    : 'Last push';
  const leftTotal = totalSec(plan) - Math.max(0, pos.elapsed - READY_SEC);

  return (
    <Screen scroll={false} top>
      <View style={[styles.panel, { borderRadius: radius.lg, marginBottom: space.lg }]}>
        <PhaseBackdrop kind={seg.kind} />
        <View style={[styles.panelInner, { padding: space.lg }]}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text variant="headline" style={{ color: onColor }}>{paused ? 'Paused' : PHASE_TITLE[seg.kind]}</Text>
              <Text variant="label" style={{ color: onColor, opacity: 0.75, fontVariant: ['tabular-nums'] }}>
                {seg.kind === 'ready' ? `${describe(plan)}` : `Round ${seg.round} of ${plan.rounds}`}
              </Text>
            </View>
            <IconButton icon="close" accessibilityLabel="End workout" onPress={() => setConfirmEnd(true)} />
          </View>

          <View style={styles.center}>
            <Ring value={seg.dur > 0 ? pos.remaining / seg.dur : 0} size={ringSize} thickness={14} color={ringColor}>
              <Text
                variant="display"
                style={{
                  color: onColor,
                  fontSize: type.display.fontSize * scale,
                  lineHeight: type.display.lineHeight * scale,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {big}
              </Text>
              <Text variant="label" style={{ color: onColor, opacity: 0.75 }}>{secs >= 60 ? 'left' : 'seconds'}</Text>
            </Ring>
          </View>

          <RoundDots plan={plan} current={seg} color={onColor} />
          <View style={[styles.row, { marginTop: space.md, justifyContent: 'space-between' }]}>
            <Text variant="body" style={{ color: onColor }}>{nextText}</Text>
            <Text variant="body" style={{ color: onColor, opacity: 0.75, fontVariant: ['tabular-nums'] }}>{clock(leftTotal)} to go</Text>
          </View>
        </View>
      </View>

      <View style={[styles.row, { gap: space.md }]}>
        <Button title="Skip" icon="skip-next" variant="tonal" size="large" onPress={skip} style={{ flex: 1 }} />
        <Button
          title={paused ? 'Resume' : 'Pause'}
          icon={paused ? 'play' : 'pause'}
          size="large"
          onPress={togglePause}
          style={{ flex: 2 }}
        />
      </View>

      <Dialog
        visible={confirmEnd}
        title="End this workout?"
        body={roundsDone(pos.segs, pos.idx) > 0 ? 'The rounds you finished are kept in your week.' : 'Nothing is saved yet.'}
        confirm={{ label: 'End', onPress: () => { setConfirmEnd(false); Speech.stop(); finish(false); } }}
        cancel={{ label: 'Keep going', onPress: () => setConfirmEnd(false) }}
        onDismiss={() => setConfirmEnd(false)}
      />
    </Screen>
  );
}

function RoundDots({ plan, current, color }: { plan: Plan; current: Seg; color: string }) {
  const { space } = useTheme();
  const done = current.kind === 'rest' ? current.round : current.round - 1;
  return (
    <View style={[styles.dots, { gap: space.sm }]}>
      {Array.from({ length: plan.rounds }, (_, i) => {
        const active = current.kind === 'work' && i === current.round - 1;
        return <Dot key={i} filled={i < done} active={active} color={color} />;
      })}
    </View>
  );
}

function Dot({ filled, active, color }: { filled: boolean; active: boolean; color: string }) {
  const w = useSharedValue(active ? 24 : 10);
  React.useEffect(() => { w.value = withSpring(active ? 24 : 10, SPRING_MOVE); }, [active]);
  const style = useAnimatedStyle(() => ({ width: w.value }));
  return (
    <Animated.View
      style={[
        { height: 10, borderRadius: 5, backgroundColor: color, opacity: filled || active ? 1 : 0.25 },
        style,
      ]}
    />
  );
}

// ---- setup -----------------------------------------------------------------------------

function Stepper({ icon, label, value, onMinus, onPlus }: {
  icon: string; label: string; value: string; onMinus: () => void; onPlus: () => void;
}) {
  const { space } = useTheme();
  return (
    <View style={[styles.row, { paddingVertical: space.sm, gap: space.md }]}>
      <Icon name={icon} size={24} color="onSurfaceVariant" />
      <Text variant="title" style={{ flex: 1 }}>{label}</Text>
      <IconButton icon="minus" accessibilityLabel={`Less ${label.toLowerCase()}`} onPress={onMinus} />
      <Text variant="headline" style={{ minWidth: 76, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{value}</Text>
      <IconButton icon="plus" accessibilityLabel={`More ${label.toLowerCase()}`} onPress={onPlus} />
    </View>
  );
}

function PatternBar({ plan }: { plan: Plan }) {
  const { colors, space } = useTheme();
  const parts: { flex: number; color: string; key: string }[] = [];
  for (let r = 0; r < plan.rounds; r++) {
    parts.push({ flex: plan.work, color: colors.primary, key: `w${r}` });
    if (r < plan.rounds - 1 && plan.rest > 0) parts.push({ flex: plan.rest, color: colors.tertiary, key: `r${r}` });
  }
  return (
    <View style={{ marginTop: space.md }}>
      <View style={[styles.row, { gap: 3, height: 16 }]}>
        {parts.map((p) => (
          <View key={p.key} style={{ flex: p.flex, height: p.color === colors.tertiary ? 6 : 16, borderRadius: 4, backgroundColor: p.color }} />
        ))}
      </View>
      <View style={[styles.row, { gap: space.lg, marginTop: space.sm }]}>
        <Legend color={colors.primary} label={`Work ${dur(plan.work)}`} />
        {plan.rest > 0 && <Legend color={colors.tertiary} label={`Rest ${dur(plan.rest)}`} />}
      </View>
    </View>
  );
}

function Legend({ color, label, faded }: { color: string; label: string; faded?: boolean }) {
  const { space } = useTheme();
  return (
    <View style={[styles.row, { gap: space.xs + 2 }]}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color, opacity: faded ? 0.55 : 1 }} />
      <Text variant="small" color="onSurfaceVariant">{label}</Text>
    </View>
  );
}

function DoneView({ last, weekCount, weekMinutes, onAgain, onClose }: {
  last: Session; weekCount: number; weekMinutes: number; onAgain: () => void; onClose: () => void;
}) {
  const { space } = useTheme();
  const { width } = useWindowDimensions();
  const title = last.finished ? 'Workout done' : 'Good effort';
  const rounds = `${last.rounds} of ${last.plannedRounds} rounds`;
  return (
    <>
      <AppBar title="Intervals" />
      <Screen>
        <Appear>
          <Hero label={title} value={clock(last.seconds)} icon="trophy-outline" caption={`${last.finished ? `All ${last.plannedRounds} rounds` : rounds}. ${weekLine(weekCount, weekMinutes)}`}>
            <Wave width={width - space.lg * 4} height={56} kick={1} />
          </Hero>
        </Appear>
        <View style={{ gap: space.md, marginTop: space.xl }}>
          <Button title="Go again" icon="replay" size="large" onPress={onAgain} />
          <Button title="Done" variant="tonal" size="large" onPress={onClose} />
        </View>
      </Screen>
    </>
  );
}

// ---- app -------------------------------------------------------------------------------

export default function App() {
  const { space } = useTheme();
  const haptics = useHaptics();
  const [plan, setPlan] = useShared<Plan>('plan', DEFAULT_PLAN);
  const [voice, setVoice] = useShared('voice', true);
  const [run, setRun] = useStore<Run | null>('run', null);
  const [last, setLast] = React.useState<Session | null>(null);

  const since = React.useMemo(() => hatch.data.daysAgo(6), []);
  const week = useCollection<Session>(COLLECTION, { since });
  const stats = weekStats(week.records);

  const change = (patch: Partial<Plan>) => {
    haptics.tap();
    setPlan((p) => ({ ...p, ...patch }));
  };

  const start = () => {
    haptics.tap();
    setLast(null);
    setRun({ plan, startedAt: Date.now(), pausedAt: null });
  };

  const onFinish = React.useCallback((s: Session) => {
    setRun(null);
    if (s.rounds > 0) {
      week.add(s).catch(() => {});
      setLast(s);
    }
  }, [week.add]);

  if (run) return <Running run={run} setRun={setRun} voice={voice} onFinish={onFinish} />;

  if (last) {
    return (
      <DoneView
        last={last}
        weekCount={stats.count}
        weekMinutes={stats.minutes}
        onAgain={start}
        onClose={() => setLast(null)}
      />
    );
  }

  const presetMatch = PRESETS.find((p) => samePlan(p.plan, plan));

  return (
    <>
      <AppBar title="Intervals" />
      <Screen>
        <Appear index={0}>
          <Hero label="Your workout" value={clock(totalSec(plan))} caption={describe(plan)} icon="timer-outline">
            <PatternBar plan={plan} />
          </Hero>
        </Appear>

        <Appear index={1}>
          <Card style={{ marginTop: space.xl }}>
            <Stepper
              icon="lightning-bolt" label="Work" value={dur(plan.work)}
              onMinus={() => change({ work: Math.max(5, plan.work - 5) })}
              onPlus={() => change({ work: Math.min(600, plan.work + 5) })}
            />
            <Stepper
              icon="pause-circle-outline" label="Rest" value={plan.rest === 0 ? 'None' : dur(plan.rest)}
              onMinus={() => change({ rest: Math.max(0, plan.rest - 5) })}
              onPlus={() => change({ rest: Math.min(600, plan.rest + 5) })}
            />
            <Stepper
              icon="repeat" label="Rounds" value={String(plan.rounds)}
              onMinus={() => change({ rounds: Math.max(1, plan.rounds - 1) })}
              onPlus={() => change({ rounds: Math.min(50, plan.rounds + 1) })}
            />
          </Card>
        </Appear>

        <Section title="Quick picks" style={{ marginTop: space.xl }}>
          <View style={[styles.wrap, { gap: space.sm }]}>
            {PRESETS.map((p) => (
              <Chip
                key={p.label}
                label={p.label}
                selected={presetMatch === p}
                onPress={() => { haptics.tap(); setPlan(p.plan); }}
              />
            ))}
          </View>
        </Section>

        <Section title="This week" style={{ marginTop: space.xl }}>
          {week.error ? (
            <Text variant="body" color="onSurfaceVariant">Your workout history isn't available right now.</Text>
          ) : stats.count === 0 ? (
            <EmptyState
              icon="timer-outline"
              title="Your week fills in here"
              body="Finish a workout and you'll see your minutes for each day."
            />
          ) : (
            <>
              <Grid columns={2}>
                <StatCard icon="fire" label="Workouts" value={stats.count} tone="tertiary" />
                <StatCard icon="clock-outline" label="Active time" value={stats.minutes} unit="min" />
              </Grid>
              <Card style={{ marginTop: space.md }}>
                <BarChart data={stats.days} format={(v) => (v ? `${v} min` : '')} />
              </Card>
            </>
          )}
        </Section>

        <Section title="While you train" style={{ marginTop: space.xl, marginBottom: space.xxl * 2 }}>
          <List>
            <ListItem
              title="Voice cues"
              supporting="Says go, rest and counts down the last 3 seconds"
              icon="account-voice"
              trailing={<Switch value={voice} onValueChange={(v) => { haptics.toggle(); setVoice(v); }} />}
            />
          </List>
        </Section>
      </Screen>
      <FAB icon="play" label="Start" onPress={start} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  panel: { flex: 1, overflow: 'hidden' },
  panelInner: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' },
});
