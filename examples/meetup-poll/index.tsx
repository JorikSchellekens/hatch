// Meetup Poll: when (or where) suits everyone (example for hatch.group).
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, GroupStart, InviteButton, Screen, SegmentedButtons, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import { tally, voteId, type Answer, type Option, type Vote } from './logic';

export default function MeetupPoll() {
  const t = useTheme();
  const g = useGroup();
  const options = useGroupList<Option>(g.group, 'options');
  const votes = useGroupList<Vote>(g.group, 'votes');
  const [label, setLabel] = React.useState('');

  if (!g.ready) return <Screen><AppBar title="Meetup Poll" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="Meetup Poll" />
        <GroupStart title="Find a time that suits everyone" body="Add a few options. Everyone says yes, maybe or no." placeholder="Dinner next week" onStart={g.create} />
      </Screen>
    );
  }
  const info = g.info;
  const name = (id: string) => info.members.find((m) => m.id === id)?.name ?? 'Someone';
  const results = tally(options.items, votes.items);
  const mine = (opt: string) => votes.items.find((v) => v.id === voteId(opt, info.me))?.answer ?? null;
  const vote = (opt: string, answer: Answer) => votes.set(voteId(opt, info.me), { option: opt, answer });

  return (
    <Screen scroll>
      <AppBar title={info.name} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton group={g.group} variant="text" />
        </View>
        {results.map((r, i) => (
          <Card key={r.option.id} variant={i === 0 && r.score > 0 ? 'filled' : 'default'}>
            <Text variant="title">{r.option.label}</Text>
            <Text color="onSurfaceVariant">
              {[r.yes.length ? `Yes: ${r.yes.map(name).join(', ')}` : '', r.maybe.length ? `Maybe: ${r.maybe.map(name).join(', ')}` : ''].filter(Boolean).join('\n') || 'No answers yet'}
            </Text>
            <SegmentedButtons<Answer>
              value={mine(r.option.id) ?? ('' as Answer)}
              onValueChange={(v) => void vote(r.option.id, v)}
              options={[
                { value: 'yes', label: 'Yes' },
                { value: 'maybe', label: 'Maybe' },
                { value: 'no', label: 'No' },
              ]}
            />
          </Card>
        ))}
        <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
          <TextField label="Add an option" value={label} onChangeText={setLabel} placeholder="Friday 19:00" style={{ flex: 1 }} />
          <Button
            title="Add"
            disabled={!label.trim()}
            onPress={() => {
              void options.add({ label: label.trim() });
              setLabel('');
            }}
          />
        </View>
      </View>
    </Screen>
  );
}
