// Chores: a rota for each house you share (example for groups).
// Whose turn it is comes from who did it last, so it is the same on every phone.
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, GroupSwitch, InviteButton, NumberField, Screen, Section, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { scores, status, type Chore, type Done } from './logic';

export default function Chores() {
  return (
    <GroupSwitch name="Chores" title="Share the chores" body="Everyone takes a turn. The app keeps track." placeholder="Our house">
      {(g, back) => <House group={g} back={back} />}
    </GroupSwitch>
  );
}

function House({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const chores = useList<Chore>('chores', { group: group.id, order: 'oldest', limit: 100 });
  // Turns come from the latest times each chore was done: the newest 200 are plenty.
  const done = useList<Done>('done', { group: group.id, limit: 200 });
  const [name, setName] = React.useState('');
  const [every, setEvery] = React.useState<number | null>(7);
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(i);
  }, []);

  const info = g.info ?? group;
  const who = (id: string | null) => (id === info.me ? 'You' : info.members.find((m) => m.id === id)?.name ?? 'Someone');
  const when = (ms: number) => {
    const days = Math.round((ms - now) / 86_400_000);
    return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 ? `in ${days} days` : `${-days} days late`;
  };
  const add = async () => {
    if (!name.trim() || !every) return;
    await db.add('chores', { name: name.trim(), everyDays: every, order: info.members.map((m) => m.id) });
    setName('');
  };

  return (
    <Screen scroll>
      <AppBar title={info.name} onBack={back} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton groupId={group.id} variant="text" />
        </View>
        {chores.items.map((c) => {
          const s = status(c, done.items, now);
          return (
            <Card key={c.id} variant={s.turn === info.me ? 'filled' : 'default'}>
              <Text variant="title">{c.name}</Text>
              <Text color={s.overdue ? 'error' : 'onSurfaceVariant'}>
                {who(s.turn)}, {when(s.due)}
              </Text>
              <Button title="Done it" variant="tonal" onPress={() => void db.add('done', { chore: c.id })} />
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
