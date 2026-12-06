// A water counter on hatch.data (SPEC 6.7) with a bar action (SPEC 6.8):
// "add a glass" in the Hatch bar adds one without opening the app.
// Reference for sdk/miniapp-CLAUDE.md; not shipped as a default app.
import React from 'react';
import { AppBar, Button, EmptyState, List, ListItem, Screen, Text, useCollection } from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';

type Glass = { ml: number };
const glasses = hatch.data.collection<Glass>('water.glasses');

const line = (n: number) => `${n} ${n === 1 ? 'glass' : 'glasses'} today`;

export const actions: Actions = {
  addGlass: async ({ count = 1 }) => {
    const added: DataRecord<Glass>[] = [];
    for (let i = 0; i < Math.min(Math.max(1, Number(count) || 1), 20); i++) added.push(await glasses.add({ ml: 250 }));
    return {
      text: line(await glasses.count({ since: hatch.data.today() })),
      undo: async () => {
        for (const r of added) await glasses.remove(r.id);
      },
    };
  },
};

export default function Water() {
  const today = useCollection<Glass>('water.glasses', { since: hatch.data.today(), newestFirst: true });
  return (
    <>
      <AppBar title="Water" />
      <Screen>
        <Text variant="display">{today.records.length}</Text>
        <Text>{line(today.records.length)}</Text>
        <Button title="Add a glass" size="large" onPress={() => today.add({ ml: 250 })} />
        {today.ready && !today.records.length ? (
          <EmptyState icon="cup-water" title="No glasses yet today" />
        ) : (
          <List>
            {today.records.map((r) => (
              <ListItem
                key={r.id}
                title={`${r.ml} ml`}
                supporting={new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                trailing={<Button title="Remove" variant="text" onPress={() => today.remove(r.id)} />}
              />
            ))}
          </List>
        )}
      </Screen>
    </>
  );
}
