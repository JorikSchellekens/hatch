// A join that goes wrong once is tried again by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, until } from './helpers.js';

const invited = async (a) => {
  const g = await a.create({ appId: 'trip', appName: 'Trip', name: 'Trip' });
  return { id: g.id, link: (await a.invite(g.id)).link };
};

/** A phone that does nothing with what it is asked, `times` times. */
const deaf = (e, times) => {
  const admit = e._admit;
  e._admit = async (...x) => (times-- > 0 ? undefined : admit.apply(e, x));
};

test('a request nobody answers is asked again: the join finishes by itself', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const { link } = await invited(a);
  deaf(a, 3); // each way it can come, once
  assert.equal((await b.join(link, { timeout: 60000 })).writable, true);
});

test('an invite whose announcement got lost is announced again', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  // Nobody hears that the group is here, at first; and this phone never hears of the other by itself.
  const { announce, lookup } = a.swarm.dht;
  const nothing = () => Object.assign((async function* () {})(), { closestNodes: [], destroy() {}, finished: async () => {} });
  a.swarm.dht.announce = nothing;
  a.swarm.dht.lookup = (target, o) => (o?.forwardCommit ? lookup.call(a.swarm.dht, target, o) : nothing()); // announcing looks up too
  const { link } = await invited(a);
  await new Promise((r) => setTimeout(r, 1000));
  a.swarm.dht.announce = announce;
  assert.equal((await b.join(link, { timeout: 60000 })).writable, true);
});

test('a join that ran out can be started again with the same link', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const { link } = await invited(a);
  const { invite } = (await import('../src/link.js')).parseGroupLink(link);
  deaf(a, 1);
  await assert.rejects(b._pair(invite, 1500), (x) => x.code === 'NOBODY_ONLINE');
  assert.equal(b.pairing.active.size, 0);
  assert.equal((await b.join(link, { timeout: 30000 })).writable, true);
});

test('a device code: the same device may ask again when the answer got lost, another may not', async (t) => {
  const { engines: [a, b, c], teardown } = await setup(3);
  t.after(teardown);
  const { code } = await a.deviceInvite();
  const admit = a._admit;
  let first = true;
  a._admit = async (e, candidate) => {
    await admit.call(a, e, candidate);
    if (first && candidate.response) {
      first = false;
      candidate.response = null;
    }
  };
  await b.joinDevice(code, { timeout: 40000 });
  assert.equal(first, false);
  await assert.rejects(c.joinDevice(code, { timeout: 12000 }), (x) => x.code === 'NOBODY_ONLINE');
});
