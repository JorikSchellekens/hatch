// The owner's own data answers first; groups open after it, and one that cannot be opened stops nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { setup, groupOf, until } from './helpers.js';
import { Engine } from '../src/engine.js';
import { route } from '../src/route.js';

/** An engine on `dir` whose groups wait for `open()`. */
function held(dir, testnet, broken) {
  let open;
  const gate = new Promise((r) => (open = r));
  const events = [];
  const e = new Engine({ dir, swarm: { bootstrap: testnet.bootstrap }, onEvent: (ev) => events.push(ev) });
  const real = e._open.bind(e);
  e._open = async (rec) => {
    if (rec.kind === 'group') await gate;
    if (rec.key === broken) throw new Error('unreadable');
    return real(rec);
  };
  const call = (m, ...a) => route(e, { m, a });
  return { e, open, events, call };
}

test('own data answers while groups are still opening; a group call waits for its group', async (t) => {
  const s = await setup(1);
  t.after(s.teardown);
  const [a] = s.engines;
  await a.t.put('personal', 'notes', 'n', { text: 'mine' });
  const g = await a.create({ appId: 'trip', name: 'Lisbon' });
  await a.t.put(g.id, 'x', 'r', { k: 1 });
  await a.close();

  const h = held(s.dirs[0], s.testnet);
  await h.e.start();
  t.after(() => h.e.close());
  assert.equal((await h.call('get', { ns: 'test', c: 'notes', id: 'n' })).text, 'mine');
  await h.call('put', { ns: 'test', c: 'notes', id: 'm', v: { text: 'new' } });
  let there = 0;
  const waiting = [h.call('get', { scope: g.id, c: 'x', id: 'r' }), h.call('list'), h.call('info', g.id)].map((p) => p.finally(() => there++));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(there, 0);
  h.open();
  const [rec, list, info] = await Promise.all(waiting);
  assert.equal(rec.k, 1);
  assert.deepEqual(list.map((x) => x.id), [g.id]);
  assert.equal(info.name, 'Lisbon');
});

test('a group that cannot be opened is reported; own data and the other groups work', async (t) => {
  const s = await setup(1);
  t.after(s.teardown);
  const [a] = s.engines;
  const bad = await a.create({ appId: 'trip', name: 'Broken' });
  const good = await a.create({ appId: 'trip', name: 'Fine' });
  await a.close();
  const file = path.join(s.dirs[0], 'scopes.json');
  const h = held(s.dirs[0], s.testnet, bad.id);
  h.open();
  t.after(() => h.e.close());
  await h.e.start();
  assert.deepEqual((await h.call('list')).map((x) => x.id), [good.id]);
  await assert.rejects(h.call('info', bad.id), { code: 'NO_GROUP' });
  assert.ok(h.events.some((ev) => ev.type === 'error' && ev.where === 'open'));
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf-8')).some((r) => r.key === bad.id)); // kept for a later try
});

test('closing while groups open ends cleanly, and nothing is lost', async (t) => {
  const s = await setup(1);
  t.after(s.teardown);
  const [a] = s.engines;
  const ids = [];
  for (const name of ['a', 'b', 'c']) ids.push((await a.create({ appId: 'trip', name })).id);
  await a.close();
  const h = held(s.dirs[0], s.testnet);
  await h.e.start();
  const closing = h.e.close();
  h.open();
  await closing;
  const again = await s.start(s.dirs[0]);
  t.after(() => again.close());
  assert.deepEqual((await again.list()).map((x) => x.id).sort(), ids.sort());
});

test('a friend who connects while groups open shows as online', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const g = await groupOf([a, b]);
  await b.close();
  const h = held(s.dirs[1], s.testnet);
  await h.e.start();
  t.after(() => h.e.close());
  h.open();
  await until(async () => (await h.call('info', g.id)).online === 2, 20000, 'both online');
});
