// Every kit control in every state, a screen each (screens.mjs `kit-*`).
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, Chip, ConnectionSection, Dialog, EmptyState, GroupSwitch, InviteButton, Icon, IconButton, List, ListItem, Progress, Screen, SegmentedButtons, Slider, NumberField, Switch, Text, TextField, Toast } from '@hatch/kit';
import { setBackend } from '../../../../packages/kit/src/records';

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

// A group with people in it (scene.me: 'maker', 'use' or 'look'), over a scripted data engine.
const day = 86400000;
function flat(me: string) {
  const p = (id: string, name: string, role: string, online: boolean) => ({ id, name, me: id === me, online, creator: role === 'maker', role, invitedBy: role === 'look' ? 'use' : role === 'use' ? 'maker' : null });
  const members = [p('maker', 'Jorik', 'maker', true), p('use', 'Sam', 'use', true), p('look', 'Grandma Annelies', 'look', false)];
  return { id: 'g', name: 'Flat 3', appId: 'kit', appName: 'Chores', me, creator: 'maker', members, role: me, canChange: me !== 'look', online: 2, lastSync: null, writable: true, removed: false, ...(globalThis as any).__SCENE.group };
}
export function People() {
  const { me = 'maker', links = 1 } = (globalThis as any).__SCENE;
  React.useState(() => setBackend({
    onEvent: () => nop,
    requestAccess: async () => true,
    call: async (m: string) => (m === 'list' ? [flat(me)] : m === 'info' ? flat(me) : m === 'invites' ? Array.from({ length: links }, (_, i) => ({ id: `l${i}`, role: i ? 'look' : 'use', expires: new Date(2027, 0, 4).getTime(), mine: true })) : m === 'invite' ? { link: `https://hatch.mempoolsurfer.com/a/0123456789abcdef#${'x'.repeat(520)}`, code: `https://hatch.mempoolsurfer.com/a/0123456789abcdef#${'x'.repeat(230)}`, expires: Date.now() + 7 * day } : null),
  }));
  return (
    <GroupSwitch name="Chores" title="Share the chores">
      {(g, back) => (<><AppBar title={g.name} onBack={back} /><Screen scroll footer={<TextField label="Add a chore" value="" onChangeText={nop} />}><InviteButton groupId={g.id} variant="text" /><List><ListItem title="Take out the bins" supporting="Sam's turn" icon="trash-can-outline" /><ListItem title="Water the plants" supporting="Your turn" icon="sprout" /></List></Screen></>)}
    </GroupSwitch>
  );
}

// Home settings, "Reaching friends" (scene.server: what the engine says of it; scene.joins: links nobody answered yet).
export function Reaching() {
  const { server = {}, joins = [] } = (globalThis as any).__SCENE;
  React.useState(() => setBackend({
    onEvent: () => nop,
    requestAccess: async () => true,
    call: async (m: string, args: any[]) => {
      if (m === 'setServer' && args[0].use === 'own' && args[0].key?.length !== 64) throw new Error('bad');
      return m === 'joins' ? joins : m === 'report' ? { text: 'Network: connected' } : { use: 'hatch', key: null, hatch: true, connected: true, ...server, ...(m === 'setServer' ? args[0] : null) };
    },
  }));
  return <><AppBar title="Home settings" /><Screen scroll><ConnectionSection /></Screen></>;
}
/** A page with a field in its footer, as Shopping List and Chores have. */
/** An app as anybody makes one: a list, and its own button at the foot. */
export function TripSplit() {
  return (
    <><AppBar title="Trip Split" /><Screen footer={<Button title="Add expense" onPress={nop} />}>
      <List>{['Dinner', 'Taxi', 'Groceries', 'Museum'].map((i) => <ListItem key={i} title={i} />)}</List>
    </Screen></>
  );
}
export function FieldAtBottom() {
  const { toast = null } = (globalThis as any).__SCENE;
  return (
    <><Screen top footer={<TextField label="Milk, sourdough, lemons..." value="Oat milk" onChangeText={() => {}} />}>
      <List>{['Bread', 'Eggs', 'Tomatoes', 'Rice', 'Olive oil', 'Coffee'].map((i) => <ListItem key={i} title={i} />)}</List>
    </Screen><Toast message={toast} onDismiss={nop} action={{ label: 'Undo', onPress: nop }} /></>
  );
}
