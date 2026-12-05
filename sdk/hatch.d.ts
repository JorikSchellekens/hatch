// Types for the `hatch` API (SPEC 7). Must match app/src/runtime/hatch.ts:
// `bun run check` compares the module names, and the default apps are
// typechecked against this file.
//   import hatch from 'hatch';

declare module 'hatch' {
  import type * as Y from 'yjs';

  export type AppMessage = { from: string; channel: string; data: unknown };

  export type HatchApp = {
    /** This app's id (its folder name). */
    readonly id: string;
    /** Reload this app from its latest version. */
    reload(): void;
    /** Close this app. */
    close(): void;
    /** Write to this app's log (../../logs/<id>.log). */
    log(...args: unknown[]): void;
    /** Open another of the person's apps by id. */
    openApp(id: string): void;
    /** Send a message to the other open apps. */
    broadcast(channel: string, data: unknown): void;
    /** Messages from other open apps. Returns an unsubscribe function. */
    onMessage(fn: (m: AppMessage) => void): () => void;
    /** Not available yet: throws. */
    ask(prompt: string): never;
  };

  export type HatchDevice = {
    info(): {
      manufacturer: string | null;
      model: string | null;
      osVersion: string | null;
      sdk: number;
      hatchVersion: string | null;
      hatchBuild: string | null;
    };
    /** Shows a notification. Resolves false if the person said no to notifications. */
    notify(n: { title: string; body?: string; id?: string }): Promise<boolean>;
    keepAwake(on: boolean): Promise<void>;
    openUrl(url: string): Promise<void>;
    share(text: string): Promise<unknown>;
    startIntent(spec: { action?: string; data?: string; package?: string; extras?: Record<string, string | number | boolean> }): void;
    /** Opens an installed Android app. Resolves false if it is not installed. */
    launchApp(packageName: string): boolean;
  };

  /** Per-app key/value on this phone (same data as the kit's useStore). */
  export type HatchStore = {
    get<T = unknown>(key: string): T | undefined;
    set(key: string, value: unknown): void;
    delete(key: string): void;
    all(): Record<string, unknown>;
  };

  export type HatchShared = {
    /** The app's own Y.Doc (the one useShared, useSharedList and useSharedText use). */
    doc(): Y.Doc;
  };

  // ---- hatch.net (bytes are Uint8Array; a string is sent as UTF-8) ----

  /** An open socket, listener, or mDNS registration or discovery. */
  export type NetHandle = number;

  export type NetEventMap = {
    /** A new connection on a tcpListen handle. `connection` is its own handle. */
    'net:accept': { handle: NetHandle; connection: NetHandle; remoteHost: string | null; remotePort: number };
    /** Bytes on a TCP connection, or a UDP packet (with the sender's host and port). */
    'net:data': { handle: NetHandle; data: Uint8Array; host?: string; port?: number };
    /** A handle closed (by either side). `error` is set if it broke. */
    'net:close': { handle: NetHandle; error?: string };
    'net:mdnsFound': { handle: NetHandle; name: string; type: string; host: string | null; port: number; txt: Record<string, string> };
    'net:mdnsLost': { handle: NetHandle; name: string; type: string };
  };
  export type NetEventName = keyof NetEventMap;

  export type HttpRequest = {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: Uint8Array | string;
    timeoutMs?: number;
  };
  export type HttpResponse = {
    status: number;
    /** status is 200 to 299 */
    ok: boolean;
    /** The final URL, after redirects. */
    url: string;
    /** Header names are lower-case. */
    headers: Record<string, string>;
    body: Uint8Array;
    text(): string;
    json<T = unknown>(): T;
  };
  export type LocalAddress = { interface: string; address: string; family: 'ipv4' | 'ipv6'; internal: boolean };

  export type HatchNet = {
    /** Opens a TCP connection. Data arrives as `net:data`; the end as `net:close`. Call on() first. */
    tcpConnect(host: string, port: number, opts?: { timeoutMs?: number }): Promise<NetHandle>;
    /** Listens on a TCP port (0 picks a free one). Each new connection arrives as `net:accept`. */
    tcpListen(port: number): Promise<{ handle: NetHandle; port: number }>;
    /** Binds a UDP port (0 picks a free one), optionally joining a multicast group on Wi-Fi. Packets arrive as `net:data`. */
    udpBind(port: number, opts?: { multicastGroup?: string }): Promise<{ handle: NetHandle; port: number }>;
    /** Sends bytes. UDP handles need {host, port} (a multicast group address works too). */
    send(h: NetHandle, data: Uint8Array | string, to?: { host?: string; port?: number }): Promise<void>;
    /** Closes a socket, listener, or mDNS registration or discovery. */
    close(h: NetHandle): Promise<void>;
    /** An HTTP request with no CORS limits. */
    http(req: HttpRequest): Promise<HttpResponse>;
    mdns: {
      /** Announces a service, e.g. register('Kitchen', '_hatch._tcp', 7000). The name may change if taken. */
      register(name: string, type: string, port: number): Promise<{ handle: NetHandle; name: string }>;
      /** Looks for a service type. Results arrive as `net:mdnsFound` / `net:mdnsLost`. Stop with close(handle). */
      discover(type: string): Promise<NetHandle>;
    };
    /** This phone's IP addresses on every network that is up. */
    localAddresses(): Promise<LocalAddress[]>;
    /** Listens for a net event. Only events for this app's own handles arrive. Returns an unsubscribe function. */
    on<E extends NetEventName>(event: E, fn: (e: NetEventMap[E]) => void): () => void;
    /** Decodes UTF-8 bytes to a string. */
    text(bytes: Uint8Array): string;
    /** Encodes a string as UTF-8 bytes. */
    bytes(text: string): Uint8Array;
  };

  // ---- hatch.ble (UUIDs: full 128-bit or the 16-bit short form like '180d') ----

  /** A connected device. It is the device id. */
  export type BleHandle = string;
  export type BleState = 'Unknown' | 'Resetting' | 'Unsupported' | 'Unauthorized' | 'PoweredOff' | 'PoweredOn';
  export type BleDevice = {
    id: string;
    name: string | null;
    rssi: number | null;
    /** Full lower-case UUIDs. */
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
    /** The value reads return until setValue or notify changes it. */
    value?: Uint8Array;
  };
  export type GattServiceDef = { uuid: string; characteristics: GattCharacteristicDef[] };

  export type BleEventMap = {
    /** A device seen while scanning. */
    'ble:device': BleDevice;
    'ble:scanError': { message: string };
    /** A value from subscribe(). */
    'ble:notify': { handle: BleHandle; service: string; characteristic: string; value: Uint8Array };
    /** A connected device went away. */
    'ble:disconnect': { handle: BleHandle; error?: string };
    /** Another device read from this phone's GATT server (already answered with the current value). */
    'ble:serverRead': { deviceId: string; service: string; characteristic: string };
    /** Another device wrote to this phone's GATT server. */
    'ble:serverWrite': { deviceId: string; service: string; characteristic: string; value: Uint8Array };
    'ble:serverSubscribe': { deviceId: string; service: string; characteristic: string; subscribed: boolean };
    'ble:serverConnection': { deviceId: string; connected: boolean };
  };
  export type BleEventName = keyof BleEventMap;

  /** Errors carry a `code`: ERR_BLE_OFF, ERR_BLE_PERMISSION, ERR_BLE_UNSUPPORTED, ERR_BLE_NOT_CONNECTED, ... */
  export type HatchBle = {
    /** Bluetooth's state: 'PoweredOn' means ready. */
    state(): Promise<BleState>;
    /** Looks for nearby devices (asks for permission the first time). Each sighting arrives as `ble:device`. */
    scan(opts?: { services?: string[]; durationMs?: number; allowDuplicates?: boolean }): Promise<void>;
    stopScan(): Promise<void>;
    /** Connects and discovers services. Returns a handle (the device id). */
    connect(id: string, opts?: { timeoutMs?: number }): Promise<BleHandle>;
    disconnect(h: BleHandle): Promise<void>;
    services(h: BleHandle): Promise<BleServiceInfo[]>;
    read(h: BleHandle, service: string, characteristic: string): Promise<Uint8Array>;
    /** withResponse defaults to true. */
    write(h: BleHandle, service: string, characteristic: string, bytes: Uint8Array, opts?: { withResponse?: boolean }): Promise<void>;
    /** Turns on notifications. Values arrive as `ble:notify`. Resolves to an unsubscribe function. */
    subscribe(h: BleHandle, service: string, characteristic: string): Promise<() => void>;
    /**
     * Makes this phone visible to scanners. Android cannot advertise a custom
     * name; includeName adds the phone's own Bluetooth name. At most 31 bytes.
     */
    advertise(opts: {
      serviceUuids: string[];
      manufacturerData?: { companyId: number; data: Uint8Array };
      connectable?: boolean;
      includeName?: boolean;
    }): Promise<void>;
    stopAdvertise(): Promise<void>;
    /** This phone as a GATT server that other devices connect to. */
    gattServer: {
      /** Starts the server with these services, replacing any earlier ones. */
      start(services: GattServiceDef[]): Promise<void>;
      stop(): Promise<void>;
      /** Sets the value that reads return. */
      setValue(service: string, characteristic: string, value: Uint8Array): Promise<void>;
      /** Sets the value and notifies subscribed devices (or one). Resolves to how many were notified. */
      notify(service: string, characteristic: string, value: Uint8Array, opts?: { deviceId?: string }): Promise<number>;
    };
    /** Listens for a ble event. Returns an unsubscribe function. */
    on<E extends BleEventName>(event: E, fn: (e: BleEventMap[E]) => void): () => void;
  };

  /** Modules that arrive in later versions of Hatch. Calling them throws. */
  type NotYet = () => never;

  export type Hatch = {
    app: HatchApp;
    device: HatchDevice;
    store: HatchStore;
    shared: HatchShared;
    ble: HatchBle;
    nearby: NotYet;
    wifiDirect: NotYet;
    net: HatchNet;
    fs: NotYet;
    shell: NotYet;
  };

  const hatch: Hatch;
  export default hatch;
  export const app: HatchApp;
  export const device: HatchDevice;
  export const store: HatchStore;
  export const shared: HatchShared;
  export const net: HatchNet;
  export const ble: HatchBle;
}
