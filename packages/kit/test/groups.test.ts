// hatch.group and hatch.worker facades against a fake native module.
import { expect, test, mock } from 'bun:test';
mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
const g = await import('../src/groups');

function fakeNative() {
  const calls: { m: string; a: any[]; appId: string }[] = [];
  const subs = new Map<string, Set<(e: any) => void>>();
  const rows = new Map<string, any>();
  const info = { id: 'g'.repeat(64), name: 'Trip to Lisbon', appId: 'trip', appName: 'Trip', me: 'me1', creator: 'me1', members: [{ id: 'me1', name: 'Jorik', me: true, online: true, creator: true }], online: 1, lastSync: null, writable: true, removed: false };
  const n: g.BareNativeLike & { calls: typeof calls; emit(ev: string, e: any): void } = {
    calls,
    available: () => true,
    async groupCall(m, argsJson, appId) {
      const a = JSON.parse(argsJson);
      calls.push({ m, a, appId });
      switch (m) {
        case 'create':
          return JSON.stringify({ ...info, name: a[0].name });
        case 'info':
          return JSON.stringify(info);
        case 'list':
          return JSON.stringify([info]);
        case 'put':
          rows.set(`${a[1]}/${a[2]}`, { ...a[3], id: a[2], at: a[4], by: 'me1', first: 'me1' });
          return 'true';
        case 'query':
          return JSON.stringify([...rows.entries()].filter(([k]) => k.startsWith(a[1] + '/')).map(([, v]) => v));
        case 'invite':
          return JSON.stringify({ link: 'https://hatch.mempoolsurfer.com/j/abc#xyz', id: 'abc', expires: 1 });
        case 'filePut':
          return JSON.stringify({ core: 'c', blob: {}, size: 3, name: a[1].name, type: a[1].type, b64: a[1].base64 });
        case 'fileGet':
          return JSON.stringify({ path: '/data/x', size: 3 });
        default:
          return 'true';
      }
    },
    async workerStart() {
      return true;
    },
    workerSend(appId, json) {
      calls.push({ m: 'workerSend', a: [json], appId });
    },
    workerSendBytes(appId, b64, meta) {
      calls.push({ m: 'workerSendBytes', a: [b64, meta], appId });
    },
    workerStop() {},
    addListener(ev, fn) {
      if (!subs.has(ev)) subs.set(ev, new Set());
      subs.get(ev)!.add(fn);
      return { remove: () => subs.get(ev)!.delete(fn) };
    },
    emit(ev, e) {
      for (const f of subs.get(ev) ?? []) f(e);
    },
  };
  return n;
}

test('create, collection add/list, subscribe filters by group and collection', async () => {
  const n = fakeNative();
  g.setBareNative(n);
  const groups = g.appGroups('trip');
  const grp = await groups.create('Trip to Lisbon');
  expect(n.calls[0]).toEqual({ m: 'create', a: [{ name: 'Trip to Lisbon' }], appId: 'trip' });
  const ex = grp.collection<{ what: string; cents: number }>('expenses');
  const r = await ex.add({ what: 'Dinner', cents: 4200 }, { at: 5 });
  expect(r.by).toBe('me1');
  await ex.add({ what: 'Taxi', cents: 1500 }, { at: 1 });
  expect((await ex.list()).map((x) => x.what)).toEqual(['Taxi', 'Dinner']);
  let hits = 0;
  ex.subscribe(() => hits++);
  n.emit('onGroupEvent', { json: JSON.stringify({ type: 'change', group: grp.id, collection: 'expenses' }) });
  n.emit('onGroupEvent', { json: JSON.stringify({ type: 'change', group: grp.id, collection: 'other' }) });
  n.emit('onGroupEvent', { json: JSON.stringify({ type: 'change', group: 'x', collection: 'expenses' }) });
  expect(hits).toBe(1);
});

test('invite returns a link and a QR path; files go as base64 and come back as file URIs', async () => {
  const n = fakeNative();
  g.setBareNative(n);
  const grp = g.appGroups('trip').open('g'.repeat(64));
  const inv = await grp.invite();
  expect(inv.link).toContain('/j/abc#');
  expect(inv.qr.size).toBeGreaterThan(20);
  expect(inv.qr.path.startsWith('M')).toBe(true);
  const f: any = await grp.files.add(new Uint8Array([1, 2, 3]), { name: 'a.jpg', type: 'image/jpeg' });
  expect(f.b64).toBe('AQID');
  expect(await grp.files.uri(f)).toBe('file:///data/x');
});

test('record ids are checked before they reach the engine', async () => {
  g.setBareNative(fakeNative());
  const c = g.appGroups('trip').open('g'.repeat(64)).collection('things');
  await expect(c.add({}, { id: 'no spaces' })).rejects.toThrow('record id');
});

test('worker: messages and bytes both ways, filtered by app', async () => {
  const n = fakeNative();
  g.setBareNative(n);
  const w = g.appWorker('torrent');
  const got: unknown[] = [];
  const bytes: { bytes: Uint8Array; meta: Record<string, unknown> }[] = [];
  w.on('message', (m) => got.push(m));
  w.on('bytes', (b) => bytes.push(b));
  await w.start();
  w.send({ add: 'magnet:?xt=1' });
  w.sendBytes(new Uint8Array([255, 0, 7]), { name: 'x' });
  expect(n.calls.find((c) => c.m === 'workerSend')).toEqual({ m: 'workerSend', a: ['{"add":"magnet:?xt=1"}'], appId: 'torrent' });
  expect(n.calls.find((c) => c.m === 'workerSendBytes')!.a).toEqual(['/wAH', '{"name":"x"}']);
  n.emit('onWorkerMessage', { appId: 'torrent', json: '{"peers":3}' });
  n.emit('onWorkerMessage', { appId: 'other', json: '{"peers":9}' });
  n.emit('onWorkerBytes', { appId: 'torrent', base64: '/wAH', meta: '{"k":1}' });
  expect(got).toEqual([{ peers: 3 }]);
  expect([...bytes[0].bytes]).toEqual([255, 0, 7]);
  expect(bytes[0].meta).toEqual({ k: 1 });
});

test('status line', () => {
  const base = { id: 'x', name: 'n', appId: 'a', appName: null, me: 'm', creator: 'm', writable: true, removed: false, lastSync: null as number | null };
  const two = [
    { id: 'm', name: 'A', me: true, online: true, creator: true },
    { id: 'o', name: 'B', me: false, online: false, creator: false },
  ];
  expect(g.groupStatus({ ...base, members: two.slice(0, 1), online: 1 })).toBe('Just you so far');
  expect(g.groupStatus({ ...base, members: two, online: 2 })).toBe('2 of 2 here now');
  expect(g.groupStatus({ ...base, members: two, online: 1, lastSync: 1000 }, 1000 + 30_000)).toBe('Up to date just now');
  expect(g.groupStatus({ ...base, members: two, online: 1, lastSync: 1000 }, 1000 + 5 * 60_000)).toBe('Up to date 5 min ago');
  expect(g.groupStatus({ ...base, members: two, online: 1 })).toBe('Only you are here now');
});
