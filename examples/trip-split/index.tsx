// Trip Split: each trip's shared costs, one group per trip (example for groups, SPEC 6.6).
// Everyone in the group adds what they paid; every phone works out the same
// balances and who pays whom (logic.ts).
// Design (sdk/miniapp-CLAUDE.md "Design"): the answer first (what you are owed
// or owe, in hero type), one signature visual (everyone's balance as bars
// either side of a centre line), the app's own colour, and adding a cost
// always one thumb away in the footer.
import React from 'react';
import { TextInput, View, type TextStyle } from 'react-native';
import { AppBar, Appear, GroupSwitch, Icon, InviteButton, Press, Screen, Text, ThemeProvider, useData, useGroup, useHaptics, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { balances, money, settleUp, type Expense } from './logic';

/** The app's own colour: the same hex as app.json `color`, the only hex in the app. */
const COLOR = '#2E7D5B';

export default function TripSplit() {
  return (
    <ThemeProvider seed={COLOR}>
      <GroupSwitch name="Trip Split" title="Split costs with friends" body="Everyone adds what they paid. Hatch works out who owes whom." placeholder="Trip to Lisbon">
        {(g, back) => <Trip group={g} back={back} />}
      </GroupSwitch>
    </ThemeProvider>
  );
}

type Tint = 'primary' | 'tertiary' | 'secondary';
const TINTS: Tint[] = ['primary', 'tertiary', 'secondary'];

function Trip({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  // Balances need every expense of the trip: a trip has far fewer than 500.
  const expenses = useList<Expense>('expenses', { group: group.id, order: 'oldest', limit: 500 });
  const info = g.info ?? group;
  const name = (id: string) => (id === info.me ? 'You' : info.members.find((m) => m.id === id)?.name ?? 'Someone');
  const tint = (id: string) => TINTS[Math.max(0, info.members.findIndex((m) => m.id === id)) % TINTS.length];
  const members = info.members.map((m) => m.id);
  const bal = balances(expenses.items, members);
  const pay = settleUp(bal);
  const mine = bal[info.me] ?? 0;
  const total = expenses.items.reduce((s, e) => s + e.cents, 0);
  const none = expenses.ready && !expenses.items.length;

  return (
    <>
      <AppBar title={info.name} onBack={back} />
      <Screen footer={<Composer onAdd={(what, cents) => void db.add('expenses', { what, cents, paidBy: info.me, split: [] })} />}>
        <View style={{ gap: t.space.xs, paddingTop: t.space.sm }}>
          <Text variant="label" color="onSurfaceVariant">
            {none ? 'Nothing spent yet' : mine > 0 ? 'You are owed' : mine < 0 ? 'You owe' : 'You are square'}
          </Text>
          <Text variant="hero" color={mine < 0 ? 'onSurface' : 'primary'} style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
            {none ? 'Fresh trip' : money(Math.abs(mine))}
          </Text>
          <Text color="onSurfaceVariant">
            {none ? 'Add the first cost below. Everyone sees it at once.' : `${money(total)} spent by ${info.members.length} people. ${g.status}.`}
          </Text>
        </View>

        {none ? null : <Balances members={members} bal={bal} name={name} tint={tint} />}

        {pay.length ? (
          <Block title="To settle up">
            {pay.map((p, i) => (
              <Appear key={p.from + p.to} index={i}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingVertical: t.space.sm }}>
                  <Initial name={name(p.from)} tint={tint(p.from)} />
                  <Icon name="arrow-right" size={18} />
                  <Initial name={name(p.to)} tint={tint(p.to)} />
                  <Text style={{ flex: 1, marginLeft: t.space.xs }} numberOfLines={1}>
                    {name(p.from)} {p.from === info.me ? 'pay' : 'pays'} {name(p.to)}
                  </Text>
                  <Text variant="title" style={{ fontVariant: ['tabular-nums'] }}>
                    {money(p.cents)}
                  </Text>
                </View>
              </Appear>
            ))}
          </Block>
        ) : null}

        {none ? null : (
          <Block title="Spent" aside={<InviteButton groupId={group.id} variant="text" />}>
            {[...expenses.items].reverse().map((e, i) => (
              <Appear key={e.id} index={i}>
                <Press
                  haptic={false}
                  onLongPress={e.by === info.me ? () => void db.del('expenses', e.id) : undefined}
                  accessibilityLabel={`${e.what}, ${name(e.paidBy)} paid ${money(e.cents)}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, paddingVertical: t.space.sm }}
                >
                  <Initial name={name(e.paidBy)} tint={tint(e.paidBy)} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1}>{e.what}</Text>
                    <Text variant="small" color="onSurfaceVariant">
                      {name(e.paidBy)} paid, {ago(e.at)}
                    </Text>
                  </View>
                  <Text style={{ fontVariant: ['tabular-nums'] }}>{money(e.cents)}</Text>
                </Press>
              </Appear>
            ))}
          </Block>
        )}
        {none ? (
          <View style={{ marginTop: t.space.xl }}>
            <InviteButton groupId={group.id} variant="tonal" title="Add the people on this trip" />
          </View>
        ) : null}
      </Screen>
    </>
  );
}

/** Everyone's balance as a bar either side of a centre line: owed to the right, owing to the left. */
function Balances({ members, bal, name, tint }: { members: string[]; bal: Record<string, number>; name: (id: string) => string; tint: (id: string) => Tint }) {
  const t = useTheme();
  const max = Math.max(1, ...members.map((m) => Math.abs(bal[m] ?? 0)));
  return (
    <View style={{ gap: t.space.md, marginTop: t.space.lg }}>
      {members.map((m) => {
        const v = bal[m] ?? 0;
        const f = Math.abs(v) / max;
        return (
          <View key={m} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }} accessibilityLabel={`${name(m)} ${v >= 0 ? 'is owed' : 'owes'} ${money(Math.abs(v))}`}>
            <Initial name={name(m)} tint={tint(m)} />
            <View style={{ flex: 1, flexDirection: 'row', height: 28, alignItems: 'center' }}>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                {v < 0 ? <View style={{ width: `${f * 100}%`, height: 20, borderTopLeftRadius: 10, borderBottomLeftRadius: 10, backgroundColor: t.colors.tertiary, opacity: 0.75 }} /> : null}
              </View>
              <View style={{ width: 2, height: 28, borderRadius: 1, backgroundColor: t.colors.outlineVariant }} />
              <View style={{ flex: 1 }}>
                {v > 0 ? <View style={{ width: `${f * 100}%`, height: 20, borderTopRightRadius: 10, borderBottomRightRadius: 10, backgroundColor: t.colors.primary }} /> : null}
              </View>
            </View>
            <Text variant="label" style={{ width: 76, textAlign: 'right', fontVariant: ['tabular-nums'], color: v < 0 ? t.colors.tertiary : v > 0 ? t.colors.primary : t.colors.onSurfaceVariant }}>
              {v > 0 ? '+' : v < 0 ? '-' : ''}
              {money(Math.abs(v))}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** A quiet heading with an optional thing on its right, then its rows. */
function Block({ title, aside, children }: { title: string; aside?: React.ReactNode; children?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 }}>
        <Text variant="label" color="onSurfaceVariant">
          {title}
        </Text>
        {aside}
      </View>
      {children}
    </View>
  );
}

/** A person as their first letter on a disc in their colour. */
function Initial({ name, tint }: { name: string; tint: Tint }) {
  const t = useTheme();
  const bg = { primary: t.colors.primaryContainer, tertiary: t.colors.tertiaryContainer, secondary: t.colors.secondaryContainer }[tint];
  const fg = { primary: t.colors.onPrimaryContainer, tertiary: t.colors.onTertiaryContainer, secondary: t.colors.onSecondaryContainer }[tint];
  return (
    <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="label" style={{ color: fg, fontWeight: '600' }}>
        {name.slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

/** Adding a cost: the amount big, what it was for beside it, one round button. */
function Composer({ onAdd }: { onAdd: (what: string, cents: number) => void }) {
  const t = useTheme();
  const h = useHaptics();
  const [what, setWhat] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const n = Number(amount.replace(',', '.'));
  const ok = !!what.trim() && Number.isFinite(n) && n > 0;
  const field = { backgroundColor: t.colors.surfaceContainerHigh, borderRadius: t.radius.md, paddingHorizontal: t.space.lg, height: 56, color: t.colors.onSurface };
  return (
    <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
      <TextInput
        value={amount}
        onChangeText={setAmount}
        placeholder="0.00"
        placeholderTextColor={t.colors.onSurfaceVariant}
        keyboardType="decimal-pad"
        accessibilityLabel="How much you paid"
        style={[field, t.type.title as TextStyle, { width: 112, fontVariant: ['tabular-nums'] }]}
      />
      <TextInput
        value={what}
        onChangeText={setWhat}
        placeholder="What for"
        placeholderTextColor={t.colors.onSurfaceVariant}
        accessibilityLabel="What it was for"
        style={[field, t.type.body as TextStyle, { flex: 1, minWidth: 0 }]}
      />
      <Press
        disabled={!ok}
        haptic={false}
        accessibilityLabel="Add what you paid"
        onPress={() => {
          h.done();
          onAdd(what.trim(), Math.round(n * 100));
          setWhat('');
          setAmount('');
        }}
        style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? t.colors.primary : t.colors.surfaceContainerHighest }}
      >
        <Text variant="title" style={{ color: ok ? t.colors.onPrimary : t.colors.onSurfaceVariant, fontWeight: '600' }}>
          +
        </Text>
      </Press>
    </View>
  );
}

const ago = (at: number) => {
  const d = Math.floor((Date.now() - at) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
