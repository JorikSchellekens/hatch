// The one data layer, app side (SPEC 6.6). Every record lives in one scope: the
// owner's personal scope (this app's own part of it, synced to the owner's
// other devices) or a group (synced to its members). The data engine (a Bare
// process Hatch runs, packages/bare) holds them; this file is the app's door
// to it, with an in-memory cache per collection so screens read without
// waiting and writes show before the engine confirms them.
//
//   const db = data(appId)            personal scope, this app
//   const db = data(appId, groupId)   a group of this app
//   db.add / put / update / del / get / page / totals / files
//
// Native side: modules/hatch-runtime HatchBareModule (engineCall). For apps
// from someone else native uses the app's own id, so they reach only their own
// records and groups.
import { requireOptionalNativeModule } from 'expo';
import qrcode from 'qrcode-generator';
import { toBase64 } from './bytes';
import { onScratchDropped, scratchSource } from './app';

// ---- types ----------------------------------------------------------------

/** A record: your fields, plus id, at (when it happened, ms) and by (the device that last put it). */
export type DataRecord<T = Record<string, unknown>> = T & { id: string; at: number; by: string };

export type Order = 'newest' | 'oldest' | 'id';

export type PageOpts = {
  /** newest (default) and oldest go by `at`; id goes by id (use with prefix). */
  order?: Order;
  /** Records per page, 1 to 500 (default 50). */
  limit?: number;
  /** Only ids that start with this (order "id"). */
  prefix?: string;
};

export type Totals = { count: number; sum: Record<string, number>; capped: boolean };

export type TotalsOpts = {
  /** Only records with `at` from this time (ms or Date). Without since/until/where the engine reads one stored total. */
  since?: number | Date;
  until?: number | Date;
  /** Only records whose fields equal these. */
  where?: Record<string, string | number | boolean>;
};

/** A file kept in a record; open it with db.files.uri(file). */
export type HatchFile = { hatchFile: 1; scope: string; core: string; blob: unknown; size: number; name: string; type: string };

export type Db = {
  /** "personal" or the group id. */
  readonly scope: string;
  /** Adds a record with a new id (time-ordered). Shows at once; resolves when the engine has it. */
  add<T extends object>(collection: string, value: T, opts?: { at?: number | Date }): Promise<DataRecord<T>>;
  /** Sets a whole record (makes it if new). Use ids you choose for things that must be one record (a vote per person). */
  put<T extends object>(collection: string, id: string, value: T, opts?: { at?: number | Date }): Promise<DataRecord<T>>;
  /** Changes some fields; null deletes a field. Resolves null if the record is gone. */
  update<T extends object>(collection: string, id: string, patch: Partial<{ [K in keyof T]: T[K] | null }>, opts?: { at?: number | Date }): Promise<DataRecord<T> | null>;
  del(collection: string, id: string): Promise<boolean>;
  get<T = Record<string, unknown>>(collection: string, id: string): Promise<DataRecord<T> | null>;
  /** One page: {items, next}; pass `next` as `after` for the following page. Never a full scan. */
  page<T = Record<string, unknown>>(collection: string, opts?: PageOpts & { after?: string | null }): Promise<{ items: DataRecord<T>[]; next: string | null }>;
  /** Count and sums of every number field, kept by the engine (or over a time window). */
  totals(collection: string, opts?: TotalsOpts): Promise<Totals>;
  files: {
    /** Adds a file (up to 64 MB) to this scope. Keep the reference in a record. */
    add(bytes: Uint8Array | { base64: string }, opts?: { name?: string; type?: string }): Promise<HatchFile>;
    /** A file:// URI, downloaded from whoever has it if needed. Rejects if nobody who has it is online. */
    uri(file: HatchFile): Promise<string>;
  };
};

/** What a person can do with what is in a group: change it, or only look. Who made the group ("maker") can always do everything. */
export type GroupRole = 'use' | 'look';

export type GroupMember = { id: string; name: string; me: boolean; online: boolean; creator: boolean; role: GroupRole | 'maker'; /** Whose link they came with (a member id); null when it is not known. */ invitedBy?: string | null; /** When they came, ms. */ since?: number | null };

export type GroupInfo = {
  id: string;
  name: string;
  appId: string | null;
  appName: string | null;
  /** This phone's member id. */
  me: string;
  creator: string | null;
  /** What you can do here. */
  role: GroupRole | 'maker';
  /** False when your writes would not count: you can only look, or you are not in it any more. */
  canChange: boolean;
  members: GroupMember[];
  /** Members online now, you included. */
  online: number;
  /** Last time something arrived from another phone (ms), or null. */
  lastSync: number | null;
  /** False for a moment right after joining. */
  writable: boolean;
  /** You were taken out of it: what you had stays to read, nothing new arrives, writes reject. */
  removed: boolean;
  /** How far your changes are and what is still to come; null when you are the only one here. */
  sync?: GroupSync | null;
};

export type GroupSync = {
  /**
   * offline: no connection. receiving: changes are arriving. waiting: your last change is only on this phone, it goes when one of
   * `waiting` is there. sent: it is on its way, `waiting` do not have it yet. current: everyone has it. unknown: nothing of yours
   * is waiting, and nobody is there to ask for news.
   */
  state: 'offline' | 'receiving' | 'waiting' | 'sent' | 'current' | 'unknown';
  /** Members whose phones do not have your last change, as far as this phone knows. */
  waiting: string[];
};

/** A link to a group that still works. */
export type OpenInvite = { id: string; role: GroupRole; expires: number; mine: boolean };

export type Invite = {
  /** https://hatch.mempoolsurfer.com/a/... Send it any way you like. */
  link: string;
  /** The link as a QR code: an SVG path in a size x size box (draw with <InviteQr />). */
  qr: { path: string; size: number };
  expires: number;
};

export type Groups = {
  /** This app's groups on this phone. */
  list(): Promise<GroupInfo[]>;
  /** Makes a group of this app, with you in it. */
  create(opts: { name: string }): Promise<GroupInfo>;
  info(groupId: string): Promise<GroupInfo>;
  members(groupId: string): Promise<GroupMember[]>;
  /** A link (and QR code) that lets people join for 7 days, or `days`, as someone who can use it (default) or only look. Anyone online who can use it lets them in. */
  invite(groupId: string, opts?: { days?: number; role?: GroupRole }): Promise<Invite>;
  /** Links to this group that still work. */
  invites(groupId: string): Promise<OpenInvite[]>;
  /** Stops a link: one you made, or any if you made the group. */
  uninvite(groupId: string, inviteId: string): Promise<void>;
  /** What someone can do from now on (only who made the group). What they added stays; "look" also stops every open link. */
  setRole(groupId: string, memberId: string, role: GroupRole): Promise<void>;
  /** Joins from a link someone sent (Hatch also opens invite links itself: app.json "handles": {"invite": true}). */
  join(link: string): Promise<GroupInfo>;
  rename(groupId: string, name: string): Promise<void>;
  /** Removes a member (only who made the group): the group moves to new keys they do not get. */
  remove(groupId: string, memberId: string): Promise<void>;
  /** Leaves, and takes what was in it off this phone (also for a group you were removed from). The others keep theirs. */
  leave(groupId: string): Promise<void>;
};

export type EngineEvent = { type: string; scope?: string; group?: string; ns?: string | null; collection?: string | null; [k: string]: unknown };

/** How the kit reaches the engine; injectable for tests. */
export type Backend = {
  /** One engine call as `appId` (null: Hatch itself). `ns`: another app's records, after access was allowed. */
  call(method: string, args: unknown[], appId: string | null, ns: string | null): Promise<any>;
  onEvent(fn: (e: EngineEvent) => void): () => void;
  /** Asks the owner once whether `appId` may use `owner`'s records. */
  requestAccess(appId: string, owner: string): Promise<boolean>;
};

// ---- the native backend ---------------------------------------------------------

type BareNative = {
  available(): boolean;
  engineCall(method: string, argsJson: string, appId: string | null, ns: string | null): Promise<string>;
  addListener(event: string, fn: (e: any) => void): { remove(): void };
};
type DataNative = { requestAccess(appId: string, owner: string): Promise<boolean> };

/** Why a write to a group was refused, by the engine's code. */
const REFUSED: Record<string, string> = {
  ERR_DATA_READ_ONLY: 'You can look, not change anything here.', // group.onlyLook
  ERR_DATA_REMOVED: "You're no longer in this group", // group.status.removed
};
/** Android's own small message. Loaded when needed: this file also runs where there is no screen. */
const toast = (text: string) => (require('react-native') as typeof import('react-native')).ToastAndroid.show(text, 0);

let saying = 0;
/** While the screen itself says that nothing here can be changed, a refused write says nothing more. Ends with the returned function. */
export function screenSaysReadOnly(): () => void {
  saying++;
  return () => void saying--;
}

function nativeBackend(): Backend {
  const listeners = new Set<(e: EngineEvent) => void>();
  let sub: { remove(): void } | null = null;
  const bare = () => requireOptionalNativeModule<BareNative>('HatchBare');
  const need = () => {
    const n = bare();
    if (!n) throw Object.assign(new Error('Data is not in this version of Hatch'), { code: 'ERR_DATA_UNAVAILABLE' });
    return n;
  };
  return {
    call: async (m, args, appId, ns) => {
      try {
        return JSON.parse(await need().engineCall(m, JSON.stringify(args), appId, ns));
      } catch (e) {
        // Someone tried to change what they can only look at: said here, so every app says it.
        const why = REFUSED[(e as { code?: string })?.code ?? ''];
        if (why && !saying) toast(why);
        throw e;
      }
    },
    onEvent(fn) {
      listeners.add(fn);
      if (!sub) {
        sub =
          bare()?.addListener('onEngineEvent', ({ json }: { json: string }) => {
            let e: EngineEvent;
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
      return () => void listeners.delete(fn);
    },
    requestAccess: async (appId, owner) => (await requireOptionalNativeModule<DataNative>('HatchData')?.requestAccess(appId, owner)) ?? false,
  };
}

let backend: Backend | null = null;
const be = () => (backend ??= nativeBackend());

/** This device's id (what `by` holds for its writes), once the engine said it. */
let myDevice = '';
let asked = false;
function askDevice() {
  if (asked) return;
  asked = true;
  be()
    .call('hello', [], null, null)
    .then((r: { device?: string }) => (myDevice = r?.device ?? ''), () => (asked = false));
}

/** Tests: use a fake engine. Clears every cache. */
export function setBackend(b: Backend | null) {
  backend = b;
  myDevice = '';
  asked = false;
  for (const c of cols.values()) c.off?.();
  cols.clear();
  dbs.clear();
  ctxs.clear();
  access.clear();
  offEvents?.();
  offEvents = null;
}

// ---- ids and ordering -----------------------------------------------------------

const ALNUM = '0123456789abcdefghijklmnopqrstuvwxyz';
/** 16 characters that sort by creation time (9 of time, 7 random). */
export function newId(now = Date.now()): string {
  let s = now.toString(36).padStart(9, '0');
  for (let i = 0; i < 7; i++) s += ALNUM[Math.floor(Math.random() * 36)];
  return s;
}
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const C_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
const ms = (t: number | Date | undefined) => (t instanceof Date ? t.getTime() : t);

function cmp(order: Order) {
  return (a: DataRecord<any>, b: DataRecord<any>) => {
    if (order === 'id') return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    const d = a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    return order === 'newest' ? -d : d;
  };
}

// ---- the cache: one per (app, scope, namespace, collection) ------------------------

type Pending = { seq: number; rec: DataRecord<any> | null };
type Win = {
  key: string;
  opts: Required<PageOpts>;
  pages: number;
  items: DataRecord<any>[];
  next: string | null;
  ready: boolean;
  error: string | null;
  listeners: Set<() => void>;
  snapshot: ListState<any> | null;
  loading: Promise<void> | null;
};
type TotWin = { key: string; opts: TotalsOpts; value: Totals | null; error: string | null; listeners: Set<() => void>; loading: Promise<void> | null };

export type ListState<T> = { items: DataRecord<T>[]; ready: boolean; error: string | null; hasMore: boolean };

class Col {
  pending = new Map<string, Pending>();
  wins = new Map<string, Win>();
  tots = new Map<string, TotWin>();
  recs = new Map<string, { rec: DataRecord<any> | null; listeners: Set<() => void> }>();
  seq = 0;
  timer: ReturnType<typeof setTimeout> | null = null;
  off: (() => void) | null = null;

  constructor(
    readonly db: DbCtx,
    readonly c: string
  ) {}

  // -- reads --

  view(w: Win): DataRecord<any>[] {
    if (!this.pending.size) return w.items;
    const sort = cmp(w.opts.order);
    const out = new Map(w.items.map((r) => [r.id, r]));
    for (const [id, p] of this.pending) {
      if (p.rec === null) out.delete(id);
      else if (!w.opts.prefix || id.startsWith(w.opts.prefix)) out.set(id, p.rec);
    }
    return [...out.values()].sort(sort);
  }

  state(w: Win): ListState<any> {
    if (!w.snapshot) w.snapshot = { items: this.view(w), ready: w.ready, error: w.error, hasMore: !!w.next };
    return w.snapshot;
  }

  win(opts: PageOpts): Win {
    const o: Required<PageOpts> = { order: opts.order ?? 'newest', limit: Math.max(1, Math.min(500, opts.limit ?? 50)), prefix: opts.prefix ?? '' };
    const key = `${o.order}|${o.limit}|${o.prefix}`;
    let w = this.wins.get(key);
    if (!w) {
      w = { key, opts: o, pages: 1, items: [], next: null, ready: false, error: null, listeners: new Set(), snapshot: null, loading: null };
      this.wins.set(key, w);
    }
    return w;
  }

  /** Loads (or reloads) a window: every loaded page in one call, at most 500 records. */
  load(w: Win): Promise<void> {
    if (w.loading) return w.loading;
    const limit = Math.min(500, w.opts.limit * w.pages);
    w.loading = this.db
      .call('records', [{ scope: this.db.scope, c: this.c, order: w.opts.order, limit, prefix: w.opts.prefix || undefined }])
      .then(
        (r: { items: DataRecord<any>[]; next: string | null }) => {
          w.items = r.items;
          w.next = r.next;
          w.ready = true;
          w.error = null;
        },
        (e: any) => {
          w.ready = true;
          w.error = String(e?.message ?? e);
        }
      )
      .finally(() => {
        w.loading = null;
        this.changed(w);
      });
    return w.loading;
  }

  more(w: Win): Promise<void> {
    if (!w.next || w.pages * w.opts.limit >= 500) return Promise.resolve();
    w.pages++;
    return this.load(w);
  }

  tot(opts: TotalsOpts): TotWin {
    const o = { since: ms(opts.since), until: ms(opts.until), where: opts.where };
    const key = JSON.stringify(o);
    let t = this.tots.get(key);
    if (!t) {
      t = { key, opts: o, value: null, error: null, listeners: new Set(), loading: null };
      this.tots.set(key, t);
    }
    return t;
  }

  loadTot(t: TotWin): Promise<void> {
    if (t.loading) return t.loading;
    t.loading = this.db
      .call('totals', [{ scope: this.db.scope, c: this.c, ...t.opts }])
      .then(
        (v: Totals) => {
          t.value = v;
          t.error = null;
        },
        (e: any) => {
          t.error = String(e?.message ?? e);
        }
      )
      .finally(() => {
        t.loading = null;
        for (const f of [...t.listeners]) f();
      });
    return t.loading;
  }

  rec(id: string) {
    let r = this.recs.get(id);
    if (!r) this.recs.set(id, (r = { rec: null, listeners: new Set() }));
    return r;
  }

  current(id: string): DataRecord<any> | null | undefined {
    const p = this.pending.get(id);
    if (p) return p.rec;
    for (const w of this.wins.values()) {
      const hit = w.items.find((r) => r.id === id);
      if (hit) return hit;
    }
    return this.recs.get(id)?.rec ?? undefined;
  }

  // -- change plumbing --

  changed(w?: Win) {
    for (const x of w ? [w] : this.wins.values()) {
      x.snapshot = null;
      for (const f of [...x.listeners]) f();
    }
    if (!w) for (const r of this.recs.values()) for (const f of [...r.listeners]) f();
  }

  /** The engine says this collection changed (here or on another device): reload what is watched. */
  refresh() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      for (const w of this.wins.values()) if (w.listeners.size) void this.load(w);
      for (const t of this.tots.values()) if (t.listeners.size) void this.loadTot(t);
      for (const [id, r] of this.recs) {
        if (!r.listeners.size) continue;
        this.db.call('get', [{ scope: this.db.scope, c: this.c, id }]).then(
          (rec: DataRecord<any> | null) => {
            r.rec = rec;
            for (const f of [...r.listeners]) f();
          },
          () => {}
        );
      }
    }, 0);
  }

  /** A confirmed write: put it into the loaded windows so nothing flickers before the reload. */
  confirm(id: string, rec: DataRecord<any> | null) {
    for (const w of this.wins.values()) {
      const i = w.items.findIndex((r) => r.id === id);
      if (rec === null) {
        if (i >= 0) w.items = w.items.filter((r) => r.id !== id);
        continue;
      }
      if (w.opts.prefix && !id.startsWith(w.opts.prefix)) continue;
      const next = i >= 0 ? w.items.map((r) => (r.id === id ? rec : r)) : [...w.items, rec];
      w.items = next.sort(cmp(w.opts.order));
    }
    const r = this.recs.get(id);
    if (r) r.rec = rec;
  }

  /** Optimistic write: shows at once, then the engine's answer replaces it (or it is taken back). */
  async write<R>(id: string, optimistic: DataRecord<any> | null, send: () => Promise<R>, settle: (r: R) => DataRecord<any> | null): Promise<R> {
    const seq = ++this.seq;
    this.pending.set(id, { seq, rec: optimistic });
    this.changed();
    if (this.db.scratch) return (optimistic ?? true) as R; // self-test: writes stay in memory
    try {
      const r = await send();
      this.confirm(id, settle(r));
      return r;
    } finally {
      if (this.pending.get(id)?.seq === seq) this.pending.delete(id);
      this.changed();
    }
  }
}

type DbCtx = {
  appId: string;
  scope: string;
  ns: string | null;
  scratch: boolean;
  call(m: string, args: unknown[]): Promise<any>;
};

const cols = new Map<string, Col>(); // `${appId}|${scope}|${ns}|${c}`
const dbs = new Map<string, Db>();
const access = new Map<string, Promise<boolean>>();
let offEvents: (() => void) | null = null;

function col(ctx: DbCtx, c: string): Col {
  if (!C_RE.test(c)) throw new Error(`A collection name is a word like "messages" (letters, digits, - _ .), not "${c}"`);
  const key = `${ctx.appId}|${ctx.scope}|${ctx.ns ?? ''}|${c}`;
  let x = cols.get(key);
  if (!x) {
    cols.set(key, (x = new Col(ctx, c)));
    listen();
  }
  return x;
}

/** One engine subscription for the whole runtime: change events reload the matching collections. */
function listen() {
  if (offEvents) return;
  offEvents = be().onEvent((e) => {
    if (e.type !== 'change' || !e.scope) return;
    for (const [key, x] of cols) {
      const [appId, scope, ns] = key.split('|');
      if (scope !== e.scope) continue;
      const myNs = scope === 'personal' ? ns || scratchSource(appId)?.realId || appId : '_';
      if (e.ns && e.ns !== myNs) continue;
      if (e.collection && e.collection !== x.c) continue;
      x.refresh();
    }
  });
}

onScratchDropped((id) => {
  for (const [key, x] of cols) {
    if (key.startsWith(id + '|')) {
      x.pending.clear();
      cols.delete(key);
    }
  }
  for (const key of [...dbs.keys()]) if (key.startsWith(id + '|')) dbs.delete(key);
  for (const key of [...ctxs.keys()]) if (key.startsWith(id + '|')) ctxs.delete(key);
});

/**
 * The data of one app in one scope. `scope` is a group id, or nothing for the
 * personal scope; `{app}` reads another app's personal records (the owner is
 * asked once).
 */
export function data(appId: string, scope?: string | { app: string } | null): Db {
  const other = scope && typeof scope === 'object' ? scope.app : null;
  const sid = typeof scope === 'string' && scope ? scope : 'personal';
  const key = `${appId}|${sid}|${other ?? ''}`;
  const have = dbs.get(key);
  if (have) return have;
  const ctx = ctxFor(appId, scope);
  askDevice();
  const checkId = (id: string) => {
    if (!ID_RE.test(id)) throw new Error('A record id is 1 to 64 letters, digits, - or _');
  };
  const db: Db = {
    scope: sid,
    add(c, value, opts) {
      const x = col(ctx, c);
      const id = newId();
      const at = ms(opts?.at) ?? Date.now();
      const rec = { ...(value as object), id, at, by: myDevice } as DataRecord<any>;
      return x.write(id, rec, () => ctx.call('put', [{ scope: sid, c, id, v: value, at }]), (r) => r);
    },
    put(c, id, value, opts) {
      checkId(id);
      const x = col(ctx, c);
      const at = ms(opts?.at) ?? Date.now();
      const rec = { ...(value as object), id, at, by: myDevice } as DataRecord<any>;
      return x.write(id, rec, () => ctx.call('put', [{ scope: sid, c, id, v: value, at }]), (r) => r);
    },
    update(c, id, patch, opts) {
      checkId(id);
      const x = col(ctx, c);
      const cur = x.current(id);
      let opt: DataRecord<any> | null = null;
      if (cur) {
        opt = { ...cur, ...(patch as object) };
        for (const [k, v] of Object.entries(patch as object)) if (v === null) delete (opt as any)[k];
        if (opts?.at != null) opt.at = ms(opts.at)!;
      }
      const send = () => ctx.call('update', [{ scope: sid, c, id, v: patch, at: ms(opts?.at) }]);
      if (!opt) return send();
      return x.write(id, opt, send, (r) => r);
    },
    del(c, id) {
      checkId(id);
      const x = col(ctx, c);
      return x.write(id, null, () => ctx.call('del', [{ scope: sid, c, id }]), () => null);
    },
    async get(c, id) {
      checkId(id);
      const x = col(ctx, c);
      const known = x.current(id);
      if (known !== undefined) return known;
      return ctx.call('get', [{ scope: sid, c, id }]);
    },
    page(c, opts) {
      col(ctx, c);
      return ctx.call('records', [{ scope: sid, c, order: opts?.order, limit: opts?.limit, prefix: opts?.prefix, after: opts?.after ?? undefined }]);
    },
    totals(c, opts) {
      col(ctx, c);
      return ctx.call('totals', [{ scope: sid, c, since: ms(opts?.since), until: ms(opts?.until), where: opts?.where }]);
    },
    files: {
      add: (bytes, opts) =>
        ctx.call('filePut', [{ scope: sid, base64: bytes instanceof Uint8Array ? toBase64(bytes) : bytes.base64, name: opts?.name ?? 'file', type: opts?.type ?? 'application/octet-stream' }]),
      uri: async (file) => 'file://' + (await ctx.call('fileGet', [{ ref: file }])).path,
    },
  };
  dbs.set(key, db);
  return db;
}

// ---- for the hooks (dataHooks.tsx) ------------------------------------------------

/** A live window of a collection: subscribe, read the state, load more. */
export function watchList(appId: string, scope: ScopeArg, c: string, opts: PageOpts) {
  const x = col(ctxFor(appId, scope), c);
  const w = x.win(opts);
  return {
    subscribe(fn: () => void) {
      w.listeners.add(fn);
      if (!w.ready && !w.loading) void x.load(w);
      else if (w.listeners.size === 1) void x.load(w); // first watcher again: catch up
      return () => void w.listeners.delete(fn);
    },
    state: () => x.state(w),
    more: () => x.more(w),
    reload: () => x.load(w),
  };
}

export function watchTotals(appId: string, scope: ScopeArg, c: string, opts: TotalsOpts) {
  const x = col(ctxFor(appId, scope), c);
  const t = x.tot(opts);
  return {
    subscribe(fn: () => void) {
      t.listeners.add(fn);
      void x.loadTot(t);
      return () => void t.listeners.delete(fn);
    },
    state: () => t,
  };
}

export function watchRecord(appId: string, scope: ScopeArg, c: string, id: string) {
  const db = data(appId, scope);
  const x = col(ctxFor(appId, scope), c);
  const r = x.rec(id);
  let loaded = false;
  return {
    subscribe(fn: () => void) {
      r.listeners.add(fn);
      if (!loaded) {
        loaded = true;
        db.get(c, id).then(
          (rec) => {
            r.rec = rec as any;
            fn();
          },
          () => fn()
        );
      }
      return () => void r.listeners.delete(fn);
    },
    current: () => x.current(id) ?? null,
    loaded: () => loaded,
  };
}

type ScopeArg = string | { app: string } | null | undefined;

const ctxs = new Map<string, DbCtx>();
/** One context per (app, scope, other app): how its calls reach the engine. */
function ctxFor(appId: string, scope: ScopeArg): DbCtx {
  const other = scope && typeof scope === 'object' ? scope.app : null;
  const sid = typeof scope === 'string' && scope ? scope : 'personal';
  const src = scratchSource(appId);
  const caller = src?.realId ?? appId;
  const ns = other && other !== caller ? other : null;
  const key = `${appId}|${sid}|${ns ?? ''}`;
  let c = ctxs.get(key);
  if (!c) {
    c = {
      appId,
      scope: sid,
      ns,
      scratch: !!src,
      async call(m, args) {
        if (ns) {
          const k = `${caller}|${ns}`;
          if (!access.has(k)) access.set(k, be().requestAccess(caller, ns));
          if (!(await access.get(k))) {
            access.delete(k);
            throw Object.assign(new Error(`Not allowed to use ${ns}'s data`), { code: 'ERR_HATCH_NOT_ALLOWED' });
          }
        }
        return be().call(m, args, caller, ns);
      },
    };
    ctxs.set(key, c);
  }
  return c;
}

// ---- groups -------------------------------------------------------------------------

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

export function groups(appId: string): Groups {
  const caller = scratchSource(appId)?.realId ?? appId;
  const call = (m: string, ...a: unknown[]) => be().call(m, a, caller, null);
  return {
    list: () => call('list'),
    create: ({ name }) => call('create', { name }),
    info: (id) => call('info', id),
    members: async (id) => ((await call('info', id)) as GroupInfo).members,
    invite: async (id, opts) => {
      const r = await call('invite', id, { days: opts?.days ?? 7, role: opts?.role ?? 'use' });
      return { link: r.link, expires: r.expires, qr: qrPath(r.code) };
    },
    invites: (id) => call('invites', id),
    uninvite: async (id, invite) => void (await call('uninvite', id, invite)),
    setRole: async (id, member, role) => void (await call('setRole', id, member, role)),
    join: (link) => call('join', link),
    rename: async (id, name) => void (await call('rename', id, name)),
    remove: async (id, member) => void (await call('remove', id, member)),
    leave: async (id) => void (await call('leave', id)),
  };
}

/** Every engine event this instance may hear (Hatch's own screens). */
export function onEngineEvent(fn: (e: EngineEvent) => void): () => void {
  return be().onEvent(fn);
}

/** Group events (members, who is online, joined, moved, the app): for useGroups / useGroup. */
export function onGroupEvent(fn: (e: EngineEvent) => void): () => void {
  return be().onEvent((e) => {
    if (e.type !== 'change' && e.group) fn(e);
  });
}

/** The status line for a group (design/COPY.md, group.status.*). */
export function groupStatus(info: GroupInfo | null, now = Date.now()): string {
  if (!info) return '';
  if (info.removed) return "You're no longer in this group";
  const total = info.members.length;
  if (total <= 1) return 'Just you so far';
  const { state, waiting = [] } = info.sync ?? {};
  const one = waiting.length === 1 ? (info.members.find((m) => m.id === waiting[0])?.name ?? null) : null;
  if (state === 'offline') return waiting.length ? "No connection. Your changes are safe on this phone and go out later." : 'No connection';
  if (state === 'receiving') return 'Catching up…';
  if (info.online > 1) return `${info.online} here now`;
  if (state === 'waiting') return one ? `Waiting for ${one}'s phone` : `Waiting for ${waiting.length} phones`;
  if (state === 'sent') return `Sent, not yet received by ${one ?? `${waiting.length} people`}`;
  if (state === 'current') return 'Up to date';
  if (info.lastSync) {
    const mins = Math.floor((now - info.lastSync) / 60000);
    if (mins < 1) return 'Up to date just now';
    if (mins < 60) return `Up to date ${mins} min ago`;
    const d = new Date(info.lastSync);
    return `Up to date ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  }
  return 'Only you are here now';
}

// ---- groups after a restore (Hatch's own screens only) ------------------------------

/**
 * Groups a restored phone is not back in yet (SPEC 13): it asks the others to let it
 * in as a new device, which needs one of their phones to be on.
 */
export const waitingGroups = {
  list: async (): Promise<{ id: string; name: string; appId: string }[]> => ((await be().call('waitingGroups', [], null, null)) as { id: string; name: string; appId: string }[] | null) ?? [],
  /** Nobody answers any more: a new group with what this phone had, to invite people to again. */
  startAgain: async (id: string): Promise<void> => void (await be().call('startGroupAgain', [id], null, null)),
};

// ---- the owner's devices (Hatch's own screens only) --------------------------------

export type Device = { id: string; name: string; me: boolean; online: boolean };

/**
 * The owner's devices that share the personal scope (SPEC 6.6). Hatch's own
 * screens only: apps cannot call these (the engine refuses them).
 */
export const devices = {
  list: async (): Promise<Device[]> => ((await be().call('devices', [], null, null)) as { devices: Device[] }).devices,
  /** A one-time code (10 minutes) the other device pastes or scans: "hatch-device:...". */
  invite: async (): Promise<{ code: string; qr: { path: string; size: number }; expires: number }> => {
    const r = await be().call('deviceInvite', [], null, null);
    return { code: r.code, expires: r.expires, qr: qrPath(r.code) };
  },
  /** This phone joins the owner's devices from a code made on one of them. Its own records are copied in. */
  join: async (code: string): Promise<Device[]> => ((await be().call('joinDevice', [code.trim()], null, null)) as { devices: Device[] }).devices,
  /** Takes a device out: the personal scope moves to new keys it does not get. */
  remove: async (id: string): Promise<void> => void (await be().call('removeDevice', [id], null, null)),
};

export type SyncServer = { use: 'hatch' | 'own' | 'off'; key: string | null; hatch: boolean; connected: boolean };
export type WaitingJoin = { name: string | null; group: string | null; link: string };

/** How this phone reaches friends' phones (SPEC 6.10). Hatch's own screens only. */
export const connection = {
  server: (): Promise<SyncServer> => be().call('getServer', [], null, null),
  /** Hatch's server, the person's own (its address), or none. */
  setServer: (use: SyncServer['use'], key?: string): Promise<SyncServer> => be().call('setServer', [{ use, key }], null, null),
  /** Text for a bug report: how this phone is connected, without names, keys, addresses or content. */
  report: async (): Promise<string> => ((await be().call('report', [], null, null)) as { text: string }).text,
  /** Group links this phone opened that nobody has answered yet. */
  joins: (): Promise<WaitingJoin[]> => be().call('joins', [], null, null),
  forgetJoin: async (link: string): Promise<void> => void (await be().call('forgetJoin', [link], null, null)),
};

/** Hatch's own collections catalog (personal scope, every app): names and field types, never values. */
export function catalog(): Promise<{ ns: string; c: string; fields: Record<string, string>; count: number; old?: string }[]> {
  return be().call('catalog', [], null, null);
}
