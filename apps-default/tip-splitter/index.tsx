import React from 'react';
import { View } from 'react-native';
import { AppBar, Card, NumberField, Screen, Text, useTheme } from '@hatch/kit';

const money = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : '0.00');

export default function TipSplitter() {
  const t = useTheme();
  const [bill, setBill] = React.useState<number | null>(null);
  const [tip, setTip] = React.useState<number | null>(15);
  const [people, setPeople] = React.useState<number | null>(2);

  const total = (bill ?? 0) * (1 + (tip ?? 0) / 100);
  const each = total / Math.max(1, people ?? 1);

  return (
    <View style={{ flex: 1 }}>
      <AppBar title="Tip Splitter" />
      <Screen>
        <NumberField label="Bill" value={bill} onChange={setBill} step={1} min={0} decimals={2} />
        <NumberField label="Tip %" value={tip} onChange={setTip} step={5} min={0} max={100} />
        <NumberField label="People" value={people} onChange={setPeople} step={1} min={1} max={99} />
        <Card variant="filled">
          <Text variant="label" color="onSurfaceVariant">Each person pays</Text>
          <Text variant="display" style={{ fontVariant: ['tabular-nums'] }}>{money(each)}</Text>
          <Text color="onSurfaceVariant" style={{ marginTop: t.space.xs }}>
            Total {money(total)}, tip {money(total - (bill ?? 0))}
          </Text>
        </Card>
      </Screen>
    </View>
  );
}
