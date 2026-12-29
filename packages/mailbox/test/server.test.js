// The server's own rules: who may keep what, how much, for how long, and who is relayed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'hypercore-crypto';
import b4a from 'b4a';
import c from 'compact-encoding';
import Corestore from 'corestore';
import DHT from 'hyperdht';
import BlindRelay from 'blind-relay';
import Protomux from 'protomux';
import createTestnet from 'hyperdht/testnet.js';
import { MailboxServer } from '../src/server.js';

const hex = (b) => b4a.toString(b, 'hex');
const until = async (fn, what, ms = 10000) => {
  const t0 = Date.now();
  while (!(await fn())) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function world(t, limits = {}) {
  const testnet = await createTestnet(3);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-server-'));
  const seed = crypto.randomBytes(32);
  const ends = [];
  const w = {
    testnet,
    root,
    async serve(more = {}) {
      w.server = new MailboxServer({ dir: path.join(root, 'server'), seed, dht: { bootstrap: testnet.bootstrap, port: 0, host: '127.0.0.1' }, limits: { ...limits, ...more }, tick: 100 });
      await w.server.ready();
    },
    /** A bare client that says exactly what a test wants. */
    async client() {
      const dht = new DHT({ bootstrap: testnet.bootstrap });
      const keyPair = crypto.keyPair();
      dht.defaultKeyPair = keyPair;
      const store = new Corestore(path.join(root, hex(keyPair.publicKey).slice(0, 8)));
      const conn = dht.connect(w.server.keyPair.publicKey, { keyPair });
      conn.on('error', () => {});
      const heard = [];
      const mux = Protomux.from(conn);
      const channel = mux.createChannel({ protocol: 'hatch-mailbox/1' });
      const msg = channel.addMessage({ encoding: c.json, onmessage: (m) => heard.push(m) });
      channel.open();
      const relay = BlindRelay.Client.from(conn, { id: conn.publicKey }); // at once, as HyperDHT does
      await conn.opened;
      ends.push(async () => (conn.destroy(), await store.close(), await dht.destroy()));
      const say = (space, m) => msg.send({ ...m, space: hex(space.publicKey), sig: hex(crypto.sign(conn.handshakeHash, space.secretKey)) });
      return {
        dht, conn, relay, heard, say, msg, keyPair,
        device: hex(keyPair.publicKey),
        last: (space) => heard.findLast((m) => m.t === 'state' && m.space === hex(space.publicKey)),
        async core(bytes) {
          const core = store.get({ name: hex(crypto.randomBytes(4)) });
          await core.ready();
          for (let n = 0; n < bytes; n += 1000) await core.append(b4a.alloc(1000, n & 255));
          core.replicate(conn);
          return { core, key: hex(core.key), length: core.length };
        },
      };
    },
  };
  await w.serve();
  t.after(async () => {
    for (const end of ends) await end().catch(() => {});
    await w.server.close().catch(() => {});
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return w;
}
const of = ({ key, length, from }) => ({ key, length, ...(from === undefined ? {} : { from }) });

test('keeps only what someone with the key of the space asks for', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const space = crypto.keyPair();
  const x = await a.core(3000);
  // Signed for another connection, and by another key.
  const other = crypto.keyPair();
  a.msg.send({ t: 'keep', cores: [of(x)], space: hex(space.publicKey), sig: hex(crypto.sign(crypto.randomBytes(64), space.secretKey)) });
  a.msg.send({ t: 'keep', cores: [of(x)], space: hex(space.publicKey), sig: hex(crypto.sign(a.conn.handshakeHash, other.secretKey)) });
  for (const junk of [null, 1, {}, { t: 'keep' }, { t: 'keep', space: 'x', sig: 5 }, { t: 'knock', box: {} }, { t: 'knock', box: '0'.repeat(64), data: 'aa' }]) a.msg.send(junk);
  await sleep(300);
  assert.equal(w.server.spaces.size, 0);
  assert.equal(w.server.metrics().stored_bytes, 0);
  for (const cores of ['x', [null], [{ key: 5 }], [{ key: x.key, length: -1 }], [{ key: x.key, length: 'a' }]]) a.say(space, { t: 'keep', cores });
  await until(() => a.last(space), 'an answer');
  assert.equal(w.server.cores.size, 0);
  a.say(space, { t: 'keep', cores: [of(x)] });
  await until(() => a.last(space)?.cores[x.key] === 3, 'kept');
});

test('limits: a core, a space, a phone, everything; full is said, and what is there stays', async (t) => {
  const w = await world(t, { core: 5000, space: 8000, device: 12_000, total: 1e9, spaces: 3 });
  const a = await w.client();
  const [s1, s2, s3, s4] = [0, 1, 2, 3].map(() => crypto.keyPair());
  const big = await a.core(40_000);
  a.say(s1, { t: 'keep', cores: [of(big)] });
  await until(() => a.last(s1)?.full, 'one core too big');
  const { stored_bytes } = w.server.metrics();
  assert.ok(stored_bytes >= 5000 && stored_bytes < 40_000, `${stored_bytes}`);
  const more = [await a.core(4000), await a.core(4000), await a.core(4000)];
  a.say(s2, { t: 'keep', cores: more.map(of) });
  await until(() => a.last(s2)?.full, 'the space or the phone full');
  a.say(s3, { t: 'keep', cores: [] });
  a.say(s4, { t: 'keep', cores: [] });
  await until(() => a.last(s4)?.full, 'too many spaces');
  assert.equal(w.server.spaces.size, 3);
  assert.ok(w.server.metrics().refused_full_total >= 3);
});

test('a space goes when everyone left, when nobody asks for it, and some time after it ended; a restart forgets nothing', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const b = await w.client();
  const [left, ended, idle] = [0, 1, 2].map(() => crypto.keyPair());
  const cores = [await a.core(2000), await a.core(2000), await a.core(2000)];
  [left, ended, idle].forEach((s, i) => a.say(s, { t: 'keep', cores: [of(cores[i])] }));
  await until(() => w.server.metrics().stored_bytes === 6000, 'three spaces');
  b.say(left, { t: 'keep', cores: [] });
  await until(() => b.last(left), 'the other phone');
  a.say(left, { t: 'leave' });
  await sleep(200);
  assert.equal(w.server.spaces.size, 3);
  b.say(left, { t: 'leave' });
  await until(() => w.server.spaces.size === 2 && w.server.metrics().stored_bytes === 4000, 'left by all');
  // Only whoever started it ends it, and then it takes no new logs.
  b.say(ended, { t: 'keep', cores: [], ended: true });
  await until(() => b.last(ended), 'heard');
  assert.equal(w.server.spaces.get(hex(ended.publicKey)).closed, null);
  a.say(ended, { t: 'keep', cores: [of(cores[1])], ended: true });
  a.say(ended, { t: 'keep', cores: [of(await b.core(1000))] });
  await sleep(200);
  assert.equal(w.server.cores.size, 2);
  a.conn.destroy();
  b.conn.destroy();
  await w.server.close();
  await w.serve();
  assert.equal(w.server.metrics().stored_bytes, 4000);
  w.server.limits.closed = 0;
  await until(() => w.server.spaces.size === 1, 'the ended one gone');
  w.server.limits.idle = 0;
  await until(() => w.server.spaces.size === 0 && w.server.cores.size === 0 && w.server.metrics().stored_bytes === 0, 'the idle one gone');
});

test('older blocks go when who brought them says so, and only then', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const b = await w.client();
  const s = crypto.keyPair();
  const x = await a.core(5000);
  a.say(s, { t: 'keep', cores: [of(x)] });
  await until(() => w.server.metrics().stored_bytes === 5000, 'kept');
  b.say(s, { t: 'keep', cores: [{ ...of(x), from: 5 }] });
  await until(() => b.last(s), 'heard');
  assert.equal(w.server.metrics().stored_bytes, 5000);
  a.say(s, { t: 'keep', cores: [{ ...of(x), from: 3 }] });
  await until(() => w.server.metrics().stored_bytes === 2000, 'trimmed');
  assert.equal(a.last(s).cores[x.key], 5);
});

test('knocks: only at a box a space opened, a few at a time, and the answer goes to who asked', async (t) => {
  const w = await world(t, { knocks: 2 });
  const [a, b, d, e] = [await w.client(), await w.client(), await w.client(), await w.client()];
  const s = crypto.keyPair();
  const box = hex(crypto.randomBytes(32));
  b.msg.send({ t: 'knock', box, data: 'aa' });
  await sleep(200);
  a.say(s, { t: 'keep', cores: [], boxes: [{ id: box, expires: Date.now() + 60_000 }, { id: 'x', expires: 1 }] });
  await until(() => a.last(s), 'open');
  assert.deepEqual(a.last(s).knocks, []);
  b.msg.send({ t: 'knock', box, data: 'a'.repeat(5000) });
  for (const x of [b, d, e]) x.msg.send({ t: 'knock', box, data: 'bb' });
  await until(() => a.last(s).knocks.length === 2, 'two of three');
  await sleep(100);
  assert.equal(a.last(s).knocks.length, 2);
  const { id } = a.last(s).knocks[0];
  a.say(s, { t: 'answer', box, id, data: 'cc' });
  const who = [b, d, e].find((x) => x.device === id);
  await until(() => who.heard.some((m) => m.t === 'reply' && m.data === 'cc'), 'the answer');
  assert.equal([b, d, e].filter((x) => x !== who).some((x) => x.heard.some((m) => m.t === 'reply')), false);
});

test('relays for a phone it knows, not for two strangers, and only so much', async (t) => {
  const w = await world(t, { relays: 2 });
  const [a, b] = [await w.client(), await w.client()];
  /** Both ask to be connected, as HyperDHT does on each phone. */
  const meet = () => {
    const token = BlindRelay.token();
    for (const [x, first] of [[a, true], [b, false]]) x.relay.pair(first, token, x.dht.createRawStream()).on('error', () => {}).on('data', () => {});
  };
  const m = () => w.server.metrics();
  meet();
  await until(() => m().relays_refused_total === 1, 'two strangers');
  assert.equal(m().relayed_pairs, 0);
  const s = crypto.keyPair();
  a.say(s, { t: 'keep', cores: [] });
  await until(() => a.last(s), 'one of them known');
  for (let i = 0; i < 3; i++) meet();
  await until(() => m().relays_total === 2 && m().relays_refused_total === 2, 'two of three');
  assert.equal(m().relayed_pairs, 2);
  a.conn.destroy();
  await until(() => m().relayed_pairs === 0, 'over with the connection');
});

test('one address and one phone have only so many connections; numbers say nothing about who', async (t) => {
  const w = await world(t, { perIp: 3 });
  const all = [await w.client(), await w.client(), await w.client()];
  const extra = new DHT({ bootstrap: w.testnet.bootstrap });
  t.after(() => extra.destroy());
  const conn = extra.connect(w.server.keyPair.publicKey);
  conn.on('error', () => {});
  assert.equal(await conn.opened, false);
  assert.ok(w.server.metrics().connections_refused_total > 0);
  for (const [k, v] of Object.entries(w.server.metrics())) assert.equal(typeof v, 'number', k);
  assert.equal(all.length, w.server.metrics().connections);
});
