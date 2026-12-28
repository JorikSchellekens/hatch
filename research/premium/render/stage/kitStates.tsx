// Every kit control in every state, a screen each (screens.mjs `kit-*`).
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, Chip, Dialog, EmptyState, Icon, IconButton, List, ListItem, Progress, Screen, SegmentedButtons, Slider, NumberField, Switch, Text, TextField } from '@hatch/kit';

const nop = () => {};
const Row = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</View>;
const V = ['filled', 'tonal', 'text'] as const;
const LONG = 'Donaudampfschifffahrtsgesellschaft annual meeting in the hall by the old harbour';

export function Buttons() {
  return (
    <><AppBar title="Buttons" /><Screen>
      <Row>{V.map((v) => <Button key={v} title={v} variant={v as any} onPress={nop} />)}</Row>
      <Row>{V.map((v) => <Button key={v} title={v} variant={v as any} disabled onPress={nop} />)}</Row>
      <Row>{V.map((v) => <Button key={v} title={v} icon="plus" variant={v as any} onPress={nop} />)}</Row>
      <Button title="Large" size="large" onPress={nop} />
      <Button title={LONG} onPress={nop} />
      <Row><IconButton icon="plus" accessibilityLabel="Add" onPress={nop} /><IconButton icon="plus" accessibilityLabel="Add" disabled onPress={nop} /><Chip label="Chip" onPress={nop} /><Chip label="Chosen" selected onPress={nop} /><Chip label="With icon" icon="map-marker" onPress={nop} /><Chip label={LONG} onPress={nop} /></Row>
    </Screen></>
  );
}
export function Inputs() {
  const [s, setS] = React.useState('');
  return (
    <><AppBar title="Inputs" /><Screen>
      <TextField label="Empty" value={s} onChangeText={setS} />
      <TextField label="Name" value="Sam Rivera" onChangeText={nop} />
      <TextField label="Amount" value="12,5x" error="Use numbers only" onChangeText={nop} />
      <TextField label="Notes" multiline value={LONG} onChangeText={nop} />
      <Row><Switch value onValueChange={nop} /><Switch value={false} onValueChange={nop} /><Switch value disabled onValueChange={nop} /><Switch value={false} disabled onValueChange={nop} /></Row>
      <NumberField label="People" value={4} onChange={nop} {...({ onChangeNumber: nop, onValueChange: nop } as any)} />
      <SegmentedButtons value="b" onValueChange={nop} options={[{ value: 'a', label: 'Day' }, { value: 'b', label: 'Week' }, { value: 'c', label: 'Month' }]} />
      <Slider value={0.4} onValueChange={nop} />
      <Progress value={0.4} /><Progress value={0} /><Progress value={1} />
    </Screen></>
  );
}
export function Lists() {
  return (
    <><AppBar title={LONG} /><Screen>
      <List>
        <ListItem title="One line" onPress={nop} />
        <ListItem title={LONG} supporting={LONG} icon="calendar" trailing={<Text>1,204.50</Text>} onPress={nop} />
        <ListItem title="With a switch" icon="bell" trailing={<Switch value onValueChange={nop} />} />
      </List>
      <Card onPress={nop}><Text variant="title">A card you can tap</Text><Text color="onSurfaceVariant">{LONG}</Text></Card>
      <Card variant="filled"><Text variant="title">Filled</Text></Card>
      <EmptyState icon="sprout" title="Nothing here yet" body="Add the first one." action={{ label: 'Add', onPress: nop }} />
    </Screen></>
  );
}
export function Asking() {
  return (
    <><AppBar title="Dialog" /><Screen><Text>Behind</Text></Screen>
      <Dialog visible title="Delete this trip?" body="Its 14 expenses go with it. This can't be undone." confirm={{ label: 'Delete', onPress: nop }} cancel={{ label: 'Keep it', onPress: nop }} onDismiss={nop} /></>
  );
}
