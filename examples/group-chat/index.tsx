// Group Chat: messages with reactions and who has read them (example for hatch.group).
import React from 'react';
import { ScrollView, View } from 'react-native';
import { AppBar, Chip, GroupStart, IconButton, InviteButton, Screen, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import { KINDS, reactionId, thread, type Message, type Reaction, type ReactionKind, type Read } from './logic';

export default function GroupChat() {
  const t = useTheme();
  const g = useGroup();
  const messages = useGroupList<Message>(g.group, 'messages');
  const reactions = useGroupList<Reaction>(g.group, 'reactions');
  const reads = useGroupList<Read>(g.group, 'reads');
  const [text, setText] = React.useState('');
  const [picking, setPicking] = React.useState<string | null>(null);
  const me = g.info?.me ?? '';

  // Read mark: the newest message on screen, written once it moves on.
  const newest = messages.items.length ? messages.items[messages.items.length - 1].at : 0;
  const myRead = reads.items.find((r) => r.id === me)?.upTo ?? 0;
  React.useEffect(() => {
    if (me && newest > myRead) void reads.set(me, { upTo: newest });
  }, [me, newest, myRead]);

  if (!g.ready) return <Screen><AppBar title="Group Chat" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="Group Chat" />
        <GroupStart title="A chat for your group" body="Messages go straight between your phones." placeholder="Climbing crew" onStart={g.create} />
      </Screen>
    );
  }
  const info = g.info;
  const name = (id: string) => info.members.find((m) => m.id === id)?.name ?? 'Someone';
  const lines = thread(messages.items, reactions.items, reads.items, me);
  const send = async () => {
    if (!text.trim()) return;
    await messages.add({ text: text.trim() });
    setText('');
  };
  const react = (msg: string, kind: ReactionKind, mine: boolean) => {
    const id = reactionId(msg, me, kind);
    setPicking(null);
    return mine ? reactions.remove(id) : reactions.add({ msg, kind }, { id });
  };

  return (
    <Screen>
      <AppBar title={info.name} />
      <View style={{ paddingHorizontal: t.space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text color="onSurfaceVariant">{g.status}</Text>
        <InviteButton group={g.group} variant="text" />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: t.space.lg, gap: t.space.sm }}>
        {lines.map((m) => {
          const mine = m.by === me;
          return (
            <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%', gap: 2 }}>
              {!mine ? <Text variant="small" color="onSurfaceVariant">{name(m.by)}</Text> : null}
              <View style={{ backgroundColor: mine ? t.colors.primaryContainer : t.colors.surfaceContainerHigh, borderRadius: t.radius.md, padding: t.space.md }}>
                <Text onLongPress={() => setPicking(picking === m.id ? null : m.id)}>{m.text}</Text>
              </View>
              {picking === m.id ? (
                <View style={{ flexDirection: 'row' }}>
                  {KINDS.map((k) => (
                    <IconButton key={k} icon={k} onPress={() => void react(m.id, k, m.reactions.some((r) => r.kind === k && r.mine))} accessibilityLabel={k} />
                  ))}
                </View>
              ) : null}
              {m.reactions.length ? (
                <View style={{ flexDirection: 'row', gap: 4 }}>
                  {m.reactions.map((r) => (
                    <Chip key={r.kind} icon={r.kind} label={String(r.count)} selected={r.mine} onPress={() => void react(m.id, r.kind, r.mine)} />
                  ))}
                </View>
              ) : null}
              {mine && m.seenBy.length ? <Text variant="small" color="onSurfaceVariant">Seen by {m.seenBy.map(name).join(', ')}</Text> : null}
            </View>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: t.space.sm, gap: t.space.sm }}>
        <TextField label="Message" value={text} onChangeText={setText} style={{ flex: 1 }} />
        <IconButton icon="send" variant="filled" onPress={() => void send()} accessibilityLabel="Send" />
      </View>
    </Screen>
  );
}
