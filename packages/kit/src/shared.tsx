// State hooks (SPEC 6.6). useShared* is built on Yjs and is written to be
// synced across the owner's phones later; for now each app's Y.Doc is
// persisted locally as an append-only update log in Hatch's private storage
// (one base64 update per line), compacted when it grows. useStore is plain
// per-app key/value for things that belong to one phone.
import React, { createContext, useContext } from 'react';
import * as Y from 'yjs';
import { requireOptionalNativeModule } from 'expo';

type Native = {
  sharedLoad(appId: string): string[];
  sharedAppend(appId: string, update: string): void;
  sharedCompact(appId: string, state: string): void;
  storeRead(appId: string): string | null;
  storeWrite(appId: string, json: string): void;
};

let native: Native | null = requireOptionalNativeModule<Native>('HatchRuntime');

/** Tests (and the host, if it ever needs to) can swap the storage backend. */
export function __setStorage(n: Native | null) {
  native = n;
  docs.clear();
  stores.clear();
}

const AppIdContext = createContext<string | null>(null);

/** Set by the host around every mini-app. */
export function HatchAppProvider({ appId, children }: { appId: string; children: React.ReactNode }) {
  return <AppIdContext.Provider value={appId}>{children}</AppIdContext.Provider>;
}

/** The app id, or null outside a mini-app (the host's own chrome). */
export function useAppIdOrNull(): string | null {
  return useContext(AppIdContext);
}

export function useAppId(): string {
  const id = useContext(AppIdContext);
  if (!id) throw new Error('useShared and useStore only work inside a Hatch mini-app');
  return id;
}

// ---- base64 (no reliance on atob/btoa) --------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_REV = new Map([...B64].map((c, i) => [c, i]));

export function toBase64(u: Uint8Array): string {
  let s = '';
  let i = 0;
  for (; i + 2 < u.length; i += 3) {
    const n = (u[i] << 16) | (u[i + 1] << 8) | u[i + 2];
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < u.length) {
    const n = (u[i] << 16) | ((i + 1 < u.length ? u[i + 1] : 0) << 8);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : '=') + '=';
  }
  return s;
}

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64_REV.get(clean[i])! << 18) |
      (B64_REV.get(clean[i + 1])! << 12) |
      ((B64_REV.get(clean[i + 2]) ?? 0) << 6) |
      (B64_REV.get(clean[i + 3]) ?? 0);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

// ---- Y.Doc per app ------------------------------------------------------

// ---- scratch copies for self-tests (SPEC 4.4) -----------------------------
// A self-test runs an app under its own id ("<id>.selftest"). Its doc and
// store start from the real app's data, and writes stay in memory: a test
// tap on "Reset" must never touch the owner's data.
const scratch = new Map<string, string>(); // scratch id -> real app id

let scratchGen = 0;
const scratchGens = new Map<string, number>(); // scratch id -> copy number (hatch.data starts a fresh copy per number)

/** Makes `scratchId` a fresh in-memory copy of `realId`'s shared doc and store. */
export function markScratch(scratchId: string, realId: string) {
  dropScratch(scratchId);
  scratch.set(scratchId, realId);
  scratchGens.set(scratchId, ++scratchGen);
}

/** For hatch.data (data.ts): the real app behind a self-test id, and which fresh copy this is. */
export function scratchSource(id: string): { realId: string; gen: number } | null {
  const realId = scratch.get(id);
  return realId ? { realId, gen: scratchGens.get(id) ?? 0 } : null;
}

/** Forgets a scratch copy (the next read starts from the real data again). */
export function dropScratch(scratchId: string) {
  docs.get(scratchId)?.doc.destroy();
  docs.delete(scratchId);
  stores.delete(scratchId);
  scratch.delete(scratchId);
}

const COMPACT_AFTER = 200; // log lines
const LOAD = 'hatch:load';
const docs = new Map<string, { doc: Y.Doc; lines: number }>();

/** The app's own Y.Doc (also exposed as hatch.shared.doc()). */
export function appDoc(appId: string): Y.Doc {
  const have = docs.get(appId);
  if (have) return have.doc;
  const doc = new Y.Doc();
  const entry = { doc, lines: 0 };
  docs.set(appId, entry);
  const real = scratch.get(appId);
  let lines: string[] = [];
  try {
    lines = native?.sharedLoad(real ?? appId) ?? [];
  } catch {}
  for (const line of lines) {
    try {
      Y.applyUpdate(doc, fromBase64(line), LOAD);
    } catch {
      // A torn last line (power loss mid-write) is skipped; earlier updates still apply.
    }
  }
  entry.lines = lines.length;
  if (real) return doc; // scratch copy: writes stay in memory
  if (entry.lines > COMPACT_AFTER) compact(appId);
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === LOAD) return;
    try {
      native?.sharedAppend(appId, toBase64(update));
      entry.lines++;
      if (entry.lines > COMPACT_AFTER) compact(appId);
    } catch {}
  });
  return doc;
}

function compact(appId: string) {
  const e = docs.get(appId);
  if (!e) return;
  try {
    native?.sharedCompact(appId, toBase64(Y.encodeStateAsUpdate(e.doc)));
    e.lines = 1;
  } catch {}
}

/** Re-renders on every change `observe` reports; returns a change counter. */
function useDocRender(observe: (fn: () => void) => () => void): number {
  const [version, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => observe(bump), [observe]);
  return version;
}

type SetState<T> = (next: T | ((prev: T) => T)) => void;

/**
 * Like useState, but saved and shared across the owner's phones (once sync
 * ships). Values must be plain JSON (numbers, strings, booleans, arrays,
 * objects). Every app's keys are its own.
 */
export function useShared<T>(key: string, initial: T): [T, SetState<T>] {
  const appId = useAppId();
  const map = appDoc(appId).getMap<T>('shared');
  const observe = React.useCallback(
    (fn: () => void) => {
      const h = (e: Y.YMapEvent<T>) => e.keysChanged.has(key) && fn();
      map.observe(h);
      return () => map.unobserve(h);
    },
    [map, key]
  );
  useDocRender(observe);
  const value = map.has(key) ? (map.get(key) as T) : initial;
  const set: SetState<T> = React.useCallback(
    (next) => {
      const prev = map.has(key) ? (map.get(key) as T) : initial;
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      map.set(key, v);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, key]
  );
  return [value, set];
}

export type SharedList<T> = {
  items: T[];
  push: (...items: T[]) => void;
  insert: (index: number, ...items: T[]) => void;
  update: (index: number, item: T) => void;
  remove: (index: number, count?: number) => void;
  move: (from: number, to: number) => void;
  clear: () => void;
};

/** A list that merges edits from several phones item by item (add, tick, remove). */
export function useSharedList<T>(key: string): SharedList<T> {
  const appId = useAppId();
  const doc = appDoc(appId);
  const arr = doc.getArray<T>(`list:${key}`);
  const observe = React.useCallback(
    (fn: () => void) => {
      arr.observe(fn);
      return () => arr.unobserve(fn);
    },
    [arr]
  );
  const version = useDocRender(observe);
  return React.useMemo(() => {
    const items = arr.toArray();
    return {
      items,
      push: (...xs: T[]) => arr.push(xs),
      insert: (i: number, ...xs: T[]) => arr.insert(Math.max(0, Math.min(i, arr.length)), xs),
      update: (i: number, x: T) =>
        doc.transact(() => {
          if (i < 0 || i >= arr.length) return;
          arr.delete(i, 1);
          arr.insert(i, [x]);
        }),
      remove: (i: number, n = 1) => {
        if (i >= 0 && i < arr.length) arr.delete(i, Math.min(n, arr.length - i));
      },
      move: (from: number, to: number) =>
        doc.transact(() => {
          if (from < 0 || from >= arr.length) return;
          const x = arr.get(from);
          arr.delete(from, 1);
          arr.insert(Math.max(0, Math.min(to, arr.length)), [x]);
        }),
      clear: () => arr.length && arr.delete(0, arr.length),
    };
    // Re-created on every change (version) so `items` is fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arr, doc, version]);
}

/** Text that several phones can edit at once (notes). Returns [text, setText]. */
export function useSharedText(key: string): [string, (next: string) => void] {
  const appId = useAppId();
  const doc = appDoc(appId);
  const text = doc.getText(`text:${key}`);
  const observe = React.useCallback(
    (fn: () => void) => {
      text.observe(fn);
      return () => text.unobserve(fn);
    },
    [text]
  );
  useDocRender(observe);
  const set = React.useCallback(
    (next: string) => {
      // Apply only the changed middle, so concurrent edits elsewhere in the text merge.
      const prev = text.toString();
      if (prev === next) return;
      let a = 0;
      while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
      let b = 0;
      while (b < prev.length - a && b < next.length - a && prev[prev.length - 1 - b] === next[next.length - 1 - b]) b++;
      doc.transact(() => {
        if (prev.length - a - b > 0) text.delete(a, prev.length - a - b);
        if (next.length - a - b > 0) text.insert(a, next.slice(a, next.length - b));
      });
    },
    [doc, text]
  );
  return [text.toString(), set];
}

// ---- useStore: this phone only -----------------------------------------

type AppStore = {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  delete(key: string): void;
  all(): Record<string, unknown>;
  subscribe(f: () => void): () => void;
};
const stores = new Map<string, AppStore>();

/** Per-app key/value on this phone (also hatch.store). One object per app. */
export function appStore(appId: string): AppStore {
  const have = stores.get(appId);
  if (have) return have;
  let data: Record<string, unknown> = {};
  const real = scratch.get(appId);
  try {
    const raw = native?.storeRead(real ?? appId);
    if (raw) data = JSON.parse(raw);
  } catch {}
  const listeners = new Set<() => void>();
  const save = () => {
    try {
      if (!real) native?.storeWrite(appId, JSON.stringify(data));
    } catch {}
    listeners.forEach((f) => f());
  };
  const api: AppStore = {
    get: <T,>(key: string) => data[key] as T | undefined,
    set: (key, value) => {
      data[key] = value;
      save();
    },
    delete: (key) => {
      delete data[key];
      save();
    },
    all: () => ({ ...data }),
    subscribe: (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
  };
  stores.set(appId, api);
  return api;
}

/** Like useState, saved on this phone only (e.g. the last tab open here). */
export function useStore<T>(key: string, initial: T): [T, SetState<T>] {
  const appId = useAppId();
  const store = appStore(appId);
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => store.subscribe(bump), [store]);
  const v = store.get<T>(key);
  const value = v === undefined ? initial : v;
  const set: SetState<T> = React.useCallback(
    (next) => {
      const prev = store.get<T>(key);
      const cur = prev === undefined ? initial : prev;
      store.set(key, typeof next === 'function' ? (next as (p: T) => T)(cur) : next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appId, key]
  );
  return [value, set];
}
