// The owner's other phones, and the server that helps to reach friends (SPEC 6.6, 6.10).
import React from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { InviteQr } from '../../../../packages/kit/src/dataHooks';
import { connection, devices, onEngineEvent, type Device, type SyncServer, type WaitingJoin } from '../../../../packages/kit/src/records';
import { deeper, definePage } from '../page';
import { Buttons, Do, Group, Head, Line, Say, SwitchLine } from '../parts';
import { useRead } from './use';
import { W } from './words';

const PERSONAL = ['members', 'devicePaired', 'moved'];
export const readPhones = () => devices.list();
type Note = { note?: string };
export const phones = definePage<Note>({
  name: 'set.phones',
  field: () => ({
    placeholder: W.join,
    verb: W.joinDo,
    say: (code) => {
      deeper(phones, { note: W.joining });
      devices.join(code).then(() => deeper(phones, { note: W.joined }), () => deeper(phones, { note: W.joinFailed }));
    },
  }),
  Body: ({ note }) => {
    const [list, again] = useRead<Device[]>(readPhones, []);
    const [code, setCode] = React.useState<Awaited<ReturnType<typeof devices.invite>> | null>(null);
    const [copied, setCopied] = React.useState(false);
    const [failed, setFailed] = React.useState(false);
    React.useEffect(() => onEngineEvent((e) => (e.scope === 'personal' && PERSONAL.includes(e.type) ? again() : undefined)), [again]);
    const wrong = () => setFailed(true);
    return (
      <>
        <Head title={W.phones} />
        <Say kind="second" soft accessibilityLiveRegion="polite">{failed ? W.failed : note ?? W.phonesBody}</Say>
        {[...list].sort((a, b) => Number(b.me) - Number(a.me)).map((d) => (
          <Line key={d.id} title={d.me ? W.thisPhone : d.name} second={d.me ? d.name : d.online ? W.hereNow : W.paired} end={d.me ? <Say kind="second" soft>{W.here}</Say> : <Do small remove word={W.takeOut} onPress={() => void devices.remove(d.id).then(again, wrong)} />} />
        ))}
        {code ? (
          <Group>
            <View style={{ alignSelf: 'center', padding: 10, marginBottom: 12, backgroundColor: '#fff', borderRadius: 16 }}>
              <InviteQr qr={code.qr} size={180} />
            </View>
            <Say kind="second" soft>{W.addBody}</Say>
            <Buttons>
              <Do word={copied ? W.copied : W.copy} quiet onPress={() => void Clipboard.setStringAsync(code.code).then(() => setCopied(true), wrong)} />
              <Do word={W.send} onPress={() => void Share.share({ message: code.code }).catch(() => {})} />
            </Buttons>
          </Group>
        ) : (
          <Buttons>
            <Do word={W.add} onPress={() => void devices.invite().then(setCode, wrong)} />
          </Buttons>
        )}
      </>
    );
  },
});

export const readServer = () => connection.server();
export const inUse = (s: SyncServer) => s.use === 'own' || (s.use === 'hatch' && s.hatch);
const ownServer = definePage<Note>({
  name: 'set.friends.own',
  field: () => ({
    placeholder: W.address,
    verb: W.use,
    say: (key) => void connection.setServer('own', key.trim().toLowerCase()).then(() => deeper(friends, {}), () => deeper(ownServer, { note: W.badAddress })),
  }),
  Body: ({ note }) => (
    <>
      <Head title={W.own} />
      <Say kind="second" soft accessibilityLiveRegion="polite">{note ?? W.ownBody}</Say>
    </>
  ),
});
export const friends = definePage<object>({
  name: 'set.friends',
  Body: () => {
    const [server, again, setServer] = useRead<SyncServer | null>(readServer, null);
    const [joins, againJoins] = useRead<WaitingJoin[]>(() => connection.joins(), []);
    const [copied, setCopied] = React.useState(false);
    const [failed, setFailed] = React.useState(false);
    React.useEffect(() => onEngineEvent((e) => (e.type === 'status' || e.type === 'joinDone' ? (again(), againJoins()) : undefined)), [again, againJoins]);
    const choose = (use: SyncServer['use']) => void connection.setServer(use).then((s) => (setServer(s), setFailed(false)), () => setFailed(true));
    const used = !!server && inUse(server);
    return (
      <>
        <Head title={W.friends} />
        <Say kind="second" soft>{failed ? W.failed : W.friendsBody}</Say>
        {server && (server.hatch || used) ? (
          <SwitchLine title={W.server} second={!used ? W.serverOff : server.connected ? W.connected : W.away} on={used} onChange={(on) => choose(on ? 'hatch' : 'off')} />
        ) : null}
        {server ? <Line title={W.own} second={server.use === 'own' ? server.key ?? undefined : undefined} go onPress={() => deeper(ownServer, {})} /> : null}
        {joins.map((j) => (
          <Line key={j.link} title={W.joiningGroup(j.group ?? W.group)} second={j.name ?? undefined} end={<Do small quiet word={W.stop} onPress={() => void connection.forgetJoin(j.link).then(againJoins, againJoins)} />} />
        ))}
        <Line title={W.report} second={W.reportBody} end={<Do small quiet word={copied ? W.copied : W.copy} onPress={() => void connection.report().then((x) => Clipboard.setStringAsync(x)).then(() => setCopied(true), () => setFailed(true))} />} />
      </>
    );
  },
});
