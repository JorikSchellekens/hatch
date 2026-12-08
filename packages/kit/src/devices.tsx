// "Your devices" (SPEC 6.6): the owner's phones and tablets that share their
// personal records. Add a device shows a one-time code and its QR code; Join
// my other device takes a code pasted from the other device. Hatch's own
// screens only (home settings): apps cannot pair devices.
import React from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Button, ListItem, Text, TextField } from './components';
import { Section } from './extra';
import { useTheme } from './theme';
import { InviteQr } from './dataHooks';
import { devices, onEngineEvent, type Device } from './records';

const T = {
  title: 'Your devices', // PLACEHOLDER
  body: 'Your apps keep their data on all of them, and nowhere else.', // PLACEHOLDER
  thisOne: 'This phone', // PLACEHOLDER
  online: 'Here now', // PLACEHOLDER
  add: 'Add a device', // PLACEHOLDER
  addBody: 'On the other device, open Home settings, tap Join my other device and paste this code. It works once, for 10 minutes.', // PLACEHOLDER
  copy: 'Copy code', // PLACEHOLDER
  copied: 'Code copied', // PLACEHOLDER
  send: 'Send it', // PLACEHOLDER
  join: 'Join my other device', // PLACEHOLDER
  joinLabel: 'Code from your other device', // PLACEHOLDER
  joinGo: 'Join', // PLACEHOLDER
  joining: 'Joining. Keep both devices on and close by.', // PLACEHOLDER
  joined: 'Done. Your data is on both devices now.', // PLACEHOLDER
  failed: "That didn't work. Make a new code and try again.", // PLACEHOLDER
  remove: 'Take out', // PLACEHOLDER
};

export function DevicesSection() {
  const t = useTheme();
  const [list, setList] = React.useState<Device[]>([]);
  const [tick, setTick] = React.useState(0);
  const [code, setCode] = React.useState<{ code: string; qr: { path: string; size: number } } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [joinOpen, setJoinOpen] = React.useState(false);
  const [paste, setPaste] = React.useState('');
  const [note, setNote] = React.useState<string | null>(null);
  React.useEffect(() => onEngineEvent((e) => (e.scope === 'personal' && (e.type === 'members' || e.type === 'devicePaired' || e.type === 'moved') ? setTick((n) => n + 1) : undefined)), []);
  React.useEffect(() => {
    let live = true;
    devices.list().then((d) => live && setList(d), () => {});
    return () => {
      live = false;
    };
  }, [tick]);

  const join = async () => {
    setNote(T.joining);
    try {
      setList(await devices.join(paste));
      setNote(T.joined);
      setJoinOpen(false);
      setPaste('');
    } catch {
      setNote(T.failed);
    }
  };

  return (
    <Section title={T.title}>
      <Text color="onSurfaceVariant">{T.body}</Text>
      {list.map((d) => (
        <ListItem
          key={d.id}
          title={d.me ? `${d.name} (${T.thisOne})` : d.name}
          supporting={!d.me && d.online ? T.online : undefined}
          trailing={!d.me ? <Button title={T.remove} variant="text" onPress={() => void devices.remove(d.id).then(() => setTick((n) => n + 1), () => setNote(T.failed))} /> : undefined}
        />
      ))}
      {code ? (
        <View style={{ gap: t.space.sm, alignItems: 'center' }}>
          <Text color="onSurfaceVariant">{T.addBody}</Text>
          <View style={{ padding: t.space.sm, backgroundColor: '#fff', borderRadius: t.radius.md }}>
            <InviteQr qr={code.qr} size={200} />
          </View>
          <View style={{ flexDirection: 'row', gap: t.space.sm }}>
            <Button title={copied ? T.copied : T.copy} variant="text" onPress={() => void Clipboard.setStringAsync(code.code).then(() => setCopied(true), () => {})} />
            <Button title={T.send} onPress={() => void Share.share({ message: code.code }).catch(() => {})} />
          </View>
        </View>
      ) : null}
      {joinOpen ? (
        <View style={{ gap: t.space.sm }}>
          <TextField label={T.joinLabel} value={paste} onChangeText={setPaste} placeholder="hatch-device:..." />
          <Button title={T.joinGo} onPress={() => void join()} style={{ alignSelf: 'flex-end' }} />
        </View>
      ) : null}
      {note ? <Text color="onSurfaceVariant">{note}</Text> : null}
      <View style={{ flexDirection: 'row', gap: t.space.sm, flexWrap: 'wrap' }}>
        <Button
          title={T.add}
          variant="text"
          onPress={() => {
            setCopied(false);
            devices.invite().then((c) => setCode(c), () => setNote(T.failed));
          }}
        />
        <Button title={T.join} variant="text" onPress={() => setJoinOpen((o) => !o)} />
      </View>
    </Section>
  );
}
