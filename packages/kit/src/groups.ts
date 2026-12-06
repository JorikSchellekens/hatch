// Groups and workers (SPEC 6.10).
//
// A group is a set of people who share an app's data: an end-to-end encrypted
// log that every member's phone keeps a copy of and syncs with whoever is
// online (Holepunch: Autobase + Hyperswarm, in a Bare process Hatch runs).
// Nothing goes through a server. Writes made offline merge when phones meet.
//
// A worker is an app's own background part: <app>/worker.js running in a Bare
// process of its own, with real sockets and npm libraries, talking to the
// app's screen over messages.
//
// Native side: modules/hatch-runtime HatchBareModule. For apps from someone
// else the native side uses the app's own id, so it reaches only its own groups.
import { requireOptionalNativeModule } from 'expo';
import qrcode from 'qrcode-generator';

export type GroupMember = {
  /** Stable per phone. */
  id: string;
  name: string;
  /** This phone. */
  me: boolean;
  /** Connected right now (always true for you). */
  online: boolean;
  /** Made the group. Their app changes reach everyone. */
  creator: boolean;
};

export type GroupInfo = {
  id: string;
  name: string;
  appId: string | null;
  appName: string | null;
  /** This phone's member id. */
  me: string;
  /** The creator's member id. */
  creator: string | null;
  members: GroupMember[];
  /** How many members are online, you included. */
  online: number;
  /** Last time something arrived from another phone (ms), or null. */
  lastSync: number | null;
  /** You can write (false for a moment right after joining). */
  writable: boolean;
  /** You were removed or left: the data you had stays, nothing new arrives. */
  removed: boolean;
};

/** A record in a group collection: your fields plus id, at (ms), by (member id) and first (who added it). */
export type GroupRecord<T> = T & { id: string; at: number; by: string; first: string };

/** A file in a group: keep it in a record; anyone in the group can open it. */
export type GroupFile = { core: string; blob: unknown; size: number; name: string; type: string };

export type GroupCollection<T> = {
  readonly name: string;
  /** Adds a record with a new id. */
  add(value: T, opts?: { id?: string; at?: number | Date }): Promise<GroupRecord<T>>;
  /** Sets a record (replaces all its fields). */
  set(id: string, value: T, opts?: { at?: number | Date }): Promise<void>;
  /** Changes some fields. `null` deletes a field. Resolves false if the record is gone. */
  update(id: string, patch: Partial<{ [K in keyof T]: T[K] | null }>): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  get(id: string): Promise<GroupRecord<T> | null>;
  /** All records, oldest first by `at`. */
  list(): Promise<GroupRecord<T>[]>;
  /** Called after every change to this collection, from any member. */
  subscribe(fn: () => void): () => void;
};

export type GroupInvite = {
  /** https://hatch.mempoolsurfer.com/j/... Send it any way you like. */
  link: string;
  /** The link as a QR code: an SVG path in a size x size box (draw with react-native-svg, or use <InviteQr />). */
  qr: { path: string; size: number };
  /** When the link stops working (ms). */
  expires: number;
};

export type Group = {
  readonly id: string;
  info(): Promise<GroupInfo>;
  collection<T = Record<string, unknown>>(name: string): GroupCollection<T>;
  members(): Promise<GroupMember[]>;
  /** Your member id in this group. */
  me(): Promise<string>;
  files: {
    /** Adds a file (up to 64 MB). Keep the reference in a record. */
    add(bytes: Uint8Array | { base64: string }, opts?: { name?: string; type?: string }): Promise<GroupFile>;
    /** A file:// URI for the file, downloaded from whoever has it if needed. Rejects ERR_GROUP_UNAVAILABLE if nobody who has it is online. */
    uri(file: GroupFile): Promise<string>;
  };
  /** A link (and QR code) that lets one or more people join for 7 days, or `days`. */
  invite(opts?: { days?: number }): Promise<GroupInvite>;
  rename(name: string): Promise<void>;
  /** Removes a member: the group moves to new keys they do not get. */
  remove(memberId: string): Promise<void>;
  /** Leaves the group. Your copy stays on your phone. */
  leave(): Promise<void>;
  /** Called on any change: records, members, who is online, sync. */
  subscribe(fn: (e: GroupEvent) => void): () => void;
};

export type GroupEvent =
  | { type: 'change'; group: string; collection: string }
  | { type: 'members' | 'status' | 'app'; group: string }
  | { type: 'joined'; group: string; name: string }
  | { type: 'moved'; group: string; to: string };

export type HatchGroups = {
  /** False on a Hatch without groups (an old version). */
  readonly available: boolean;
  /** This app's groups on this phone. */
  list(): Promise<GroupInfo[]>;
  /** Makes a group for this app, with you in it. */
  create(name: string): Promise<Group>;
  open(id: string): Group;
  /** Called when this app's groups change (one added, joined, left, renamed). */
  subscribe(fn: () => void): () => void;
};

/** The native module's shape, injectable for tests. */
export type BareNativeLike = {
  available(): boolean;
  groupCall(method: string, argsJson: string, appId: string): Promise<string>;
  workerStart(appId: string): Promise<boolean>;
  workerSend(appId: string, json: string): void;
  workerSendBytes(appId: string, base64: string, meta: string): void;
  workerStop(appId: string): void;
  addListener(event: string, fn: (e: any) => void): { remove(): void };
};

let nativeOverride: BareNativeLike | null = null;
/** Tests: use a fake native module. */
export function setBareNative(n: BareNativeLike | null) {
  nativeOverride = n;
  listeners.clear();
  subscribed = null;
}

function native(): BareNativeLike | null {
  return nativeOverride ?? (requireOptionalNativeModule('HatchBare') as BareNativeLike | null);
}

function need(): BareNativeLike {
  const n = native();
  if (!n) throw Object.assign(new Error('Groups are not in this version of Hatch'), { code: 'ERR_GROUP_UNAVAILABLE' });
  return n;
}

// One native subscription per runtime; JS listeners filter by group.
const listeners = new Set<(e: GroupEvent) => void>();
let subscribed: { remove(): void } | null = null;
function listen(fn: (e: GroupEvent) => void): () => void {
  listeners.add(fn);
  if (!subscribed) {
    const n = native();
    subscribed =
      n?.addListener('onGroupEvent', ({ json }: { json: string }) => {
        let e: GroupEvent;
        try {
          e = JSON.parse(json);
        } catch {
          return;
        }
        for (const l of [...listeners]) {
          try {
            l(e);
          } catch {}
        }
      }) ?? null;
  }
  return () => listeners.delete(fn);
}

const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
function newId(): string {
  const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 16; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}
const ms = (t: number | Date | undefined) => (t instanceof Date ? t.getTime() : t);

function toBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += chars[a >> 2] + chars[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? chars[c & 63] : '=';
  }
  return out;
}

function fromBase64(s: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let j = 0;
  for (const ch of clean) {
    acc = (acc << 6) | chars.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, j);
}

/** The link as a QR code: one SVG path of dark modules (1 unit each), with a 2-unit quiet zone. */
export function qrPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + 2} ${y + 2}h1v1h-1z`;
  }
  return { path, size: n + 4 };
}

export function appGroups(appId: string): HatchGroups {
  const call = async <R>(m: string, ...a: unknown[]): Promise<R> => JSON.parse(await need().groupCall(m, JSON.stringify(a), appId)) as R;

  const open = (id: string): Group => {
    const collections = new Map<string, GroupCollection<any>>();
    return {
      id,
      info: () => call<GroupInfo>('info', id),
      members: async () => (await call<GroupInfo>('info', id)).members,
      me: async () => (await call<GroupInfo>('info', id)).me,
      collection<T>(name: string): GroupCollection<T> {
        let c = collections.get(name);
        if (!c) {
          c = {
            name,
            add: async (value: T, opts?: { id?: string; at?: number | Date }) => {
              const rid = opts?.id ?? newId();
              if (!RECORD_ID.test(rid)) throw new Error('A record id is 1 to 64 letters, digits, - or _');
              const at = ms(opts?.at) ?? Date.now();
              await call('put', id, name, rid, value, at);
              const me = (await call<GroupInfo>('info', id)).me;
              return { ...(value as object), id: rid, at, by: me, first: me } as GroupRecord<T>;
            },
            set: async (rid: string, value: T, opts?: { at?: number | Date }) => {
              await call('put', id, name, rid, value, ms(opts?.at) ?? Date.now());
            },
            update: (rid: string, patch: object) => call<boolean>('patch', id, name, rid, patch, Date.now()),
            remove: (rid: string) => call<boolean>('del', id, name, rid),
            get: (rid: string) => call<GroupRecord<T> | null>('get', id, name, rid),
            list: async () => (await call<GroupRecord<T>[]>('query', id, name)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)),
            subscribe: (fn: () => void) =>
              listen((e) => {
                if (e.group === id && e.type === 'change' && e.collection === name) fn();
              }),
          };
          collections.set(name, c);
        }
        return c as GroupCollection<T>;
      },
      files: {
        add: (bytes, opts) =>
          call<GroupFile>('filePut', id, {
            base64: bytes instanceof Uint8Array ? toBase64(bytes) : bytes.base64,
            name: opts?.name ?? 'file',
            type: opts?.type ?? 'application/octet-stream',
          }),
        uri: async (file) => 'file://' + (await call<{ path: string }>('fileGet', id, file)).path,
      },
      invite: async (opts) => {
        const r = await call<{ link: string; expires: number }>('invite', id, { days: opts?.days ?? 7 });
        return { link: r.link, expires: r.expires, qr: qrPath(r.link) };
      },
      rename: async (name) => {
        await call('rename', id, name);
      },
      remove: async (member) => {
        await call('remove', id, member);
      },
      leave: async () => {
        await call('leave', id);
      },
      subscribe: (fn) =>
        listen((e) => {
          if (e.group === id) fn(e);
        }),
    };
  };

  return {
    get available() {
      try {
        return !!native()?.available();
      } catch {
        return false;
      }
    },
    list: () => call<GroupInfo[]>('list'),
    create: async (name: string) => open((await call<GroupInfo>('create', { name })).id),
    open,
    subscribe: (fn) =>
      listen((e) => {
        if (e.type === 'members' || e.type === 'moved' || e.type === 'joined' || e.type === 'app') fn();
      }),
  };
}

/** The status line for a group (design/COPY.md, group.status.*). */
export function groupStatus(info: GroupInfo | null, now = Date.now()): string {
  if (!info) return '';
  if (info.removed) return "You're no longer in this group. What you had stays on your phone.";
  const total = info.members.length;
  if (total <= 1) return 'Just you so far';
  if (info.online > 1) return `${info.online} of ${total} here now`;
  if (info.lastSync) {
    const mins = Math.floor((now - info.lastSync) / 60000);
    if (mins < 1) return 'Up to date just now';
    if (mins < 60) return `Up to date ${mins} min ago`;
    const d = new Date(info.lastSync);
    return `Up to date ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return 'Only you are here now';
}

// ---- workers ----

export type WorkerEventMap = {
  message: unknown;
  bytes: { bytes: Uint8Array; meta: Record<string, unknown> };
  exit: { code: number; error: string | null };
};

export type HatchWorker = {
  /** Starts this app's worker (worker.js), or attaches to the running one. Apps from someone else ask for network access first. */
  start(): Promise<void>;
  /** Sends a JSON-able message to the worker (hatch.on('message') there). */
  send(message: unknown): void;
  /** Sends bytes (up to 16 MB) with optional JSON meta (hatch.on('bytes') there). */
  sendBytes(bytes: Uint8Array, meta?: Record<string, unknown>): void;
  on<K extends keyof WorkerEventMap>(event: K, fn: (e: WorkerEventMap[K]) => void): () => void;
  /** Stops it. It also stops when the app closes. */
  stop(): void;
};

export function appWorker(appId: string): HatchWorker {
  const fns: { [K in keyof WorkerEventMap]: Set<(e: any) => void> } = { message: new Set(), bytes: new Set(), exit: new Set() };
  let subs: { remove(): void }[] | null = null;
  const fire = (k: keyof WorkerEventMap, v: unknown) => {
    for (const f of [...fns[k]]) {
      try {
        f(v);
      } catch {}
    }
  };
  const hook = () => {
    if (subs) return;
    const n = need();
    subs = [
      n.addListener('onWorkerMessage', (e: { appId: string; json: string }) => {
        if (e.appId === appId) fire('message', JSON.parse(e.json));
      }),
      n.addListener('onWorkerBytes', (e: { appId: string; base64: string; meta: string }) => {
        if (e.appId === appId) fire('bytes', { bytes: fromBase64(e.base64), meta: JSON.parse(e.meta || '{}') });
      }),
      n.addListener('onWorkerExit', (e: { appId: string; code: number; error: string | null }) => {
        if (e.appId === appId) fire('exit', { code: e.code, error: e.error ?? null });
      }),
    ];
  };
  return {
    start: async () => {
      hook();
      await need().workerStart(appId);
    },
    send: (message) => need().workerSend(appId, JSON.stringify(message ?? null)),
    sendBytes: (bytes, meta) => need().workerSendBytes(appId, toBase64(bytes), JSON.stringify(meta ?? {})),
    on: (event, fn) => {
      hook();
      fns[event].add(fn as any);
      return () => fns[event].delete(fn as any);
    },
    stop: () => {
      need().workerStop(appId);
    },
  };
}
