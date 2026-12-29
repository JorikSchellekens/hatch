// The kit's data cache (records.ts) against a fake engine with the same call
// shapes as packages/bare (put, update, del, get, records, totals, events).
import { expect, test, mock } from 'bun:test';
mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
const r = await import('../src/records');
const app = await import('../src/app');

type Rec = { v: Record<string, unknown>; at: number; by: string };
const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** An in-memory engine: one map per scope/ns/collection, change events after writes, optional latency. */
function fakeEngine({ latency = 0, device = 'dev1' } = {}) {
  const store = new Map<string, Map<string, Rec>>();
  const listeners = new Set<(e: any) => void>();
  const calls: { m: string; a: any; appId: string | null; ns: string | null }[] = [];
  let fail = false;
  const key = (o: any, ns: string) => `${o.scope ?? 'personal'}|${o.scope && o.scope !== 'personal' ? '_' : ns}|${o.c}`;
  const shape = (id: string, x: Rec) => ({ ...x.v, id, at: x.at, by: x.by });
  const emit = (e: any) => setTimeout(() => listeners.forEach((f) => f(e)), 0);
  const be: import('../src/records').Backend & { calls: typeof calls; failNext(): void; store: typeof store; remote(o: any): void } = {
    calls,
    store,
    failNext: () => (fail = true),
    /** A write from another device. */
    remote(o: any) {
      const k = key(o, o.ns);
      if (!store.has(k)) store.set(k, new Map());
      store.get(k)!.set(o.id, { v: o.v, at: o.at ?? Date.now(), by: 'dev2' });
      emit({ type: 'change', scope: o.scope ?? 'personal', ns: o.scope && o.scope !== 'personal' ? '_' : o.ns, collection: o.c });
    },
    async call(m, args, appId, ns) {
      const a = args[0] as any;
      calls.push({ m, a, appId, ns });
      if (latency) await sleep(latency);
      if (m === 'hello') return { device };
      if (fail) {
        fail = false;
        throw new Error('engine said no');
      }
      const space = ns ?? appId!;
      const k = key(a, space);
      if (!store.has(k)) store.set(k, new Map());
      const col = store.get(k)!;
      const changed = () => emit({ type: 'change', scope: a.scope ?? 'personal', ns: a.scope && a.scope !== 'personal' ? '_' : space, collection: a.c });
      switch (m) {
        case 'put':
          col.set(a.id, { v: a.v, at: a.at, by: device });
          changed();
          return shape(a.id, col.get(a.id)!);
        case 'update': {
          const old = col.get(a.id);
          if (!old) return null;
          const v: any = { ...old.v, ...a.v };
          for (const f of Object.keys(v)) if (v[f] === null) delete v[f];
          col.set(a.id, { ...old, v, at: a.at ?? old.at });
          changed();
          return shape(a.id, col.get(a.id)!);
        }
        case 'del':
          if (!col.delete(a.id)) return false;
          changed();
          return true;
        case 'get':
          return col.has(a.id) ? shape(a.id, col.get(a.id)!) : null;
        case 'records': {
          const order = a.order ?? 'newest';
          let all = [...col.entries()].map(([id, x]) => shape(id, x)).filter((x) => !a.prefix || x.id.startsWith(a.prefix));
          all.sort((x, y) => (order === 'id' ? (x.id < y.id ? -1 : 1) : (x.at - y.at || (x.id < y.id ? -1 : 1)) * (order === 'newest' ? -1 : 1)));
          const limit = a.limit ?? 50;
          return { items: all.slice(0, limit), next: all.length > limit ? 'more' : null };
        }
        case 'totals': {
          const rows = [...col.values()].filter((x) => (a.since == null || x.at >= a.since) && (a.until == null || x.at <= a.until));
          const sum: Record<string, number> = {};
          for (const x of rows) for (const [f, n] of Object.entries(x.v)) if (typeof n === 'number') sum[f] = (sum[f] ?? 0) + n;
          return { count: rows.length, sum, capped: false };
        }
      }
      throw new Error('unknown ' + m);
    },
    onEvent(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async requestAccess(appId, owner) {
      return owner === 'water' && appId === 'report';
    },
  };
  return be;
}

test('add shows in a watched list at once, then the engine confirms it', async () => {
  const e = fakeEngine({ latency: 20 });
  r.setBackend(e);
  const w = r.watchList('water', null, 'glasses', {});
  let fired = 0;
  w.subscribe(() => fired++);
  while (!w.state().ready) await sleep(1);
  const db = r.data('water');
  const p = db.add('glasses', { ml: 250 });
  // Before the engine answered: already there.
  expect(w.state().items.map((x: any) => x.ml)).toEqual([250]);
  const rec = await p;
  expect(rec.id).toMatch(/^[0-9a-z]{16}$/);
  expect(w.state().items.map((x: any) => x.id)).toEqual([rec.id]);
  expect(fired).toBeGreaterThan(1);
  expect(e.calls.find((c) => c.m === 'put')!.appId).toBe('water');
});

test('a failed write is taken back and rejects', async () => {
  const e = fakeEngine();
  r.setBackend(e);
  const w = r.watchList('water', null, 'glasses', {});
  w.subscribe(() => {});
  while (!w.state().ready) await sleep(1);
  e.failNext();
  await expect(r.data('water').add('glasses', { ml: 1 })).rejects.toThrow(/engine said no/);
  expect(w.state().items).toEqual([]);
});

test('update merges fields optimistically; del removes; newest first by at', async () => {
  const e = fakeEngine({ latency: 5 });
  r.setBackend(e);
  const db = r.data('notes');
  const a = await db.put('notes', 'a', { title: 'A', pinned: true }, { at: 1 });
  await db.put('notes', 'b', { title: 'B' }, { at: 2 });
  const w = r.watchList('notes', null, 'notes', {});
  w.subscribe(() => {});
  while (!w.state().ready) await sleep(1);
  expect(w.state().items.map((x: any) => x.id)).toEqual(['b', 'a']);
  const u = db.update('notes', 'a', { pinned: null, body: 'hi' });
  expect(w.state().items.find((x: any) => x.id === 'a')).toMatchObject({ title: 'A', body: 'hi' });
  expect('pinned' in w.state().items.find((x: any) => x.id === 'a')!).toBe(false);
  await u;
  const d = db.del('notes', 'b');
  expect(w.state().items.map((x: any) => x.id)).toEqual(['a']);
  expect(await d).toBe(true);
  expect(a.at).toBe(1);
});

test('a write from another device reloads the watched list and totals', async () => {
  const e = fakeEngine();
  r.setBackend(e);
  const w = r.watchList('chat', 'g1', 'messages', { order: 'oldest' });
  w.subscribe(() => {});
  const t = r.watchTotals('chat', 'g1', 'messages', {});
  t.subscribe(() => {});
  while (!w.state().ready) await sleep(1);
  e.remote({ scope: 'g1', c: 'messages', id: 'm1', v: { text: 'hi', n: 2 }, at: 5 });
  for (let i = 0; i < 50 && w.state().items.length === 0; i++) await sleep(2);
  expect(w.state().items[0]).toMatchObject({ text: 'hi', by: 'dev2' });
  for (let i = 0; i < 50 && t.state().value?.count !== 1; i++) await sleep(2);
  expect(t.state().value).toMatchObject({ count: 1, sum: { n: 2 } });
  // Group writes go to the group scope, and personal ones do not see them.
  const personal = r.watchList('chat', null, 'messages', {});
  personal.subscribe(() => {});
  while (!personal.state().ready) await sleep(1);
  expect(personal.state().items).toEqual([]);
});

test('self-test: reads come from the real app, writes stay in memory', async () => {
  const e = fakeEngine();
  r.setBackend(e);
  await r.data('water').put('glasses', 'g1', { ml: 250 });
  app.markScratch('water.selftest', 'water');
  const db = r.data('water.selftest');
  expect(await db.get('glasses', 'g1')).toMatchObject({ ml: 250 });
  await db.add('glasses', { ml: 999 });
  await db.del('glasses', 'g1');
  expect(e.calls.filter((c) => c.m === 'put').length).toBe(1);
  expect(e.calls.some((c) => c.m === 'del')).toBe(false);
  expect(e.calls.filter((c) => c.m === 'get').every((c) => c.appId === 'water')).toBe(true);
  app.dropScratch('water.selftest');
  expect(await r.data('water').get('glasses', 'g1')).toMatchObject({ ml: 250 });
});

test("another app's records: asked once, then read through ns", async () => {
  const e = fakeEngine();
  r.setBackend(e);
  await r.data('water').put('glasses', 'g1', { ml: 250 });
  expect(await r.data('report', { app: 'water' }).get('glasses', 'g1')).toMatchObject({ ml: 250 });
  expect(e.calls.at(-1)).toMatchObject({ appId: 'report', ns: 'water' });
  await expect(r.data('report', { app: 'vaping' }).get('puffs', 'x')).rejects.toThrow(/Not allowed/);
});

test('bad names fail fast', async () => {
  r.setBackend(fakeEngine());
  expect(() => r.data('a').put('my collection', 'x', {})).toThrow(/collection name/);
  expect(() => r.data('a').put('notes', 'bad id!', {})).toThrow(/record id/);
});

test('timing: write then read through the kit (fake engine, no latency; kit overhead only)', async () => {
  const e = fakeEngine();
  r.setBackend(e);
  const w = r.watchList('log', null, 'entries', { limit: 50 });
  w.subscribe(() => {});
  while (!w.state().ready) await sleep(1);
  const db = r.data('log');
  const visible: number[] = [];
  const confirmed: number[] = [];
  for (let i = 0; i < 300; i++) {
    const t0 = performance.now();
    const p = db.add('entries', { n: i });
    w.state(); // what the screen reads on the next render
    visible.push(performance.now() - t0);
    await p;
    confirmed.push(performance.now() - t0);
  }
  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log(`  kit: write visible in the list ${med(visible).toFixed(3)} ms median; confirmed ${med(confirmed).toFixed(3)} ms median (n=300, fake engine, Mac)`);
  expect(w.state().items.length).toBeGreaterThanOrEqual(50);
});

// ---- a group's line (design/COPY.md group.status.*): only what the phone knows ----

const now = 1_800_000_000_000;
const person = (id: string, name: string, online = false) => ({ id, name, me: id === 'me', online: online || id === 'me', creator: id === 'me', role: 'use' as const, invitedBy: null });
const statusOf = (sync: import('../src/records').GroupSync | null, more: Partial<import('../src/records').GroupInfo> = {}) =>
  ({ id: 'g', name: 'Flat 3', members: [person('me', 'Jo'), person('a', 'Anna'), person('b', 'Ben')], online: 1, lastSync: now - 300_000, removed: false, sync, ...more }) as import('../src/records').GroupInfo;

test('one person, or more, by name or number', () => {
  expect(r.groupStatus(statusOf({ state: 'waiting', waiting: ['a'] }), now)).toBe("Waiting for Anna's phone");
  expect(r.groupStatus(statusOf({ state: 'waiting', waiting: ['a', 'b'] }), now)).toBe('Waiting for 2 phones');
  expect(r.groupStatus(statusOf({ state: 'sent', waiting: ['b'] }), now)).toBe('Sent, not yet received by Ben');
  expect(r.groupStatus(statusOf({ state: 'sent', waiting: ['a', 'b'] }), now)).toBe('Sent, not yet received by 2 people');
});

test('no connection comes before who is here; what is known to be done is said as done', () => {
  expect(r.groupStatus(statusOf({ state: 'offline', waiting: [] }), now)).toBe('No connection');
  expect(r.groupStatus(statusOf({ state: 'offline', waiting: ['a'] }), now)).toBe("No connection. Your changes are safe on this phone and go out later.");
  expect(r.groupStatus(statusOf({ state: 'receiving', waiting: [] }), now)).toBe('Catching up…');
  expect(r.groupStatus(statusOf({ state: 'sent', waiting: ['b'] }, { online: 2 }), now)).toBe('2 of 3 here now');
  expect(r.groupStatus(statusOf({ state: 'current', waiting: [] }), now)).toBe('Up to date');
});

test('nobody to ask, or a phone whose engine does not say: when it last heard something', () => {
  for (const sync of [{ state: 'unknown' as const, waiting: [] }, null]) expect(r.groupStatus(statusOf(sync), now)).toBe('Up to date 5 min ago');
  expect(r.groupStatus(statusOf(null, { members: [person('me', 'Jo')] }), now)).toBe('Just you so far');
});
