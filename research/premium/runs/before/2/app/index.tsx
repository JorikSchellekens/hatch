import React from 'react';
import { View } from 'react-native';
import {
  AppBar, Screen, Text, Button, List, ListItem, EmptyState, TextField, NumberField,
  FAB, IconButton, Dialog, Toast, Card, Progress, useTheme, useHaptics, useCollection,
} from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';

type Plant = { name: string; everyDays: number };
type Watering = { plantId: string; plant: string };

const DAY = 86400000;
const LOOKBACK = 120;
const plantsCol = hatch.data.collection<Plant>('plants.list');
const wateringsCol = hatch.data.collection<Watering>('plants.waterings');

function startOfDay(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Days until the plant needs water: 0 = today, negative = late, null = never watered.
function daysLeft(plant: DataRecord<Plant>, waterings: DataRecord<Watering>[]): number | null {
  let last = 0;
  for (const w of waterings) if (w.plantId === plant.id && w.at > last) last = w.at;
  if (!last) return null;
  const due = startOfDay(last) + plant.everyDays * DAY;
  return Math.round((due - hatch.data.today()) / DAY);
}

function needsWater(left: number | null) {
  return left === null || left <= 0;
}

function describe(left: number | null) {
  if (left === null) return 'Not watered yet';
  if (left < -1) return `${-left} days late`;
  if (left === -1) return '1 day late';
  if (left === 0) return 'Needs water today';
  if (left === 1) return 'Water tomorrow';
  return `Water in ${left} days`;
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

async function loadAll() {
  const [plants, waterings] = await Promise.all([
    plantsCol.query(),
    wateringsCol.query({ since: hatch.data.daysAgo(LOOKBACK) }),
  ]);
  return { plants, waterings };
}

function findPlant(plants: DataRecord<Plant>[], said: string) {
  const q = said.trim().toLowerCase().replace(/^(the|my)\s+/, '');
  return (
    plants.find((p) => p.name.toLowerCase() === q) ??
    plants.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase()))
  );
}

export const actions: Actions = {
  waterPlant: async ({ plant = '' }) => {
    const { plants } = await loadAll();
    const found = findPlant(plants, String(plant));
    if (!found) return `No plant called ${plant}`;
    const rec = await wateringsCol.add({ plantId: found.id, plant: found.name });
    const next = found.everyDays === 1 ? 'tomorrow' : `in ${found.everyDays} days`;
    return {
      text: `Watered ${found.name}, next ${next}`,
      undo: async () => { await wateringsCol.remove(rec.id); },
    };
  },
  waterDue: async () => {
    const { plants, waterings } = await loadAll();
    const due = plants.filter((p) => needsWater(daysLeft(p, waterings)));
    if (!due.length) return 'No plants need water';
    const added: DataRecord<Watering>[] = [];
    for (const p of due) added.push(await wateringsCol.add({ plantId: p.id, plant: p.name }));
    return {
      text: `Watered ${due.length} ${due.length === 1 ? 'plant' : 'plants'}`,
      undo: async () => { for (const r of added) await wateringsCol.remove(r.id); },
    };
  },
  plantsDue: async () => {
    const { plants, waterings } = await loadAll();
    if (!plants.length) return 'No plants added yet.';
    const due = plants.filter((p) => needsWater(daysLeft(p, waterings))).map((p) => p.name);
    if (!due.length) return 'All your plants are watered.';
    return `Water ${joinNames(due)} today.`;
  },
};

type Route = { kind: 'list' } | { kind: 'edit'; id: string | null };

export default function App() {
  const [view, setView] = React.useState<Route>({ kind: 'list' });
  if (view.kind === 'edit') return <EditPlant id={view.id} onDone={() => setView({ kind: 'list' })} />;
  return <PlantList onEdit={(id) => setView({ kind: 'edit', id })} />;
}

function PlantList({ onEdit }: { onEdit: (id: string | null) => void }) {
  const { space } = useTheme();
  const haptics = useHaptics();
  const plants = useCollection<Plant>('plants.list');
  const waterings = useCollection<Watering>('plants.waterings', { since: hatch.data.daysAgo(LOOKBACK) });
  const [toast, setToast] = React.useState<{ text: string; id: string } | null>(null);

  const rows = plants.records
    .map((p) => ({ plant: p, left: daysLeft(p, waterings.records) }))
    .sort((a, b) => (a.left ?? -9999) - (b.left ?? -9999) || a.plant.name.localeCompare(b.plant.name));
  const dueCount = rows.filter((r) => needsWater(r.left)).length;

  const water = async (p: DataRecord<Plant>) => {
    haptics.done();
    const rec = await waterings.add({ plantId: p.id, plant: p.name });
    setToast({ text: `Watered ${p.name}`, id: rec.id });
  };

  let body: React.ReactNode;
  if (plants.error || waterings.error) {
    body = <EmptyState icon="sprout" title="Can't see your plants right now" body="Try opening the app again in a moment." />;
  } else if (!plants.ready || !waterings.ready) {
    body = <Progress />;
  } else if (!rows.length) {
    body = (
      <EmptyState
        icon="sprout"
        title="No plants yet"
        body="Add your first plant and how often it needs water."
        action={{ label: 'Add a plant', onPress: () => onEdit(null) }}
      />
    );
  } else {
    body = (
      <View style={{ gap: space.xl }}>
        <Card variant="filled">
          <Text variant="headline">
            {dueCount === 0 ? 'All watered' : `${dueCount} ${dueCount === 1 ? 'plant needs' : 'plants need'} water`}
          </Text>
          <Text variant="body" color="onSurfaceVariant">
            {dueCount === 0 ? 'Nothing to do today.' : 'Tap the can after you water one.'}
          </Text>
        </Card>
        <List>
          {rows.map(({ plant, left }) => (
            <ListItem
              key={plant.id}
              title={plant.name}
              supporting={describe(left)}
              icon={needsWater(left) ? 'water-alert' : 'sprout'}
              onPress={() => onEdit(plant.id)}
              trailing={
                <IconButton
                  icon="watering-can"
                  variant={needsWater(left) ? 'filled' : 'standard'}
                  accessibilityLabel={`Watered ${plant.name}`}
                  onPress={() => water(plant)}
                />
              }
            />
          ))}
        </List>
      </View>
    );
  }

  return (
    <>
      <AppBar title="Plants" />
      <Screen>{body}</Screen>
      {rows.length > 0 && <FAB icon="plus" label="Add a plant" onPress={() => onEdit(null)} />}
      <Toast
        message={toast?.text ?? null}
        onDismiss={() => setToast(null)}
        action={toast ? { label: 'Undo', onPress: () => { waterings.remove(toast.id); setToast(null); } } : undefined}
      />
    </>
  );
}

function EditPlant({ id, onDone }: { id: string | null; onDone: () => void }) {
  const { space } = useTheme();
  const haptics = useHaptics();
  const plants = useCollection<Plant>('plants.list');
  const existing = id ? plants.records.find((p) => p.id === id) : undefined;
  const [name, setName] = React.useState('');
  const [every, setEvery] = React.useState<number | null>(7);
  const [loaded, setLoaded] = React.useState(!id);
  const [askRemove, setAskRemove] = React.useState(false);
  const [hint, setHint] = React.useState<string | undefined>();

  React.useEffect(() => {
    if (!loaded && existing) {
      setName(existing.name);
      setEvery(existing.everyDays);
      setLoaded(true);
    }
  }, [existing, loaded]);

  const save = async () => {
    const clean = name.trim();
    if (!clean) { setHint('Add a name first'); return; }
    const everyDays = Math.max(1, Math.round(every ?? 7));
    if (existing) await plants.update(existing.id, { name: clean, everyDays });
    else await plants.add({ name: clean, everyDays });
    haptics.done();
    onDone();
  };

  return (
    <>
      <AppBar title={id ? 'Edit plant' : 'New plant'} onBack={onDone} />
      <Screen>
        <View style={{ gap: space.lg }}>
          <TextField
            label="Name"
            value={name}
            onChangeText={(t) => { setName(t); setHint(undefined); }}
            placeholder="Fern by the window"
            error={hint}
          />
          <NumberField label="Water every how many days" value={every} onChange={setEvery} step={1} min={1} max={60} />
          <Button title="Save" size="large" onPress={save} />
          {existing && <Button title="Remove plant" variant="text" icon="delete-outline" onPress={() => setAskRemove(true)} />}
        </View>
      </Screen>
      <Dialog
        visible={askRemove}
        title={`Remove ${existing?.name ?? 'this plant'}?`}
        confirm={{ label: 'Remove', onPress: async () => { setAskRemove(false); if (existing) await plants.remove(existing.id); onDone(); } }}
        cancel={{ label: 'Keep', onPress: () => setAskRemove(false) }}
        onDismiss={() => setAskRemove(false)}
      />
    </>
  );
}
