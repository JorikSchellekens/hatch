// The personal data store (SPEC 6.7): typed collections shared across the
// owner's mini-apps ("water.glasses", "vaping.puffs"). Storage is native
// (HatchData: one append-only JSON-lines file per collection in Hatch's
// private storage); this file keeps each collection in memory, applies lines
// from the other React instance as they arrive, and checks access.
//
// Line format: {"meta":{"owner","created"}} first, then record versions
// {"id","at","app","v"} or deletes {"id","del":1}. The newest line for an id wins.
import React from 'react';
import { requireOptionalNativeModule } from 'expo';
import { scratchSource, useAppId } from './shared';

/** A stored record: your fields plus id, at (when it happened, ms) and app (which app wrote it). */
export type DataRecord<T> = T & { id: string; at: number; app: string };

export type DataQuery<T> = {
  /** Only records at or after this time (ms or Date). */
  since?: number | Date;
  /** Only records before this time (ms or Date). */
  until?: number | Date;
  /** Only records whose fields equal these values. */
  where?: Partial<T>;
  /** At most this many (after sorting). */
  limit?: number;
  /** Newest first (default: oldest first). */
  newestFirst?: boolean;
};

export type Collection<T> = {
  readonly name: string;
  /** Adds a record. `at` defaults to now. */
  add(value: T, opts?: { at?: number | Date }): Promise<DataRecord<T>>;
  /** Changes fields of a record (and its time with `at`). Resolves false if it is gone. */
  update(id: string, patch: Partial<T> & { at?: number | Date }): Promise<boolean>;
  /** Deletes a record. Resolves false if it was not there. */
  remove(id: string): Promise<boolean>;
  get(id: string): Promise<DataRecord<T> | null>;
  query(q?: DataQuery<T>): Promise<DataRecord<T>[]>;
  count(q?: DataQuery<T>): Promise<number>;
  /** Called after every change, from any app. Returns an unsubscribe function. */
  subscribe(fn: () => void): () => void;
};

export type CollectionInfo = { name: string; owner: string | null };

export type HatchData = {
  collection<T = Record<string, unknown>>(name: string): Collection<T>;
  /** Every collection on the phone and the app that owns it. */
  list(): Promise<CollectionInfo[]>;
  /** Start of today (local time), in ms. */
  today(): number;
  /** Start of the day `n` days ago (local time), in ms. daysAgo(0) = today(). */
  daysAgo(n: number): number;
};

/** What the host tells hatchd about a collection (never values or counts). */
export type CollectionShape = { name: string; owner: string | null; fields: Record<string, string> };

export type DataBackend = {
  list(): CollectionInfo[];
  owner(name: string): string | null;
  load(name: string): string[];
  /** Appends a line as appId; returns the collection's owner. */
  append(name: string, line: string, appId: string): string;
  requestAccess(appId: string, name: string): Promise<boolean>;
  /** Lines appended by another React instance. */
  onAppended?(fn: (e: { name: string; line: string; owner: string }) => void): () => void;
};

const NAME_RE = /^[a-z][a-z0-9_-]{0,31}(\.[a-z][a-z0-9_-]{0,31}){1,3}$/;

export function isCollectionName(name: string) {
  return NAME_RE.test(name);
}

/** In-memory backend: tests, and a phone whose Hatch build has no HatchData yet (nothing is kept). */
export function memoryDataBackend(disk: Map<string, string[]> = new Map()): DataBackend & { disk: Map<string, string[]> } {
  const owner = (name: string) => {
    const first = disk.get(name)?.[0];
    try {
      return first ? (JSON.parse(first).meta?.owner ?? null) : null;
    } catch {
      return null;
    }
  };
  return {
    disk,
    list: () => [...disk.keys()].sort().map((name) => ({ name, owner: owner(name) })),
    owner,
    load: (name) => [...(disk.get(name) ?? [])],
    append: (name, line, appId) => {
      const lines = disk.get(name) ?? [];
      if (!lines.length) lines.push(JSON.stringify({ meta: { owner: appId, created: Date.now() } }));
      lines.push(line);
      disk.set(name, lines);
      return owner(name) ?? appId;
    },
    requestAccess: async () => true,
  };
}

type NativeData = {
  list(): CollectionInfo[];
  owner(name: string): string | null;
  load(name: string): string[];
  append(name: string, line: string, appId: string): string;
  requestAccess(appId: string, name: string): Promise<boolean>;
  addListener(event: 'onDataAppended', fn: (e: { name: string; line: string; owner: string }) => void): { remove(): void };
};

function nativeBackend(): DataBackend | null {
  const n = requireOptionalNativeModule<NativeData>('HatchData');
  if (!n) return null;
  return {
    list: () => n.list(),
    owner: (name) => n.owner(name),
    load: (name) => n.load(name),
    append: (name, line, appId) => n.append(name, line, appId),
    requestAccess: (appId, name) => n.requestAccess(appId, name),
    onAppended: (fn) => {
      const sub = n.addListener('onDataAppended', fn);
      return () => sub.remove();
    },
  };
}

// ---- module state (one per JS runtime) ---------------------------------

type Stored = { id: string; at: number; app: string; v: Record<string, unknown> };
type Coll = { name: string; owner: string | null; recs: Map<string, Stored>; listeners: Set<() => void> };

/** A store: the person's real data, or a self-test's scratch copy of it. */
type Ctx = {
  backend: DataBackend;
  colls: Map<string, Coll>;
  /** appId|name pairs already checked (true answers only). */
  allowed: Set<string>;
  real: boolean;
};

const main: Ctx = { backend: nativeBackend() ?? memoryDataBackend(), colls: new Map(), allowed: new Set(), real: true };
let offRemote: (() => void) | null = null;
const facades = new Map<string, HatchData>();
const catalogListeners = new Set<() => void>();

function listenRemote() {
  offRemote?.();
  offRemote =
    main.backend.onAppended?.((e) => {
      const c = main.colls.get(e.name);
      if (c) {
        c.owner = e.owner ?? c.owner;
        applyLine(c, e.line);
        notify(c);
      }
      catalogListeners.forEach((f) => f());
    }) ?? null;
}
listenRemote();

/** Tests (and a host that needs it) can swap the storage. Clears every cached collection. */
export function __setDataStorage(b: DataBackend | null) {
  main.backend = b ?? nativeBackend() ?? memoryDataBackend();
  main.colls.clear();
  main.allowed.clear();
  facades.clear();
  listenRemote();
}

function applyLine(c: Coll, line: string) {
  let o: any;
  try {
    o = JSON.parse(line);
  } catch {
    return; // a torn line
  }
  if (!o || typeof o !== 'object') return;
  if (o.meta) {
    if (!c.owner && typeof o.meta.owner === 'string') c.owner = o.meta.owner;
    return;
  }
  if (typeof o.id !== 'string') return;
  if (o.del) c.recs.delete(o.id);
  else c.recs.set(o.id, { id: o.id, at: Number(o.at) || 0, app: String(o.app ?? ''), v: o.v && typeof o.v === 'object' ? o.v : {} });
}

function notify(c: Coll) {
  c.listeners.forEach((f) => {
    try {
      f();
    } catch {}
  });
}

function coll(ctx: Ctx, name: string): Coll {
  let c = ctx.colls.get(name);
  if (c) return c;
  c = { name, owner: null, recs: new Map(), listeners: new Set() };
  ctx.colls.set(name, c);
  for (const line of ctx.backend.load(name)) applyLine(c, line);
  return c;
}

// A Date that went through JSON (useCollection's query key) arrives as an ISO string.
const ms = (t: number | Date | string | undefined) => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : t);

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function toRecord<T>(s: Stored): DataRecord<T> {
  return { ...(s.v as T), id: s.id, at: s.at, app: s.app };
}

function matches(s: Stored, where: Record<string, unknown> | undefined) {
  if (!where) return true;
  for (const k of Object.keys(where)) {
    if (k === 'id' ? s.id !== where[k] : k === 'app' ? s.app !== where[k] : s.v[k] !== where[k]) return false;
  }
  return true;
}

export function runQuery<T>(c: { recs: Map<string, Stored> }, q: DataQuery<T> = {}): DataRecord<T>[] {
  const since = ms(q.since);
  const until = ms(q.until);
  let out = [...c.recs.values()].filter(
    (s) => (since == null || s.at >= since) && (until == null || s.at < until) && matches(s, q.where as Record<string, unknown>)
  );
  out.sort((a, b) => a.at - b.at);
  if (q.newestFirst) out.reverse();
  if (q.limit != null && q.limit >= 0) out = out.slice(0, q.limit);
  return out.map((s) => toRecord<T>(s));
}

function stripMeta(v: Record<string, unknown>) {
  const { id: _i, at: _a, app: _p, ...rest } = v;
  return rest;
}

/**
 * The data API for one app (the same object as hatch.data). A self-test
 * ("<id>.selftest", SPEC 4.4) gets a scratch copy: it reads the real records
 * and its writes stay in memory, so a test tap never touches the person's data.
 */
export function appData(appId: string): HatchData {
  const sc = scratchSource(appId);
  const key = sc ? `${appId}#${sc.gen}` : appId;
  const have = facades.get(key);
  if (have) return have;
  const api = sc ? facade(scratchCtx(sc.realId), sc.realId) : facade(main, appId);
  facades.set(key, api);
  return api;
}

/** Reads come from the real store; appends stay in memory; no asks (another app's collection is refused unless already allowed). */
function scratchCtx(realId: string): Ctx {
  const mem = memoryDataBackend();
  const owner = (name: string) => main.backend.owner(name) ?? mem.owner(name);
  const backend: DataBackend = {
    list: () => main.backend.list(),
    owner,
    load: (name) => {
      const o = owner(name);
      return o && o !== realId && !main.allowed.has(`${realId}|${name}`) ? [] : main.backend.load(name);
    },
    append: (name, line, appId) => {
      mem.append(name, line, appId);
      return owner(name) ?? appId;
    },
    requestAccess: async (appId, name) => {
      const o = owner(name);
      return !o || o === appId || main.allowed.has(`${appId}|${name}`);
    },
  };
  return { backend, colls: new Map(), allowed: new Set(), real: false };
}

function facade(ctx: Ctx, appId: string): HatchData {
  const ensure = async (name: string) => {
    if (!isCollectionName(name)) {
      throw new Error(`"${name}" is not a collection name. Use lowercase words joined by dots, like "water.glasses".`);
    }
    const key = `${appId}|${name}`;
    if (ctx.allowed.has(key)) return coll(ctx, name);
    if (!(await ctx.backend.requestAccess(appId, name))) {
      throw new Error(`Not allowed: the owner said no to this app using ${name}.`);
    }
    ctx.allowed.add(key);
    return coll(ctx, name);
  };

  const write = (c: Coll, line: object) => {
    const text = JSON.stringify(line);
    const isNew = !c.owner;
    c.owner = ctx.backend.append(c.name, text, appId);
    applyLine(c, text);
    notify(c);
    if (isNew && ctx.real) catalogListeners.forEach((f) => f());
  };

  const collection = <T,>(name: string): Collection<T> => ({
    name,
    add: async (value, opts) => {
      const c = await ensure(name);
      const s: Stored = { id: newId(), at: ms(opts?.at) ?? Date.now(), app: appId, v: stripMeta({ ...(value as object) }) };
      write(c, s);
      return toRecord<T>(s);
    },
    update: async (id, patch) => {
      const c = await ensure(name);
      const cur = c.recs.get(id);
      if (!cur) return false;
      const { at, ...rest } = patch as Record<string, unknown> & { at?: number | Date };
      write(c, { id, at: ms(at) ?? cur.at, app: cur.app, v: { ...cur.v, ...stripMeta(rest) } });
      return true;
    },
    remove: async (id) => {
      const c = await ensure(name);
      if (!c.recs.has(id)) return false;
      write(c, { id, del: 1 });
      return true;
    },
    get: async (id) => {
      const s = (await ensure(name)).recs.get(id);
      return s ? toRecord<T>(s) : null;
    },
    query: async (q) => runQuery<T>(await ensure(name), q),
    count: async (q) => runQuery<T>(await ensure(name), q).length,
    subscribe: (fn) => {
      let off = false;
      let c: Coll | null = null;
      ensure(name)
        .then((got) => {
          if (off) return;
          c = got;
          c.listeners.add(fn);
        })
        .catch(() => {});
      return () => {
        off = true;
        c?.listeners.delete(fn);
      };
    },
  });

  const api: HatchData = {
    collection,
    list: async () => ctx.backend.list(),
    today: () => startOfDay(Date.now()),
    daysAgo: (n: number) => {
      const d = new Date(startOfDay(Date.now()));
      d.setDate(d.getDate() - n);
      return d.getTime();
    },
  };
  return api;
}

function startOfDay(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// ---- for the host: what hatchd tells Claude -----------------------------

function typeOf(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return 'array';
  return typeof v === 'object' ? 'object' : typeof v;
}

/** Name, owner and field types of every collection (the newest 50 records are sampled). Host only. */
export function dataCatalog(): CollectionShape[] {
  return main.backend.list().map(({ name, owner }) => {
    const c = coll(main, name);
    const sample = runQuery(c, { newestFirst: true, limit: 50 });
    const seen = new Map<string, Set<string>>();
    for (const r of sample) {
      for (const [k, v] of Object.entries(r)) {
        if (k === 'id' || k === 'at' || k === 'app') continue;
        const t = typeOf(v);
        if (!t) continue;
        if (!seen.has(k)) seen.set(k, new Set());
        seen.get(k)!.add(t);
      }
    }
    const fields: Record<string, string> = {};
    for (const [k, ts] of seen) fields[k] = [...ts].sort().join(' | ');
    return { name, owner: owner ?? c.owner, fields };
  });
}

/** Called when a collection is created (here or in the other instance). Host only. */
export function onDataCatalogChange(fn: () => void) {
  catalogListeners.add(fn);
  return () => {
    catalogListeners.delete(fn);
  };
}

// ---- kit hook -----------------------------------------------------------

/**
 * Records of a collection, live: re-renders when any app changes it.
 * `records` is empty until `ready`. `error` is set if the owner said no.
 */
export function useCollection<T = Record<string, unknown>>(
  name: string,
  query?: DataQuery<T>
): {
  records: DataRecord<T>[];
  ready: boolean;
  error: string | null;
  add: Collection<T>['add'];
  update: Collection<T>['update'];
  remove: Collection<T>['remove'];
} {
  const appId = useAppId();
  const col = React.useMemo(() => appData(appId).collection<T>(name), [appId, name]);
  const [state, setState] = React.useState<{ records: DataRecord<T>[]; ready: boolean; error: string | null }>({ records: [], ready: false, error: null });
  const key = JSON.stringify(query ?? {});
  React.useEffect(() => {
    let live = true;
    const q = JSON.parse(key) as DataQuery<T>;
    const load = () =>
      col.query(q).then(
        (records) => live && setState({ records, ready: true, error: null }),
        (e) => live && setState({ records: [], ready: true, error: String(e?.message ?? e) })
      );
    load();
    const off = col.subscribe(load);
    return () => {
      live = false;
      off();
    };
  }, [col, key]);
  return { ...state, add: col.add, update: col.update, remove: col.remove };
}
