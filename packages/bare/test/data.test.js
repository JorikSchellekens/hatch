// The one data layer (SPEC 6.6): records in the personal scope and in groups,
// pages and totals that never scan, the owner's devices pairing into one
// personal scope, many groups per app, and the engine's housekeeping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setup, until, groupOf } from './helpers.js';
import { cleanLogs } from '../src/engine.js';
import { route } from '../src/route.js';

const P = { scope: 'personal', ns: 'water' };
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];

test('records: put, update merges fields, del, get, pages by time and by id', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  for (let i = 0; i < 120; i++) await a.put({ ...P, c: 'glasses', id: 'g' + String(i).padStart(3, '0'), v: { ml: 250, kind: i % 2 ? 'tea' : 'water' }, at: 1000 + i });
  const first = await a.records({ ...P, c: 'glasses', limit: 50 });
  assert.equal(first.items.length, 50);
  assert.equal(first.items[0].id, 'g119', 'newest first by default');
  assert.ok(first.next);
  const second = await a.records({ ...P, c: 'glasses', limit: 50, after: first.next });
  assert.equal(second.items[0].id, 'g069');
  const third = await a.records({ ...P, c: 'glasses', limit: 50, after: second.next });
  assert.equal(third.items.length, 20);
  assert.equal(third.next, null);
  const oldest = await a.records({ ...P, c: 'glasses', order: 'oldest', limit: 3 });
  assert.deepEqual(oldest.items.map((r) => r.id), ['g000', 'g001', 'g002']);
  const byId = await a.records({ ...P, c: 'glasses', order: 'id', prefix: 'g11', limit: 50 });
  assert.deepEqual(byId.items.map((r) => r.id), ['g110', 'g111', 'g112', 'g113', 'g114', 'g115', 'g116', 'g117', 'g118', 'g119']);
  // update merges, null deletes a field, at moves the record in time order
  const up = await a.update({ ...P, c: 'glasses', id: 'g000', v: { kind: null, note: 'lunch' }, at: 5000 });
  assert.deepEqual([up.ml, up.kind, up.note, up.at], [250, undefined, 'lunch', 5000]);
  assert.equal((await a.records({ ...P, c: 'glasses', limit: 1 })).items[0].id, 'g000');
  assert.equal(await a.update({ ...P, c: 'glasses', id: 'nope', v: { ml: 1 } }), null);
  assert.equal(await a.del({ ...P, c: 'glasses', id: 'g001' }), true);
  assert.equal(await a.get({ ...P, c: 'glasses', id: 'g001' }), null);
  assert.equal(await a.del({ ...P, c: 'glasses', id: 'g001' }), false);
  assert.equal((await a.records({ ...P, c: 'glasses', order: 'oldest', limit: 2 })).items[0].id, 'g002', 'the time key went with it');
  const r = await a.get({ ...P, c: 'glasses', id: 'g002' });
  assert.equal(r.by, a.device);
  await assert.rejects(a.put({ ...P, c: 'bad/name', id: 'x', v: {} }), /collection/);
  await assert.rejects(a.put({ ...P, c: 'x', id: 'x', v: { big: 'y'.repeat(70000) } }), (e) => e.code === 'TOO_BIG');
});

test('totals: kept by the engine, and over a time window without a scan', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  const day = 86400000;
  for (let i = 0; i < 30; i++) await a.put({ ...P, c: 'glasses', id: 'd' + i, v: { ml: 100 + i, cold: i % 3 === 0 }, at: i * day + 1 });
  let tot = await a.totals({ ...P, c: 'glasses' });
  assert.equal(tot.count, 30);
  assert.equal(tot.sum.ml, 30 * 100 + (29 * 30) / 2);
  await a.update({ ...P, c: 'glasses', id: 'd0', v: { ml: 1000 } });
  await a.del({ ...P, c: 'glasses', id: 'd1' });
  tot = await a.totals({ ...P, c: 'glasses' });
  assert.equal(tot.count, 29);
  assert.equal(tot.sum.ml, 30 * 100 + (29 * 30) / 2 - 100 + 1000 - 101);
  const week = await a.totals({ ...P, c: 'glasses', since: 23 * day, until: 29 * day + 1 });
  assert.equal(week.count, 7);
  assert.equal(week.sum.ml, [123, 124, 125, 126, 127, 128, 129].reduce((x, y) => x + y));
  const cold = await a.totals({ ...P, c: 'glasses', since: 0, where: { cold: true } });
  assert.equal(cold.count, 10, 'd0 d3 d6 ... d27');
  const cat = await a.catalog();
  assert.deepEqual(cat, [{ ns: 'water', c: 'glasses', fields: { ml: 'number', cold: 'boolean' }, count: 29 }]);
  // Timing on this machine (not the phone): a stored total and a 7-day window.
  const ts = [];
  const tw = [];
  for (let i = 0; i < 50; i++) {
    let t0 = performance.now();
    await a.totals({ ...P, c: 'glasses' });
    ts.push(performance.now() - t0);
    t0 = performance.now();
    await a.totals({ ...P, c: 'glasses', since: 23 * day });
    tw.push(performance.now() - t0);
  }
  console.log(`  totals: stored ${median(ts).toFixed(2)} ms median, 7-day window ${median(tw).toFixed(2)} ms median (Mac, in process)`);
});

test('write then read in the engine, in process (Mac numbers, not the phone)', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  const lat = [];
  for (let i = 0; i < 200; i++) {
    const t0 = performance.now();
    await a.put({ ...P, c: 'log', id: 'e' + i, v: { n: i, note: 'water log entry, glass with lunch' } });
    const got = await a.get({ ...P, c: 'log', id: 'e' + i });
    lat.push(performance.now() - t0);
    assert.equal(got.n, i);
  }
  const page = [];
  for (let i = 0; i < 50; i++) {
    const t0 = performance.now();
    await a.records({ ...P, c: 'log', limit: 50 });
    page.push(performance.now() - t0);
  }
  console.log(`  put until readable: ${median(lat).toFixed(2)} ms median, ${p95(lat).toFixed(2)} ms p95 (n=200); first page of 50: ${median(page).toFixed(2)} ms median`);
});

test('apps reach only their own namespace; another app needs ns from native', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  await route(a, { m: 'put', as: 'water', a: [{ c: 'glasses', id: 'x', v: { ml: 1 } }] });
  await route(a, { m: 'put', as: 'vaping', a: [{ c: 'glasses', id: 'x', v: { ml: 2 } }] });
  assert.equal((await route(a, { m: 'get', as: 'water', a: [{ c: 'glasses', id: 'x' }] })).ml, 1);
  assert.equal((await route(a, { m: 'get', as: 'vaping', a: [{ c: 'glasses', id: 'x' }] })).ml, 2);
  // An app naming another namespace in its arguments is ignored: `as` decides.
  assert.equal((await route(a, { m: 'get', as: 'vaping', a: [{ ns: 'water', c: 'glasses', id: 'x' }] })).ml, 2);
  // Native sets `ns` after the owner allowed it.
  assert.equal((await route(a, { m: 'get', as: 'report', ns: 'water', a: [{ c: 'glasses', id: 'x' }] })).ml, 1);
  await assert.rejects(route(a, { m: 'deviceInvite', as: 'water', a: [] }), /cannot call deviceInvite/);
  await assert.rejects(route(a, { m: 'joinDevice', as: 'water', a: ['x'] }), /cannot call joinDevice/);
  const g = await route(a, { m: 'create', as: 'chat', a: [{ name: 'Friends' }] });
  await assert.rejects(route(a, { m: 'records', as: 'water', a: [{ scope: g.id, c: 'messages' }] }), /another app/);
  // Files: one app's reference opens nothing for another (its own key per namespace).
  const ref = await route(a, { m: 'filePut', as: 'water', a: [{ base64: Buffer.from('secret').toString('base64'), name: 's.txt' }] });
  const own = await route(a, { m: 'fileGet', as: 'water', a: [{ ref }] });
  assert.equal(fs.readFileSync(own.path, 'utf8'), 'secret');
  const other = await route(a, { m: 'fileGet', as: 'vaping', a: [{ ref, timeout: 500 }] }).catch((e) => e);
  assert.ok(other instanceof Error || fs.readFileSync(other.path, 'utf8') !== 'secret', 'another app cannot read it');
});

test('many groups per app: each has its own members and records', async (t) => {
  const { engines, teardown } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const g1 = await groupOf([a, b], { appId: 'chat', name: 'Climbing' });
  const g2 = await groupOf([a, c], { appId: 'chat', name: 'Family' });
  await a.put({ scope: g1.id, c: 'messages', id: 'm1', v: { text: 'Wall at 7?' } });
  await a.put({ scope: g2.id, c: 'messages', id: 'm1', v: { text: 'Sunday lunch' } });
  await until(async () => (await b.get({ scope: g1.id, c: 'messages', id: 'm1' }))?.text === 'Wall at 7?', 15000, 'b sees climbing');
  await until(async () => (await c.get({ scope: g2.id, c: 'messages', id: 'm1' }))?.text === 'Sunday lunch', 15000, 'c sees family');
  assert.deepEqual((await a.list({ appId: 'chat' })).map((g) => g.name).sort(), ['Climbing', 'Family']);
  assert.deepEqual((await b.list({ appId: 'chat' })).map((g) => g.name), ['Climbing'], 'b is only in one');
  await assert.rejects(c.get({ scope: g1.id, c: 'messages', id: 'm1' }), /No such group/);
  assert.deepEqual((await a.info(g1.id)).members.map((m) => m.name).sort(), ['Jorik', 'Sam']);
  assert.deepEqual((await a.info(g2.id)).members.map((m) => m.name).sort(), ['Ana', 'Jorik']);
  // Group records never land in the personal scope.
  assert.equal((await a.records({ scope: 'personal', ns: 'chat', c: 'messages' })).items.length, 0);
  assert.ok(a.events.some((e) => e.type === 'change' && e.scope === g1.id && e.group === g1.id && e.collection === 'messages'));
});

test('forget: an app that was not kept leaves no records, the others keep theirs', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const file = await a.filePut({ ns: 'chess', base64: Buffer.from('board').toString('base64') });
  const cached = (await a.fileGet({ ns: 'chess', ref: file })).path;
  await a.write({ ns: 'chess', ops: Array.from({ length: 450 }, (_, i) => ({ t: 'put', c: i % 2 ? 'games' : 'moves', id: 'g' + i, v: { n: i, file } })) });
  await a.put({ ns: 'chess-2', c: 'games', id: '1', v: { n: 1 } });
  await a.put({ ...P, c: 'glasses', id: '1', v: { ml: 1 } });
  await assert.rejects(route(a, { m: 'forget', a: ['water'], as: 'chess' }), (e) => e.code === 'NOT_ALLOWED');
  assert.equal(await route(a, { m: 'forget', a: ['chess'] }), true);
  assert.deepEqual(await Promise.all(['games', 'moves'].map(async (c) => (await a.records({ ns: 'chess', c })).items.length)), [0, 0]);
  assert.equal(fs.existsSync(cached), false);
  assert.equal((await a.records({ ns: 'chess-2', c: 'games' })).items.length, 1);
  assert.equal((await a.records({ ...P, c: 'glasses' })).items.length, 1);
  // With a group it stays as it is.
  await a.put({ ns: 'chores', c: 'x', id: '1', v: { n: 1 } });
  await a.create({ appId: 'chores', name: 'Flat 3' });
  assert.equal(await a.forget('chores'), false);
  assert.equal((await a.records({ ns: 'chores', c: 'x' })).items.length, 1);
  // Records that go along to another device may be another app's there.
  await b.joinDevice((await a.deviceInvite()).code, { timeout: 30000 });
  assert.equal(await a.forget('water'), true);
  assert.equal((await a.records({ ...P, c: 'glasses' })).items.length, 1);
});

test('own devices: a second phone joins the personal scope with a code and everything syncs', async (t) => {
  const { engines, teardown } = await setup(2, ['Jorik', 'Jorik']);
  t.after(teardown);
  const [a, b] = engines;
  await a.put({ ...P, c: 'glasses', id: 'a1', v: { ml: 250 } });
  await a.put({ scope: 'personal', ns: 'notes', c: 'notes', id: 'n1', v: { text: 'from the first phone' } });
  // b had data of its own before pairing, including a file.
  const ref = await b.filePut({ scope: 'personal', ns: 'photos', base64: Buffer.from('jpeg bytes').toString('base64'), name: 'cat.jpg', type: 'image/jpeg' });
  await b.put({ scope: 'personal', ns: 'photos', c: 'photos', id: 'p1', v: { caption: 'Cat', file: ref } });
  await b.put({ ...P, c: 'glasses', id: 'b1', v: { ml: 300 } });
  const oldB = (await b.devices()).id;
  const { code } = await a.deviceInvite();
  assert.match(code, /^hatch-device:/);
  await assert.rejects(b.join(code), (e) => e.code === 'BAD_LINK', 'a device code is not a group link');
  const t0 = Date.now();
  const joined = await b.joinDevice(code, { timeout: 30000 });
  console.log(`  device join (pairing + copying ${joined.copied} records) took ${Date.now() - t0} ms on the testnet`);
  assert.equal(joined.id, (await a.devices()).id);
  assert.notEqual(joined.id, oldB);
  assert.equal(joined.copied, 2);
  // Both phones see the union of both.
  for (const e of [a, b]) {
    await until(async () => (await e.totals({ ...P, c: 'glasses' })).count === 2, 15000, 'both glasses everywhere');
    await until(() => e.get({ scope: 'personal', ns: 'notes', c: 'notes', id: 'n1' }), 15000, 'note everywhere');
    await until(() => e.get({ scope: 'personal', ns: 'photos', c: 'photos', id: 'p1' }), 15000, 'photo record everywhere');
  }
  // The file moved into the shared personal scope, and a opens it from b.
  const photo = await a.get({ scope: 'personal', ns: 'photos', c: 'photos', id: 'p1' });
  assert.equal(photo.file.scope, joined.id);
  const got = await a.fileGet({ ref: photo.file, ns: 'photos', timeout: 15000 });
  assert.equal(fs.readFileSync(got.path, 'utf8'), 'jpeg bytes');
  // New writes go both ways; the same record edited on both merges by field.
  await b.put({ ...P, c: 'glasses', id: 'b2', v: { ml: 100 } });
  await until(() => a.get({ ...P, c: 'glasses', id: 'b2' }), 15000, 'b2 at a');
  await a.update({ ...P, c: 'glasses', id: 'b2', v: { cold: true } });
  await b.update({ ...P, c: 'glasses', id: 'b2', v: { note: 'after the run' } });
  for (const e of [a, b]) await until(async () => { const r = await e.get({ ...P, c: 'glasses', id: 'b2' }); return r?.cold && r?.note; }, 15000, 'merged fields');
  assert.deepEqual((await a.devices()).devices.length, 2);
  assert.ok(a.events.some((e) => e.type === 'devicePaired'));
  // The code worked once.
  const third = await setupOne(t, engines);
  await assert.rejects(third.joinDevice(code, { timeout: 3000 }), (e) => e.code === 'NOBODY_ONLINE');
});

async function setupOne(t, engines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-groups-'));
  const { start } = await import('./helpers.js');
  const testnet = { bootstrap: engines[0].swarmOpts.bootstrap };
  const e = await start(dir, testnet, 'Stranger');
  t.after(async () => {
    await e.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return e;
}

test('own devices: taking a device out moves the rest to new keys', async (t) => {
  const { engines, teardown } = await setup(3, ['Jorik', 'Jorik', 'Jorik']);
  t.after(teardown);
  const [a, b, c] = engines;
  for (const other of [b, c]) {
    const { code } = await a.deviceInvite();
    await other.joinDevice(code, { timeout: 30000 });
  }
  await a.put({ ...P, c: 'glasses', id: 'x', v: { ml: 1 } });
  for (const e of [b, c]) await until(() => e.get({ ...P, c: 'glasses', id: 'x' }), 15000, 'x everywhere');
  const before = (await a.devices()).id;
  await a.removeDevice(c.device);
  const after = (await a.devices()).id;
  assert.notEqual(after, before);
  await until(async () => (await b.devices()).id === after, 30000, 'b moved');
  await until(async () => { try { await b.put({ ...P, c: 'glasses', id: 'y', v: { ml: 2 } }); return true; } catch { return false; } }, 30000, 'b writable');
  await until(() => a.get({ ...P, c: 'glasses', id: 'y' }), 15000, 'y at a');
  assert.ok(await b.get({ ...P, c: 'glasses', id: 'x' }), 'history copied');
  // c keeps what it had, in a personal scope of its own, and gets nothing new.
  await until(async () => (await c.devices()).id !== before, 30000, 'c on its own');
  assert.notEqual((await c.devices()).id, after);
  assert.ok(await c.get({ ...P, c: 'glasses', id: 'x' }));
  assert.equal(await c.get({ ...P, c: 'glasses', id: 'y' }), null);
});

test('housekeeping: old RocksDB info logs are deleted on start', async (t) => {
  const s = await setup(1);
  t.after(s.teardown);
  await s.engines[0].close();
  const store = path.join(s.dirs[0], 'store');
  const db = fs.readdirSync(store).includes('db') ? path.join(store, 'db') : store;
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(db, `LOG.old.${1700000000000000 + i}`), 'x'.repeat(100));
  const before = fs.readdirSync(db).filter((n) => n.startsWith('LOG.old.')).length;
  assert.equal(cleanLogs(store, 3), before - 3);
  assert.equal(fs.readdirSync(db).filter((n) => n.startsWith('LOG.old.')).length, 3);
  assert.ok(fs.readdirSync(db).includes(`LOG.old.${1700000000000011}`), 'the newest stay');
  // Every engine start trims them again (each open adds one).
  for (let i = 0; i < 5; i++) {
    const e = await s.start(s.dirs[0]);
    await e.close();
  }
  const left = fs.readdirSync(db).filter((n) => n.startsWith('LOG.old.')).length;
  console.log(`  LOG.old files after 5 more starts: ${left}`);
  assert.ok(left <= 4, `kept at most 3 plus the newest open's (${left})`);
  const e = await s.start(s.dirs[0]);
  s.engines[0] = e;
  assert.ok(e.logsRemoved >= 0);
});
