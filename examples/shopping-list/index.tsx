// Shopping List: a list per household (example for groups).
// Two people adding "Milk" offline get one item: the id comes from the name.
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, GroupSwitch, InviteButton, List, ListItem, Screen, Switch, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { itemId, sorted, type Item } from './logic';

export default function ShoppingList() {
  return (
    <GroupSwitch name="Shopping List" title="One list for everyone" body="Add things, tick them off. Everyone sees the same list." placeholder="Flat 3">
      {(g, back) => <Household group={g} back={back} />}
    </GroupSwitch>
  );
}

function Household({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const items = useList<Item>('items', { group: group.id, order: 'id', limit: 500 });
  const [name, setName] = React.useState('');

  const add = async () => {
    if (!name.trim()) return;
    await db.put('items', itemId(name), { name: name.trim(), done: false });
    setName('');
  };
  const list = sorted(items.items);
  const got = list.filter((i) => i.done);

  return (
    <Screen scroll>
      <AppBar title={g.info?.name ?? group.name} onBack={back} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton groupId={group.id} variant="text" />
        </View>
        <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
          <TextField label="Add something" value={name} onChangeText={setName} style={{ flex: 1 }} />
          <Button title="Add" onPress={() => void add()} disabled={!name.trim()} />
        </View>
        <List>
          {list.map((i) => (
            <ListItem key={i.id} title={i.name} trailing={<Switch value={i.done} onValueChange={(v) => void db.update('items', i.id, { done: v })} />} />
          ))}
        </List>
        {got.length ? <Button title={`Clear ${got.length} got`} variant="text" onPress={() => got.forEach((i) => void db.del('items', i.id))} /> : null}
      </View>
    </Screen>
  );
}
