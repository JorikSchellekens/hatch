// Group Chat: one chat per group, as many groups as you like, with reactions
// and who has read what. Each message, reaction and read mark is its own
// record, so writes from several phones never overwrite each other.
import React from 'react';
import { ScrollView, TextInput, View, type TextStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  AppBar,
  Button,
  Chip,
  GroupSwitch,
  IconButton,
  InviteButton,
  Press,
  Screen,
  Text,
  ThemeProvider,
  useData,
  useGroup,
  useHaptics,
  useList,
  useTheme,
} from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { KINDS, reactionId, thread, type Message, type Reaction, type ReactionKind, type Read } from './logic';

/** The app's own colour: the same hex as app.json `color`, the only hex in the app. */
const COLOR = '#3A7CA5';

export default function GroupChat() {
  return (
    <ThemeProvider seed={COLOR}>
      <GroupSwitch name="Group Chat" title="A chat for your group" body="Messages go straight between your phones. No server." placeholder="Climbing crew">
        {(g, back) => <Chat group={g} back={back} />}
      </GroupSwitch>
    </ThemeProvider>
  );
}

function Chat({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const haptics = useHaptics();
  const db = useData(group.id);
  const { info, status } = useGroup(group.id);
  const messages = useList<Message>('messages', { group: group.id, limit: 50 });
  const reactions = useList<Reaction>('reactions', { group: group.id, limit: 500 });
  const reads = useList<Read>('reads', { group: group.id, order: 'id', limit: 100 });
  const [text, setText] = React.useState('');
  const [picking, setPicking] = React.useState<string | null>(null);
  const me = info?.me ?? group.me;
  const canChange = (info ?? group).canChange;

  const newest = messages.items.length ? messages.items[0].at : 0;
  const myRead = reads.items.find((r) => r.id === me)?.upTo ?? 0;
  React.useEffect(() => {
    if (me && canChange && newest > myRead) void db.put('reads', me, { upTo: newest });
  }, [me, canChange, newest, myRead]);

  const members = info?.members ?? group.members;
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'Someone';
  const lines = thread(messages.items, reactions.items, reads.items, me);
  const ready = text.trim().length > 0;

  const send = async () => {
    if (!ready) return;
    haptics.tap();
    const body = text.trim();
    setText('');
    await db.add('messages', { text: body });
  };

  const react = (msg: string, kind: ReactionKind, mine: boolean) => {
    haptics.tap();
    const id = reactionId(msg, me, kind);
    setPicking(null);
    return mine ? db.del('reactions', id) : db.put('reactions', id, { msg, kind });
  };

  const inputStyle: TextStyle = {
    flex: 1,
    minHeight: 48,
    maxHeight: 110,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: t.colors.surfaceContainerHigh,
    color: t.colors.onSurface,
    fontSize: 16,
  };

  return (
    <Screen scroll={false} padded={false}>
      <AppBar title={info?.name ?? group.name} onBack={back} />
      <View
        style={{
          paddingHorizontal: t.space.lg,
          paddingBottom: t.space.xs,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Text variant="label" color="onSurfaceVariant">
          {status}
        </Text>
        <InviteButton groupId={group.id} variant="text" />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: t.space.lg, gap: t.space.sm, flexGrow: 1 }}
      >
        {messages.hasMore ? <Button title="Older messages" variant="text" onPress={() => void messages.loadMore()} /> : null}

        {messages.ready && !lines.length ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: t.space.xs, paddingVertical: t.space.xl }}>
            <Text variant="title" color="primary">
              Quiet in here
            </Text>
            <Text color="onSurfaceVariant">{canChange ? 'Send the first message. Only this group can read it.' : 'No messages yet.'}</Text>
          </View>
        ) : null}

        {lines.map((m, idx) => {
          const mine = m.by === me;
          const prevSame = idx > 0 && lines[idx - 1].by === m.by;
          const sender = name(m.by);
          return (
            <View
              key={m.id}
              style={{
                alignSelf: mine ? 'flex-end' : 'flex-start',
                maxWidth: '84%',
                marginTop: prevSame ? 0 : t.space.xs,
                gap: 4,
              }}
            >
              {!mine && !prevSame ? (
                <Text variant="small" color="onSurfaceVariant" style={{ marginLeft: 38 }}>
                  {sender}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                {!mine ? (
                  <View
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 14,
                      backgroundColor: prevSame ? 'transparent' : t.colors.secondaryContainer,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {!prevSame ? (
                      <Text variant="small" style={{ color: t.colors.onSecondaryContainer }}>
                        {(sender.trim()[0] ?? '?').toUpperCase()}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <View style={{ flexShrink: 1 }}>
                <Press
                  haptic={false}
                  onLongPress={() => {
                    if (!canChange) return;
                    haptics.tap();
                    setPicking(picking === m.id ? null : m.id);
                  }}
                  style={{
                    backgroundColor: mine ? t.colors.primary : t.colors.surfaceContainerHigh,
                    borderRadius: 20,
                    borderBottomRightRadius: mine ? 6 : 20,
                    borderBottomLeftRadius: mine ? 20 : 6,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                  }}
                >
                  <Text style={{ color: mine ? t.colors.onPrimary : t.colors.onSurface, fontSize: 16, lineHeight: 22 }}>
                    {m.text}
                  </Text>
                </Press>
                </View>
              </View>

              {picking === m.id ? (
                <View style={{ flexDirection: 'row', marginLeft: mine ? 0 : 36 }}>
                  {KINDS.map((k) => (
                    <IconButton key={k} icon={k} onPress={() => void react(m.id, k, m.reactions.some((r) => r.kind === k && r.mine))} accessibilityLabel={k} />
                  ))}
                </View>
              ) : null}

              {m.reactions.length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginLeft: mine ? 0 : 36 }}>
                  {m.reactions.map((r) => (
                    <Chip key={r.kind} icon={r.kind} label={String(r.count)} selected={r.mine} onPress={() => void react(m.id, r.kind, r.mine)} />
                  ))}
                </View>
              ) : null}

              {mine && m.seenBy.length ? (
                <Text variant="small" color="onSurfaceVariant" style={{ alignSelf: 'flex-end' }}>
                  Seen by {m.seenBy.map(name).join(', ')}
                </Text>
              ) : null}
            </View>
          );
        })}
      </ScrollView>

      {canChange ? <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          paddingHorizontal: t.space.lg,
          paddingVertical: t.space.sm,
          gap: t.space.xs,
        }}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message"
          placeholderTextColor={t.colors.onSurfaceVariant}
          multiline
          style={inputStyle}
        />
        <Press
          haptic={false}
          onPress={() => void send()}
          disabled={!ready}
          accessibilityLabel="Send"
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: ready ? t.colors.primary : t.colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MaterialCommunityIcons name="send" size={20} color={ready ? t.colors.onPrimary : t.colors.onSurfaceVariant} />
        </Press>
      </View> : null}
    </Screen>
  );
}
