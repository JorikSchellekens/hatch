// Meetup Poll: when (or where) suits everyone, one poll per group (example for groups).
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, GroupSwitch, InviteButton, Screen, SegmentedButtons, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { tally, voteId, type Answer, type Option, type Vote } from './logic';

export default function MeetupPoll() {
  return (
    <GroupSwitch name="Meetup Poll" title="Find a time that suits everyone" body="Add a few options. Everyone says yes, maybe or no." placeholder="Dinner next week">
      {(g, back) => <Poll group={g} back={back} />}
    </GroupSwitch>
  );
}

function Poll({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const options = useList<Option>('options', { group: group.id, order: 'oldest', limit: 100 });
  const votes = useList<Vote>('votes', { group: group.id, order: 'id', limit: 500 });
  const [label, setLabel] = React.useState('');
  const info = g.info ?? group;
  const name = (id: string) => info.members.find((m) => m.id === id)?.name ?? 'Someone';
  const results = tally(options.items, votes.items);
  const mine = (opt: string) => votes.items.find((v) => v.id === voteId(opt, info.me))?.answer ?? null;
  const vote = (opt: string, answer: Answer) => db.put('votes', voteId(opt, info.me), { option: opt, answer });

  return (
    <Screen scroll>
      <AppBar title={info.name} onBack={back} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton groupId={group.id} variant="text" />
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
        {info.canChange ? <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
          <TextField label="Add an option" value={label} onChangeText={setLabel} placeholder="Friday 19:00" style={{ flex: 1 }} />
          <Button
            title="Add"
            disabled={!label.trim()}
            onPress={() => {
              void db.add('options', { label: label.trim() });
              setLabel('');
            }}
          />
        </View> : null}
      </View>
    </Screen>
  );
}
