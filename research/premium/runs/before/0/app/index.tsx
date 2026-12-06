import React from 'react';
import { View } from 'react-native';
import {
  AppBar, Screen, Text, Card, NumberField, SegmentedButtons, Section,
  List, ListItem, Switch, IconButton, useTheme, useHaptics, useShared,
} from '@hatch/kit';

const TIPS = ['10', '15', '18', '20', '25'] as const;
type Tip = (typeof TIPS)[number];

function money(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function App() {
  const { space } = useTheme();
  const haptics = useHaptics();
  const [bill, setBill] = useShared<number | null>('bill', null);
  const [tip, setTip] = useShared<Tip>('tip', '15');
  const [people, setPeople] = useShared<number>('people', 2);
  const [roundUp, setRoundUp] = useShared<boolean>('roundUp', false);

  const amount = bill ?? 0;
  const tipTotal = amount * (Number(tip) / 100);
  const total = amount + tipTotal;
  const exact = people > 0 ? total / people : 0;
  const each = roundUp ? Math.ceil(exact) : exact;

  const changePeople = (d: number) => {
    const next = Math.min(50, Math.max(1, people + d));
    if (next !== people) {
      haptics.tap();
      setPeople(next);
    }
  };

  const startOver = () => {
    haptics.tap();
    setBill(null);
    setPeople(2);
  };

  const tabular = { fontVariant: ['tabular-nums' as const] };

  return (
    <>
      <AppBar
        title="Tip Splitter"
        actions={[{ icon: 'refresh', label: 'Start over', onPress: startOver }]}
      />
      <Screen>
        <Card variant="filled" style={{ marginTop: space.lg }}>
          <Text variant="label" color="onSurfaceVariant">Each person pays</Text>
          <Text variant="display" color="primary" style={tabular}>{money(each)}</Text>
          <Text variant="body" color="onSurfaceVariant" style={tabular}>
            {`Tip ${money(tipTotal)} · Total ${money(total)}`}
          </Text>
        </Card>

        <Section title="Bill">
          <NumberField label="Bill amount" value={bill} onChange={setBill} step={1} min={0} decimals={2} />
        </Section>

        <Section title="Tip">
          <SegmentedButtons
            value={tip}
            onValueChange={(v) => { haptics.toggle(); setTip(v); }}
            options={TIPS.map((t) => ({ value: t, label: `${t}%` }))}
          />
        </Section>

        <Section title="People">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <IconButton icon="minus" variant="tonal" accessibilityLabel="One less person" onPress={() => changePeople(-1)} />
            <View style={{ alignItems: 'center' }}>
              <Text variant="display" style={tabular}>{people}</Text>
              <Text variant="label" color="onSurfaceVariant">{people === 1 ? 'person' : 'people'}</Text>
            </View>
            <IconButton icon="plus" variant="tonal" accessibilityLabel="One more person" onPress={() => changePeople(1)} />
          </View>
        </Section>

        <List>
          <ListItem
            title="Round up each share"
            supporting="Handy for paying in cash"
            trailing={<Switch value={roundUp} onValueChange={(v) => { haptics.toggle(); setRoundUp(v); }} />}
          />
        </List>
      </Screen>
    </>
  );
}
