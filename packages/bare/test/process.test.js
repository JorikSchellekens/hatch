// The Bare process end to end: two groups processes on a local DHT, and an app
// worker with JSON and binary messages. Runs under Bare when it is installed
// (the phone's runtime), else under Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import createTestnet from 'hyperdht/testnet.js';
import { spawnProcess, bareBin } from './client.js';

const runtime = process.env.HATCH_BARE_RUNTIME ?? (bareBin() ? 'bare' : 'node');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-proc-'));

test(`groups process (${runtime}): create, invite, join, sync`, async (t) => {
  const testnet = await createTestnet(3);
  const bootstrap = testnet.bootstrap.map((b) => `${b.host}:${b.port}`).join(',');
  const [da, db] = [tmp(), tmp()];
  const a = spawnProcess(runtime, ['groups', '--dir', da, '--bootstrap', bootstrap]);
  const b = spawnProcess(runtime, ['groups', '--dir', db, '--bootstrap', bootstrap]);
  t.after(async () => {
    a.kill(); b.kill();
    await testnet.destroy();
    for (const d of [da, db]) fs.rmSync(d, { recursive: true, force: true });
  });
  await a.waitEvent((e) => e.type === 'ready');
  await b.waitEvent((e) => e.type === 'ready');
  await a.call('setMe', { name: 'Jorik' });
  await b.call('setMe', { name: 'Sam' });
  const g = await a.call('create', { appId: 'trip', appName: 'Trip Splitter', name: 'Trip to Lisbon' });
  const { link } = await a.call('invite', g.id);
  assert.equal((await b.call('linkPeek', link)).group, 'Trip to Lisbon');
  await b.call('join', link, { appId: 'trip', timeout: 30000 });
  await b.call('put', { scope: g.id, c: 'trip.expenses', id: 'e1', v: { what: 'Dinner', amount: 60 } });
  await a.waitEvent((e) => e.type === 'change' && e.collection === 'trip.expenses');
  const rows = await a.call('records', { scope: g.id, c: 'trip.expenses' });
  assert.equal(rows.items[0].what, 'Dinner');
  await assert.rejects(a.call('nope'), /Unknown call/);
  await a.call('close');
  assert.equal(await a.exited, 0);
});

test(`app worker (${runtime}): messages, bytes, stop`, async (t) => {
  const dir = tmp();
  const entry = path.join(dir, 'worker.js');
  fs.writeFileSync(entry, `exports.default = function start(hatch) {
    hatch.on('message', (m) => hatch.send({ echo: m, app: hatch.appId }));
    hatch.on('bytes', (b, meta) => hatch.sendBytes(b.reverse(), { ...meta, reversed: true }));
    console.log('worker log line');
  }`);
  const w = spawnProcess(runtime, ['worker', '--app', 'echo', '--entry', entry, '--dir', dir]);
  t.after(() => { w.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await w.waitEvent((e) => e.type === 'ready');
  w.send({ msg: { hi: 1 } });
  w.sendBytes({ name: 'x' }, Buffer.from([1, 2, 3, 4]));
  const t0 = Date.now();
  while ((w.messages.length < 1 || w.bytes.length < 1) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(w.messages[0], { echo: { hi: 1 }, app: 'echo' });
  assert.deepEqual([...w.bytes[0].bytes], [4, 3, 2, 1]);
  assert.deepEqual(w.bytes[0].meta, { name: 'x', reversed: true });
  assert.match(w.stderr, /worker log line/);
  w.send({ stop: true });
  assert.equal(await w.exited, 0);
});

test(`a crashing worker exits on its own (${runtime})`, async (t) => {
  const dir = tmp();
  const entry = path.join(dir, 'worker.js');
  fs.writeFileSync(entry, `module.exports = function start(hatch) { setTimeout(() => { throw new Error('boom') }, 50) }`);
  const w = spawnProcess(runtime, ['worker', '--app', 'crash', '--entry', entry, '--dir', dir]);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ev = await w.waitEvent((e) => e.type === 'fatal');
  assert.match(ev.message, /boom/);
  assert.notEqual(await w.exited, 0);
});

test(`groups process (${runtime}): an app reaches only its own groups`, async (t) => {
  const testnet = await createTestnet(3);
  const bootstrap = testnet.bootstrap.map((b) => `${b.host}:${b.port}`).join(',');
  const d = tmp();
  const p = spawnProcess(runtime, ['groups', '--dir', d, '--bootstrap', bootstrap]);
  t.after(async () => { p.kill(); await testnet.destroy(); fs.rmSync(d, { recursive: true, force: true }); });
  await p.waitEvent((e) => e.type === 'ready');
  const mine = await p.call('create', { appId: 'chat', name: 'Friends' });
  const other = await p.call('create', { appId: 'trip', name: 'Lisbon' });
  assert.ok(mine && other);
  await assert.rejects(p.callAs('chat', 'records', { scope: other.id, c: 'trip.expenses' }), /another app/);
  assert.deepEqual((await p.callAs('chat', 'list')).map((g) => g.id), [mine.id]);
  const made = await p.callAs('chat', 'create', { appId: 'trip', name: 'Sneaky' });
  assert.equal(made.appId, 'chat');
  await assert.rejects(p.callAs('chat', 'setApp', mine.id, {}), /cannot call setApp/);
  await assert.rejects(p.callAs('chat', 'filePut', { scope: mine.id, path: '/etc/hosts' }), /as bytes/);
});
