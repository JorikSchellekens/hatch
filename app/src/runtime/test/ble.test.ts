import { describe, expect, test } from 'bun:test';
import { createBle, createBleHub, fullUuid, type BleNativeLike, type PlxManagerLike } from '../ble';
import { toBase64 } from '../bytes';

const HR = fullUuid('180d');
const HRM = fullUuid('2a37');

function fakeManager() {
  const log: string[] = [];
  let scanListener: ((e: any, d: any) => void) | null = null;
  const disconnectListeners = new Map<string, (e: any, d: any) => void>();
  let monitor: ((e: any, c: any) => void) | null = null;
  const m: PlxManagerLike = {
    state: async () => 'PoweredOn',
    startDeviceScan: async (uuids, opts, listener) => {
      log.push(`scan ${JSON.stringify(uuids)} ${opts?.allowDuplicates}`);
      scanListener = listener;
    },
    stopDeviceScan: async () => {
      scanListener = null;
      log.push('stopScan');
    },
    connectToDevice: async (id) => void log.push(`connect ${id}`),
    discoverAllServicesAndCharacteristicsForDevice: async () => {},
    cancelDeviceConnection: async (id) => void log.push(`cancel ${id}`),
    servicesForDevice: async () => [{ uuid: HR }],
    characteristicsForDevice: async () => [
      { uuid: HRM, value: null, isReadable: true, isWritableWithResponse: false, isWritableWithoutResponse: false, isNotifiable: true, isIndicatable: false },
    ],
    readCharacteristicForDevice: async (_id, _s, c) => ({ uuid: c, value: toBase64(Uint8Array.from([1, 2])) } as any),
    writeCharacteristicWithResponseForDevice: async (id, s, c, b) => void log.push(`writeR ${id} ${b}`),
    writeCharacteristicWithoutResponseForDevice: async (id, s, c, b) => void log.push(`writeN ${id} ${b}`),
    monitorCharacteristicForDevice: (_id, _s, _c, l) => {
      monitor = l;
      return { remove: () => (monitor = null) };
    },
    onDeviceDisconnected: (id, l) => {
      disconnectListeners.set(id, l);
      return { remove: () => disconnectListeners.delete(id) };
    },
  };
  return {
    m,
    log,
    device: (d: any) => scanListener?.(null, d),
    notify: (bytes: number[]) => monitor?.(null, { value: toBase64(Uint8Array.from(bytes)) }),
    drop: (id: string) => disconnectListeners.get(id)?.(null, null),
    hasMonitor: () => monitor !== null,
  };
}

function fakeNative() {
  const log: string[] = [];
  const listeners = new Map<string, Set<(e: any) => void>>();
  const n = {
    check: async () => void log.push('check'),
    advertise: async (o: any) => void log.push(`advertise ${JSON.stringify(o)}`),
    stopAdvertise: async () => void log.push('stopAdvertise'),
    gattStart: async (d: any) => void log.push(`gattStart ${JSON.stringify(d)}`),
    gattStop: async () => void log.push('gattStop'),
    gattSetValue: async () => {},
    gattNotify: async () => 1,
    addListener(name: string, fn: (e: any) => void) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
      return { remove: () => listeners.get(name)!.delete(fn) };
    },
  };
  return { native: n as unknown as BleNativeLike, log, fire: (name: string, e: any) => listeners.get(name)?.forEach((f) => f(e)) };
}

function setup() {
  const fm = fakeManager();
  const fn = fakeNative();
  const hub = createBleHub(() => fm.m);
  const perms: string[] = [];
  const releases = new Map<string, () => void>();
  const make = (appId: string) =>
    createBle(appId, { manager: () => fm.m, hub, native: fn.native, permissions: async (k) => void perms.push(k) }, (f) =>
      releases.set(appId, f)
    );
  return { fm, fn, make, perms, release: (id: string) => releases.get(id)!() };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('hatch.ble facade', () => {
  test('fullUuid expands short forms', () => {
    expect(fullUuid('180D')).toBe('0000180d-0000-1000-8000-00805f9b34fb');
    expect(fullUuid('0000180d')).toBe('0000180d-0000-1000-8000-00805f9b34fb');
  });

  test('scan asks for permission, checks the grant, and multiplexes apps', async () => {
    const s = setup();
    const a = s.make('a');
    const b = s.make('b');
    const seenA: any[] = [];
    const seenB: any[] = [];
    a.on('ble:device', (d) => seenA.push(d));
    b.on('ble:device', (d) => seenB.push(d));
    await a.scan();
    await b.scan({ services: ['180d'] });
    expect(s.perms).toEqual(['scan', 'scan']);
    expect(s.fn.log.filter((l) => l === 'check').length).toBe(2);
    expect(s.fm.log.at(-1)).toBe('scan null false'); // a has no filter, so the union is unfiltered
    s.fm.device({ id: 'X', name: null, localName: 'Band', rssi: -50, serviceUUIDs: ['180D'], manufacturerData: toBase64(Uint8Array.from([9])) });
    s.fm.device({ id: 'Y', name: 'Lamp', localName: null, rssi: -70, serviceUUIDs: null, manufacturerData: null });
    expect(seenA.map((d) => d.id)).toEqual(['X', 'Y']);
    expect(seenB.map((d) => d.id)).toEqual(['X']);
    expect(seenA[0].name).toBe('Band');
    expect([...seenA[0].manufacturerData]).toEqual([9]);
    await a.stopScan();
    expect(s.fm.log.at(-1)).toBe(`scan ${JSON.stringify([HR])} false`);
    await b.stopScan();
    expect(s.fm.log.at(-1)).toBe('stopScan');
  });

  test('connect, services, read, write, subscribe', async () => {
    const s = setup();
    const a = s.make('a');
    const notes: any[] = [];
    a.on('ble:notify', (e) => notes.push(e));
    const h = await a.connect('X');
    expect(h).toBe('X');
    const svcs = await a.services(h);
    expect(svcs[0].uuid).toBe(HR);
    expect(svcs[0].characteristics[0]).toMatchObject({ uuid: HRM, readable: true, notifiable: true });
    expect([...(await a.read(h, '180d', '2a37'))]).toEqual([1, 2]);
    await a.write(h, '180d', '2a37', Uint8Array.from([3]));
    await a.write(h, '180d', '2a37', Uint8Array.from([4]), { withResponse: false });
    expect(s.fm.log).toContain(`writeR X ${toBase64(Uint8Array.from([3]))}`);
    expect(s.fm.log).toContain(`writeN X ${toBase64(Uint8Array.from([4]))}`);
    const off = await a.subscribe(h, '180d', '2a37');
    s.fm.notify([60]);
    expect(notes[0]).toMatchObject({ handle: 'X', service: HR, characteristic: HRM });
    expect([...notes[0].value]).toEqual([60]);
    off();
    expect(s.fm.hasMonitor()).toBe(false);
  });

  test('a device dropping emits ble:disconnect and forgets the handle', async () => {
    const s = setup();
    const a = s.make('a');
    const drops: any[] = [];
    a.on('ble:disconnect', (e) => drops.push(e));
    await a.connect('X');
    s.fm.drop('X');
    expect(drops).toEqual([{ handle: 'X' }]);
    await expect(a.read('X', '180d', '2a37')).rejects.toThrow('Not connected');
  });

  test('server events only reach the app that started the server', async () => {
    const s = setup();
    const a = s.make('a');
    const b = s.make('b');
    const seenA: any[] = [];
    const seenB: any[] = [];
    a.on('ble:serverWrite', (e) => seenA.push(e));
    b.on('ble:serverWrite', (e) => seenB.push(e));
    await a.gattServer.start([{ uuid: 'abcd', characteristics: [{ uuid: 'abce', properties: ['read', 'write'], value: Uint8Array.from([1]) }] }]);
    s.fn.fire('ble:serverWrite', { deviceId: 'D', service: fullUuid('abcd'), characteristic: fullUuid('abce'), value: toBase64(Uint8Array.from([7])) });
    expect(seenB).toEqual([]);
    expect([...seenA[0].value]).toEqual([7]);
    expect(s.fn.log.find((l) => l.startsWith('gattStart'))).toContain(toBase64(Uint8Array.from([1])));
  });

  test('release stops scan, advertising and server, and disconnects', async () => {
    const s = setup();
    const a = s.make('a');
    await a.scan();
    await a.connect('X');
    await a.advertise({ serviceUuids: ['abcd'], connectable: true });
    await a.gattServer.start([]);
    s.release('a');
    await tick();
    expect(s.fm.log).toContain('cancel X');
    expect(s.fm.log.at(-1)).toBe('stopScan');
    expect(s.fn.log).toContain('stopAdvertise');
    expect(s.fn.log).toContain('gattStop');
    await expect(a.scan()).rejects.toThrow('closed');
  });
});
