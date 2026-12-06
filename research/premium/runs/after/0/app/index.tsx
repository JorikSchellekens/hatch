import React from 'react';
import { View } from 'react-native';
import { getLocales } from 'expo-localization';
import {
  AppBar, Screen, Text, Button, Card, Hero, NumberField, TextField, SegmentedButtons, Switch,
  IconButton, Avatar, Divider, useTheme, useHaptics, useStore,
} from '@hatch/kit';
import hatch, { type Actions } from 'hatch';

// ---- money ------------------------------------------------------------------

const locale = (() => {
  try {
    const l = getLocales()[0];
    return { tag: l?.languageTag || 'en-US', currency: l?.currencyCode || 'USD' };
  } catch {
    return { tag: 'en-US', currency: 'USD' };
  }
})();

let formatter: Intl.NumberFormat | null = null;
try {
  formatter = new Intl.NumberFormat(locale.tag, { style: 'currency', currency: locale.currency });
} catch {
  formatter = null;
}

function fmt(n: number): string {
  if (formatter) {
    try { return formatter.format(n); } catch { /* fall through */ }
  }
  return `$${n.toFixed(2)}`;
}

type Split = { each: number; total: number; tip: number; tipPct: number; rounded: boolean };

function split(bill: number, tipPct: number, people: number, roundUp: boolean): Split {
  const n = Math.max(1, Math.round(people));
  const tip = (bill * tipPct) / 100;
  const total = bill + tip;
  let each = total / n;
  if (!roundUp) return { each, total, tip, tipPct, rounded: false };
  each = Math.ceil(each - 1e-9);
  const paid = each * n;
  return { each, total: paid, tip: paid - bill, tipPct: bill > 0 ? ((paid - bill) / bill) * 100 : tipPct, rounded: true };
}

function pct(p: number): string {
  return `${Math.round(p * 10) / 10}%`;
}

// ---- keys (this phone) --------------------------------------------------------
// bill: number | null, people: number, tip: number (percent), tipOther: boolean, roundUp: boolean

const PRESETS = [15, 18, 20];
const DEFAULT_TIP = 18;
const DEFAULT_PEOPLE = 4;

// ---- actions: work from the Hatch bar -----------------------------------------

export const actions: Actions = {
  split: async ({ bill = 0, people = 1 }) => {
    const amount = Number(bill);
    if (!amount || amount <= 0) return 'Say the bill, like "split 80 between 4"';
    const n = Math.min(50, Math.max(1, Math.round(Number(people) || 1)));
    const tipPct = hatch.store.get<number>('tip') ?? DEFAULT_TIP;
    const roundUp = hatch.store.get<boolean>('roundUp') ?? false;
    const s = split(amount, tipPct, n, roundUp);

    const before = { bill: hatch.store.get('bill'), people: hatch.store.get('people') };
    hatch.store.set('bill', amount);
    hatch.store.set('people', n);

    const text = n === 1
      ? `${fmt(s.total)} with ${pct(s.tipPct)} tip`
      : `Each pays ${fmt(s.each)} with ${pct(s.tipPct)} tip`;
    return {
      text,
      undo: () => {
        if (before.bill === undefined) hatch.store.delete('bill'); else hatch.store.set('bill', before.bill);
        if (before.people === undefined) hatch.store.delete('people'); else hatch.store.set('people', before.people);
      },
    };
  },
};

// ---- screen -----------------------------------------------------------------

export default function App() {
  const theme = useTheme();
  const haptics = useHaptics();
  const { space } = theme;

  const [bill, setBill] = useStore<number | null>('bill', null);
  const [people, setPeople] = useStore<number>('people', DEFAULT_PEOPLE);
  const [tip, setTip] = useStore<number>('tip', DEFAULT_TIP);
  const [tipOther, setTipOther] = useStore<boolean>('tipOther', false);
  const [roundUp, setRoundUp] = useStore<boolean>('roundUp', false);

  const [billText, setBillText] = React.useState(bill != null && bill > 0 ? String(bill) : '');
  React.useEffect(() => {
    if (bill == null) setBillText('');
    else if (parseFloat(billText) !== bill) setBillText(String(bill));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill]);

  const hasBill = bill != null && bill > 0;
  const s = split(hasBill ? bill! : 0, tip, people, roundUp);

  const tipChoice = tipOther || !PRESETS.includes(tip) ? 'other' : String(tip);

  const changePeople = (d: number) => {
    const next = Math.min(50, Math.max(1, people + d));
    if (next !== people) {
      haptics.tap();
      setPeople(next);
    }
  };

  const share = async () => {
    if (!hasBill) return;
    const lines = [
      `Dinner split ${people} ways`,
      `Bill ${fmt(bill!)} + ${pct(s.tipPct)} tip (${fmt(s.tip)}) = ${fmt(s.total)}`,
      `Each pays ${fmt(s.each)}`,
    ];
    haptics.done();
    try { await hatch.device.share(lines.join('\n')); } catch { /* they backed out */ }
  };

  const startOver = () => {
    haptics.tap();
    setBill(null);
  };

  const caption = !hasBill
    ? 'Type the total from the receipt, pick a tip and how many of you there are.'
    : people === 1
      ? `${fmt(bill!)} plus ${fmt(s.tip)} tip`
      : s.rounded
        ? `Rounded up: ${fmt(s.total)} total, ${pct(s.tipPct)} tip`
        : `${fmt(s.total)} total with ${fmt(s.tip)} tip`;

  const shown = Math.min(people, 6);
  const extra = people - shown;

  return (
    <>
      <AppBar
        title="Tip Splitter"
        actions={hasBill ? [{ icon: 'restart', label: 'Start over', onPress: startOver }] : []}
      />
      <Screen>
        <Hero
          label={!hasBill ? 'Ready when the bill comes' : people === 1 ? 'You pay' : 'Each pays'}
          value={hasBill ? fmt(s.each) : 'Add the bill'}
          caption={caption}
          icon="silverware-fork-knife"
          tone="primary"
        >
          {hasBill && people > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.md }}>
              {Array.from({ length: shown }).map((_, i) => (
                <View key={i} style={{ marginLeft: i === 0 ? 0 : -space.sm }}>
                  <Avatar icon="account" size={32} />
                </View>
              ))}
              {extra > 0 ? (
                <Text variant="label" color="onSurfaceVariant" style={{ marginLeft: space.sm }}>
                  +{extra}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Hero>

        <Card style={{ marginTop: space.xl }}>
          <TextField
            label="Bill"
            placeholder="What the receipt says"
            keyboardType="decimal-pad"
            value={billText}
            onChangeText={(t) => {
              const clean = t.replace(',', '.').replace(/[^0-9.]/g, '');
              setBillText(clean);
              const n = parseFloat(clean);
              setBill(Number.isFinite(n) && n > 0 ? n : null);
            }}
          />

          <Text variant="label" color="onSurfaceVariant" style={{ marginTop: space.xl, marginBottom: space.sm }}>
            Tip
          </Text>
          <SegmentedButtons
            value={tipChoice}
            onValueChange={(v) => {
              haptics.tap();
              if (v === 'other') {
                setTipOther(true);
              } else {
                setTipOther(false);
                setTip(Number(v));
              }
            }}
            options={[
              ...PRESETS.map((p) => ({ value: String(p), label: `${p}%` })),
              { value: 'other', label: 'Other' },
            ]}
          />
          {tipChoice === 'other' ? (
            <NumberField
              label="Tip in %"
              value={tip}
              onChange={(n) => setTip(n == null ? 0 : n)}
              step={1}
              min={0}
              max={100}
              style={{ marginTop: space.md }}
            />
          ) : null}

          <Text variant="label" color="onSurfaceVariant" style={{ marginTop: space.xl }}>
            People
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm }}>
            <IconButton icon="minus" variant="tonal" accessibilityLabel="One less person" onPress={() => changePeople(-1)} />
            <View style={{ alignItems: 'center' }}>
              <Text variant="display" style={{ fontVariant: ['tabular-nums'] }}>{people}</Text>
              <Text variant="small" color="onSurfaceVariant">{people === 1 ? 'just you' : 'at the table'}</Text>
            </View>
            <IconButton icon="plus" variant="tonal" accessibilityLabel="One more person" onPress={() => changePeople(1)} />
          </View>

          <Divider style={{ marginTop: space.lg, marginBottom: space.md }} />

          <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
            <View style={{ flex: 1, paddingRight: space.md }}>
              <Text variant="body">Round up each share</Text>
              <Text variant="small" color="onSurfaceVariant">No coins, a little extra for the staff</Text>
            </View>
            <Switch
              value={roundUp}
              onValueChange={(v) => {
                haptics.toggle();
                setRoundUp(v);
              }}
            />
          </View>
        </Card>

        <Button
          title="Share the split"
          icon="share-variant"
          variant="filled"
          size="large"
          disabled={!hasBill}
          onPress={share}
          style={{ marginTop: space.xl, marginBottom: space.lg }}
        />
      </Screen>
    </>
  );
}
