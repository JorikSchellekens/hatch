// When the data engine is on the network while Hatch is not in front (net.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, groupOf, until } from './helpers.js';
import { Engine } from '../src/engine.js';
import { Net } from '../src/net.js';
import { route } from '../src/route.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('off when away, on for work that needs it, off again by itself, also after a failure', async () => {
  const log = [];
  const net = new Net({ on: async () => log.push('on'), off: async () => log.push('off'), lease: 60 });
  await net.hold(async () => {});
  assert.deepEqual(log, []);
  await net.setFront(false);
  // The work in front just before leaving still has its time.
  await until(() => log.length === 1, 1000, 'off');
  assert.deepEqual(log.splice(0), ['off']);
  await assert.rejects(net.hold(async () => { assert.deepEqual(log, ['on']); throw new Error('nobody'); }), /nobody/);
  assert.deepEqual(log, ['on']);
  await until(() => log.length === 2, 1000, 'off again');
  // Two at once: off after the last one.
  log.length = 0;
  await Promise.all([net.hold(() => sleep(20), 0), net.hold(() => sleep(120), 0)]);
  await net.turn;
  assert.deepEqual(log, ['on', 'off']);
  // Back in front during a hold: it stays on.
  log.length = 0;
  const h = net.hold(() => sleep(30), 0);
  await net.setFront(true);
  await h;
  await sleep(100);
  assert.deepEqual(log, ['on']);
  await net.close();
});

test('in the background: reads and own writes stay off the network, a write to friends reaches them and ends', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const g = await groupOf([a, b]);
  await a.close();
  // A process started for a rule or a job, not by the person.
  const e = new Engine({ dir: s.dirs[0], swarm: { bootstrap: s.testnet.bootstrap }, asleep: true, lease: 4000 });
  t.after(() => e.close());
  await e.ready();
  const call = (m, ...args) => route(e, { m, a: args });
  const off = () => e.swarm.suspended && !e.net.awake;
  assert.ok(off());
  await call('put', { ns: 'test', c: 'notes', id: 'n', v: { text: 'mine' } });
  assert.equal((await call('get', { ns: 'test', c: 'notes', id: 'n' })).text, 'mine');
  await call('list');
  await call('records', { scope: g.id, c: 'x' });
  await call('devices');
  await sleep(100);
  assert.ok(off());
  assert.equal(e.swarm.connections.size, 0);

  await call('put', { scope: g.id, c: 'x', id: 'r', v: { from: 'the rule' } });
  await until(async () => (await b.t.get(g.id, 'x', 'r'))?.from === 'the rule', 15000, 'the friend to have it');
  await until(off, 15000, 'quiet again');

  // What the friend writes comes with the catch-up, and at once when Hatch opens.
  await b.t.put(g.id, 'x', 'back', { n: 1 });
  await sleep(300);
  assert.equal(await call('get', { scope: g.id, c: 'x', id: 'back' }), null);
  assert.equal(await call('catchUp', 5000), true);
  assert.equal((await call('get', { scope: g.id, c: 'x', id: 'back' }))?.n, 1);
  await until(off, 15000, 'quiet after the catch-up');
  await call('resume');
  await b.t.put(g.id, 'x', 'open', { n: 2 });
  await until(async () => (await call('get', { scope: g.id, c: 'x', id: 'open' }))?.n === 2, 20000, 'live in front');
});

test('nobody to hear from: the catch-up does not go online', async (t) => {
  const s = await setup(1);
  t.after(s.teardown);
  const [a] = s.engines;
  await a.create({ appId: 'trip', name: 'Just me' });
  await a.suspend();
  const t0 = Date.now();
  assert.equal(await route(a, { m: 'catchUp', a: [60000] }), false);
  assert.ok(Date.now() - t0 < 5000);
  assert.ok(a.swarm.suspended);
});

test('a link nobody answered, and Hatch started by a job after a restart: it is let in, and says so', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const g = await a.create({ appId: 'trip', name: 'Lisbon' });
  const { link } = await a.invite(g.id);
  await a.suspend();
  await assert.rejects(b.join(link, { timeout: 1000 }), (e) => e.code === 'NOBODY_ONLINE');
  await b.close();
  await a.resume();
  const said = [];
  const e = new Engine({ dir: s.dirs[1], swarm: { bootstrap: s.testnet.bootstrap }, asleep: true, lease: 1000, onEvent: (ev) => said.push(ev) });
  t.after(() => e.close());
  await e.start();
  assert.equal(await route(e, { m: 'catchUp', a: [12000] }), true);
  assert.equal(said.find((ev) => ev.type === 'joinDone')?.group, g.id);
  const info = await e.info(g.id);
  assert.equal(info.bound, false); // the app is still to come (SharedApps.finishJoins)
  assert.ok(info.members.every((m) => m.since > 0));
});
