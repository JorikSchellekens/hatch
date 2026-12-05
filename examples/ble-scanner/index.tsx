// Lists nearby Bluetooth LE devices, connects, and reads characteristics
// (hatch.ble example). "Be a test device" turns this phone into a device the
// scanner on another phone can find: it advertises a Hatch test service with
// a greeting to read, a counter to subscribe to, and a message to write.
import React from 'react';
import { View } from 'react-native';
import {
  AppBar, Button, Card, EmptyState, List, ListItem, Screen, SegmentedButtons, Text, useTheme,
} from '@hatch/kit';
import hatch, { type BleDevice, type BleHandle, type BleServiceInfo } from 'hatch';

// The Hatch test service (random UUIDs, fixed so two phones agree).
const TEST_SERVICE = 'a7c3e1d0-5b2f-4e8a-9c61-3f0d2b7e4a10';
const GREETING = 'a7c3e1d0-5b2f-4e8a-9c61-3f0d2b7e4a11';
const COUNTER = 'a7c3e1d0-5b2f-4e8a-9c61-3f0d2b7e4a12';
const COUNT_EVERY_MS = 1000;

const KNOWN: Record<string, string> = {
  '00001800-0000-1000-8000-00805f9b34fb': 'Generic access',
  '00001801-0000-1000-8000-00805f9b34fb': 'Generic attribute',
  '0000180a-0000-1000-8000-00805f9b34fb': 'Device information',
  '0000180f-0000-1000-8000-00805f9b34fb': 'Battery',
  '0000180d-0000-1000-8000-00805f9b34fb': 'Heart rate',
  '00002a00-0000-1000-8000-00805f9b34fb': 'Device name',
  '00002a19-0000-1000-8000-00805f9b34fb': 'Battery level',
  '00002a29-0000-1000-8000-00805f9b34fb': 'Manufacturer',
  '00002a24-0000-1000-8000-00805f9b34fb': 'Model',
  '00002a37-0000-1000-8000-00805f9b34fb': 'Heart rate',
  [TEST_SERVICE]: 'Hatch test service',
  [GREETING]: 'Greeting',
  [COUNTER]: 'Counter',
};
const label = (uuid: string) => KNOWN[uuid] ?? uuid;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const printable = (b: Uint8Array) => {
  const s = hatch.net.text(b);
  return /^[\x20-\x7e -￿]*$/.test(s) && s.length > 0 ? s : null;
};

function friendly(e: any): string {
  switch (e?.code) {
    case 'ERR_BLE_OFF': return 'Bluetooth is off. Turn it on and try again.';
    case 'ERR_BLE_PERMISSION': return 'Hatch needs the Nearby devices permission for this.';
    case 'ERR_BLE_UNSUPPORTED': return "This phone can't do that over Bluetooth.";
    default: return `That didn't work: ${e?.message ?? e}`;
  }
}

export default function BleScanner() {
  const [mode, setMode] = React.useState<'find' | 'be'>('find');
  const [open, setOpen] = React.useState<BleDevice | null>(null);
  if (open) return <DeviceScreen device={open} onBack={() => setOpen(null)} />;
  return (
    <View style={{ flex: 1 }}>
      <AppBar title="BLE Scanner" />
      <Screen>
        <SegmentedButtons
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'find', label: 'Find devices' },
            { value: 'be', label: 'Be a test device' },
          ]}
        />
        {mode === 'find' ? <FindDevices onOpen={setOpen} /> : <BeADevice />}
      </Screen>
    </View>
  );
}

function FindDevices({ onOpen }: { onOpen: (d: BleDevice) => void }) {
  const t = useTheme();
  const [devices, setDevices] = React.useState<Record<string, BleDevice>>({});
  const [scanning, setScanning] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);

  React.useEffect(() => {
    const off = hatch.ble.on('ble:device', (d) => setDevices((all) => ({ ...all, [d.id]: d })));
    const offErr = hatch.ble.on('ble:scanError', (e) => {
      setProblem(friendly(e));
      setScanning(false);
    });
    return () => {
      off();
      offErr();
      hatch.ble.stopScan();
    };
  }, []);

  const toggle = async () => {
    setProblem(null);
    try {
      if (scanning) {
        await hatch.ble.stopScan();
        setScanning(false);
      } else {
        setDevices({});
        await hatch.ble.scan();
        setScanning(true);
      }
    } catch (e) {
      setProblem(friendly(e));
      setScanning(false);
    }
  };

  const list = Object.values(devices).sort((a, b) => {
    const ta = a.serviceUuids.includes(TEST_SERVICE) ? 1 : 0;
    const tb = b.serviceUuids.includes(TEST_SERVICE) ? 1 : 0;
    return tb - ta || (b.rssi ?? -999) - (a.rssi ?? -999);
  });

  return (
    <>
      <Button
        title={scanning ? 'Stop' : 'Scan'}
        icon={scanning ? 'stop' : 'bluetooth_searching'}
        size="large"
        onPress={toggle}
        style={{ marginTop: t.space.lg }}
      />
      {problem ? <Text color="error" style={{ marginTop: t.space.sm }}>{problem}</Text> : null}
      {list.length === 0 ? (
        <EmptyState
          icon="bluetooth"
          title={scanning ? 'Looking…' : 'No devices yet'}
          body={scanning ? 'Devices show up here as they are found.' : 'Tap Scan to look for Bluetooth devices nearby.'}
        />
      ) : (
        <List>
          {list.map((d) => (
            <ListItem
              key={d.id}
              icon={d.serviceUuids.includes(TEST_SERVICE) ? 'smartphone' : 'bluetooth'}
              title={d.name ?? 'Unnamed device'}
              supporting={d.serviceUuids.includes(TEST_SERVICE) ? `Hatch test device, ${d.id}` : d.id}
              trailing={<Text style={{ fontVariant: ['tabular-nums'] }}>{d.rssi == null ? '' : `${d.rssi} dBm`}</Text>}
              onPress={() => {
                hatch.ble.stopScan();
                setScanning(false);
                onOpen(d);
              }}
            />
          ))}
        </List>
      )}
    </>
  );
}

type Reading = { text: string | null; hex: string };

function DeviceScreen({ device, onBack }: { device: BleDevice; onBack: () => void }) {
  const t = useTheme();
  const [handle, setHandle] = React.useState<BleHandle | null>(null);
  const [services, setServices] = React.useState<BleServiceInfo[]>([]);
  const [status, setStatus] = React.useState('Connecting…');
  const [readings, setReadings] = React.useState<Record<string, Reading>>({});
  const [live, setLive] = React.useState<Record<string, () => void>>({});
  const name = device.name ?? 'Unnamed device';

  React.useEffect(() => {
    let h: BleHandle | null = null;
    let gone = false;
    const offNotify = hatch.ble.on('ble:notify', (e) =>
      setReadings((r) => ({ ...r, [`${e.service}/${e.characteristic}`]: { text: printable(e.value), hex: hex(e.value) } }))
    );
    const offDrop = hatch.ble.on('ble:disconnect', (e) => {
      if (e.handle === device.id) setStatus('Disconnected');
    });
    (async () => {
      try {
        h = await hatch.ble.connect(device.id);
        if (gone) return hatch.ble.disconnect(h);
        setHandle(h);
        setServices(await hatch.ble.services(h));
        setStatus('Connected');
      } catch (e) {
        setStatus(friendly(e));
      }
    })();
    return () => {
      gone = true;
      offNotify();
      offDrop();
      if (h) hatch.ble.disconnect(h);
    };
  }, [device.id]);

  const read = async (svc: string, chr: string) => {
    if (!handle) return;
    try {
      const v = await hatch.ble.read(handle, svc, chr);
      setReadings((r) => ({ ...r, [`${svc}/${chr}`]: { text: printable(v), hex: hex(v) } }));
    } catch (e) {
      setStatus(friendly(e));
    }
  };

  const toggleLive = async (svc: string, chr: string) => {
    if (!handle) return;
    const k = `${svc}/${chr}`;
    if (live[k]) {
      live[k]();
      setLive(({ [k]: _, ...rest }) => rest);
      return;
    }
    try {
      const off = await hatch.ble.subscribe(handle, svc, chr);
      setLive((l) => ({ ...l, [k]: off }));
    } catch (e) {
      setStatus(friendly(e));
    }
  };

  const sayHi = async () => {
    if (!handle) return;
    try {
      await hatch.ble.write(handle, TEST_SERVICE, GREETING, hatch.net.bytes(`Hi from ${hatch.device.info().model ?? 'a phone'}`));
      await read(TEST_SERVICE, GREETING);
    } catch (e) {
      setStatus(friendly(e));
    }
  };

  const isTest = services.some((s) => s.uuid === TEST_SERVICE);

  return (
    <View style={{ flex: 1 }}>
      <AppBar title={name} onBack={onBack} />
      <Screen>
        <Card variant="filled">
          <Text variant="title">{status}</Text>
          <Text color="onSurfaceVariant">{device.id}</Text>
        </Card>
        {isTest ? (
          <Button title="Say hi" icon="waving_hand" onPress={sayHi} variant="tonal" style={{ marginTop: t.space.lg }} />
        ) : null}
        {services.map((s) => (
          <List key={s.uuid}>
            <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.lg }}>{label(s.uuid)}</Text>
            {s.characteristics.map((c) => {
              const k = `${s.uuid}/${c.uuid}`;
              const r = readings[k];
              const can = [c.readable && 'read', (c.notifiable || c.indicatable) && 'live', (c.writableWithResponse || c.writableWithoutResponse) && 'write']
                .filter(Boolean)
                .join(', ');
              return (
                <ListItem
                  key={k}
                  icon={c.readable ? 'download' : c.notifiable || c.indicatable ? 'sensors' : 'edit'}
                  title={label(c.uuid)}
                  supporting={r ? (r.text != null ? `"${r.text}" (${r.hex})` : r.hex || 'empty') : can ? `Can ${can}` : ''}
                  trailing={
                    c.notifiable || c.indicatable ? (
                      <Button title={live[k] ? 'Stop' : 'Live'} variant="text" onPress={() => toggleLive(s.uuid, c.uuid)} />
                    ) : undefined
                  }
                  onPress={c.readable ? () => read(s.uuid, c.uuid) : undefined}
                />
              );
            })}
          </List>
        ))}
      </Screen>
    </View>
  );
}

function BeADevice() {
  const t = useTheme();
  const [on, setOn] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [lastMessage, setLastMessage] = React.useState<string | null>(null);
  const [visitors, setVisitors] = React.useState(0);
  const [count, setCount] = React.useState(0);

  React.useEffect(() => {
    const offWrite = hatch.ble.on('ble:serverWrite', (e) => setLastMessage(hatch.net.text(e.value)));
    const offConn = hatch.ble.on('ble:serverConnection', (e) => setVisitors((n) => Math.max(0, n + (e.connected ? 1 : -1))));
    return () => {
      offWrite();
      offConn();
      hatch.ble.stopAdvertise();
      hatch.ble.gattServer.stop();
    };
  }, []);

  React.useEffect(() => {
    if (!on) return;
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      setCount(n);
      hatch.ble.gattServer.notify(TEST_SERVICE, COUNTER, hatch.net.bytes(String(n))).catch(() => {});
    }, COUNT_EVERY_MS);
    return () => clearInterval(id);
  }, [on]);

  const start = async () => {
    setProblem(null);
    try {
      await hatch.ble.gattServer.start([
        {
          uuid: TEST_SERVICE,
          characteristics: [
            { uuid: GREETING, properties: ['read', 'write'], value: hatch.net.bytes(`Hello from ${hatch.device.info().model ?? 'Hatch'}`) },
            { uuid: COUNTER, properties: ['read', 'notify'], value: hatch.net.bytes('0') },
          ],
        },
      ]);
      try {
        await hatch.ble.advertise({ serviceUuids: [TEST_SERVICE], connectable: true, includeName: true });
      } catch {
        // A long phone name can push the advert over its size limit; try without it.
        await hatch.ble.advertise({ serviceUuids: [TEST_SERVICE], connectable: true });
      }
      setOn(true);
    } catch (e) {
      setProblem(friendly(e));
      hatch.ble.gattServer.stop().catch(() => {});
    }
  };

  const stop = async () => {
    setOn(false);
    await hatch.ble.stopAdvertise().catch(() => {});
    await hatch.ble.gattServer.stop().catch(() => {});
    setVisitors(0);
  };

  return (
    <>
      <Button
        title={on ? 'Stop' : 'Start'}
        icon={on ? 'stop' : 'cell_tower'}
        size="large"
        onPress={on ? stop : start}
        style={{ marginTop: t.space.lg }}
      />
      {problem ? <Text color="error" style={{ marginTop: t.space.sm }}>{problem}</Text> : null}
      <Card variant="filled" style={{ marginTop: t.space.lg }}>
        <Text variant="title">{on ? 'Other phones can find this one' : 'Not visible'}</Text>
        <Text color="onSurfaceVariant">
          {on
            ? 'On another phone, open BLE Scanner and tap Scan. This phone shows at the top as a Hatch test device.'
            : 'Tap Start to make this phone show up in BLE Scanner on another phone.'}
        </Text>
        {on ? (
          <Text style={{ marginTop: t.space.sm, fontVariant: ['tabular-nums'] }}>
            Connected phones: {visitors}. Counter: {count}.
          </Text>
        ) : null}
        {lastMessage ? <Text style={{ marginTop: t.space.sm }}>Last message: {lastMessage}</Text> : null}
      </Card>
    </>
  );
}
