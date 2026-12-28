// Trip Split: each trip's shared costs, one group per trip (example for groups, SPEC 6.6).
// Everyone in the group adds what they paid; every phone works out the same
// balances and who pays whom (logic.ts).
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
  useList,
  useTheme,
} from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { balances, money, settleUp, type Expense } from './logic';

/** Crisp emerald accent, matching app.json `color`. */
const COLOR = '#00C47A';

export default function TripSplit() {
  return (
    <ThemeProvider seed={COLOR}>
      <GroupSwitch name="Trip Split" title="Split costs with friends" body="Everyone adds what they paid. Hatch works out who owes whom." placeholder="Trip to Lisbon">
        {(g, back) => <Trip group={g} back={back} />}
      </GroupSwitch>
    </ThemeProvider>
  );
}

const tabular: TextStyle = { fontVariant: ['tabular-nums'] };
const fmt = (cents: number) => `£${money(Math.abs(cents))}`;

function Trip({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const expenses = useList<Expense>('expenses', { group: group.id, order: 'oldest', limit: 500 });
  const info = g.info ?? group;
  const name = (id: string) => (id === info.me ? 'You' : info.members.find((m) => m.id === id)?.name ?? 'Someone');
  const members = info.members.map((m) => m.id);
  const bal = balances(expenses.items, members);
  const pay = settleUp(bal);
  const mine = bal[info.me] ?? 0;
  const total = expenses.items.reduce((s, e) => s + e.cents, 0);
  const none = expenses.ready && !expenses.items.length;
  const maxAbs = Math.max(1, ...members.map((m) => Math.abs(bal[m] ?? 0)));

  return (
    <>
      <AppBar title={info.name} onBack={back} />
      <Screen footer={<Composer onAdd={(what, cents) => void db.add('expenses', { what, cents, paidBy: info.me, split: [] })} />}>
        {/* Hero summary */}
        <View style={{ gap: 4, paddingTop: t.space.xs }}>
          <Text variant="label" color="onSurfaceVariant">
            {none ? 'Nothing spent yet' : mine > 0 ? 'You are owed' : mine < 0 ? 'You owe' : 'All square'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm, flexWrap: 'wrap' }}>
            <Text
              variant="hero"
              color={none ? 'onSurface' : mine < 0 ? 'error' : 'onSurface'}
              style={tabular}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {none ? '£0.00' : `${mine > 0 ? '+' : mine < 0 ? '-' : ''}${fmt(mine)}`}
            </Text>
            {!none ? (
              <Text variant="body" color="onSurfaceVariant" style={tabular}>
                of {fmt(total)} spent
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
            <Text variant="small" color="onSurfaceVariant">
              {none ? 'Add the first cost below. Everyone sees it at once.' : `${info.members.length} people · ${g.status}`}
            </Text>
            <InviteButton groupId={group.id} variant="text" />
          </View>
        </View>

        {/* Balances: labelled rows with proportional bars inside a crisp card */}
        {!none ? (
          <View
            style={{
              backgroundColor: t.colors.surfaceContainerLow,
              borderRadius: t.radius.md,
              borderWidth: 1,
              borderColor: t.colors.outlineVariant,
              padding: t.space.lg,
              gap: t.space.md,
            }}
          >
            {members.map((m) => {
              const v = bal[m] ?? 0;
              const pct = Math.max(6, Math.round((Math.abs(v) / maxAbs) * 100));
              const pos = v > 0;
              const neg = v < 0;
              return (
                <View key={m} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text variant="label">{name(m)}</Text>
                    <Text
                      variant="label"
                      color={pos ? 'primary' : neg ? 'error' : 'onSurfaceVariant'}
                      style={tabular}
                    >
                      {pos ? '+' : neg ? '-' : ''}
                      {fmt(v)}
                    </Text>
                  </View>
                  <View style={{ height: 7, borderRadius: 4, backgroundColor: t.colors.surfaceContainerHigh, overflow: 'hidden' }}>
                    <View
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        borderRadius: 4,
                        backgroundColor: pos ? t.colors.primary : neg ? t.colors.error : t.colors.outline,
                      }}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* To settle up: grouped card with inset 1px hairlines */}
        {pay.length ? (
          <View style={{ gap: t.space.sm }}>
            <Text variant="label" color="onSurfaceVariant">
              To settle up
            </Text>
            <View
              style={{
                backgroundColor: t.colors.surfaceContainerLow,
                borderRadius: t.radius.md,
                borderWidth: 1,
                borderColor: t.colors.outlineVariant,
                overflow: 'hidden',
              }}
            >
              {pay.map((p, i) => (
                <Appear key={p.from + p.to} index={i}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: t.space.lg,
                      paddingVertical: 14,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: t.colors.outlineVariant,
                    }}
                  >
                    <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                      {name(p.from)} {p.from === info.me ? 'pay' : 'pays'} {p.to === info.me ? 'you' : name(p.to)}
                    </Text>
                    <Text variant="title" style={tabular}>
                      {fmt(p.cents)}
                    </Text>
                  </View>
                </Appear>
              ))}
            </View>
          </View>
        ) : null}

        {/* Spent: clean elevated card rows */}
        {!none ? (
          <View style={{ gap: t.space.sm }}>
            <Text variant="label" color="onSurfaceVariant">
              Recent expenses
            </Text>
            <View style={{ gap: t.space.xs }}>
              {[...expenses.items].reverse().map((e, i) => (
                <Appear key={e.id} index={i}>
                  <Press
                    haptic={false}
                    onLongPress={e.by === info.me ? () => void db.del('expenses', e.id) : undefined}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: t.space.lg,
                      paddingVertical: 14,
                      borderRadius: t.radius.md,
                      backgroundColor: t.colors.surfaceContainerLow,
                      borderWidth: 1,
                      borderColor: t.colors.outlineVariant,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2, paddingRight: t.space.md }}>
                      <Text variant="body" style={{ fontWeight: '500' }} numberOfLines={1}>
                        {e.what}
                      </Text>
                      <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                        {name(e.paidBy)} paid · {when(e.at)}
                      </Text>
                    </View>
                    <Text variant="title" style={tabular}>
                      {fmt(e.cents)}
                    </Text>
                  </Press>
                </Appear>
              ))}
            </View>
          </View>
        ) : null}
      </Screen>
    </>
  );
}

function when(at: number): string {
  const days = Math.floor((Date.now() - at) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function Composer({ onAdd }: { onAdd: (what: string, cents: number) => void }) {
  const t = useTheme();
  const haptics = useHaptics();
  const [amount, setAmount] = React.useState('');
  const [what, setWhat] = React.useState('');
  const cents = Math.round(parseFloat(amount.replace(',', '.')) * 100);
  const ready = Number.isFinite(cents) && cents > 0 && what.trim().length > 0;

  const submit = () => {
    if (!ready) return;
    haptics.tap();
    onAdd(what.trim(), cents);
    setAmount('');
    setWhat('');
  };

  const fieldStyle: TextStyle = {
    height: 48,
    paddingHorizontal: 14,
    borderRadius: t.radius.md,
    backgroundColor: t.colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: t.colors.outline,
    color: t.colors.onSurface,
    fontSize: 16,
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      <TextInput
        value={amount}
        onChangeText={setAmount}
        placeholder="£0.00"
        placeholderTextColor={t.colors.onSurfaceVariant}
        keyboardType="decimal-pad"
        style={[fieldStyle, tabular, { width: 92 }]}
      />
      <TextInput
        value={what}
        onChangeText={setWhat}
        placeholder="Dinner, flights…"
        placeholderTextColor={t.colors.onSurfaceVariant}
        returnKeyType="done"
        onSubmitEditing={submit}
        style={[fieldStyle, { flex: 1 }]}
      />
      <Press
        haptic={false}
        onPress={submit}
        disabled={!ready}
        accessibilityLabel="Add expense"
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
