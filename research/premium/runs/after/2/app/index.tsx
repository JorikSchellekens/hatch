import React from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  AppBar, Screen, Text, Button, Hero, StatCard, Grid, Section, List, ListItem, IconButton,
  EmptyState, FAB, Dialog, TextField, NumberField, SegmentedButtons, Appear, Card, Progress, Toast, Chip,
  useTheme, useHaptics, useShared, useCollection,
} from '@hatch/kit';
import hatch, { type Actions } from 'hatch';

// ---- model --------------------------------------------------------------------

type Plant = {
  id: string;
  name: string;
  icon: string;
  /** Water every this many days. */
  every: number;
  spot: string;
  /** When it was last watered before the app knew about it (ms). */
  start: number;
};

/** One record per watering, in the shared collection plants.waterings. */
type Watering = { plant: string; name: string };

const COLLECTION = 'plants.waterings';
const waterings = hatch.data.collection<Watering>(COLLECTION);

const DAY = 86400000;
const HISTORY_DAYS = 400;

const ICONS = [
  'sprout', 'leaf', 'flower', 'flower-tulip', 'flower-poppy', 'cactus',
  'palm-tree', 'pine-tree', 'grass', 'clover', 'spa', 'seed',
];

/** Name hints: icon and a sensible watering rhythm. */
const HINTS: [RegExp, string, number][] = [
  [/cact|succul|aloe|jade|echever|haworth/, 'cactus', 14],
  [/snake|sansev|zz|zamio/, 'grass', 14],
  [/palm|dracaena|yucca/, 'palm-tree', 7],
  [/fern|calathea|maranta|prayer/, 'leaf', 3],
  [/orchid|rose|lily|peace|anthur|begonia|violet|hibisc|gerani/, 'flower', 7],
  [/tulip|daffod|bulb/, 'flower-tulip', 4],
  [/basil|mint|herb|parsley|chive|corian|cilantro|thyme|rosemary/, 'sprout', 2],
  [/bonsai|pine|fir|olive|lemon|fig|tree/, 'pine-tree', 5],
  [/clover|oxalis/, 'clover', 4],
  [/monstera|pothos|philo|ivy|rubber|calath|alocasia/, 'leaf', 7],
];

function hintFor(name: string): { icon: string; every: number } | null {
  const n = name.toLowerCase();
  for (const [re, icon, every] of HINTS) if (re.test(n)) return { icon, every };
  return null;
}

function newId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// ---- days ---------------------------------------------------------------------

function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Whole calendar days from a to b (DST-safe). */
function daysBetween(a: number, b: number): number {
  return Math.round((dayStart(b) - dayStart(a)) / DAY);
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Status = { plant: Plant; last: number; left: number; due: number };

/** Days until it needs water (0 = today, negative = late). */
function statusOf(plant: Plant, last: number | undefined, now = Date.now()): Status {
  const l = Math.max(last ?? 0, plant.start);
  const due = dayStart(l) + plant.every * DAY;
  return { plant, last: l, left: daysBetween(now, due), due };
}

function dueText(left: number, due: number): string {
  if (left < -1) return `${-left} days late`;
  if (left === -1) return '1 day late';
  if (left === 0) return 'Today';
  if (left === 1) return 'Tomorrow';
  if (left < 7) return WEEKDAY[new Date(due).getDay()];
  return `In ${left} days`;
}

function shortDue(left: number, due: number): string {
  if (left <= 0) return 'Today';
  if (left === 1) return 'Tmrw';
  if (left < 7) return WEEKDAY[new Date(due).getDay()].slice(0, 3);
  return `${left} d`;
}

function agoText(ms: number, now = Date.now()): string {
  const d = daysBetween(ms, now);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}

function everyText(n: number): string {
  if (n === 1) return 'every day';
  if (n === 7) return 'every week';
  if (n === 14) return 'every 2 weeks';
  return `every ${n} days`;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function lastByPlant(records: { plant: string; at: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of records) if ((map.get(r.plant) ?? 0) < r.at) map.set(r.plant, r.at);
  return map;
}

// ---- actions: work from the Hatch bar -------------------------------------------

function savedPlants(): Plant[] {
  return hatch.store.get<Plant[]>('plantsMirror') ?? [];
}

async function statuses(plants: Plant[]): Promise<Status[]> {
  const recs = await waterings.query({ since: hatch.data.daysAgo(HISTORY_DAYS) });
  const last = lastByPlant(recs);
  return plants.map((p) => statusOf(p, last.get(p.id))).sort((a, b) => a.left - b.left);
}

const FILLER = new Set(['my', 'the', 'a', 'an', 'some', 'plant', 'plants', 'i', 'just', 'big', 'little', 'small']);

function words(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w));
}

/** The plant the person most likely meant ("monstera" finds Big monstera, "kitchen" finds the basil in the kitchen). */
function findPlant(plants: Plant[], said: string): Plant | null {
  const asked = words(said);
  if (!asked.length) return null;
  let best: Plant | null = null;
  let bestScore = 0;
  for (const p of plants) {
    const name = words(p.name);
    const spot = words(p.spot);
    let score = 0;
    for (const a of asked) {
      for (const w of name) {
        if (a === w) score += 3;
        else if (a.length >= 3 && w.length >= 3 && (a.startsWith(w.slice(0, 4)) || w.startsWith(a.slice(0, 4)))) score += 2;
      }
      for (const w of spot) if (a === w) score += 1;
    }
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}

async function nextLine(plants: Plant[]): Promise<string> {
  const s = await statuses(plants);
  const due = s.filter((x) => x.left <= 0);
  if (due.length) return `Still thirsty: ${joinNames(due.map((x) => x.plant.name))}`;
  const n = s[0];
  return `Next: ${n.plant.name}, ${dueText(n.left, n.due).toLowerCase()}`;
}

export const actions: Actions = {
  waterPlant: async ({ plant = '' }) => {
    const plants = savedPlants();
    if (!plants.length) return 'Add a plant in the app first';
    const p = findPlant(plants, String(plant));
    if (!p) return `No plant called "${String(plant).trim()}"`;
    const rec = await waterings.add({ plant: p.id, name: p.name });
    const s = statusOf(p, rec.at);
    return {
      text: `${p.name} watered. Next ${dueText(s.left, s.due).toLowerCase()}`,
      undo: async () => { await waterings.remove(rec.id); },
    };
  },

  waterDue: async () => {
    const plants = savedPlants();
    if (!plants.length) return 'Add a plant in the app first';
    const due = (await statuses(plants)).filter((x) => x.left <= 0);
    if (!due.length) return 'None need water yet. ' + (await nextLine(plants));
    const added: { id: string }[] = [];
    for (const d of due) added.push(await waterings.add({ plant: d.plant.id, name: d.plant.name }));
    return {
      text: due.length === 1 ? `${due[0].plant.name} watered` : `${due.length} plants watered`,
      undo: async () => { for (const r of added) await waterings.remove(r.id); },
    };
  },

  plantsDue: async () => {
    const plants = savedPlants();
    if (!plants.length) return 'No plants yet. Add one in the app.';
    const s = await statuses(plants);
    const due = s.filter((x) => x.left <= 0);
    if (due.length === 1) return `${due[0].plant.name} needs water today.`;
    if (due.length > 1) return `${joinNames(due.map((x) => x.plant.name))} need water today.`;
    const n = s[0];
    return `All watered. Next is ${n.plant.name}, ${dueText(n.left, n.due).toLowerCase()}.`;
  },
};

// ---- the screen ---------------------------------------------------------------

export default function App() {
  const theme = useTheme();
  const haptics = useHaptics();
  const [plants, setPlants] = useShared<Plant[]>('plants', []);
  const since = React.useMemo(() => hatch.data.daysAgo(HISTORY_DAYS), [hatch.data.today()]);
  const log = useCollection<Watering>(COLLECTION, { since });

  const [sheet, setSheet] = React.useState<{ plant: Plant | null } | null>(null);
  const [toast, setToast] = React.useState<{ text: string; ids: string[] } | null>(null);

  // Actions run without this screen: keep a copy of the plants where they can read it.
  React.useEffect(() => { hatch.store.set('plantsMirror', plants); }, [plants]);

  const last = React.useMemo(() => lastByPlant(log.records), [log.records]);
  const all = React.useMemo(
    () => plants.map((p) => statusOf(p, last.get(p.id))).sort((a, b) => a.left - b.left || a.plant.name.localeCompare(b.plant.name)),
    [plants, last],
  );
  const due = all.filter((s) => s.left <= 0);
  const later = all.filter((s) => s.left > 0);

  const weekStart = hatch.data.daysAgo(6);
  const thisWeek = log.records.filter((r) => r.at >= weekStart && plants.some((p) => p.id === r.plant)).length;

  const water = async (list: Plant[]) => {
    if (!list.length) return;
    haptics.done();
    const ids: string[] = [];
    for (const p of list) ids.push((await log.add({ plant: p.id, name: p.name })).id);
    setToast({ text: list.length === 1 ? `${list[0].name} watered` : `${list.length} plants watered`, ids });
  };

  const undo = async () => {
    const ids = toast?.ids ?? [];
    setToast(null);
    haptics.tap();
    for (const id of ids) await log.remove(id);
  };

  const save = (p: Plant) => {
    setPlants((prev) => {
      const i = prev.findIndex((x) => x.id === p.id);
      if (i < 0) return [...prev, p];
      const next = prev.slice();
      next[i] = p;
      return next;
    });
    setSheet(null);
  };

  const remove = (id: string) => {
    setPlants((prev) => prev.filter((x) => x.id !== id));
    setSheet(null);
  };

  // ---- hero
  let hero: React.ReactNode = null;
  if (due.length) {
    const late = due.filter((s) => s.left < 0).length;
    hero = (
      <Hero
        label="Needs water today"
        value={due.length === 1 ? due[0].plant.name : `${due.length} plants`}
        caption={due.length === 1
          ? (due[0].left < 0 ? `${dueText(due[0].left, due[0].due)}. Last watered ${agoText(due[0].last)}.` : `Last watered ${agoText(due[0].last)}.`)
          : `${joinNames(due.map((s) => s.plant.name))}${late ? `. ${late} running late.` : '.'}`}
        icon="watering-can-outline"
        tone="tertiary"
      >
        <Button
          title={due.length === 1 ? 'Watered it' : 'Watered them all'}
          icon="water"
          variant="filled"
          size="large"
          onPress={() => water(due.map((s) => s.plant))}
        />
      </Hero>
    );
  } else if (later.length) {
    const n = later[0];
    const after = later[1];
    const when = (x: Status) => (x.left === 1 ? 'tomorrow' : x.left < 7 ? `on ${dueText(x.left, x.due)}` : `in ${x.left} days`);
    const first = when(n);
    hero = (
      <Hero
        label="Next to water"
        value={n.plant.name}
        caption={`${first.charAt(0).toUpperCase()}${first.slice(1)}${after ? `, then ${after.plant.name} ${when(after)}` : ''}. Everything else is fine.`}
        icon="water-check-outline"
        tone="primary"
      />
    );
  }

  return (
    <>
      <AppBar title="Plants" />
      <Screen>
        {plants.length === 0 ? (
          <EmptyState
            icon="sprout"
            title="Never guess when to water"
            body="Add each plant and how often it likes water. The thirsty ones show up here first, and one tap logs it."
            action={{ label: 'Add your first plant', onPress: () => setSheet({ plant: null }) }}
          />
        ) : (
          <View style={{ gap: theme.space.xl }}>
            <Appear>{hero}</Appear>

            <Grid columns={2}>
              <StatCard icon="sprout" label="Plants" value={plants.length} caption={due.length ? `${plants.length - due.length} happy` : 'All happy'} />
              <StatCard icon="water-outline" label="This week" value={thisWeek} unit={thisWeek === 1 ? 'watering' : 'waterings'} caption="last 7 days" />
            </Grid>

            {log.error ? (
              <Card variant="filled">
                <Text variant="body" color="onSurfaceVariant">
                  Couldn't open your watering history. Close Plants and try again.
                </Text>
              </Card>
            ) : !log.ready ? (
              <Progress />
            ) : null}

            {due.length ? (
              <Section title="Thirsty">
                <List>
                  {due.map((s, i) => (
                    <Appear key={s.plant.id} index={i}>
                      <ListItem
                        title={s.plant.name}
                        supporting={[s.left < 0 ? dueText(s.left, s.due) : 'Due today', s.plant.spot].filter(Boolean).join(' · ')}
                        icon={s.plant.icon}
                        onPress={() => setSheet({ plant: s.plant })}
                        trailing={
                          <IconButton
                            icon="watering-can"
                            variant="tonal"
                            accessibilityLabel={`Watered ${s.plant.name}`}
                            onPress={() => water([s.plant])}
                          />
                        }
                      />
                    </Appear>
                  ))}
                </List>
              </Section>
            ) : null}

            {later.length ? (
              <Section title="Coming up">
                <List>
                  {later.map((s, i) => (
                    <Appear key={s.plant.id} index={i}>
                      <ListItem
                        title={s.plant.name}
                        supporting={[`Watered ${agoText(s.last)}`, s.plant.spot].filter(Boolean).join(' · ')}
                        icon={s.plant.icon}
                        onPress={() => setSheet({ plant: s.plant })}
                        trailing={
                          <Text variant="label" color="onSurfaceVariant" style={{ fontVariant: ['tabular-nums'] }}>
                            {shortDue(s.left, s.due)}
                          </Text>
                        }
                      />
                    </Appear>
                  ))}
                </List>
              </Section>
            ) : null}
          </View>
        )}
      </Screen>
      {plants.length > 0 ? <FAB icon="plus" label="Add plant" onPress={() => setSheet({ plant: null })} /> : null}

      <PlantSheet
        open={sheet != null}
        plant={sheet?.plant ?? null}
        lastWatered={sheet?.plant ? all.find((s) => s.plant.id === sheet.plant!.id) ?? null : null}
        history={sheet?.plant ? log.records.filter((r) => r.plant === sheet.plant!.id).sort((a, b) => b.at - a.at).slice(0, 5).map((r) => r.at) : []}
        onClose={() => setSheet(null)}
        onSave={save}
        onRemove={remove}
        onWater={(p) => { setSheet(null); water([p]); }}
      />

      <Toast
        message={toast?.text ?? null}
        onDismiss={() => setToast(null)}
        action={{ label: 'Undo', onPress: undo }}
      />
    </>
  );
}

// ---- add / edit sheet -----------------------------------------------------------

type LastChoice = 'today' | 'yesterday' | 'while';

function PlantSheet(props: {
  open: boolean;
  plant: Plant | null;
  lastWatered: Status | null;
  history: number[];
  onClose: () => void;
  onSave: (p: Plant) => void;
  onRemove: (id: string) => void;
  onWater: (p: Plant) => void;
}) {
  const { open, plant, lastWatered, history, onClose, onSave, onRemove, onWater } = props;
  const theme = useTheme();
  const haptics = useHaptics();
  const [name, setName] = React.useState('');
  const [icon, setIcon] = React.useState<string | null>(null);
  const [every, setEvery] = React.useState<number | null>(null);
  const [spot, setSpot] = React.useState('');
  const [lastChoice, setLastChoice] = React.useState<LastChoice>('today');
  const [confirm, setConfirm] = React.useState(false);
  const [hint, setHint] = React.useState<string | undefined>(undefined);

  React.useEffect(() => {
    if (!open) return;
    setName(plant?.name ?? '');
    setIcon(plant?.icon ?? null);
    setEvery(plant?.every ?? null);
    setSpot(plant?.spot ?? '');
    setLastChoice('today');
    setHint(undefined);
    setConfirm(false);
  }, [open, plant]);

  const guess = hintFor(name);
  const shownIcon = icon ?? guess?.icon ?? 'sprout';
  const shownEvery = every ?? guess?.every ?? 7;

  const submit = () => {
    const clean = name.trim();
    if (!clean) { setHint('Give it a name first'); haptics.error(); return; }
    const days = Math.max(1, Math.min(90, Math.round(shownEvery)));
    let start = plant?.start ?? Date.now();
    if (!plant) {
      if (lastChoice === 'yesterday') start = Date.now() - DAY;
      // Not sure when: it's due today.
      if (lastChoice === 'while') start = Date.now() - days * DAY;
    }
    haptics.done();
    onSave({ id: plant?.id ?? newId(), name: clean, icon: shownIcon, every: days, spot: spot.trim(), start });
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
            maxHeight: '92%',
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: theme.space.xl, paddingBottom: theme.space.xxl, gap: theme.space.lg }}
          >
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 32, height: 4, borderRadius: theme.radius.full, backgroundColor: theme.colors.outlineVariant }} />
            </View>

            {plant && lastWatered ? (
              <Hero
                label={lastWatered.left <= 0 ? 'Needs water' : 'Next water'}
                value={dueText(lastWatered.left, lastWatered.due)}
                caption={`Last watered ${agoText(lastWatered.last)}, ${everyText(plant.every)}.`}
                icon={plant.icon}
                tone={lastWatered.left <= 0 ? 'tertiary' : 'primary'}
              >
                <Button title="Watered it now" icon="water" variant="tonal" onPress={() => onWater(plant)} />
              </Hero>
            ) : (
              <Text variant="title">New plant</Text>
            )}

            {plant && history.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm }}>
                {history.map((at) => (
                  <Chip key={at} icon="water-outline" label={new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} />
                ))}
              </View>
            ) : null}

            <TextField label="Name" value={name} onChangeText={(t) => { setName(t); setHint(undefined); }} placeholder="Monstera" error={hint} />

            <View style={{ gap: theme.space.sm }}>
              <NumberField label="Water every (days)" value={shownEvery} onChange={setEvery} step={1} min={1} max={90} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.sm }}>
                {[2, 3, 7, 14].map((n) => (
                  <Chip key={n} label={everyText(n).replace('every ', '')} selected={shownEvery === n} onPress={() => { haptics.tap(); setEvery(n); }} />
                ))}
              </View>
            </View>

            <TextField label="Spot (optional)" value={spot} onChangeText={setSpot} placeholder="Kitchen window" />

            {!plant ? (
              <View style={{ gap: theme.space.sm }}>
                <Text variant="label" color="onSurfaceVariant">Last watered</Text>
                <SegmentedButtons<LastChoice>
                  value={lastChoice}
                  onValueChange={setLastChoice}
                  options={[
                    { value: 'today', label: 'Today' },
                    { value: 'yesterday', label: 'Yesterday' },
                    { value: 'while', label: 'Not sure' },
                  ]}
                />
              </View>
            ) : null}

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
              {plant ? <Button title="Remove" variant="text" icon="trash-can-outline" onPress={() => setConfirm(true)} /> : null}
              <Button title={plant ? 'Save' : 'Add plant'} variant="filled" icon="check" onPress={submit} />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <Dialog
        visible={confirm}
        title={`Remove ${plant?.name ?? 'this plant'}?`}
        body="It leaves your list and you won't be reminded about it anymore."
        confirm={{ label: 'Remove', onPress: () => { setConfirm(false); if (plant) onRemove(plant.id); } }}
        cancel={{ label: 'Keep', onPress: () => setConfirm(false) }}
        onDismiss={() => setConfirm(false)}
      />
    </Modal>
  );
}
