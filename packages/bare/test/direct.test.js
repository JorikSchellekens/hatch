// Two phones on one wifi find each other also when one of them was too busy to look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

test('a phone that is busy while it checks its own addresses keeps them', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  const dht = a.swarm.dht;
  const mine = [{ host: '127.0.0.1', port: 1 }];
  const asked = dht.validateLocalAddresses(mine);
  for (const end = Date.now() + 800; Date.now() < end; );
  assert.deepEqual(await asked, mine);
  assert.deepEqual(await dht.validateLocalAddresses([...mine, { host: '192.0.2.1', port: 1 }]), mine, 'an address that is not ours stays out');
});

test('a phone that thinks it is connected while the other gave up on it calls again', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const g = await a.create({ appId: 'trip', appName: 'Trip', name: 'Trip' });
  // The first call is answered, and then the one who invites does nothing with what comes.
  a.swarm._shouldConnect = () => false; // it is called, it does not call
  const server = a.swarm.server;
  const take = server.onconnection;
  let calls = 0;
  server.onconnection = function (conn) {
    if (++calls === 1) return void conn.on('error', () => {}); // and says nothing
    take.call(this, conn);
  };
  const { link } = await a.invite(g.id);
  let opened = 0;
  b.swarm.on('connection', () => opened++);
  const t0 = Date.now();
  assert.equal((await b.join(link, { timeout: 30000 })).writable, true);
  assert.ok(opened > 1, 'the first call looked connected');
  assert.ok(Date.now() - t0 < 15000, `joined in ${Date.now() - t0} ms`);
});
