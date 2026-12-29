// hatch.nearby and hatch.share facades (SPEC 6.5, 7), built per app.
// The grants check happens natively in each call; nothing here can skip it.
import { fromBase64, toBase64, utf8Decode, utf8Encode } from './bytes';
import { onRelease } from './resources';

export type NearbyEventMap = {
  'nearby:found': { endpointId: string; name: string; serviceId: string };
  'nearby:lost': { endpointId: string };
  'nearby:connected': { endpointId: string; name: string };
  'nearby:disconnected': { endpointId: string };
  'nearby:payload': { endpointId: string; bytes: Uint8Array; text: string };
  'nearby:stopped': { what: 'advertise' | 'discover' };
};

/** The native module's shape (native), injectable for tests. */
export type NearbyNativeLike = {
  maxBytes: number;
  advertise(serviceId: string, name: string | null): Promise<void>;
  discover(serviceId: string): Promise<void>;
  stopAdvertising(): Promise<void>;
  stopDiscovery(): Promise<void>;
  connect(endpointId: string, name: string | null): Promise<void>;
  send(endpointId: string, base64: string): Promise<void>;
  disconnect(endpointId: string): Promise<void>;
  stopAll(): Promise<void>;
  addListener(event: string, fn: (e: any) => void): { remove(): void };
};

export type ShareNativeLike = {
  shareLink(appId: string): Promise<'shared' | 'failed'>;
  shareFile(appId: string): Promise<void>;
  link(callerId: string, appId: string): Promise<string>;
  openLink(link: string): boolean;
  links(appId: string): { at: number }[];
  manageLinks(appId: string): Promise<'stopped' | 'kept' | 'none'>;
  follows(appId: string): boolean;
  stopUpdates(appId: string): Promise<void>;
};

export function createNearby(native: NearbyNativeLike, appId: string, register: (appId: string, fn: () => void) => () => void = onRelease) {
  let used = false;
  const use = () => {
    if (!used) {
      used = true;
      // Closed when the app closes or reloads (resources.ts).
      register(appId, () => {
        used = false;
        native.stopAll().catch(() => {});
      });
    }
  };

  return {
    /** Largest Uint8Array send() takes. */
    maxBytes: native.maxBytes as number,
    /** Be findable by phones discovering `serviceId`. `name` defaults to this phone's name. */
    advertise: (serviceId: string, name?: string) => {
      use();
      return native.advertise(serviceId, name ?? null);
    },
    /** Look for phones advertising `serviceId`: "nearby:found" / "nearby:lost". */
    discover: (serviceId: string) => {
      use();
      return native.discover(serviceId);
    },
    stopAdvertising: () => native.stopAdvertising(),
    stopDiscovery: () => native.stopDiscovery(),
    /** Connect to a found endpoint. Resolves once connected. Incoming connections are accepted automatically. */
    connect: (endpointId: string, name?: string) => {
      use();
      return native.connect(endpointId, name ?? null);
    },
    /** Send bytes (or a string, as UTF-8) to a connected endpoint: "nearby:payload" on the other side. */
    send: (endpointId: string, data: Uint8Array | string) =>
      native.send(endpointId, toBase64(typeof data === 'string' ? utf8Encode(data) : data)),
    disconnect: (endpointId: string) => native.disconnect(endpointId),
    stopAll: () => native.stopAll(),
    /** Listen for a nearby event. Returns an unsubscribe function. */
    on: <E extends keyof NearbyEventMap>(event: E, fn: (e: NearbyEventMap[E]) => void): (() => void) => {
      const sub =
        event === 'nearby:payload'
          ? native.addListener('nearby:payload', (e) => {
              const bytes = fromBase64(e.bytes);
              let text = '';
              try {
                text = utf8Decode(bytes);
              } catch {}
              (fn as (x: NearbyEventMap['nearby:payload']) => void)({ endpointId: e.endpointId, bytes, text });
            })
          : native.addListener(event, fn as (e: any) => void);
      const untrack = register(appId, () => sub.remove());
      return () => {
        sub.remove();
        untrack();
      };
    },
  };
}

/** A Hatch link (an app, or a place in a group), which Hatch opens in its own receive flow. */
export function isHatchLink(url: string): boolean {
  return /^https:\/\/hatch\.mempoolsurfer\.com\/a\//.test(String(url));
}

export function createShare(native: ShareNativeLike, callerId: string) {
  return {
    /** Share one of your apps as a link (SPEC 6.5): any chat app carries it; Hatch on the other phone fetches it from this one. */
    shareLink: (appId: string) => native.shareLink(appId),
    /** The same link as text, made or reused. Asks the owner once per calling app ("shareLinks"). */
    link: (appId: string) => native.link(callerId, appId),
    /** Share one of your apps as a .hatch file through the share sheet. */
    shareFile: (appId: string) => native.shareFile(appId),
    /** This app's active link ([{at}]), or [] when it is not shared by link. */
    links: (appId: string) => native.links(appId),
    /** Shared links: when the link was made, with Stop sharing. */
    manageLinks: (appId: string) => native.manageLinks(appId),
    /** Is this app, from someone else, getting its maker's changes? */
    follows: (appId: string) => native.follows(appId),
    /** Stop updates: the app stays as it is now. */
    stopUpdates: (appId: string) => native.stopUpdates(appId),
  };
}
