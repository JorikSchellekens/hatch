// Chores: a rota for the house (example for hatch.group).
// Whose turn it is comes from who did it last, so it is the same on every phone.
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, GroupStart, InviteButton, NumberField, Screen, Section, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import { scores, status, type Chore, type Done } from './logic';

export default function Chores() {
  const t = useTheme();
  const g = useGroup();
  const chores = useGroupList<Chore>(g.group, 'chores');
  const done = useGroupList<Done>(g.group, 'done');
  const [name, setName] = React.useState('');
  const [every, setEvery] = React.useState<number | null>(7);
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(i);
  }, []);

  if (!g.ready) return <Screen><AppBar title="Chores" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="Chores" />
        <GroupStart title="Share the chores" body="Everyone takes a turn. The app keeps track." placeholder="Our house" onStart={g.create} />
      </Screen>
    );
  }
  const info = g.info;
  const who = (id: string | null) => (id === info.me ? 'You' : info.members.find((m) => m.id === id)?.name ?? 'Someone');
  const when = (ms: number) => {
    const days = Math.round((ms - now) / 86_400_000);
    return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 ? `in ${days} days` : `${-days} days late`;
  };
  const add = async () => {
    if (!name.trim() || !every) return;
    await chores.add({ name: name.trim(), everyDays: every, order: info.members.map((m) => m.id) });
    setName('');
  };

  return (
    <Screen scroll>
      <AppBar title={info.name} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton group={g.group} variant="text" />
        </View>
        {chores.items.map((c) => {
          const s = status(c, done.items, now);
          return (
            <Card key={c.id} variant={s.turn === info.me ? 'filled' : 'default'}>
              <Text variant="title">{c.name}</Text>
              <Text color={s.overdue ? 'error' : 'onSurfaceVariant'}>
                {who(s.turn)}, {when(s.due)}
              </Text>
              <Button title="Done it" variant="tonal" onPress={() => void done.add({ chore: c.id })} />
            </Card>
          );
        })}
        <Card>
          <TextField label="New chore" value={name} onChangeText={setName} placeholder="Bins" />
          <NumberField label="Every how many days" value={every} onChange={setEvery} min={1} max={60} />
          <Button title="Add" onPress={() => void add()} disabled={!name.trim() || !every} />
        </Card>
        <Section title="Who did most">
          {scores(done.items).map((s) => (
            <Text key={s.member}>
              {who(s.member)}: {s.count}
            </Text>
          ))}
        </Section>
      </View>
    </Screen>
  );
}
