import React from 'react';
import { AppState, FlatList, View } from 'react-native';
import { AppBar, Button, EmptyState, ListItem, Text, TextField, useData, useHatchBarInset, useList, useTheme } from '@hatch/kit';
import hatch from 'hatch';

const SERVICE = 'dev.hatch.example.chat';

type Msg = { from: string; text: string; at: number; mine?: boolean };
type Saved = { from: string; text: string; mine: boolean };

function phoneName() {
  const info = hatch.device.info();
  return info.model || 'Phone';
}

export default function NearbyChat() {
  const t = useTheme();
  const barInset = useHatchBarInset();
  // Each message is a record in this app's personal records (the newest 200 shown).
  const db = useData();
  const saved = useList<Saved>('messages', { limit: 200 });
  const messages = [...saved.items].reverse();
  const [draft, setDraft] = React.useState('');
  const [peers, setPeers] = React.useState<Record<string, string>>({});
  const [status, setStatus] = React.useState('Looking for phones nearby…');
  const me = React.useRef({ name: phoneName(), tag: Math.random().toString(36).slice(2, 10) }).current;

  const add = React.useCallback(
    (m: Msg) => void db.add('messages', { from: m.from, text: m.text, mine: !!m.mine }, { at: m.at }).catch(() => {}),
    [db]
  );

  React.useEffect(() => {
    const offs = [
      hatch.nearby.on('nearby:found', (e) => {
        if (e.serviceId !== SERVICE) return;
        const theirTag = e.name.split('|')[1] ?? '';
        // Only the smaller tag connects, so the two phones connect once.
        if (me.tag < theirTag) hatch.nearby.connect(e.endpointId, `${me.name}|${me.tag}`).catch(() => {});
      }),
      hatch.nearby.on('nearby:connected', (e) => {
        setPeers((p) => ({ ...p, [e.endpointId]: e.name.split('|')[0] }));
      }),
      hatch.nearby.on('nearby:disconnected', (e) => {
        setPeers((p) => {
          const next = { ...p };
          delete next[e.endpointId];
          return next;
        });
      }),
      hatch.nearby.on('nearby:payload', (e) => {
        let m: Msg;
        try {
          m = JSON.parse(e.text);
        } catch {
          return;
        }
        add({ from: String(m.from), text: String(m.text), at: Number(m.at) || Date.now() });
        hatch.app.log('received from', m.from);
        if (AppState.currentState !== 'active') {
          hatch.device.notify({ title: String(m.from), body: String(m.text), id: 'chat' });
        }
      }),
    ];
    const name = `${me.name}|${me.tag}`;
    Promise.all([hatch.nearby.advertise(SERVICE, name), hatch.nearby.discover(SERVICE)]).catch((err) =>
      setStatus(`Nearby isn't working: ${err?.message ?? err}`)
    );
    return () => {
      offs.forEach((off) => off());
      hatch.nearby.stopAll();
    };
  }, [add, me]);

  const names = Object.values(peers);
  const line = names.length ? `Connected to ${names.join(', ')}` : status;

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    const m: Msg = { from: me.name, text, at: Date.now() };
    setDraft('');
    add({ ...m, mine: true });
    for (const id of Object.keys(peers)) {
      await hatch.nearby.send(id, JSON.stringify(m)).catch(() => {});
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.surface }}>
      <AppBar title="Nearby Chat" />
      <Text color="onSurfaceVariant" style={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.sm }}>
        {line}
      </Text>
      {messages.length === 0 ? (
        <View style={{ flex: 1 }}>
          <EmptyState icon="forum" title="No messages yet" body="Open Nearby Chat on another phone close by." />
        </View>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <ListItem title={item.text} supporting={item.mine ? 'You' : item.from} />}
        />
      )}
      <View style={{ flexDirection: 'row', gap: t.space.sm, padding: t.space.md, paddingBottom: barInset, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <TextField label="Message" value={draft} onChangeText={setDraft} />
        </View>
        <Button title="Send" onPress={send} disabled={!draft.trim() || names.length === 0} />
      </View>
    </View>
  );
}
