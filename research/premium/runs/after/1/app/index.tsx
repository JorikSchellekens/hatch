import React from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import {
  AppBar, Screen, Text, Button, Hero, StatCard, Grid, Section, List, ListItem, Icon, IconButton,
  EmptyState, FAB, Dialog, TextField, SegmentedButtons, BarChart, Appear, Card, Progress,
  useTheme, useHaptics, useShared, useCollection,
} from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';

// ---- model --------------------------------------------------------------------

type When = 'morning' | 'day' | 'evening';
type Habit = { id: string; name: string; icon: string; when: When };
/** One record per habit per day it was done, in the shared collection habits.checkins. */
type Checkin = { habit: string; name: string };

const COLLECTION = 'habits.checkins';
const checkins = hatch.data.collection<Checkin>(COLLECTION);

const DEFAULT_HABITS: Habit[] = [
  { id: 'stretching', name: 'Stretching', icon: 'yoga', when: 'morning' },
  { id: 'reading', name: 'Reading', icon: 'book-open-variant', when: 'evening' },
  { id: 'no-phone', name: 'No phone after 10pm', icon: 'cellphone-off', when: 'evening' },
];

const WHEN_ORDER: When[] = ['morning', 'day', 'evening'];
const WHEN_TITLE: Record<When, string> = { morning: 'Morning', day: 'Through the day', evening: 'Evening' };

const ICONS = [
  'book-open-variant', 'yoga', 'cellphone-off', 'run', 'walk', 'dumbbell',
  'water', 'meditation', 'food-apple', 'sleep', 'pencil', 'pill',
  'music', 'leaf', 'broom', 'heart',
];

const ICON_HINTS: [RegExp, string][] = [
  [/read|book/, 'book-open-variant'],
  [/stretch|yoga/, 'yoga'],
  [/phone|screen|scroll/, 'cellphone-off'],
  [/run|jog/, 'run'],
  [/walk|steps/, 'walk'],
  [/gym|lift|push|workout|exercise/, 'dumbbell'],
  [/water|drink/, 'water'],
  [/medit|breath|calm/, 'meditation'],
  [/fruit|veg|eat|cook|meal/, 'food-apple'],
  [/sleep|bed/, 'sleep'],
  [/write|journal|diary/, 'pencil'],
  [/pill|vitamin|meds/, 'pill'],
  [/music|guitar|piano|practi/, 'music'],
  [/clean|tidy|dish/, 'broom'],
];

function guessIcon(name: string): string {
  const n = name.toLowerCase();
  for (const [re, icon] of ICON_HINTS) if (re.test(n)) return icon;
  return 'leaf';
}

function newId(): string {
  return `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// ---- days ---------------------------------------------------------------------

const HISTORY_DAYS = 60;
const WEEKDAY = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** Start of each of the last HISTORY_DAYS days; index 0 is today. */
function dayStarts(): number[] {
  const out: number[] = [];
  for (let n = 0; n < HISTORY_DAYS; n++) out.push(hatch.data.daysAgo(n));
  return out;
}

/** How many days ago a moment was (0 = today), or -1 if older than the history kept. */
function dayIndex(starts: number[], at: number): number {
  for (let n = 0; n < starts.length; n++) if (at >= starts[n]) return n;
  return -1;
}

/** For each habit id, the set of days-ago it was done. */
function doneDays(records: { habit: string; at: number }[], starts: number[]): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const r of records) {
    const d = dayIndex(starts, r.at);
    if (d < 0) continue;
    if (!map.has(r.habit)) map.set(r.habit, new Set());
    map.get(r.habit)!.add(d);
  }
  return map;
}

/** Days in a row, counting today if it is done, else from yesterday. */
function streakOf(days: (d: number) => boolean): number {
  let d = days(0) ? 0 : 1;
  let n = 0;
  while (d < HISTORY_DAYS && days(d)) { n++; d++; }
  return n;
}

// ---- actions: work from the Hatch bar -------------------------------------------

function savedHabits(): Habit[] {
  return hatch.store.get<Habit[]>('habitsMirror') ?? DEFAULT_HABITS;
}

const FILLER = new Set(['my', 'the', 'a', 'an', 'some', 'today', 'habit', 'i', 'did', 'done', 'with', 'for']);

function words(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w));
}

/** The habit the person most likely meant ("read" finds Reading, "phone" finds No phone after 10pm). */
function findHabit(habits: Habit[], said: string): Habit | null {
  const asked = words(said);
  if (!asked.length) return null;
  let best: Habit | null = null;
  let bestScore = 0;
  for (const h of habits) {
    const name = words(h.name);
    let score = 0;
    for (const a of asked) {
      for (const w of name) {
        if (a === w) score += 3;
        else if (a.length >= 3 && w.length >= 3 && (a.startsWith(w.slice(0, 4)) || w.startsWith(a.slice(0, 4)))) score += 2;
      }
    }
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return best;
}

async function todaySummary(habits: Habit[]): Promise<{ done: Habit[]; left: Habit[] }> {
  const today = await checkins.query({ since: hatch.data.today() });
  const ids = new Set(today.map((r) => r.habit));
  return { done: habits.filter((h) => ids.has(h.id)), left: habits.filter((h) => !ids.has(h.id)) };
}

function lower(name: string): string {
  return name.charAt(0).toLowerCase() + name.slice(1);
}

export const actions: Actions = {
  checkHabit: async ({ habit = '' }) => {
    const habits = savedHabits();
    if (!habits.length) return 'Add a habit in the app first';
    const h = findHabit(habits, String(habit));
    if (!h) return `No habit called "${String(habit).trim()}"`;
    const already = await checkins.count({ since: hatch.data.today(), where: { habit: h.id } });
    if (already > 0) return `${h.name} is already done today`;
    const rec = await checkins.add({ habit: h.id, name: h.name });
    const { done, left } = await todaySummary(habits);
    const text = left.length === 0
      ? `${h.name} done. All ${habits.length} done today`
      : `${h.name} done. ${done.length} of ${habits.length} today`;
    return { text, undo: async () => { await checkins.remove(rec.id); } };
  },

  habitsToday: async () => {
    const habits = savedHabits();
    if (!habits.length) return 'No habits yet. Add one in the app.';
    const { done, left } = await todaySummary(habits);
    if (left.length === 0) return `All ${habits.length} habits done today.`;
    if (done.length === 0) return `None done yet. Up next: ${lower(left[0].name)}.`;
    return `${done.length} of ${habits.length} done. Left: ${left.map((h) => lower(h.name)).join(', ')}.`;
  },
};

// ---- the screen ---------------------------------------------------------------

export default function App() {
  const theme = useTheme();
  const haptics = useHaptics();
  const [habits, setHabits] = useShared<Habit[]>('habits', DEFAULT_HABITS);
  const starts = React.useMemo(dayStarts, [hatch.data.today()]);
  const log = useCollection<Checkin>(COLLECTION, { since: starts[HISTORY_DAYS - 1] });

  const [editing, setEditing] = React.useState(false);
  const [sheet, setSheet] = React.useState<{ habit: Habit | null } | null>(null);

  // Actions run without this screen: keep a copy of the habits where they can read it.
  React.useEffect(() => { hatch.store.set('habitsMirror', habits); }, [habits]);

  const byHabit = React.useMemo(() => doneDays(log.records, starts), [log.records, starts]);
  const isDone = (id: string, d: number) => byHabit.get(id)?.has(d) ?? false;

  const total = habits.length;
  const doneToday = habits.filter((h) => isDone(h.id, 0)).length;
  const hasHistory = log.records.length > 0;

  const week = React.useMemo(() => {
    const out: { label: string; value: number }[] = [];
    for (let d = 6; d >= 0; d--) {
      out.push({
        label: d === 0 ? 'Today' : WEEKDAY[new Date(starts[d]).getDay()],
        value: habits.filter((h) => isDone(h.id, d)).length,
      });
    }
    return out;
  }, [byHabit, habits, starts]);

  const perfectStreak = total ? streakOf((d) => habits.every((h) => isDone(h.id, d))) : 0;

  const weekPct = React.useMemo(() => {
    if (!total || !hasHistory) return 0;
    const first = Math.min(...log.records.map((r) => r.at));
    const tracked = Math.min(7, Math.max(1, dayIndex(starts, first) + 1));
    let hits = 0;
    for (const h of habits) for (let d = 0; d < tracked; d++) if (isDone(h.id, d)) hits++;
    return Math.round((hits / (total * tracked)) * 100);
  }, [byHabit, habits, starts, hasHistory]);

  const toggle = async (h: Habit) => {
    if (editing) { setSheet({ habit: h }); return; }
    if (isDone(h.id, 0)) {
      haptics.toggle();
      const today = log.records.filter((r) => r.habit === h.id && r.at >= starts[0]);
      for (const r of today) await log.remove(r.id);
      return;
    }
    if (doneToday + 1 === total) haptics.done(); else haptics.tap();
    await log.add({ habit: h.id, name: h.name });
  };

  const save = (h: Habit) => {
    setHabits((prev) => {
      const i = prev.findIndex((x) => x.id === h.id);
      if (i < 0) return [...prev, h];
      const next = prev.slice();
      next[i] = h;
      return next;
    });
    setSheet(null);
  };

  const remove = (id: string) => {
    setHabits((prev) => prev.filter((x) => x.id !== id));
    setSheet(null);
  };

  // ---- hero copy
  let heroValue = `${doneToday}/${total}`;
  let heroCaption: string;
  if (!hasHistory) {
    heroValue = `${total} ${total === 1 ? 'habit' : 'habits'}`;
    heroCaption = 'Tap a habit when it\'s done. Your week and streaks start there.';
  } else if (doneToday === total) {
    heroCaption = perfectStreak > 1 ? `All done. ${perfectStreak} full days in a row.` : 'All done. Nice.';
  } else {
    const left = habits.filter((h) => !isDone(h.id, 0));
    heroCaption = left.length === 1 ? `Just ${lower(left[0].name)} to go` : `${left.length} to go`;
  }

  const groups = WHEN_ORDER
    .map((w) => ({ when: w, items: habits.filter((h) => h.when === w) }))
    .filter((g) => g.items.length > 0);

  let row = 0;

  return (
    <>
      <AppBar
        title="Habits"
        actions={total ? [{
          icon: editing ? 'check' : 'pencil-outline',
          label: editing ? 'Done editing' : 'Edit habits',
          onPress: () => setEditing((e) => !e),
        }] : []}
      />
      <Screen>
        {total === 0 ? (
          <EmptyState
            icon="sprout"
            title="Pick a few small things"
            body="Reading, a walk, water before coffee. Tick them off each day and watch your streaks grow."
            action={{ label: 'Add a habit', onPress: () => setSheet({ habit: null }) }}
          />
        ) : (
          <View style={{ gap: theme.space.xl }}>
            <Hero label="Today" value={heroValue} caption={heroCaption} icon="check-circle-outline" tone="primary">
              {hasHistory ? <BarChart data={week} goal={total} highlight={6} /> : null}
            </Hero>

            {hasHistory ? (
              <Grid columns={2}>
                <StatCard
                  icon="fire" label="Full days" tone="tertiary"
                  value={perfectStreak} unit={perfectStreak === 1 ? 'day' : 'days'}
                  caption={perfectStreak ? 'in a row' : 'Finish all today to start'}
                />
                <StatCard icon="calendar-check" label="This week" value={`${weekPct}%`} caption="of habits kept" />
              </Grid>
            ) : null}

            {log.error ? (
              <Card variant="filled">
                <Text variant="body" color="onSurfaceVariant">
                  Couldn't open your habit history. Close Habits and try again.
                </Text>
              </Card>
            ) : !log.ready ? (
              <Progress />
            ) : null}

            {editing ? (
              <Text variant="label" color="onSurfaceVariant">Tap a habit to rename it, change its icon or remove it.</Text>
            ) : null}

            {groups.map((g) => (
              <Section key={g.when} title={WHEN_TITLE[g.when]}>
                <List>
                  {g.items.map((h) => {
                    const done = isDone(h.id, 0);
                    const streak = streakOf((d) => isDone(h.id, d));
                    const supporting = streak >= 2
                      ? `${streak} days in a row`
                      : done ? 'Done today' : streak === 1 ? 'Done yesterday' : 'Start a streak today';
                    return (
                      <Appear key={h.id} index={row++}>
                        <ListItem
                          title={h.name}
                          supporting={supporting}
                          icon={h.icon}
                          onPress={() => toggle(h)}
                          trailing={editing
                            ? <Icon name="chevron-right" color="onSurfaceVariant" />
                            : <Icon name={done ? 'check-circle' : 'circle-outline'} size={28} color={done ? 'primary' : 'onSurfaceVariant'} />}
                        />
                      </Appear>
                    );
                  })}
                </List>
              </Section>
            ))}
          </View>
        )}
      </Screen>
      {total > 0 ? <FAB icon="plus" label="New habit" onPress={() => setSheet({ habit: null })} /> : null}

      <HabitSheet
        open={sheet != null}
        habit={sheet?.habit ?? null}
        onClose={() => setSheet(null)}
        onSave={save}
        onRemove={remove}
      />
    </>
  );
}

// ---- add / edit sheet -----------------------------------------------------------

function HabitSheet(props: {
  open: boolean;
  habit: Habit | null;
  onClose: () => void;
  onSave: (h: Habit) => void;
  onRemove: (id: string) => void;
}) {
  const { open, habit, onClose, onSave, onRemove } = props;
  const theme = useTheme();
  const haptics = useHaptics();
  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string | null>(null);
  const [when, setWhen] = React.useState<When>('day');
  const [confirm, setConfirm] = React.useState(false);
  const [hint, setHint] = React.useState<string | undefined>(undefined);

  React.useEffect(() => {
    if (!open) return;
    setName(habit?.name ?? '');
    setIcon(habit?.icon ?? null);
    setWhen(habit?.when ?? 'day');
    setHint(undefined);
    setConfirm(false);
  }, [open, habit]);

  const shownIcon = icon ?? guessIcon(name);

  const submit = () => {
    const clean = name.trim();
    if (!clean) { setHint('Give it a short name first'); haptics.error(); return; }
    haptics.done();
    onSave({ id: habit?.id ?? newId(), name: clean, icon: shownIcon, when });
  };

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ ...StyleSheet.absoluteFillObject, backgroundColor: theme.colors.scrim, opacity: 0.32 }} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={{
            backgroundColor: theme.colors.surfaceContainerLow,
            borderTopLeftRadius: theme.radius.lg,
            borderTopRightRadius: theme.radius.lg,
            padding: theme.space.xl,
            paddingBottom: theme.space.xxl,
            gap: theme.space.lg,
          }}
        >
          <View style={{ alignItems: 'center' }}>
            <View style={{ width: 32, height: 4, borderRadius: theme.radius.full, backgroundColor: theme.colors.outlineVariant }} />
          </View>
          <Text variant="title">{habit ? 'Edit habit' : 'New habit'}</Text>

          <TextField label="Habit" value={name} onChangeText={(t) => { setName(t); setHint(undefined); }} placeholder="Walk after lunch" error={hint} />

          <View style={{ gap: theme.space.sm }}>
            <Text variant="label" color="onSurfaceVariant">When</Text>
            <SegmentedButtons<When>
              value={when}
              onValueChange={setWhen}
              options={[
                { value: 'morning', label: 'Morning' },
                { value: 'day', label: 'Day' },
                { value: 'evening', label: 'Evening' },
              ]}
            />
          </View>

          <View style={{ gap: theme.space.sm }}>
            <Text variant="label" color="onSurfaceVariant">Icon</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.xs }}>
              {ICONS.map((i) => (
                <IconButton
                  key={i}
                  icon={i}
                  accessibilityLabel={`Icon ${i.replace(/-/g, ' ')}`}
                  variant={i === shownIcon ? 'filled' : 'standard'}
                  onPress={() => { haptics.tap(); setIcon(i); }}
                />
              ))}
            </View>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: theme.space.sm }}>
            {habit ? <Button title="Remove" variant="text" icon="trash-can-outline" onPress={() => setConfirm(true)} /> : null}
            <Button title={habit ? 'Save' : 'Add'} variant="filled" icon="check" onPress={submit} />
          </View>
        </View>
      </KeyboardAvoidingView>

      <Dialog
        visible={confirm}
        title={`Remove ${habit?.name ?? 'this habit'}?`}
        body="It leaves your list. The days you already did it stay in your history."
        confirm={{ label: 'Remove', onPress: () => { setConfirm(false); if (habit) onRemove(habit.id); } }}
        cancel={{ label: 'Keep', onPress: () => setConfirm(false) }}
        onDismiss={() => setConfirm(false)}
      />
    </Modal>
  );
}
