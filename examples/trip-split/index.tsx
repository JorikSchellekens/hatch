// Trip Split: a group's shared costs (example for hatch.group, SPEC 6.10).
// Everyone in the group adds what they paid; every phone works out the same
// balances and who pays whom (logic.ts).
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, GroupStart, InviteButton, List, ListItem, NumberField, Screen, Section, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import { balances, money, settleUp, type Expense } from './logic';

export default function TripSplit() {
  const t = useTheme();
  const g = useGroup();
  const expenses = useGroupList<Expense>(g.group, 'expenses');
  const [what, setWhat] = React.useState('');
  const [amount, setAmount] = React.useState<number | null>(null);

  if (!g.ready) return <Screen><AppBar title="Trip Split" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="Trip Split" />
        <GroupStart title="Split costs with friends" body="Everyone adds what they paid. Hatch works out who owes whom." placeholder="Trip to Lisbon" onStart={g.create} />
      </Screen>
    );
  }
  const info = g.info;
  const name = (id: string) => info.members.find((m) => m.id === id)?.name ?? 'Someone';
  const members = info.members.map((m) => m.id);
  const bal = balances(expenses.items, members);
  const pay = settleUp(bal);

  const add = async () => {
    if (!what.trim() || !amount) return;
    await expenses.add({ what: what.trim(), cents: Math.round(amount * 100), paidBy: info.me, split: [] });
    setWhat('');
    setAmount(null);
  };

  return (
    <Screen scroll>
      <AppBar title={info.name} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton group={g.group} variant="text" />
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
              <ListItem key={e.id} title={e.what} supporting={`${name(e.paidBy)} paid`} trailing={<Text>{money(e.cents)}</Text>} onPress={e.by === info.me ? () => void expenses.remove(e.id) : undefined} />
            ))}
          </List>
        </Section>
      </View>
    </Screen>
  );
}
