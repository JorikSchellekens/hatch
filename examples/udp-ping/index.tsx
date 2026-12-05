// Two phones on the same Wi-Fi find and ping each other (hatch.net example).
// Each phone joins a multicast group on one UDP port. "Ping" sends to the
// group (and to the Wi-Fi broadcast address, for routers that drop
// multicast). Every phone that hears a ping answers the sender directly, and
// the sender shows the measured round trip.
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, EmptyState, List, ListItem, Screen, Switch, Text, useTheme } from '@hatch/kit';
import hatch, { type NetHandle } from 'hatch';

const GROUP = '239.255.72.80';
const PORT = 45454;
const BROADCAST = '255.255.255.255';
const AUTO_EVERY_MS = 2000;

type Msg =
  | { t: 'ping'; from: string; name: string; seq: number; sent: number }
  | { t: 'pong'; from: string; name: string; seq: number; echo: number };

type Peer = { id: string; name: string; host: string; lastMs: number | null; seenAt: number; pings: number };

const me = Math.random().toString(36).slice(2, 10);
const myName = hatch.device.info().model ?? 'This phone';

export default function UdpPing() {
  const t = useTheme();
  const [handle, setHandle] = React.useState<NetHandle | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [address, setAddress] = React.useState<string | null>(null);
  const [peers, setPeers] = React.useState<Record<string, Peer>>({});
  const [auto, setAuto] = React.useState(false);
  const seq = React.useRef(0);
  const answered = React.useRef(new Set<string>());

  React.useEffect(() => {
    let h: NetHandle | null = null;
    let closed = false;
    const off = hatch.net.on('net:data', (e) => {
      let m: Msg;
      try {
        m = JSON.parse(hatch.net.text(e.data));
      } catch {
        return;
      }
      if (!m || m.from === me || !e.host || !e.port) return;
      if (m.t === 'ping') {
        // A ping can arrive twice (multicast and broadcast); answer it once.
        const key = `${m.from}:${m.seq}`;
        if (answered.current.has(key)) return;
        answered.current.add(key);
        const pong: Msg = { t: 'pong', from: me, name: myName, seq: m.seq, echo: m.sent };
        hatch.net.send(e.handle, JSON.stringify(pong), { host: e.host, port: e.port }).catch(() => {});
        upsert(m.from, m.name, e.host, null, true);
      } else if (m.t === 'pong') {
        upsert(m.from, m.name, e.host, Date.now() - m.echo, false);
      }
    });
    const offClose = hatch.net.on('net:close', (e) => {
      if (e.error) setProblem(`The connection stopped: ${e.error}`);
    });

    function upsert(id: string, name: string, host: string, ms: number | null, wasPinged: boolean) {
      setPeers((p) => {
        const old = p[id];
        return {
          ...p,
          [id]: {
            id,
            name,
            host,
            lastMs: ms ?? old?.lastMs ?? null,
            seenAt: Date.now(),
            pings: (old?.pings ?? 0) + (wasPinged ? 1 : 0),
          },
        };
      });
    }

    hatch.net
      .udpBind(PORT, { multicastGroup: GROUP })
      .then((r) => {
        h = r.handle;
        if (closed) hatch.net.close(h);
        else setHandle(r.handle);
      })
      .catch((e) => setProblem(`Couldn't start listening: ${e?.message ?? e}`));
    hatch.net
      .localAddresses()
      .then((list) => {
        const wifi = list.find((a) => a.family === 'ipv4' && !a.internal && a.interface.startsWith('wlan'));
        const any = list.find((a) => a.family === 'ipv4' && !a.internal);
        setAddress((wifi ?? any)?.address ?? null);
      })
      .catch(() => {});
    return () => {
      closed = true;
      off();
      offClose();
      if (h != null) hatch.net.close(h);
    };
  }, []);

  const ping = React.useCallback(async () => {
    if (handle == null) return;
    seq.current += 1;
    const m: Msg = { t: 'ping', from: me, name: myName, seq: seq.current, sent: Date.now() };
    const text = JSON.stringify(m);
    try {
      await hatch.net.send(handle, text, { host: GROUP, port: PORT });
    } catch (e: any) {
      setProblem(`Couldn't send: ${e?.message ?? e}`);
    }
    hatch.net.send(handle, text, { host: BROADCAST, port: PORT }).catch(() => {});
  }, [handle]);

  React.useEffect(() => {
    if (!auto) return;
    const id = setInterval(ping, AUTO_EVERY_MS);
    return () => clearInterval(id);
  }, [auto, ping]);

  const list = Object.values(peers).sort((a, b) => b.seenAt - a.seenAt);

  return (
    <View style={{ flex: 1 }}>
      <AppBar title="UDP Ping" />
      <Screen>
      <Card variant="filled">
        <Text variant="label" color="onSurfaceVariant">This phone</Text>
        <Text variant="title">{myName}</Text>
        <Text color="onSurfaceVariant">
          {address ? `${address}, port ${PORT}` : 'Not on Wi-Fi'}
        </Text>
        {problem ? (
          <Text color="error" style={{ marginTop: t.space.sm }}>{problem}</Text>
        ) : null}
      </Card>
      <Button title="Ping" icon="send" size="large" onPress={ping} disabled={handle == null} style={{ marginTop: t.space.lg }} />
      <ListItem title="Keep pinging" supporting="Every two seconds" trailing={<Switch value={auto} onValueChange={setAuto} />} />
      {list.length === 0 ? (
        <EmptyState
          icon="wifi_find"
          title="No other phones yet"
          body="Open UDP Ping on another phone on the same Wi-Fi, then tap Ping."
        />
      ) : (
        <List>
          {list.map((p) => (
            <ListItem
              key={p.id}
              icon="smartphone"
              title={p.name}
              supporting={`${p.host}${p.pings ? `, pinged you ${p.pings} times` : ''}`}
              trailing={
                <Text variant="title" style={{ fontVariant: ['tabular-nums'] }}>
                  {p.lastMs == null ? '-' : `${p.lastMs} ms`}
                </Text>
              }
            />
          ))}
        </List>
      )}
      </Screen>
    </View>
  );
}
