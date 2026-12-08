// Group Chat: one chat per group, as many groups as you like, with reactions
// and who has read what. Each message, reaction and read mark is its own
// record, so writes from several phones never overwrite each other.
import React from 'react';
import { ScrollView, View } from 'react-native';
import { AppBar, Button, Chip, GroupSwitch, IconButton, InviteButton, Screen, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { KINDS, reactionId, thread, type Message, type Reaction, type ReactionKind, type Read } from './logic';

export default function GroupChat() {
  return (
    <GroupSwitch name="Group Chat" title="A chat for your group" body="Messages go straight between your phones." placeholder="Climbing crew">
      {(g, back) => <Chat group={g} back={back} />}
    </GroupSwitch>
  );
}

function Chat({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const { info, status } = useGroup(group.id);
  // The newest 50 messages (loadMore for older); reactions and read marks for them.
  const messages = useList<Message>('messages', { group: group.id, limit: 50 });
  const reactions = useList<Reaction>('reactions', { group: group.id, limit: 500 });
  const reads = useList<Read>('reads', { group: group.id, order: 'id', limit: 100 });
  const [text, setText] = React.useState('');
  const [picking, setPicking] = React.useState<string | null>(null);
  const me = info?.me ?? group.me;

  // Read mark: the newest message on screen, written once it moves on.
  const newest = messages.items.length ? messages.items[0].at : 0;
  const myRead = reads.items.find((r) => r.id === me)?.upTo ?? 0;
  React.useEffect(() => {
    if (me && newest > myRead) void db.put('reads', me, { upTo: newest });
  }, [me, newest, myRead]);

  const members = info?.members ?? group.members;
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'Someone';
  const lines = thread(messages.items, reactions.items, reads.items, me);
  const send = async () => {
    if (!text.trim()) return;
    const body = text.trim();
    setText('');
    await db.add('messages', { text: body });
  };
  const react = (msg: string, kind: ReactionKind, mine: boolean) => {
    const id = reactionId(msg, me, kind);
    setPicking(null);
    return mine ? db.del('reactions', id) : db.put('reactions', id, { msg, kind });
  };

  return (
    <Screen scroll={false}>
      <AppBar title={info?.name ?? group.name} onBack={back} />
      <View style={{ paddingHorizontal: t.space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text color="onSurfaceVariant">{status}</Text>
        <InviteButton groupId={group.id} variant="text" />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: t.space.lg, gap: t.space.sm }}>
        {messages.hasMore ? <Button title="Older messages" variant="text" onPress={() => void messages.loadMore()} /> : null}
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
