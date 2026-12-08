// A water counter: a private log in this app's personal records, synced to
// the owner's other devices (SPEC 6.6), with a bar action (SPEC 6.8): "add a
// glass" in the Hatch bar adds one without opening the app.
// Reference for sdk/miniapp-CLAUDE.md; not shipped as a default app.
import React from 'react';
import { AppBar, Button, EmptyState, List, ListItem, Screen, Text, useData, useList, useTotals } from '@hatch/kit';
import hatch, { type Actions, type DataRecord } from 'hatch';

type Glass = { ml: number };

const line = (n: number) => `${n} ${n === 1 ? 'glass' : 'glasses'} today`;
const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0)).getTime();

export const actions: Actions = {
  addGlass: async ({ count = 1 }) => {
    const db = hatch.data();
    const added: DataRecord<Glass>[] = [];
    for (let i = 0; i < Math.min(Math.max(1, Number(count) || 1), 20); i++) added.push(await db.add('glasses', { ml: 250 }));
    // The engine counts (a walk of today's part of the time index), never the app.
    const today = await db.totals('glasses', { since: startOfToday() });
    return {
      text: line(today.count),
      undo: async () => {
        for (const r of added) await db.del('glasses', r.id);
      },
    };
  },
};

export default function Water() {
  const db = useData();
  const since = React.useMemo(startOfToday, []);
  const today = useTotals('glasses', { since });
  // The newest few, for the list; a day rarely has more than 20.
  const recent = useList<Glass>('glasses', { limit: 20 });
  const shown = recent.items.filter((r) => r.at >= since);
  return (
    <>
      <AppBar title="Water" />
      <Screen>
        <Text variant="display">{today.count}</Text>
        <Text>{line(today.count)}</Text>
        <Button title="Add a glass" size="large" onPress={() => void db.add('glasses', { ml: 250 })} />
        {recent.ready && !shown.length ? (
          <EmptyState icon="cup-water" title="No glasses yet today" />
        ) : (
          <List>
            {shown.map((r) => (
              <ListItem
                key={r.id}
                title={`${r.ml} ml`}
                supporting={new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                trailing={<Button title="Remove" variant="text" onPress={() => void db.del('glasses', r.id)} />}
              />
            ))}
          </List>
        )}
      </Screen>
    </>
  );
}
