import React from 'react';
import { View } from 'react-native';
import {
  AppBar, Screen, Text, Card, List, ListItem, Section, EmptyState, TextField, Button,
  IconButton, Icon, Progress, Dialog, useTheme, useHaptics, useShared, useCollection,
} from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';

type Habit = { id: string; name: string };
type Checkin = { habitId: string; habit: string };

const COLLECTION = 'habits.checkins';
const MIRROR_KEY = 'habitList';
const DEFAULT_HABITS: Habit[] = [
  { id: 'reading', name: 'Reading' },
  { id: 'stretching', name: 'Stretching' },
  { id: 'no-phone-10pm', name: 'No phone after 10pm' },
];

function iconFor(name: string): string {
  const n = name.toLowerCase();
  if (/read|book/.test(n)) return 'book-open-variant';
  if (/stretch|yoga/.test(n)) return 'yoga';
  if (/phone|screen/.test(n)) return 'cellphone-off';
  if (/walk|steps/.test(n)) return 'walk';
  if (/run|jog/.test(n)) return 'run';
  if (/water|drink/.test(n)) return 'cup-water';
  if (/meditat|breath/.test(n)) return 'meditation';
  if (/sleep|bed/.test(n)) return 'bed';
  if (/gym|workout|exercise|push/.test(n)) return 'dumbbell';
  if (/journal|write/.test(n)) return 'notebook-outline';
  if (/vitamin|pill|medic/.test(n)) return 'pill';
  return 'checkbox-marked-circle-outline';
}

const dayKey = (ms: number) => new Date(ms).toDateString();

function streakOf(days: Set<string>): number {
  const d = new Date();
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d.getTime()))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

// ---- actions (run from the Hatch bar, no screen) ----------------------------

const checkins = hatch.data.collection<Checkin>(COLLECTION);

async function knownHabits(): Promise<Habit[]> {
  const saved = (await hatch.store.get(MIRROR_KEY)) as Habit[] | undefined;
  return Array.isArray(saved) && saved.length ? saved : DEFAULT_HABITS;
}

function findHabit(habits: Habit[], spoken: string): Habit | undefined {
  const q = spoken.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return undefined;
  const norm = (h: Habit) => h.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return (
    habits.find((h) => norm(h) === q) ||
    habits.find((h) => norm(h).includes(q) || q.includes(norm(h))) ||
    habits.find((h) => {
      const words = norm(h).split(' ').filter((w) => w.length > 3);
      return words.some((w) => q.includes(w.slice(0, 5)));
    })
  );
}

async function todaySummary(habits: Habit[]): Promise<{ done: number; left: Habit[] }> {
  const recs = await checkins.query({ since: hatch.data.today() });
  const doneIds = new Set(recs.map((r) => r.habitId));
  const left = habits.filter((h) => !doneIds.has(h.id));
  return { done: habits.length - left.length, left };
}

export const actions: Actions = {
  checkHabit: async ({ habit = '' }) => {
    const habits = await knownHabits();
    const h = findHabit(habits, String(habit));
    if (!h) return habit ? `No habit called "${habit}" yet` : 'Say which habit you did';
    const already = await checkins.count({ since: hatch.data.today(), where: { habitId: h.id } });
    if (already > 0) return `${h.name} is already done today`;
    const rec = await checkins.add({ habitId: h.id, habit: h.name });
    const { done } = await todaySummary(habits);
    return {
      text: `${h.name} done, ${done} of ${habits.length} today`,
      undo: async () => { await checkins.remove(rec.id); },
    };
  },
  habitsToday: async () => {
    const habits = await knownHabits();
    const { done, left } = await todaySummary(habits);
    if (left.length === 0) return `All ${habits.length} habits done today`;
    return `${done} of ${habits.length} done. Left: ${left.map((h) => h.name).join(', ')}`;
  },
};

// ---- screen ----------------------------------------------------------------

export default function App() {
  const theme = useTheme();
  const haptics = useHaptics();
  const [habits, setHabits] = useShared<Habit[]>('habits', DEFAULT_HABITS);
  const [editing, setEditing] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [removing, setRemoving] = React.useState<Habit | null>(null);

  const since = React.useMemo(() => hatch.data.daysAgo(60), []);
  const log = useCollection<Checkin>(COLLECTION, { since });

  // Keep a copy where the Hatch bar actions can read it.
  React.useEffect(() => { hatch.store.set(MIRROR_KEY, habits); }, [habits]);

  const today = dayKey(Date.now());
  const daysByHabit = React.useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const r of log.records) {
      if (!m.has(r.habitId)) m.set(r.habitId, new Set());
      m.get(r.habitId)!.add(dayKey(r.at));
    }
    return m;
  }, [log.records]);

  const isDone = (h: Habit) => daysByHabit.get(h.id)?.has(today) ?? false;
  const doneCount = habits.filter(isDone).length;

  const toggle = async (h: Habit) => {
    if (isDone(h)) {
      haptics.toggle();
      const todays = log.records.filter((r: DataRecord<Checkin>) => r.habitId === h.id && dayKey(r.at) === today);
      for (const r of todays) await log.remove(r.id);
    } else {
      await log.add({ habitId: h.id, habit: h.name });
      if (doneCount + 1 === habits.length) haptics.done();
      else haptics.tap();
    }
  };

  const addHabit = () => {
    const name = newName.trim();
    if (!name) return;
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`;
    setHabits([...habits, { id, name }]);
    setNewName('');
    haptics.tap();
  };

  const subtitle = (h: Habit) => {
    const streak = streakOf(daysByHabit.get(h.id) ?? new Set());
    if (streak === 0) return 'Not done today';
    const days = `${streak} ${streak === 1 ? 'day' : 'days'} in a row`;
    return isDone(h) ? `Done today, ${days}` : `${days}, keep it going`;
  };

  return (
    <>
      <AppBar
        title="Habits"
        actions={[{
          icon: editing ? 'check' : 'pencil-outline',
          label: editing ? 'Done editing' : 'Edit habits',
          onPress: () => { setEditing(!editing); setNewName(''); },
        }]}
      />
      <Screen>
        {habits.length === 0 && !editing ? (
          <EmptyState
            icon="checkbox-marked-circle-outline"
            title="No habits yet"
            body="Add the things you want to do every day."
            action={{ label: 'Add a habit', onPress: () => setEditing(true) }}
          />
        ) : (
          <>
            {!editing && (
              <View style={{ marginBottom: theme.space.xl, gap: theme.space.sm }}>
                <Text variant="display" style={{ fontVariant: ['tabular-nums'] }}>
                  {doneCount} of {habits.length}
                </Text>
                <Text variant="body" color="onSurfaceVariant">
                  {doneCount === habits.length ? 'All done today. Nice work.' : 'done today'}
                </Text>
                <Progress value={habits.length ? doneCount / habits.length : 0} />
              </View>
            )}

            {log.error && (
              <Text variant="body" color="onSurfaceVariant" style={{ marginBottom: theme.space.lg }}>
                Couldn't open your habit history. Close and reopen the app to try again.
              </Text>
            )}

            <Section title={editing ? 'Your habits' : 'Today'}>
              <List>
                {habits.map((h) => (
                  <ListItem
                    key={h.id}
                    title={h.name}
                    supporting={editing ? undefined : subtitle(h)}
                    icon={iconFor(h.name)}
                    onPress={editing ? undefined : () => toggle(h)}
                    trailing={
                      editing ? (
                        <IconButton
                          icon="delete-outline"
                          accessibilityLabel={`Remove ${h.name}`}
                          onPress={() => setRemoving(h)}
                        />
                      ) : (
                        <Icon
                          name={isDone(h) ? 'check-circle' : 'circle-outline'}
                          size={28}
                          color={isDone(h) ? 'primary' : 'onSurfaceVariant'}
                        />
                      )
                    }
                  />
                ))}
              </List>
            </Section>

            {editing && (
              <Section title="Add a habit" style={{ marginTop: theme.space.xl }}>
                <Card>
                  <View style={{ gap: theme.space.md }}>
                    <TextField
                      label="Habit"
                      placeholder="Like a 10 minute walk"
                      value={newName}
                      onChangeText={setNewName}
                    />
                    <Button title="Add" icon="plus" onPress={addHabit} disabled={!newName.trim()} />
                  </View>
                </Card>
              </Section>
            )}
          </>
        )}
      </Screen>
      <Dialog
        visible={removing != null}
        title={`Remove ${removing?.name ?? ''}?`}
        body="Your past days stay saved."
        confirm={{
          label: 'Remove',
          onPress: () => {
            if (removing) setHabits(habits.filter((h) => h.id !== removing.id));
            setRemoving(null);
          },
        }}
        cancel={{ label: 'Keep', onPress: () => setRemoving(null) }}
        onDismiss={() => setRemoving(null)}
      />
    </>
  );
}
