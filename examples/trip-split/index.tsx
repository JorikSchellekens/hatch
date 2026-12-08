// Trip Split: each trip's shared costs, one group per trip (example for groups, SPEC 6.6).
// Everyone in the group adds what they paid; every phone works out the same
// balances and who pays whom (logic.ts).
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, GroupSwitch, InviteButton, List, ListItem, NumberField, Screen, Section, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { balances, money, settleUp, type Expense } from './logic';

export default function TripSplit() {
  return (
    <GroupSwitch name="Trip Split" title="Split costs with friends" body="Everyone adds what they paid. Hatch works out who owes whom." placeholder="Trip to Lisbon">
      {(g, back) => <Trip group={g} back={back} />}
    </GroupSwitch>
  );
}

function Trip({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  // Balances need every expense of the trip: a trip has far fewer than 500.
  const expenses = useList<Expense>('expenses', { group: group.id, order: 'oldest', limit: 500 });
  const [what, setWhat] = React.useState('');
  const [amount, setAmount] = React.useState<number | null>(null);
  const info = g.info ?? group;
  const name = (id: string) => info.members.find((m) => m.id === id)?.name ?? 'Someone';
  const members = info.members.map((m) => m.id);
  const bal = balances(expenses.items, members);
  const pay = settleUp(bal);

  const add = async () => {
    if (!what.trim() || !amount) return;
    await db.add('expenses', { what: what.trim(), cents: Math.round(amount * 100), paidBy: info.me, split: [] });
    setWhat('');
    setAmount(null);
  };

  return (
    <Screen scroll>
      <AppBar title={info.name} onBack={back} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton groupId={group.id} variant="text" />
        </View>
        <Card>
          <TextField label="What for" value={what} onChangeText={setWhat} placeholder="Dinner" />
          <NumberField label="You paid" value={amount} onChange={setAmount} decimals={2} min={0} />
          <Button title="Add" onPress={add} disabled={!what.trim() || !amount} />
        </Card>
        <Section title="Who pays whom">
          {pay.length ? (
            <List>
              {pay.map((p) => (
                <ListItem key={p.from + p.to} title={`${name(p.from)} pays ${name(p.to)}`} trailing={<Text>{money(p.cents)}</Text>} icon="swap-horizontal" />
              ))}
            </List>
          ) : (
            <Text color="onSurfaceVariant">All square.</Text>
          )}
        </Section>
        <Section title="Spent">
          <List>
            {[...expenses.items].reverse().map((e) => (
              <ListItem key={e.id} title={e.what} supporting={`${name(e.paidBy)} paid`} trailing={<Text>{money(e.cents)}</Text>} onPress={e.by === info.me ? () => void db.del('expenses', e.id) : undefined} />
            ))}
          </List>
        </Section>
      </View>
    </Screen>
  );
}
