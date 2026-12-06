// The personal data store (SPEC 6.7) against an in-memory backend.
import { expect, test, mock } from 'bun:test';
mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
const data = await import('../src/data');

type Glass = { ml: number; kind?: string };

function fresh() {
  const be = data.memoryDataBackend();
  data.__setDataStorage(be);
  return be;
}

test('add, query, count, update, remove', async () => {
  fresh();
  const glasses = data.appData('water').collection<Glass>('water.glasses');
  const a = await glasses.add({ ml: 250 }, { at: 1000 });
  const b = await glasses.add({ ml: 500, kind: 'tea' }, { at: 3000 });
  await glasses.add({ ml: 330 }, { at: 2000 });
  expect(a.app).toBe('water');
  expect(typeof a.id).toBe('string');
  expect((await glasses.query()).map((r) => r.ml)).toEqual([250, 330, 500]);
  expect((await glasses.query({ newestFirst: true, limit: 2 })).map((r) => r.ml)).toEqual([500, 330]);
  expect(await glasses.count({ since: 2000 })).toBe(2);
  expect(await glasses.count({ until: 2000 })).toBe(1);
  expect(await glasses.count({ where: { kind: 'tea' } })).toBe(1);
  expect(await glasses.update(b.id, { ml: 400 })).toBe(true);
  expect((await glasses.get(b.id))?.ml).toBe(400);
  expect((await glasses.get(b.id))?.kind).toBe('tea');
  expect(await glasses.remove(a.id)).toBe(true);
  expect(await glasses.remove(a.id)).toBe(false);
  expect(await glasses.count()).toBe(2);
});

test('records survive a restart (lines on disk), and the first writer owns the collection', async () => {
  const be = fresh();
  const glasses = data.appData('water').collection<Glass>('water.glasses');
  const r = await glasses.add({ ml: 250 });
  await glasses.update(r.id, { ml: 300 });
  await glasses.add({ ml: 100 });
  // "restart": new module state, same disk
  data.__setDataStorage(data.memoryDataBackend(be.disk));
  const again = data.appData('water').collection<Glass>('water.glasses');
  expect((await again.query()).map((x) => x.ml)).toEqual([300, 100]);
  expect(await data.appData('other').list()).toEqual([{ name: 'water.glasses', owner: 'water' }]);
  // A torn last line is skipped.
  be.disk.get('water.glasses')!.push('{"id":"x","at":');
  data.__setDataStorage(data.memoryDataBackend(be.disk));
  expect(await data.appData('water').collection('water.glasses').count()).toBe(2);
});

test('another app asks before using a collection; no means the call rejects', async () => {
  const be = fresh();
  await data.appData('water').collection<Glass>('water.glasses').add({ ml: 250 });
  const asked: string[] = [];
  let answer = false;
  data.__setDataStorage({
    ...data.memoryDataBackend(be.disk),
    requestAccess: async (appId, name) => {
      const owner = be.disk.get(name) ? JSON.parse(be.disk.get(name)![0]).meta.owner : null;
      if (!owner || owner === appId) return true;
      asked.push(`${appId}->${name}`);
      return answer;
    },
  });
  const report = data.appData('report').collection<Glass>('water.glasses');
  await expect(report.query()).rejects.toThrow(/Not allowed/);
  answer = true;
  expect(await report.count()).toBe(1);
  // Asked once per app and collection while allowed.
  await report.count();
  expect(asked).toEqual(['report->water.glasses', 'report->water.glasses']);
  // Its own new collection needs no ask.
  await data.appData('report').collection('report.views').add({ n: 1 });
  expect(asked.length).toBe(2);
});

test('lines from the other React instance apply live', async () => {
  const disk = new Map<string, string[]>();
  let push: ((e: { name: string; line: string; owner: string }) => void) | null = null;
  data.__setDataStorage({
    ...data.memoryDataBackend(disk),
    onAppended: (fn) => {
      push = fn;
      return () => (push = null);
    },
  });
  const glasses = data.appData('water').collection<Glass>('water.glasses');
  await glasses.add({ ml: 1 });
  let calls = 0;
  glasses.subscribe(() => calls++);
  await new Promise((r) => setTimeout(r, 0));
  const line = JSON.stringify({ id: 'remote1', at: Date.now(), app: 'home', v: { ml: 2 } });
  disk.get('water.glasses')!.push(line);
  push!({ name: 'water.glasses', line, owner: 'water' });
  expect(calls).toBe(1);
  expect((await glasses.query()).map((r) => r.ml)).toEqual([1, 2]);
  push!({ name: 'water.glasses', line: JSON.stringify({ id: 'remote1', del: 1 }), owner: 'water' });
  expect(await glasses.count()).toBe(1);
});

test('bad names are refused with a plain message', async () => {
  fresh();
  await expect(data.appData('a').collection('Water Glasses').add({})).rejects.toThrow(/lowercase words joined by dots/);
  await expect(data.appData('a').collection('glasses').add({})).rejects.toThrow(/water.glasses/);
  expect(data.isCollectionName('vaping.puffs')).toBe(true);
});

test('catalog: names, owners and field types, never values', async () => {
  fresh();
  await data.appData('water').collection('water.glasses').add({ ml: 250, kind: 'tea' });
  await data.appData('water').collection('water.glasses').add({ ml: 300, cold: true });
  await data.appData('vaping').collection('vaping.puffs').add({ strength: 3 });
  const cat = data.dataCatalog();
  expect(cat).toEqual([
    { name: 'vaping.puffs', owner: 'vaping', fields: { strength: 'number' } },
    { name: 'water.glasses', owner: 'water', fields: { cold: 'boolean', kind: 'string', ml: 'number' } },
  ].map((c) => ({ ...c, fields: expect.objectContaining(c.fields) })) as any);
  expect(JSON.stringify(cat)).not.toContain('tea');
});

test('today and daysAgo are local midnights', () => {
  fresh();
  const d = data.appData('x');
  const t = new Date(d.today());
  expect([t.getHours(), t.getMinutes(), t.getSeconds()]).toEqual([0, 0, 0]);
  expect(d.daysAgo(0)).toBe(d.today());
  expect(d.daysAgo(7)).toBeLessThan(d.today());
});

test('speed with 10 000 records (measured on the Mac, not a target)', async () => {
  const be = fresh();
  const c = data.appData('water').collection<Glass>('water.glasses');
  for (let i = 0; i < 10000; i++) await c.add({ ml: i }, { at: i * 60000 });
  const t0 = performance.now();
  const n = await c.count({ since: 5000 * 60000 });
  const q = performance.now() - t0;
  data.__setDataStorage(data.memoryDataBackend(be.disk));
  const t1 = performance.now();
  const n2 = await data.appData('water').collection('water.glasses').count();
  const load = performance.now() - t1;
  expect(n).toBe(5000);
  expect(n2).toBe(10000);
  console.log(`10000 records: count ${q.toFixed(1)} ms, load from lines ${load.toFixed(1)} ms (bun; Hermes on the S23 needs measuring)`);
});

test('a self-test gets a scratch copy: real records in, writes stay in memory, no asks', async () => {
  const be = fresh();
  const shared = await import('../src/shared');
  await data.appData('water').collection<Glass>('water.glasses').add({ ml: 250 });
  await data.appData('vaping').collection('vaping.puffs').add({ n: 1 });
  let asks = 0;
  data.__setDataStorage({ ...data.memoryDataBackend(be.disk), requestAccess: async (a, n) => (asks++, !be.disk.get(n) || JSON.parse(be.disk.get(n)![0]).meta.owner === a) });
  shared.markScratch('water.selftest', 'water');
  const test = data.appData('water.selftest').collection<Glass>('water.glasses');
  expect(await test.count()).toBe(1);
  await test.add({ ml: 999 });
  expect(await test.count()).toBe(2);
  expect(await data.appData('water').collection<Glass>('water.glasses').count()).toBe(1);
  expect(be.disk.get('water.glasses')!.join('')).not.toContain('"ml":999');
  await expect(data.appData('water.selftest').collection('vaping.puffs').query()).rejects.toThrow(/Not allowed/);
  expect(asks).toBe(1); // only the real app's own first use above; the self-test never asks
  // A new test run starts from the real data again.
  shared.markScratch('water.selftest', 'water');
  expect(await data.appData('water.selftest').collection('water.glasses').count()).toBe(1);
  shared.dropScratch('water.selftest');
});
