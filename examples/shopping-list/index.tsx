// Shopping List: one list for the house (example for hatch.group).
// Two people adding "Milk" offline get one item: the id comes from the name.
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, GroupStart, InviteButton, List, ListItem, Screen, Switch, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import { itemId, sorted, type Item } from './logic';

export default function ShoppingList() {
  const t = useTheme();
  const g = useGroup();
  const items = useGroupList<Item>(g.group, 'items');
  const [name, setName] = React.useState('');

  if (!g.ready) return <Screen><AppBar title="Shopping List" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="Shopping List" />
        <GroupStart title="One list for everyone" body="Add things, tick them off. Everyone sees the same list." placeholder="Flat 3" onStart={g.create} />
      </Screen>
    );
  }
  const add = async () => {
    if (!name.trim()) return;
    await items.set(itemId(name), { name: name.trim(), done: false });
    setName('');
  };
  const list = sorted(items.items);
  const got = list.filter((i) => i.done);

  return (
    <Screen scroll>
      <AppBar title={g.info.name} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton group={g.group} variant="text" />
        </View>
        <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
          <TextField label="Add something" value={name} onChangeText={setName} style={{ flex: 1 }} />
          <Button title="Add" onPress={() => void add()} disabled={!name.trim()} />
        </View>
        <List>
          {list.map((i) => (
            <ListItem key={i.id} title={i.name} trailing={<Switch value={i.done} onValueChange={(v) => void items.update(i.id, { done: v })} />} />
          ))}
        </List>
        {got.length ? <Button title={`Clear ${got.length} got`} variant="text" onPress={() => got.forEach((i) => void items.remove(i.id))} /> : null}
      </View>
    </Screen>
  );
}
