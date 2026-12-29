// The server's own rules: who may keep what, how much and for how long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'hypercore-crypto';
import DHT from 'hyperdht';
import { COST } from '../src/server.js';
import { world, of, hex, until, sleep } from './world.js';

const { space: SPACE, core: CORE } = COST;
const BLOCK = 1000 + COST.block;

test('keeps only what someone with the key of the space asks for', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const space = crypto.keyPair();
  const x = await a.core(3000, space);
  // Signed for another connection, and by another key.
  const other = crypto.keyPair();
  a.msg.send({ t: 'keep', cores: [of(x)], key: hex(space.publicKey), maker: a.device, sig: hex(crypto.sign(crypto.randomBytes(64), space.secretKey)) });
  a.msg.send({ t: 'keep', cores: [of(x)], key: hex(space.publicKey), maker: a.device, sig: hex(crypto.sign(a.conn.handshakeHash, other.secretKey)) });
  for (const junk of [null, 1, {}, { t: 'keep' }, { t: 'keep', space: 'x', sig: 5 }, { t: 'knock', box: {} }, { t: 'knock', box: '0'.repeat(64), data: 'aa' }]) a.msg.send(junk);
  await sleep(300);
  assert.equal(w.server.spaces.size, 0);
  assert.equal(w.server.metrics().stored_bytes, 0);
  for (const cores of ['x', [null], [{ key: 5 }], [{ key: x.key, length: -1 }], [{ key: x.key, length: 'a' }]]) a.say(space, { t: 'keep', cores });
  await until(() => a.last(space), 'an answer');
  assert.equal(w.server.metrics().cores, 0);
  a.say(space, { t: 'keep', cores: [of(x)] });
  await until(() => a.last(space)?.cores[x.key] === 3, 'kept');
});

test('limits: a core, a space, a phone, everything; full is said, and what is there stays', async (t) => {
  const w = await world(t, { core: 5000, space: SPACE + 2 * CORE + 8000, device: 3 * CORE + 12_000, total: 1e9, spaces: 3 });
  const a = await w.client();
  const [s1, s2, s3, s4] = [0, 1, 2, 3].map(() => crypto.keyPair());
  const big = await a.core(40_000, s1);
  a.say(s1, { t: 'keep', cores: [of(big)] });
  await until(() => a.last(s1)?.full, 'one core too big');
  const { stored_bytes } = w.server.metrics();
  assert.ok(stored_bytes >= SPACE + CORE + 5000 && stored_bytes < SPACE + CORE + 40_000, `${stored_bytes}`);
  const more = [await a.core(4000, s2), await a.core(4000, s2), await a.core(4000, s2)];
  a.say(s2, { t: 'keep', cores: more.map(of) });
  await until(() => a.last(s2)?.full, 'the space or the phone full');
  a.say(s3, { t: 'keep', cores: [] });
  a.say(s4, { t: 'keep', cores: [] });
  await until(() => a.last(s4)?.full, 'too many spaces');
  assert.equal(w.server.spaces.size, 3);
  assert.ok(w.server.metrics().refused_full_total >= 2);
});

test('a space goes when everyone left, when nobody asks for it, and some time after it ended; a restart forgets nothing', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const b = await w.client();
  const [left, ended, idle] = [0, 1, 2].map(() => crypto.keyPair());
  const cores = [await a.core(2000, left), await a.core(2000, ended), await a.core(2000, idle)];
  [left, ended, idle].forEach((s, i) => a.say(s, { t: 'keep', cores: [of(cores[i])] }));
  await until(() => w.server.metrics().stored_bytes === 3 * (SPACE + CORE + 2 * BLOCK), 'three spaces');
  b.say(left, { t: 'keep', cores: [] });
  await until(() => b.last(left), 'the other phone');
  a.say(left, { t: 'leave' });
  await sleep(200);
  assert.equal(w.server.spaces.size, 3);
  b.say(left, { t: 'leave' });
  await until(() => w.server.spaces.size === 2 && w.server.metrics().stored_bytes === 2 * (SPACE + CORE + 2 * BLOCK), 'left by all');
  // Only whoever started it ends it, and then it takes no new logs.
  b.say(ended, { t: 'keep', cores: [], ended: true });
  await until(() => b.last(ended), 'heard');
  assert.equal(w.space(ended).closed, null);
  a.say(ended, { t: 'keep', cores: [of(cores[1])], ended: true });
  a.say(ended, { t: 'keep', cores: [of(await b.core(1000, ended))] });
  await sleep(200);
  assert.equal(w.server.metrics().cores, 2);
  a.conn.destroy();
  b.conn.destroy();
  await w.server.close();
  await w.serve();
  assert.equal(w.server.metrics().stored_bytes, 2 * (SPACE + CORE + 2 * BLOCK));
  w.server.limits.closed = 0;
  await until(() => w.server.spaces.size === 1, 'the ended one gone');
  w.server.limits.idle = 0;
  await until(() => w.server.spaces.size === 0 && w.server.metrics().cores === 0 && w.server.metrics().stored_bytes === 0, 'the idle one gone');
});

test('older blocks go when who brought them says so, and only then', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const b = await w.client();
  const s = crypto.keyPair();
  const x = await a.core(5000, s);
  a.say(s, { t: 'keep', cores: [of(x)] });
  await until(() => w.server.metrics().stored_bytes === SPACE + CORE + 5 * BLOCK, 'kept');
  b.say(s, { t: 'keep', cores: [{ ...of(x), from: 5 }] });
  await until(() => b.last(s), 'heard');
  assert.equal(w.server.metrics().stored_bytes, SPACE + CORE + 5 * BLOCK);
  a.say(s, { t: 'keep', cores: [{ ...of(x), from: 3 }] });
  await until(() => w.server.metrics().stored_bytes === SPACE + CORE + 2 * BLOCK, 'trimmed');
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

test('the container gets the packages that are tested here, and nothing it does not need', () => {
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf-8');
  const versions = (f) => new Map([...read(f).matchAll(/^ {4}"([^"]+)": \["([^"]+)"/gm)].map((m) => [m[1], m[2]]));
  const root = versions('../../../bun.lock');
  const mine = versions('../bun.lock');
  assert.ok(mine.size > 50);
  for (const [k, v] of mine) assert.equal(v, root.get(k), `${k}: run packages/mailbox/lock.sh`);
  for (const line of read('../Dockerfile').match(/^FROM .*/gm)) assert.match(line, /@sha256:[0-9a-f]{64}/);
  assert.match(read('../Dockerfile'), /--frozen-lockfile/);
  // Both ends of a room must do the same.
  assert.equal(read('../src/room.js'), read('../../bare/src/room.js'));
  const compose = read('../compose.yaml');
  for (const x of ['read_only: true', 'cap_drop: [ALL]', 'no-new-privileges:true', 'mem_limit:', 'cpus:', 'pids_limit:', 'max-size:']) assert.ok(compose.includes(x), x);
  assert.equal(/network_mode|privileged: true/.test(compose), false);
});
