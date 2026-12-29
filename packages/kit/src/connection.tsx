// "Reaching friends" (SPEC 6.10): which server helps this phone's groups and shared apps, links still
// waiting for an answer, and a report to send when it does not work. A Hatch that comes without a server
// offers no choice of one. Hatch's own screens only (home settings).
import React from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Button, ListItem, Text, TextField } from './components';
import { Section, SegmentedButtons } from './extra';
import { useTheme } from './theme';
import { connection, onEngineEvent, type SyncServer, type WaitingJoin } from './records';

const T = {
  title: 'Reaching friends', // connection.title
  body: "A small server keeps changes for friends whose phone is off. It can't read them. It does see your internet address, which phones share with each other, who fetches an app you shared, how much and when. It could hold something back, but it can't pretend that a friend has your change.", // connection.body
  none: 'Changes and apps arrive when both phones have Hatch open.', // connection.body.off
  hatch: "Hatch's", // PLACEHOLDER
  own: 'My own', // PLACEHOLDER
  off: 'None', // PLACEHOLDER
  address: "Your server's address", // PLACEHOLDER
  use: 'Use it', // PLACEHOLDER
  bad: 'That is not a server address. It has 64 letters and digits.', // PLACEHOLDER
  connected: 'Connected', // connection.connected
  away: "Can't reach the server right now. Hatch goes from phone to phone meanwhile.", // connection.away
  joining: (g: string) => `Waiting to join ${g}`, // connection.joining
  group: 'a group', // group.join.title
  stop: 'Stop', // group.links.stop
  copy: 'Copy connection report', // connection.copy
  copied: 'Copied. It has no names and nothing you wrote.', // connection.copied
  failed: "That didn't work. Try again in a moment.", // group.join.failed.body
};

export function ConnectionSection() {
  const t = useTheme();
  const [server, setServer] = React.useState<SyncServer | null>(null);
  const [joins, setJoins] = React.useState<WaitingJoin[]>([]);
  const [own, setOwn] = React.useState(false);
  const [address, setAddress] = React.useState('');
  const [note, setNote] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState(0);
  const again = () => setTick((n) => n + 1);
  React.useEffect(() => onEngineEvent((e) => (e.type === 'status' || e.type === 'joinDone' ? again() : undefined)), []);
  React.useEffect(() => {
    let live = true;
    connection.server().then((s) => live && setServer(s), () => {});
    connection.joins().then((j) => live && setJoins(j), () => {});
    return () => {
      live = false;
    };
  }, [tick]);
  if (!server) return null;

  const choose = (use: SyncServer['use'], key?: string) =>
    connection.setServer(use, key).then(
      (s) => {
        setServer(s);
        setOwn(false);
        setNote(null);
      },
      () => setNote(use === 'own' ? T.bad : T.failed)
    );
  const used = server.use === 'own' || (server.use === 'hatch' && server.hatch);
  return (
    <Section title={T.title}>
      <Text color="onSurfaceVariant">{used || own ? T.body : T.none}</Text>
      {server.hatch || server.use === 'own' ? (
        <SegmentedButtons
          value={own ? 'own' : used ? server.use : 'off'}
          onValueChange={(v: SyncServer['use']) => {
            setNote(null);
            if (v !== 'own') return void choose(v);
            setAddress(server.key ?? '');
            setOwn(true);
          }}
          options={[...(server.hatch ? [{ value: 'hatch' as const, label: T.hatch }] : []), { value: 'own' as const, label: T.own }, { value: 'off' as const, label: T.off }]}
        />
      ) : null}
      {own ? (
        <View style={{ gap: t.space.sm }}>
          <TextField label={T.address} value={address} onChangeText={setAddress} />
          <Button title={T.use} disabled={!address.trim()} onPress={() => void choose('own', address.trim().toLowerCase())} style={{ alignSelf: 'flex-end' }} />
        </View>
      ) : used ? (
        <Text color="onSurfaceVariant">{server.connected ? T.connected : T.away}</Text>
      ) : null}
      {joins.map((j) => (
        <ListItem key={j.link} title={T.joining(j.group ?? T.group)} supporting={j.name ?? undefined} trailing={<Button title={T.stop} variant="text" onPress={() => void connection.forgetJoin(j.link).then(again, again)} />} />
      ))}
      {note ? <Text color="onSurfaceVariant">{note}</Text> : null}
      <Button title={T.copy} variant="text" onPress={() => void connection.report().then((x) => Clipboard.setStringAsync(x)).then(() => setNote(T.copied), () => setNote(T.failed))} style={{ alignSelf: 'flex-start' }} />
    </Section>
  );
}
