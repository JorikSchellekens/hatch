import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Speech from 'expo-speech';
import {
  AppBar, Screen, Text, Button, Card, ListItem, NumberField, Switch, Chip, Section,
  useTheme, useHaptics, useShared, useCollection,
} from '@hatch/kit';
import hatch, { type Actions } from 'hatch';

type Session = { kind: string; workSec: number; restSec: number; rounds: number; durationSec: number };
type Settings = { work: number; rest: number; rounds: number; voice: boolean };
type Phase = { kind: 'ready' | 'work' | 'rest'; sec: number; round: number };

const COLLECTION = 'workouts.sessions';
const READY_SEC = 5;

const sessions = hatch.data.collection<Session>(COLLECTION);

function weekStart() {
  return hatch.data.daysAgo(6);
}

export const actions: Actions = {
  workoutsThisWeek: async () => {
    const n = await sessions.count({ since: weekStart() });
    if (n === 0) return 'No workouts in the last 7 days yet.';
    return `${n} ${n === 1 ? 'workout' : 'workouts'} in the last 7 days.`;
  },
  logWorkout: async ({ minutes = 8 }) => {
    const r = await sessions.add({ kind: 'intervals', workSec: 0, restSec: 0, rounds: 0, durationSec: Math.round(minutes * 60) });
    const n = await sessions.count({ since: weekStart() });
    return {
      text: `Logged. ${n} ${n === 1 ? 'workout' : 'workouts'} this week`,
      undo: async () => { await sessions.remove(r.id); },
    };
  },
};

const PRESETS: { label: string; work: number; rest: number; rounds: number }[] = [
  { label: '40 / 20 x 8', work: 40, rest: 20, rounds: 8 },
  { label: '20 / 10 x 8', work: 20, rest: 10, rounds: 8 },
  { label: '45 / 15 x 10', work: 45, rest: 15, rounds: 10 },
  { label: '30 / 30 x 6', work: 30, rest: 30, rounds: 6 },
];

function buildPhases(s: Settings): Phase[] {
  const list: Phase[] = [{ kind: 'ready', sec: READY_SEC, round: 1 }];
  for (let r = 1; r <= s.rounds; r++) {
    list.push({ kind: 'work', sec: s.work, round: r });
    if (r < s.rounds && s.rest > 0) list.push({ kind: 'rest', sec: s.rest, round: r });
  }
  return list;
}

function fmt(sec: number) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function totalWorkoutSec(s: Settings) {
  return s.work * s.rounds + s.rest * Math.max(0, s.rounds - 1);
}

export default function App() {
  const [settings, setSettings] = useShared<Settings>('settings', { work: 40, rest: 20, rounds: 8, voice: true });
  const [run, setRun] = React.useState<null | { phases: Phase[]; startedAt: number; pausedAt: number | null; pausedTotal: number }>(null);
  const [finished, setFinished] = React.useState(false);

  if (run) {
    return (
      <Running
        run={run}
        settings={settings}
        onPause={() => setRun({ ...run, pausedAt: Date.now() })}
        onResume={() => setRun({ ...run, pausedAt: null, pausedTotal: run.pausedTotal + (Date.now() - (run.pausedAt ?? Date.now())) })}
        onStop={() => setRun(null)}
        onDone={() => { setRun(null); setFinished(true); }}
      />
    );
  }

  return (
    <Setup
      settings={settings}
      setSettings={setSettings}
      finished={finished}
      onStart={() => {
        setFinished(false);
        setRun({ phases: buildPhases(settings), startedAt: Date.now(), pausedAt: null, pausedTotal: 0 });
      }}
    />
  );
}

function Setup({ settings, setSettings, onStart, finished }: {
  settings: Settings;
  setSettings: (s: Settings) => void;
  onStart: () => void;
  finished: boolean;
}) {
  const { space } = useTheme();
  const haptics = useHaptics();
  const week = useCollection<Session>(COLLECTION, { since: weekStart() });
  const canStart = settings.work > 0 && settings.rounds > 0;
  const weekCount = week.records.length;

  return (
    <>
      <AppBar title="Workout Timer" />
      <Screen>
        {finished && (
          <Card variant="filled" style={{ marginBottom: space.lg }}>
            <Text variant="title">Nice work</Text>
            <Text variant="body" color="onSurfaceVariant">All rounds done. Saved to your week.</Text>
          </Card>
        )}

        <View style={{ alignItems: 'center', paddingVertical: space.lg }}>
          <Text variant="display" style={{ fontVariant: ['tabular-nums'] }}>{fmt(totalWorkoutSec(settings))}</Text>
          <Text variant="body" color="onSurfaceVariant">
            {settings.rounds} {settings.rounds === 1 ? 'round' : 'rounds'} of {settings.work}s on, {settings.rest}s off
          </Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.xl }}>
          {PRESETS.map((p) => {
            const selected = p.work === settings.work && p.rest === settings.rest && p.rounds === settings.rounds;
            return (
              <Chip
                key={p.label}
                label={p.label}
                selected={selected}
                onPress={() => setSettings({ ...settings, work: p.work, rest: p.rest, rounds: p.rounds })}
              />
            );
          })}
        </View>

        <Section title="Your intervals">
          <View style={{ gap: space.md }}>
            <NumberField label="Work (seconds)" value={settings.work} min={1} max={3600} step={5}
              onChange={(v) => setSettings({ ...settings, work: v ?? 0 })} />
            <NumberField label="Rest (seconds)" value={settings.rest} min={0} max={3600} step={5}
              onChange={(v) => setSettings({ ...settings, rest: v ?? 0 })} />
            <NumberField label="Rounds" value={settings.rounds} min={1} max={99} step={1}
              onChange={(v) => setSettings({ ...settings, rounds: v ?? 0 })} />
          </View>
        </Section>

        <Section>
          <ListItem
            title="Say Go and Rest out loud"
            icon="account-voice"
            trailing={<Switch value={settings.voice} onValueChange={(v) => { haptics.toggle(); setSettings({ ...settings, voice: v }); }} />}
          />
          <ListItem
            title={weekCount === 0 ? 'No workouts this week yet' : `${weekCount} ${weekCount === 1 ? 'workout' : 'workouts'} in the last 7 days`}
            icon="calendar-check"
          />
        </Section>

        <View style={{ marginTop: space.lg }}>
          <Button title={canStart ? 'Start' : 'Add work time and rounds first'} size="large" icon="play"
            disabled={!canStart} onPress={() => { haptics.tap(); onStart(); }} />
        </View>
      </Screen>
    </>
  );
}

function Running({ run, settings, onPause, onResume, onStop, onDone }: {
  run: { phases: Phase[]; startedAt: number; pausedAt: number | null; pausedTotal: number };
  settings: Settings;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDone: () => void;
}) {
  const theme = useTheme();
  const { colors, space } = theme;
  const haptics = useHaptics();
  const [now, setNow] = React.useState(Date.now());
  const lastPhase = React.useRef(-1);
  const lastBeep = React.useRef(-1);
  const doneRef = React.useRef(false);

  React.useEffect(() => {
    hatch.device.keepAwake(true).catch(() => {});
    return () => { hatch.device.keepAwake(false).catch(() => {}); Speech.stop(); };
  }, []);

  React.useEffect(() => {
    if (run.pausedAt != null) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [run.pausedAt]);

  const elapsed = ((run.pausedAt ?? now) - run.startedAt - run.pausedTotal) / 1000;
  let acc = 0;
  let idx = run.phases.length;
  let left = 0;
  for (let i = 0; i < run.phases.length; i++) {
    if (elapsed < acc + run.phases[i].sec) { idx = i; left = acc + run.phases[i].sec - elapsed; break; }
    acc += run.phases[i].sec;
  }
  const phase = run.phases[Math.min(idx, run.phases.length - 1)];

  const say = (text: string) => { if (settings.voice) Speech.speak(text, { rate: 1.05 }); };

  // Phase changes and the last 3 seconds
  React.useEffect(() => {
    if (idx >= run.phases.length) {
      if (!doneRef.current) {
        doneRef.current = true;
        haptics.done();
        say('Done. Great work.');
        sessions.add({
          kind: 'intervals', workSec: settings.work, restSec: settings.rest,
          rounds: settings.rounds, durationSec: totalWorkoutSec(settings),
        }).catch(() => {});
        onDone();
      }
      return;
    }
    if (idx !== lastPhase.current) {
      lastPhase.current = idx;
      lastBeep.current = -1;
      if (phase.kind === 'work') {
        haptics.done();
        const lastRound = phase.round === settings.rounds;
        say(lastRound && settings.rounds > 1 ? 'Last round. Go' : 'Go');
      } else if (phase.kind === 'rest') {
        haptics.done();
        say('Rest');
      } else {
        say('Get ready');
      }
      return;
    }
    const whole = Math.ceil(left);
    if (whole <= 3 && whole >= 1 && whole !== lastBeep.current) {
      lastBeep.current = whole;
      haptics.tap();
      if (phase.kind !== 'work') say(String(whole));
    }
  });

  const progress = phase.sec > 0 ? 1 - left / phase.sec : 1;
  const ringColor = phase.kind === 'work' ? colors.primary : phase.kind === 'rest' ? colors.tertiary : colors.secondary;
  const label = phase.kind === 'work' ? 'Work' : phase.kind === 'rest' ? 'Rest' : 'Get ready';
  const paused = run.pausedAt != null;

  const size = 280;
  const stroke = 16;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <>
      <AppBar title="Workout Timer" />
      <Screen scroll={false}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl }}>
          <Text variant="title" color="onSurfaceVariant" style={{ fontVariant: ['tabular-nums'] }}>
            Round {phase.round} of {settings.rounds}
          </Text>

          <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={size} height={size} style={{ position: 'absolute' }}>
              <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.surfaceContainerHighest}
                strokeWidth={stroke} fill="none" />
              <Circle cx={size / 2} cy={size / 2} r={r} stroke={ringColor} strokeWidth={stroke} fill="none"
                strokeLinecap="round" strokeDasharray={`${c} ${c}`} strokeDashoffset={c * progress}
                transform={`rotate(-90 ${size / 2} ${size / 2})`} />
            </Svg>
            <Text variant="headline" style={{ color: ringColor }}>{paused ? 'Paused' : label}</Text>
            <Text variant="display" style={{ fontVariant: ['tabular-nums'] }}>
              {fmt(left)}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
            {Array.from({ length: settings.rounds }, (_, i) => {
              const doneRound = i + 1 < phase.round || (i + 1 === phase.round && phase.kind === 'rest');
              const current = i + 1 === phase.round && phase.kind === 'work';
              return (
                <View key={i} style={{
                  width: 12, height: 12, borderRadius: 6,
                  backgroundColor: doneRound ? colors.primary : current ? colors.primaryContainer : colors.surfaceContainerHighest,
                }} />
              );
            })}
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: space.md, paddingBottom: space.lg }}>
          <View style={{ flex: 1 }}>
            <Button title="Stop" variant="tonal" size="large" icon="stop" onPress={() => { haptics.tap(); onStop(); }} />
          </View>
          <View style={{ flex: 1 }}>
            {paused
              ? <Button title="Resume" size="large" icon="play" onPress={() => { haptics.tap(); onResume(); }} />
              : <Button title="Pause" size="large" icon="pause" onPress={() => { haptics.tap(); onPause(); }} />}
          </View>
        </View>
      </Screen>
    </>
  );
}
