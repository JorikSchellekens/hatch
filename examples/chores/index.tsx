// Chores: a rota for each house you share (example for groups, SPEC 6.6).
// Whose turn it is comes from who did it last, so it is the same on every phone.
import React from 'react';
import { TextInput, View, type TextStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  AppBar,
  Appear,
  GroupSwitch,
  InviteButton,
  Press,
  Screen,
  Text,
  ThemeProvider,
  useData,
  useGroup,
  useHaptics,
  Toast,
  useList,
  useTheme,
} from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { scores, status, type Chore, type Done } from './logic';

/** The app's own colour: the same hex as app.json `color`, the only hex in the app. */
const COLOR = '#B07A2E';
const CADENCES = [3, 7, 14];

export default function Chores() {
  return (
    <ThemeProvider seed={COLOR}>
      <GroupSwitch name="Chores" title="Share the chores" body="Everyone takes a turn. The app keeps track." placeholder="Our house">
        {(g, back) => <House group={g} back={back} />}
      </GroupSwitch>
    </ThemeProvider>
  );
}

type Tint = 'primary' | 'tertiary' | 'secondary';
const TINTS: Tint[] = ['primary', 'tertiary', 'secondary'];

const cadence = (days: number) => (days === 1 ? 'every day' : days === 7 ? 'every week' : `every ${days} days`);

function House({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const haptics = useHaptics();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const chores = useList<Chore>('chores', { group: group.id, order: 'oldest', limit: 100 });
  const done = useList<Done>('done', { group: group.id, limit: 200 });
  const [marked, setMarked] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(i);
  }, []);

  const info = g.info ?? group;
  const who = (id: string | null) => (id === info.me ? 'You' : info.members.find((m) => m.id === id)?.name ?? 'Someone');
  const tint = (id: string | null): Tint => TINTS[Math.max(0, info.members.findIndex((m) => m.id === id)) % TINTS.length];
  const when = (ms: number) => {
    const days = Math.round((ms - now) / 86_400_000);
    return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 1 ? `in ${days} days` : days === -1 ? 'a day late' : `${-days} days late`;
  };

  const rows = chores.items
    .map((c) => ({ chore: c, state: status(c, done.items, now) }))
    .sort((a, b) => a.state.due - b.state.due);

  const myTurnCount = rows.filter((r) => r.state.turn === info.me && (r.state.overdue || r.state.due - now < 86_400_000)).length;
  const overdueCount = rows.filter((r) => r.state.overdue).length;
  const none = chores.ready && !rows.length;
  const board = scores(done.items);
  const topScore = Math.max(1, ...board.map((s) => s.count));

  const addChore = async (name: string, everyDays: number) => {
    await db.add('chores', { name, everyDays, order: info.members.map((m) => m.id) });
  };

  const markDone = (choreId: string) => {
    haptics.done();
    void db.add('done', { chore: choreId }).then((r) => setMarked(r.id));
  };

  return (
    <>
      <AppBar title={info.name} onBack={back} />
      <Screen footer={<Composer onAdd={(name, every) => void addChore(name, every)} />}>
        <View style={{ gap: t.space.xs, paddingTop: t.space.sm }}>
          <Text variant="label" color="onSurfaceVariant">
            {none ? 'Nothing on the rota yet' : overdueCount ? 'Needs attention' : myTurnCount ? 'Your turn' : 'House rota'}
          </Text>
          <Text
            variant="hero"
            color={overdueCount ? 'error' : 'primary'}
            style={{ fontVariant: ['tabular-nums'] }}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {none ? 'Clean slate' : overdueCount ? `${overdueCount} overdue` : myTurnCount ? `${myTurnCount} for you` : 'All caught up'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
            <Text color="onSurfaceVariant" style={{ flex: 1 }}>
              {none ? 'Add the first chore below. Turns rotate automatically.' : `${rows.length} ${rows.length === 1 ? 'chore' : 'chores'} · ${g.status}`}
            </Text>
            <InviteButton groupId={group.id} variant="text" />
          </View>
        </View>

        {rows.length ? (
          <View style={{ gap: t.space.sm }}>
            {rows.map(({ chore: c, state: s }, i) => {
              const mine = s.turn === info.me;
              return (
                <Appear key={c.id} index={i}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: t.space.md,
                      padding: t.space.md,
                      borderRadius: t.radius.lg,
                      backgroundColor: mine ? t.colors.primaryContainer : t.colors.surfaceContainerLow,
                    }}
                  >
                    <Initial name={info.members.find((m) => m.id === s.turn)?.name ?? '?'} tint={tint(s.turn)} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="title" style={{ color: mine ? t.colors.onPrimaryContainer : t.colors.onSurface }} numberOfLines={2}>
                        {c.name}
                      </Text>
                      <Text
                        variant="label"
                        style={{ color: s.overdue ? t.colors.error : mine ? t.colors.onPrimaryContainer : t.colors.onSurfaceVariant }}
                      >
                        {who(s.turn)} · {when(s.due)} · {cadence(c.everyDays)}
                      </Text>
                    </View>
                    <Press
                      haptic={false}
                      hitSlop={10}
                      onPress={() => markDone(c.id)}
                      accessibilityLabel={`Mark ${c.name} done`}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        marginHorizontal: t.space.xs,
                        borderWidth: 2,
                        borderColor: mine ? t.colors.onPrimaryContainer : t.colors.outline,
                      }}
                    />
                  </View>
                </Appear>
              );
            })}
          </View>
        ) : null}

        {board.length ? (
          <View style={{ gap: t.space.sm, marginTop: t.space.sm }}>
            <Text variant="label" color="onSurfaceVariant">
              Scoreboard
            </Text>
            <View style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerLow }}>
              {board.map((s) => {
                const pct = Math.max(10, Math.round((s.count / topScore) * 100));
                return (
                  <View key={s.member} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text variant="label">{who(s.member)}</Text>
                      <Text variant="label" color="onSurfaceVariant" style={{ fontVariant: ['tabular-nums'] }}>
                        {s.count} done
                      </Text>
                    </View>
                    <View style={{ height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceContainerHighest, overflow: 'hidden' }}>
                      <View style={{ width: `${pct}%`, height: '100%', borderRadius: 4, backgroundColor: t.colors.primary }} />
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
      </Screen>
      <Toast
        message={marked ? 'Marked done' : null}
        onDismiss={() => setMarked(null)}
        action={{
          label: 'Undo',
          onPress: () => {
            haptics.undo();
            if (marked) void db.del('done', marked);
            setMarked(null);
          },
        }}
      />
    </>
  );
}

function Initial({ name, tint }: { name: string; tint: Tint }) {
  const t = useTheme();
  const bg = tint === 'primary' ? t.colors.primary : tint === 'tertiary' ? t.colors.tertiaryContainer : t.colors.secondaryContainer;
  const fg = tint === 'primary' ? t.colors.onPrimary : tint === 'tertiary' ? t.colors.onTertiaryContainer : t.colors.onSecondaryContainer;
  return (
    <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="label" style={{ color: fg }}>
        {(name.trim()[0] ?? '?').toUpperCase()}
      </Text>
    </View>
  );
}

function Composer({ onAdd }: { onAdd: (name: string, everyDays: number) => void }) {
  const t = useTheme();
  const haptics = useHaptics();
  const [name, setName] = React.useState('');
  const [every, setEvery] = React.useState(7);
  const ready = name.trim().length > 0;

  const submit = () => {
    if (!ready) return;
    haptics.tap();
    onAdd(name.trim(), every);
    setName('');
  };

  const cycleEvery = () => {
    haptics.tap();
    const next = CADENCES[(CADENCES.indexOf(every) + 1) % CADENCES.length];
    setEvery(next);
  };

  const inputStyle: TextStyle = {
    flex: 1,
    height: 48,
    paddingHorizontal: 16,
    borderRadius: t.radius.lg,
    backgroundColor: t.colors.surfaceContainerHigh,
    color: t.colors.onSurface,
    fontSize: 16,
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Bins, kitchen…"
        placeholderTextColor={t.colors.onSurfaceVariant}
        returnKeyType="done"
        onSubmitEditing={submit}
        style={inputStyle}
      />
      <Press
        haptic={false}
        onPress={cycleEvery}
        accessibilityLabel={`Repeat every ${every} days`}
        style={{
          height: 48,
          paddingHorizontal: 12,
          borderRadius: t.radius.lg,
          backgroundColor: t.colors.surfaceContainerHigh,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text variant="label" color="primary">
          {every === 1 ? 'Daily' : every === 7 ? 'Weekly' : `${every} days`}
        </Text>
      </Press>
      <Press
        haptic={false}
        onPress={submit}
        disabled={!ready}
        accessibilityLabel="Add chore"
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: ready ? t.colors.primary : t.colors.surfaceContainerHigh,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <MaterialCommunityIcons name="plus" size={22} color={ready ? t.colors.onPrimary : t.colors.onSurfaceVariant} />
      </Press>
    </View>
  );
}
