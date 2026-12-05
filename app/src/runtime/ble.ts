// hatch.ble (SPEC 7), built per app by createHatch.
// - Scanning and the GATT client wrap react-native-ble-plx. Its BleManager is
//   one per JS runtime, so a shared hub multiplexes scans across the apps in
//   the shared instance.
// - Advertising and the GATT server are Hatch's own native module (HatchBle).
// Every call goes through the native grants hook (HatchBle.check or the
// native call itself). Native dependencies are passed in so this file runs
// under `bun test`.
import type { HatchBleNative, BleNativeEvents } from '../../../modules/hatch-core/ble';
import { fromBase64, toBase64 } from './bytes';

/** A connected device. It is the device id. */
export type BleHandle = string;
export type BleState = 'Unknown' | 'Resetting' | 'Unsupported' | 'Unauthorized' | 'PoweredOff' | 'PoweredOn';

export type BleDevice = {
  id: string;
  name: string | null;
  rssi: number | null;
  serviceUuids: string[];
  manufacturerData: Uint8Array | null;
};
export type BleCharacteristicInfo = {
  uuid: string;
  readable: boolean;
  writableWithResponse: boolean;
  writableWithoutResponse: boolean;
  notifiable: boolean;
  indicatable: boolean;
};
export type BleServiceInfo = { uuid: string; characteristics: BleCharacteristicInfo[] };
export type GattCharacteristicDef = {
  uuid: string;
  properties: ('read' | 'write' | 'writeWithoutResponse' | 'notify' | 'indicate')[];
  value?: Uint8Array;
};
export type GattServiceDef = { uuid: string; characteristics: GattCharacteristicDef[] };

export type BleEventMap = {
  'ble:device': BleDevice;
  'ble:scanError': { message: string };
  'ble:notify': { handle: BleHandle; service: string; characteristic: string; value: Uint8Array };
  'ble:disconnect': { handle: BleHandle; error?: string };
  'ble:serverRead': { deviceId: string; service: string; characteristic: string };
  'ble:serverWrite': { deviceId: string; service: string; characteristic: string; value: Uint8Array };
  'ble:serverSubscribe': { deviceId: string; service: string; characteristic: string; subscribed: boolean };
  'ble:serverConnection': { deviceId: string; connected: boolean };
};
export type BleEventName = keyof BleEventMap;

// ---- the slice of react-native-ble-plx this file uses ----
type Sub = { remove(): void };
type PlxError = { message: string } | null;
type PlxDevice = {
  id: string;
  name: string | null;
  localName: string | null;
  rssi: number | null;
  serviceUUIDs: string[] | null;
  manufacturerData: string | null;
};
type PlxCharacteristic = {
  uuid: string;
  value: string | null;
  isReadable: boolean;
  isWritableWithResponse: boolean;
  isWritableWithoutResponse: boolean;
  isNotifiable: boolean;
  isIndicatable: boolean;
};
export type PlxManagerLike = {
  state(): Promise<string>;
  startDeviceScan(uuids: string[] | null, options: { allowDuplicates?: boolean } | null, listener: (e: PlxError, d: PlxDevice | null) => void): Promise<void> | void;
  stopDeviceScan(): Promise<void> | void;
  connectToDevice(id: string, options?: { timeout?: number }): Promise<unknown>;
  discoverAllServicesAndCharacteristicsForDevice(id: string): Promise<unknown>;
  cancelDeviceConnection(id: string): Promise<unknown>;
  servicesForDevice(id: string): Promise<{ uuid: string }[]>;
  characteristicsForDevice(id: string, service: string): Promise<PlxCharacteristic[]>;
  readCharacteristicForDevice(id: string, service: string, chr: string): Promise<PlxCharacteristic>;
  writeCharacteristicWithResponseForDevice(id: string, service: string, chr: string, b64: string): Promise<unknown>;
  writeCharacteristicWithoutResponseForDevice(id: string, service: string, chr: string, b64: string): Promise<unknown>;
  monitorCharacteristicForDevice(id: string, service: string, chr: string, listener: (e: PlxError, c: PlxCharacteristic | null) => void): Sub;
  onDeviceDisconnected(id: string, listener: (e: PlxError, d: PlxDevice | null) => void): Sub;
};

export type BleNativeLike = Pick<
  HatchBleNative,
  'check' | 'advertise' | 'stopAdvertise' | 'gattStart' | 'gattStop' | 'gattSetValue' | 'gattNotify'
> & {
  addListener<E extends keyof BleNativeEvents>(event: E, fn: BleNativeEvents[E]): Sub;
};

export type PermissionKind = 'scan' | 'connect' | 'advertise';

/** Full lower-case 128-bit UUID; accepts the 16- and 32-bit short forms. */
export function fullUuid(u: string): string {
  const t = u.trim().toLowerCase();
  if (/^[0-9a-f]{4}$/.test(t)) return `0000${t}-0000-1000-8000-00805f9b34fb`;
  if (/^[0-9a-f]{8}$/.test(t)) return `${t}-0000-1000-8000-00805f9b34fb`;
  return t;
}

function bleError(code: string, message: string) {
  const e = new Error(message) as Error & { code: string };
  e.code = code;
  return e;
}

// ---- scan hub: one ble-plx scan for all apps in this JS runtime ----
type Scanner = { services: string[] | null; allowDuplicates: boolean; onDevice: (d: BleDevice) => void; onError: (m: string) => void };

export function createBleHub(manager: () => PlxManagerLike) {
  const scanners = new Map<string, Scanner>();

  // Serialised, so overlapping start/stop calls cannot interleave.
  let chain: Promise<void> = Promise.resolve();
  const restart = () => (chain = chain.then(apply, apply));

  const apply = async () => {
    const m = manager();
    await m.stopDeviceScan();
    if (scanners.size === 0) return;
    const all = [...scanners.values()];
    const unfiltered = all.some((s) => !s.services);
    const uuids = unfiltered ? null : [...new Set(all.flatMap((s) => s.services!))];
    const allowDuplicates = all.some((s) => s.allowDuplicates);
    await m.startDeviceScan(uuids, { allowDuplicates }, (error, d) => {
      if (error) {
        for (const s of scanners.values()) s.onError(error.message);
        return;
      }
      if (!d) return;
      const dev: BleDevice = {
        id: d.id,
        name: d.name ?? d.localName ?? null,
        rssi: d.rssi,
        serviceUuids: (d.serviceUUIDs ?? []).map(fullUuid),
        manufacturerData: d.manufacturerData ? fromBase64(d.manufacturerData) : null,
      };
      for (const s of scanners.values()) {
        if (s.services && !s.services.some((u) => dev.serviceUuids.includes(u))) continue;
        s.onDevice(dev);
      }
    });
  };

  return {
    start: (appId: string, s: Scanner) => {
      scanners.set(appId, s);
      return restart();
    },
    stop: (appId: string) => {
      if (!scanners.delete(appId)) return Promise.resolve();
      return restart();
    },
    isScanning: (appId: string) => scanners.has(appId),
  };
}
export type BleHub = ReturnType<typeof createBleHub>;

export type BleDeps = {
  manager: () => PlxManagerLike;
  hub: BleHub;
  native: BleNativeLike;
  /** Asks for the Android runtime permissions; throws if refused. */
  permissions: (kind: PermissionKind) => Promise<void>;
};

export function createBle(appId: string, deps: BleDeps, onRelease: (fn: () => void) => void) {
  const { manager, hub, native, permissions } = deps;
  const listeners = new Map<BleEventName, Set<(e: any) => void>>();
  const connections = new Map<BleHandle, Sub>(); // handle -> disconnect watcher
  const monitors = new Set<Sub>();
  let nativeSubs: Sub[] | null = null;
  let advertising = false;
  let serving = false;
  let scanTimer: ReturnType<typeof setTimeout> | null = null;
  let released = false;

  const dispatch = <E extends BleEventName>(name: E, e: BleEventMap[E]) => {
    for (const fn of listeners.get(name) ?? []) {
      try {
        fn(e);
      } catch (err) {
        setTimeout(() => {
          throw err;
        });
      }
    }
  };

  const ready = async (kind: PermissionKind | null) => {
    if (released) throw new Error('This app has been closed');
    await native.check();
    if (kind) await permissions(kind);
  };

  const poweredOn = async () => {
    const s = (await manager().state()) as BleState;
    if (s === 'PoweredOff') throw bleError('ERR_BLE_OFF', 'Bluetooth is off');
    if (s === 'Unauthorized') throw bleError('ERR_BLE_PERMISSION', 'Bluetooth permission is missing');
    if (s === 'Unsupported') throw bleError('ERR_BLE_UNSUPPORTED', 'This phone has no Bluetooth LE');
  };

  const owned = (h: BleHandle) => {
    if (!connections.has(h)) throw bleError('ERR_BLE_NOT_CONNECTED', `Not connected to ${h}`);
  };

  // Server events are only for the app that started the server.
  const subscribeNative = () => {
    if (nativeSubs) return;
    nativeSubs = [
      native.addListener('ble:serverRead', (e) => serving && dispatch('ble:serverRead', e)),
      native.addListener('ble:serverWrite', (e) => serving && dispatch('ble:serverWrite', { ...e, value: fromBase64(e.value) })),
      native.addListener('ble:serverSubscribe', (e) => serving && dispatch('ble:serverSubscribe', e)),
      native.addListener('ble:serverConnection', (e) => serving && dispatch('ble:serverConnection', e)),
    ];
  };

  const stopScan = async () => {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = null;
    await hub.stop(appId);
  };

  const disconnect = async (h: BleHandle) => {
    const watcher = connections.get(h);
    if (!watcher) return;
    connections.delete(h);
    watcher.remove();
    try {
      await manager().cancelDeviceConnection(h);
    } catch {}
  };

  onRelease(() => {
    released = true;
    stopScan().catch(() => {});
    for (const m of monitors) m.remove();
    monitors.clear();
    for (const h of [...connections.keys()]) disconnect(h).catch(() => {});
    if (advertising) native.stopAdvertise().catch(() => {});
    if (serving) native.gattStop().catch(() => {});
    advertising = serving = false;
    nativeSubs?.forEach((s) => s.remove());
    nativeSubs = null;
    listeners.clear();
  });

  return {
    /** Bluetooth's state: 'PoweredOn' means ready. */
    state: async (): Promise<BleState> => {
      await ready(null);
      return (await manager().state()) as BleState;
    },
    /** Looks for nearby devices. Each sighting arrives as `ble:device`. Stops after durationMs if given. */
    scan: async (opts: { services?: string[]; durationMs?: number; allowDuplicates?: boolean } = {}): Promise<void> => {
      await ready('scan');
      await poweredOn();
      if (scanTimer) clearTimeout(scanTimer);
      scanTimer = null;
      await hub.start(appId, {
        services: opts.services?.length ? opts.services.map(fullUuid) : null,
        allowDuplicates: !!opts.allowDuplicates,
        onDevice: (d) => dispatch('ble:device', d),
        onError: (message) => dispatch('ble:scanError', { message }),
      });
      if (opts.durationMs != null) scanTimer = setTimeout(() => stopScan().catch(() => {}), opts.durationMs);
    },
    stopScan,
    /** Connects and discovers services. Returns a handle (the device id). */
    connect: async (id: string, opts: { timeoutMs?: number } = {}): Promise<BleHandle> => {
      await ready('connect');
      await poweredOn();
      const m = manager();
      await m.connectToDevice(id, opts.timeoutMs != null ? { timeout: opts.timeoutMs } : undefined);
      try {
        await m.discoverAllServicesAndCharacteristicsForDevice(id);
      } catch (e) {
        await m.cancelDeviceConnection(id).catch(() => {});
        throw e;
      }
      connections.get(id)?.remove();
      connections.set(
        id,
        m.onDeviceDisconnected(id, (error) => {
          if (!connections.has(id)) return;
          connections.get(id)?.remove();
          connections.delete(id);
          dispatch('ble:disconnect', error ? { handle: id, error: error.message } : { handle: id });
        })
      );
      return id;
    },
    disconnect: async (h: BleHandle) => {
      await disconnect(h);
    },
    /** Services and characteristics of a connected device. */
    services: async (h: BleHandle): Promise<BleServiceInfo[]> => {
      await ready(null);
      owned(h);
      const m = manager();
      const out: BleServiceInfo[] = [];
      for (const s of await m.servicesForDevice(h)) {
        const chars = await m.characteristicsForDevice(h, s.uuid);
        out.push({
          uuid: fullUuid(s.uuid),
          characteristics: chars.map((c) => ({
            uuid: fullUuid(c.uuid),
            readable: c.isReadable,
            writableWithResponse: c.isWritableWithResponse,
            writableWithoutResponse: c.isWritableWithoutResponse,
            notifiable: c.isNotifiable,
            indicatable: c.isIndicatable,
          })),
        });
      }
      return out;
    },
    read: async (h: BleHandle, service: string, characteristic: string): Promise<Uint8Array> => {
      await ready(null);
      owned(h);
      const c = await manager().readCharacteristicForDevice(h, fullUuid(service), fullUuid(characteristic));
      return fromBase64(c.value);
    },
    write: async (
      h: BleHandle,
      service: string,
      characteristic: string,
      bytes: Uint8Array,
      opts: { withResponse?: boolean } = {}
    ): Promise<void> => {
      await ready(null);
      owned(h);
      const args = [h, fullUuid(service), fullUuid(characteristic), toBase64(bytes)] as const;
      if (opts.withResponse === false) await manager().writeCharacteristicWithoutResponseForDevice(...args);
      else await manager().writeCharacteristicWithResponseForDevice(...args);
    },
    /** Turns on notifications. Values arrive as `ble:notify`. Resolves to an unsubscribe function. */
    subscribe: async (h: BleHandle, service: string, characteristic: string): Promise<() => void> => {
      await ready(null);
      owned(h);
      const svc = fullUuid(service);
      const chr = fullUuid(characteristic);
      const sub = manager().monitorCharacteristicForDevice(h, svc, chr, (error, c) => {
        if (error || !c) return; // disconnects arrive as ble:disconnect
        dispatch('ble:notify', { handle: h, service: svc, characteristic: chr, value: fromBase64(c.value) });
      });
      monitors.add(sub);
      return () => {
        monitors.delete(sub);
        sub.remove();
      };
    },
    /** Makes this phone visible to scanners. includeName adds the phone's own Bluetooth name. */
    advertise: async (opts: {
      serviceUuids: string[];
      manufacturerData?: { companyId: number; data: Uint8Array };
      connectable?: boolean;
      includeName?: boolean;
    }): Promise<void> => {
      await ready('advertise');
      await native.advertise({
        serviceUuids: opts.serviceUuids.map(fullUuid),
        manufacturerData: opts.manufacturerData
          ? { companyId: opts.manufacturerData.companyId, data: toBase64(opts.manufacturerData.data) }
          : undefined,
        connectable: !!opts.connectable,
        includeName: !!opts.includeName,
      });
      advertising = true;
    },
    stopAdvertise: async (): Promise<void> => {
      advertising = false;
      await native.stopAdvertise();
    },
    /** This phone as a GATT server that other devices connect to. */
    gattServer: {
      /** Starts the server with these services (replacing any earlier ones). Reads are answered from each characteristic's current value. */
      start: async (services: GattServiceDef[]): Promise<void> => {
        await ready('connect');
        subscribeNative();
        await native.gattStart(
          services.map((s) => ({
            uuid: fullUuid(s.uuid),
            characteristics: s.characteristics.map((c) => ({
              uuid: fullUuid(c.uuid),
              properties: c.properties,
              value: c.value ? toBase64(c.value) : undefined,
            })),
          }))
        );
        serving = true;
      },
      stop: async (): Promise<void> => {
        serving = false;
        await native.gattStop();
      },
      /** Sets the value that reads return. */
      setValue: async (service: string, characteristic: string, value: Uint8Array): Promise<void> => {
        await native.gattSetValue(fullUuid(service), fullUuid(characteristic), toBase64(value));
      },
      /** Sets the value and notifies subscribed devices (or one). Resolves to how many were notified. */
      notify: async (service: string, characteristic: string, value: Uint8Array, opts: { deviceId?: string } = {}): Promise<number> => {
        await ready(null);
        return native.gattNotify(fullUuid(service), fullUuid(characteristic), toBase64(value), opts.deviceId ?? null);
      },
    },
    /** Listens for a ble event. Returns an unsubscribe function. */
    on: <E extends BleEventName>(event: E, fn: (e: BleEventMap[E]) => void): (() => void) => {
      if (released) throw new Error('This app has been closed');
      if (event.startsWith('ble:server')) subscribeNative();
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(fn);
      return () => {
        set!.delete(fn);
      };
    },
  };
}

export type HatchBle = ReturnType<typeof createBle>;
