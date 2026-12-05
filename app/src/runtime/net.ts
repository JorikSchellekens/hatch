// hatch.net (SPEC 7), built per app by createHatch. The native module is one
// per React instance; this facade scopes it to one app: it only sees events
// for handles it opened (or accepted), and releaseApp closes them all.
// Native dependencies are passed in so this file runs under `bun test`.
import type { HatchNetNative, NetEvents } from '../../../modules/hatch-core/net';
import { asBytes, fromBase64, toBase64, utf8Decode, utf8Encode } from './bytes';

export type NetHandle = number;

export type NetEventMap = {
  'net:accept': { handle: NetHandle; connection: NetHandle; remoteHost: string | null; remotePort: number };
  'net:data': { handle: NetHandle; data: Uint8Array; host?: string; port?: number };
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
  ok: boolean;
  url: string;
  headers: Record<string, string>;
  body: Uint8Array;
  text(): string;
  json<T = unknown>(): T;
};
export type LocalAddress = { interface: string; address: string; family: 'ipv4' | 'ipv6'; internal: boolean };

type Sub = { remove(): void };
export type NetNativeLike = Pick<
  HatchNetNative,
  'tcpConnect' | 'tcpListen' | 'udpBind' | 'resume' | 'send' | 'close' | 'http' | 'mdnsRegister' | 'mdnsDiscover' | 'localAddresses'
> & {
  addListener<E extends keyof NetEvents>(event: E, fn: NetEvents[E]): Sub;
};

const NATIVE_EVENTS: (keyof NetEvents)[] = ['net:accept', 'net:data', 'net:close', 'net:mdnsFound', 'net:mdnsLost'];

export function createNet(native: NetNativeLike, onRelease: (fn: () => void) => void) {
  const owned = new Set<NetHandle>();
  const listeners = new Map<NetEventName, Set<(e: any) => void>>();
  let subs: Sub[] | null = null;
  let released = false;

  const dispatch = <E extends NetEventName>(name: E, e: NetEventMap[E]) => {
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

  // One native subscription per app, made before the first handle exists.
  const subscribe = () => {
    if (subs) return;
    subs = NATIVE_EVENTS.map((name) =>
      native.addListener(name, ((raw: any) => {
        if (!owned.has(raw.handle)) return;
        switch (name) {
          case 'net:accept':
            owned.add(raw.connection);
            dispatch('net:accept', raw);
            native.resume(raw.connection).catch(() => {});
            break;
          case 'net:data': {
            const e: NetEventMap['net:data'] = { handle: raw.handle, data: fromBase64(raw.data) };
            if (raw.host != null) e.host = raw.host;
            if (raw.port != null) e.port = raw.port;
            dispatch('net:data', e);
            break;
          }
          case 'net:close':
            owned.delete(raw.handle);
            dispatch('net:close', raw.error ? { handle: raw.handle, error: raw.error } : { handle: raw.handle });
            break;
          default:
            dispatch(name, raw);
        }
      }) as any)
    );
  };

  const alive = () => {
    if (released) throw new Error('This app has been closed');
    subscribe();
  };

  /** Records ownership, then lets native start reading so no event is missed. */
  const adopt = async (h: NetHandle) => {
    owned.add(h);
    await native.resume(h);
    return h;
  };

  onRelease(() => {
    released = true;
    for (const h of owned) native.close(h).catch(() => {});
    owned.clear();
    subs?.forEach((s) => s.remove());
    subs = null;
    listeners.clear();
  });

  return {
    /** Opens a TCP connection. Data arrives as `net:data`; the end as `net:close`. */
    tcpConnect: async (host: string, port: number, opts: { timeoutMs?: number } = {}): Promise<NetHandle> => {
      alive();
      return adopt(await native.tcpConnect(host, port, opts.timeoutMs ?? null));
    },
    /** Listens on a TCP port (0 picks a free one). Each new connection arrives as `net:accept`. */
    tcpListen: async (port: number): Promise<{ handle: NetHandle; port: number }> => {
      alive();
      const r = await native.tcpListen(port);
      await adopt(r.handle);
      return r;
    },
    /** Binds a UDP port (0 picks a free one), optionally joining a multicast group. Packets arrive as `net:data` with host and port. */
    udpBind: async (port: number, opts: { multicastGroup?: string } = {}): Promise<{ handle: NetHandle; port: number }> => {
      alive();
      const r = await native.udpBind(port, opts.multicastGroup ?? null);
      await adopt(r.handle);
      return r;
    },
    /** Sends bytes (a string is sent as UTF-8). UDP handles need {host, port}. */
    send: async (h: NetHandle, data: Uint8Array | string, to: { host?: string; port?: number } = {}): Promise<void> => {
      alive();
      if (!owned.has(h)) throw new Error(`Handle ${h} is not open`);
      await native.send(h, toBase64(asBytes(data)), to.host ?? null, to.port ?? null);
    },
    /** Closes a socket, listener, or mDNS registration or discovery. */
    close: async (h: NetHandle): Promise<void> => {
      if (!owned.has(h)) return;
      await native.close(h);
    },
    /** An HTTP request from native code, so there are no CORS limits. */
    http: async (req: HttpRequest): Promise<HttpResponse> => {
      alive();
      const r = await native.http({
        url: req.url,
        method: req.method,
        headers: req.headers,
        body: req.body === undefined ? undefined : toBase64(asBytes(req.body)),
        timeoutMs: req.timeoutMs,
      });
      const body = fromBase64(r.body);
      return {
        status: r.status,
        ok: r.status >= 200 && r.status < 300,
        url: r.url,
        headers: r.headers,
        body,
        text: () => utf8Decode(body),
        json: <T = unknown>() => JSON.parse(utf8Decode(body)) as T,
      };
    },
    mdns: {
      /** Announces a service on the local network, e.g. register('Kitchen', '_hatch._tcp', 7000). The name may change if taken. */
      register: async (name: string, type: string, port: number): Promise<{ handle: NetHandle; name: string }> => {
        alive();
        const r = await native.mdnsRegister(name, type, port);
        owned.add(r.handle);
        return r;
      },
      /** Looks for a service type. Results arrive as `net:mdnsFound` / `net:mdnsLost`. Stop with close(handle). */
      discover: async (type: string): Promise<NetHandle> => {
        alive();
        return adopt(await native.mdnsDiscover(type));
      },
    },
    /** This phone's IP addresses on every network that is up. */
    localAddresses: (): Promise<LocalAddress[]> => native.localAddresses(),
    /** Listens for a net event. Returns an unsubscribe function. */
    on: <E extends NetEventName>(event: E, fn: (e: NetEventMap[E]) => void): (() => void) => {
      alive();
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(fn);
      return () => {
        set!.delete(fn);
      };
    },
    /** UTF-8 helpers: text(bytes) decodes, bytes(text) encodes. */
    text: (bytes: Uint8Array) => utf8Decode(bytes),
    bytes: (text: string) => utf8Encode(text),
  };
}

export type HatchNet = ReturnType<typeof createNet>;
