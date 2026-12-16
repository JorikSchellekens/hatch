// Automations (SPEC 6.9): every app's rules in one place, grouped by the app
// they belong to. Switch one off, run it now, see what it did and why. A normal
// app on the public API (hatch.automations): change it like any other.
import React from 'react';
import { AppState, View } from 'react-native';
import * as Location from 'expo-location';
import hatch from 'hatch';
import type { RuleInfo, RuleNeed, RuleRun } from 'hatch';
import { AppBar, Button, Card, Chip, EmptyState, Icon, IconButton, Screen, Section, Switch, Text, TextField, useRules, useTheme } from '@hatch/kit';

const T = {
  title: 'Automations', // automations.title
  emptyTitle: 'No automations yet', // automations.empty.title
  emptyBody: 'Say one in the Hatch bar, like "every evening at 9, remind me to stretch" or "when I get to the gym, start my workout playlist".', // automations.empty.body
  runNow: 'Run now', // automations.runNow
  ran: 'Ran', // automations.ran
  allow: 'Allow', // automations.allow
  needsAllow: 'Waiting for your OK', // automations.needsAllow
  never: 'Not run yet', // automations.never
  next: (when: string) => `Next ${when}`, // automations.next
  recent: 'Recent runs', // automations.recent
  noRuns: 'No runs yet', // automations.noRuns
  fromCode: 'Set by the app', // automations.fromCode
  places: 'Places', // automations.places
  placesBody: 'Name a place to use it in automations, like "when I get to the gym".', // automations.places.body
  saveHere: 'Save where I am', // automations.places.saveHere
  placeName: 'Name', // automations.places.name
  save: 'Save', // automations.places.save
  cancel: 'Cancel', // automations.cancel
  noLocation: 'Hatch needs your location to save a place', // automations.places.noLocation
  setup: 'Some automations need a setting', // automations.setup.title
  open: 'Open', // automations.setup.open
  manageNo: 'Allow Automations to see your automations to use it.', // automations.manageNo
  tryAgain: 'Try again', // automations.tryAgain
};

/** automations.need.*: one line per Android setting. */
const NEED: Record<RuleNeed, string> = {
  notifications: 'Let Hatch show notifications', // automations.need.notifications
  notificationAccess: 'Let Hatch read notifications, for rules on other apps and music', // automations.need.notificationAccess
  usageAccess: 'Allow usage access, so opening an app anywhere counts', // automations.need.usageAccess
  backgroundLocation: 'Allow location all the time, for places', // automations.need.backgroundLocation
  location: 'Allow location, for Wi-Fi names and sunrise', // automations.need.location
  exactAlarm: 'Allow alarms, so timed ones run on the minute', // automations.need.exactAlarm
  dndAccess: 'Allow Do Not Disturb access', // automations.need.dndAccess
  calendar: 'Allow calendar, for event rules', // automations.need.calendar
  bluetooth: 'Allow nearby devices, for Bluetooth names', // automations.need.bluetooth
  photos: 'Allow photos, for rules on new screenshots', // automations.need.photos
  phone: 'Allow phone state, for call rules', // automations.need.phone
};

const p2 = (n: number) => String(n).padStart(2, '0');
function at(ms: number) {
  const d = new Date(ms);
  const now = new Date();
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return hm;
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${hm}`;
}

const STEP: Record<string, string> = {
  notify: 'notified you',
  action: 'ran an action',
  write: 'saved a record',
  open: 'opened an app',
  speak: 'spoke',
  play: 'played music',
  dnd: 'set Do Not Disturb',
  ringer: 'set the ringer',
  volume: 'set the volume',
  torch: 'used the torch',
  timer: 'set a timer',
  alarm: 'set an alarm',
  emit: 'told other apps',
  claude: 'asked Claude',
};

/** One run as a short line (automations.run.*). */
function runLine(r: RuleRun): string {
  if (r.switched) return r.switched === 'off' ? `Turned off${r.why === 'Stop this' ? ' from the notification' : ''}` : 'Turned on';
  switch (r.skipped) {
    case undefined:
      break;
    case 'state':
      return `Didn't run: not ${r.state ?? 'the right time'}`;
    case 'needs permission':
      return 'Didn\'t run: waiting for your OK';
    case 'cooldown':
      return 'Skipped: it just ran';
    case 'too often':
    case 'too many this hour':
      return 'Skipped: ran too often this hour';
    case 'missed':
      return 'Missed: the phone was off';
    case 'chain too long':
      return 'Skipped: too many in a row';
    default:
      return `Skipped: ${r.skipped}`;
  }
  if (r.error) return 'That didn\'t work';
  const failed = (r.steps ?? []).find((s) => !s.ok);
  // The music app opened, but Hatch did not see it play: say exactly that (automations.run.play.*).
  if (failed?.type === 'play' && failed.route === 'opened') {
    const app = failed.label || 'the music app';
    if (failed.why === 'needs notification access') return `Opened ${app}. Couldn't start the song without notification access`;
    if (failed.why === 'cannot confirm') return `Opened ${app}. Can't tell if it played without notification access`;
    return `Opened ${app}, but it didn't start playing`;
  }
  if (failed) return `${STEP[failed.type] ?? failed.type}: ${failed.error ?? 'failed'}`.replace(/^./, (c) => c.toUpperCase());
  const did = (r.steps ?? []).map((s) => STEP[s.type] ?? s.type);
  const why = r.why === 'manual' ? ' (run by hand)' : '';
  return did.length ? `${did.join(', ')}${why}`.replace(/^./, (c) => c.toUpperCase()) : `${T.ran}${why}`;
}

function RuleCard({ rule, runs, onChanged }: { rule: RuleInfo; runs: RuleRun[]; onChanged: () => void }) {
  const t = useTheme();
  const [open, setOpen] = React.useState(false);
  const [on, setOn] = React.useState(rule.on);
  React.useEffect(() => setOn(rule.on), [rule.on]);
  const last = runs[runs.length - 1];
  const status = rule.missing.length ? T.needsAllow : rule.access?.length ? NEED[rule.access[0]] ?? T.needsAllow : last ? `${at(last.t)}: ${runLine(last)}` : rule.next ? T.next(at(rule.next)) : T.never;
  return (
    <Card onPress={() => setOpen((o) => !o)} style={{ marginBottom: t.space.sm, borderRadius: t.radius.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <View style={{ flex: 1 }}>
          <Text variant="label">{rule.name}</Text>
          <Text color="onSurfaceVariant">{rule.whenText}</Text>
          <Text variant="small" color={rule.missing.length || rule.access?.length || (last && last.ok === false) ? 'error' : 'onSurfaceVariant'} style={{ marginTop: t.space.xs }}>
            {status}
          </Text>
        </View>
        <Switch
          value={on}
          onValueChange={(v) => {
            setOn(v);
            hatch.automations.setEnabled(rule.key, v).then(onChanged, () => setOn(!v));
          }}
        />
      </View>
      {open ? (
        <View style={{ marginTop: t.space.md, gap: t.space.sm }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
            {rule.missing.length ? (
              <Button title={T.allow} icon="lock-open" variant="filled" onPress={() => hatch.automations.askPending(rule.key).then(onChanged, () => {})} />
            ) : rule.access?.length ? (
              <Button title={T.allow} icon="lock-open" variant="filled" onPress={() => hatch.automations.openSettings(rule.access[0])} />
            ) : null}
            <Button title={T.runNow} icon="play" variant="tonal" onPress={() => hatch.automations.runNow(rule.key).catch(() => {})} />
            {rule.source === 'runtime' ? <Chip label={T.fromCode} icon="code-tags" /> : null}
          </View>
          <Text variant="small" color="onSurfaceVariant">{T.recent}</Text>
          {runs.length ? (
            runs
              .slice(-5)
              .reverse()
              .map((r, i) => (
                <Text key={`${r.t}-${i}`} color={r.ok === false ? 'error' : 'onSurface'}>
                  {`${at(r.t)}  ${runLine(r)}`}
                </Text>
              ))
          ) : (
            <Text color="onSurfaceVariant">{T.noRuns}</Text>
          )}
        </View>
      ) : null}
    </Card>
  );
}

function Places() {
  const t = useTheme();
  const [places, setPlaces] = React.useState<{ name: string }[]>([]);
  const [asking, setAsking] = React.useState(false);
  const [name, setName] = React.useState('');
  const [note, setNote] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    hatch.automations.placesFull().then(setPlaces, () => {});
  }, []);
  React.useEffect(load, [load]);
  const save = async () => {
    setAsking(false);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return setNote(T.noLocation);
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await hatch.automations.savePlace(name.trim(), { lat: pos.coords.latitude, lon: pos.coords.longitude });
    setName('');
    setNote(null);
    load();
  };
  return (
    <Section title={T.places}>
      <Text color="onSurfaceVariant">{T.placesBody}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, marginTop: t.space.sm }}>
        {places.map((p) => (
          <Chip key={p.name} label={p.name} icon="map-marker" onPress={() => hatch.automations.removePlace(p.name).then(load, () => {})} />
        ))}
        <Chip label={T.saveHere} icon="crosshairs-gps" onPress={() => setAsking(true)} />
      </View>
      {note ? <Text color="error">{note}</Text> : null}
      {asking ? (
        <Card style={{ marginTop: t.space.sm }}>
          <TextField label={T.placeName} value={name} onChangeText={setName} />
          <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.sm }}>
            <Button title={T.save} onPress={() => name.trim() && void save().catch(() => setNote(T.noLocation))} />
            <Button title={T.cancel} variant="text" onPress={() => setAsking(false)} />
          </View>
        </Card>
      ) : null}
    </Section>
  );
}

export default function Automations() {
  const t = useTheme();
  const { rules, ready, error, reload } = useRules({ all: true });
  const [runs, setRuns] = React.useState<RuleRun[]>([]);
  const [needs, setNeeds] = React.useState<RuleNeed[]>([]);
  React.useEffect(() => {
    hatch.automations.runs({ all: true, limit: 300 }).then(setRuns, () => {});
    try {
      setNeeds(hatch.automations.needs());
    } catch {}
  }, [rules]);
  // Back from Android's settings: what is allowed may have changed.
  const reloadRef = React.useRef(reload);
  reloadRef.current = reload;
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && reloadRef.current());
    return () => sub.remove();
  }, []);

  const byApp = new Map<string, RuleInfo[]>();
  for (const r of rules) byApp.set(r.appName, [...(byApp.get(r.appName) ?? []), r]);

  return (
    <View style={{ flex: 1 }}>
      <AppBar title={T.title} />
      <Screen>
        {needs.length ? (
          <Card variant="filled" style={{ marginBottom: t.space.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, marginBottom: t.space.xs }}>
              <Icon name="alert-circle-outline" color="primary" />
              <Text variant="label">{T.setup}</Text>
            </View>
            {needs.map((n) => (
              <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Text style={{ flex: 1 }} color="onSurfaceVariant">{NEED[n]}</Text>
                <IconButton
                  icon="open-in-new"
                  accessibilityLabel={T.open}
                  onPress={() => {
                    hatch.automations.openSettings(n);
                  }}
                />
              </View>
            ))}
          </Card>
        ) : null}

        {error ? (
          <EmptyState icon="lock-outline" title={T.title} body={T.manageNo} action={{ label: T.tryAgain, onPress: reload }} />
        ) : ready && !rules.length ? (
          <EmptyState icon="lightning-bolt-outline" title={T.emptyTitle} body={T.emptyBody} />
        ) : (
          [...byApp.entries()].map(([app, list]) => (
            <Section key={app} title={app}>
              {list.map((r) => (
                <RuleCard key={r.key} rule={r} runs={runs.filter((x) => x.key === r.key)} onChanged={reload} />
              ))}
            </Section>
          ))
        )}

        <Places />
      </Screen>
    </View>
  );
}
