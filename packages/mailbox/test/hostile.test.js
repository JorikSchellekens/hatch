// What strangers, and people who left a group, can make the server do: nothing that costs others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'hypercore-crypto';
import b4a from 'b4a';
import c from 'compact-encoding';
import DHT from 'hyperdht';
import NoiseWrap from 'hyperdht/lib/noise-wrap.js';
import messages from 'hyperdht/lib/messages.js';
import { COMMANDS } from 'hyperdht/lib/constants.js';
import { world, of, hex, until, sleep, spaceId } from './world.js';

const random = () => hex(crypto.randomBytes(32));
const later = () => Date.now() + 60_000;
/** Bytes in the server's own files about spaces, without the logs. */
const told = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true, recursive: true }).reduce((n, f) => n + (f.isFile() && f.name.endsWith('.json') ? fs.statSync(path.join(f.parentPath, f.name)).size : 0), 0);

test('spaces count, for the disk and for the address they come from, whatever phone it says it is', async (t) => {
  const w = await world(t, { started: 12 });
  const m = () => w.server.metrics();
  const a = await w.client();
  // Many phones at one address are still one address.
  const b = await w.client();
  for (const x of [a, b]) for (let i = 0; i < 10; i++) x.say(crypto.keyPair(), { t: 'keep', cores: [] });
  await until(() => m().spaces >= 12, 'spaces');
  await sleep(300);
  assert.equal(m().spaces, 12);
  assert.ok(m().stored_bytes > 0);
});

test('logs that are never filled count, and so do empty blocks', async (t) => {
  const w = await world(t, { cores: 50 });
  const m = () => w.server.metrics();
  const a = await w.client();
  const s = crypto.keyPair();
  a.say(s, { t: 'keep', cores: Array.from({ length: 200 }, () => ({ key: random(), length: 1 })) });
  await until(() => a.last(s), 'logs');
  assert.equal(m().cores, 50);
  assert.ok(m().stored_bytes >= 50 * 4096, `${m().stored_bytes}`);
  const empty = crypto.keyPair();
  const core = a.store.get({ name: 'empty' });
  await core.ready();
  await core.append(Array(5000).fill(b4a.alloc(0)));
  core.replicate(a.conn);
  const before = m().stored_bytes;
  a.say(empty, { t: 'keep', cores: [{ key: hex(core.key), length: 5000 }] });
  await until(() => a.last(empty)?.cores[hex(core.key)] === 5000, 'empty blocks');
  assert.ok(m().stored_bytes - before > 5000 * 60, `${m().stored_bytes - before}`);

});

test('invites and requests count: what is said about a space stays small', async (t) => {
  const w = await world(t, { about: 30_000 });
  const [a, b] = [await w.client(), await w.client()];
  const s = crypto.keyPair();
  const boxes = Array.from({ length: 50 }, () => ({ id: random(), expires: later() }));
  a.say(s, { t: 'keep', cores: [], boxes });
  await until(() => Object.keys(w.space(s)?.boxes ?? {}).length === 50, 'invites');
  for (const x of [a, b]) for (const { id } of boxes) x.msg.send({ t: 'knock', box: id, data: 'a'.repeat(2000) });
  await sleep(1500);
  await w.server.close();
  const size = told(path.join(w.root, 'server'));
  assert.ok(size < 45_000, `${size} bytes`);
});

test('a change in one space writes that space down and no other', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const [s1, s2] = [crypto.keyPair(), crypto.keyPair()];
  for (const s of [s1, s2]) a.say(s, { t: 'keep', cores: [] });
  const file = (s) => path.join(w.root, 'server', 'spaces', w.id(s), 'space.json');
  await until(() => fs.existsSync(file(s1)) && fs.existsSync(file(s2)), 'both');
  const was = fs.statSync(file(s2)).ino;
  const other = fs.statSync(file(s1)).ino;
  a.say(s1, { t: 'keep', cores: [], note: 'x' });
  await until(() => fs.statSync(file(s1)).ino !== other, 'written again');
  assert.equal(fs.statSync(file(s2)).ino, was);
});

/** A UDP socket that only listens, and one that speaks to the server as a stranger. */
async function strangers(t, w) {
  const sink = dgram.createSocket('udp4');
  await new Promise((r) => sink.bind(0, '127.0.0.1', r));
  const got = [];
  sink.on('message', (m, from) => got.push({ bytes: m.length, port: from.port }));
  const dht = new DHT({ bootstrap: w.testnet.bootstrap, host: '127.0.0.1' });
  await dht.fullyBootstrapped();
  t.after(async () => (sink.close(), await dht.destroy()));
  const to = { host: '127.0.0.1', port: w.server.dht.address().port };
  return {
    sink, got, dht, to,
    victim: { host: '127.0.0.1', port: sink.address().port },
    fromServer: () => got.filter((x) => x.port === to.port),
    ask: (mode, target, more) => dht.request({ command: COMMANDS.PEER_HANDSHAKE, target, value: c.encode(messages.handshake, { mode, noise: b4a.alloc(900, 65), peerAddress: null, relayAddress: null, ...more }) }, to, { retry: false }).catch(() => null),
    noise: (firewall) => new NoiseWrap(crypto.keyPair(), w.server.keyPair.publicKey).send({ error: 0, firewall, holepunch: null, addresses4: [], addresses6: null, udx: { reusableSocket: false, id: 5, seq: 0 }, secretStream: {}, relayThrough: null, relayAddresses: null }),
  };
}

test('passes no packet on, and sends none to an address that somebody else names', async (t) => {
  const w = await world(t);
  const x = await strangers(t, w);
  const mine = crypto.hash(w.server.keyPair.publicKey);
  for (const target of [crypto.randomBytes(32), mine]) for (const mode of [0, 1, 2, 3, 4]) void x.ask(mode, target, { relayAddress: x.victim, peerAddress: x.victim });
  // One that opens: it says it was passed on for the victim, whose port is open.
  for (const mode of [0, 2, 3]) for (const firewall of [0, 1]) void x.ask(mode, mine, { noise: await x.noise(firewall), peerAddress: x.victim, relayAddress: x.victim });
  await sleep(6000);
  assert.deepEqual(x.fromServer(), []);
});

test('whoever forges the address of a handshake makes the server send one packet there, not a stream of them', async (t) => {
  const w = await world(t);
  const x = await strangers(t, w);
  // The address of a sender that then says nothing: what a forged one looks like from here.
  const value = c.encode(messages.handshake, { mode: 0, noise: await x.noise(1), peerAddress: null, relayAddress: null });
  const tid = b4a.from([0b0011, 8, 7, 0]); // a request with a target, as dht-rpc writes it
  const [a, b, cc, d] = x.to.host.split('.').map(Number);
  const to = b4a.from([a, b, cc, d, x.to.port & 255, x.to.port >> 8]);
  const target = crypto.hash(w.server.keyPair.publicKey);
  const packet = b4a.concat([b4a.from([0b11, 0b1100]), tid.subarray(1, 3), to, b4a.from([COMMANDS.PEER_HANDSHAKE]), target, c.encode(c.buffer, value)]);
  x.sink.send(packet, x.to.port, x.to.host);
  await sleep(6000);
  assert.equal(x.fromServer().length, 1, JSON.stringify(x.fromServer()));
  assert.ok(x.got[0].bytes < packet.length, `${x.got[0].bytes} for ${packet.length}`);
});

test('answers no questions about others, keeps no records for them, and hears no private address', async (t) => {
  const w = await world(t);
  const x = await strangers(t, w);
  for (const command of [COMMANDS.FIND_PEER, COMMANDS.LOOKUP, COMMANDS.IMMUTABLE_GET, COMMANDS.MUTABLE_GET]) {
    assert.equal(await x.dht.request({ command, target: crypto.randomBytes(32), value: null }, x.to, { retry: false }).catch(() => null), null);
  }
  assert.equal(w.server.dht._persistent, null);
  const client = await w.client();
  client.conn.destroy();
  w.server.dht.local = false;
  assert.equal(await x.dht.ping(x.to, { retry: false }).catch(() => null), null);
  for (const host of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.3.4', '169.254.1.1', '100.64.0.1', '100.127.255.254', '0.0.0.0', '224.0.0.1']) assert.equal(w.server.dht._may(host), false, host);
  assert.equal(w.server.dht._may('88.99.3.86'), true);
});

test('a server that cannot write goes on with what it has, takes nothing new, and is itself again when it can', async (t) => {
  const w = await world(t);
  const [a, b] = [await w.client(), await w.client()];
  const [s, other] = [crypto.keyPair(), crypto.keyPair()];
  const x = await a.core(3000);
  a.say(s, { t: 'keep', cores: [of(x)] });
  await until(() => a.last(s)?.cores[x.key] === 3, 'kept');
  await sleep(1200);
  // Whatever it writes next to what it has written before cannot be written.
  const blocked = [];
  const root = path.join(w.root, 'server');
  for (const f of fs.readdirSync(root, { recursive: true })) if (f.endsWith('.json')) blocked.push(path.join(root, f + '.tmp'));
  assert.ok(blocked.length);
  for (const f of blocked) fs.mkdirSync(f);
  a.say(s, { t: 'keep', cores: [of(x)], note: 'one' });
  await sleep(1500);
  b.say(other, { t: 'keep', cores: [] });
  await until(() => b.last(other)?.full, 'nothing new');
  b.say(s, { t: 'keep', cores: [] });
  await until(() => b.last(s)?.cores[x.key] === 3, 'what is there');
  for (const f of blocked) fs.rmdirSync(f);
  await until(() => !w.server.failed, 'written');
  b.say(other, { t: 'keep', cores: [] });
  await until(() => b.last(other) && !b.last(other).full, 'itself again');
  assert.ok(w.logs.length < 5, `${w.logs.length} lines`);
});

test('what is not a key is none, and does not stay', async (t) => {
  const w = await world(t);
  const a = await w.client();
  const s = crypto.keyPair();
  a.say(s, { t: 'keep', cores: [{ key: [random()], length: 1 }], boxes: [{ id: [random()], expires: later() }] });
  await until(() => a.last(s), 'an answer');
  assert.equal(w.server.metrics().cores, 0);
  assert.deepEqual(Object.keys(w.space(s).boxes), []);
  await w.server.close();
  await w.serve();
  w.server.limits.idle = 0;
  await until(() => w.server.spaces.size === 0, 'gone');
});

test('older blocks can only go up to where the log is', async (t) => {
  const w = await world(t);
  const [a, b] = [await w.client(), await w.client()];
  const s = crypto.keyPair();
  const x = await a.core(3000);
  a.say(s, { t: 'keep', cores: [of(x)] });
  await until(() => a.last(s)?.cores[x.key] === 3, 'kept');
  const t0 = Date.now();
  a.say(s, { t: 'keep', cores: [{ key: x.key, length: Number.MAX_SAFE_INTEGER, from: 3e8 }] });
  b.say(s, { t: 'keep', cores: [] });
  await until(() => b.last(s), 'the next one is heard');
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
});

test('it connects nobody to anybody', async (t) => {
  const w = await world(t);
  const a = await w.client();
  a.say(crypto.keyPair(), { t: 'keep', cores: [] });
  let open = false;
  let closed = false;
  const channel = a.mux.createChannel({ protocol: 'blind-relay', id: a.conn.publicKey, onopen: () => (open = true), onclose: () => (closed = true) });
  channel.open();
  await until(() => open || closed, 'an answer');
  assert.equal(open, false);
});

test('nobody can take the place of another group: not with the key of a log, not under its key', async (t) => {
  const w = await world(t);
  const [thief, a, b] = [await w.client(), await w.client(), await w.client()];
  const s = crypto.keyPair();
  const x = await a.core(3000);
  thief.say(crypto.keyPair(), { t: 'keep', cores: [{ key: x.key, length: 3, from: 3 }] });
  thief.say(s, { t: 'keep', maker: thief.device, cores: [], ended: true });
  await sleep(300);
  a.say(s, { t: 'keep', maker: a.device, cores: [of(x)] });
  b.say(s, { t: 'keep', maker: a.device, cores: [] });
  const id = spaceId(hex(s.publicKey), a.device);
  await until(() => b.heard.some((m) => m.space === id && m.cores[x.key] === 3), 'kept and shown');
});

test('a flood of messages, sense or nonsense, ends its connection and hardly makes a line in the log', async (t) => {
  const w = await world(t, { burst: 200 });
  const a = await w.client();
  const s = crypto.keyPair();
  for (let i = 0; i < 2000; i++) a.say(s, { t: 'keep', cores: [{ key: [random()], length: 1 }] });
  await until(() => a.conn.destroyed, 'ended');
  assert.ok(w.logs.length < 5, `${w.logs.length} lines`);
  const b = await w.client();
  b.msg.send({ t: 'knock', box: random(), data: 'a'.repeat(1_000_000) });
  await until(() => b.conn.destroyed, 'too long');
});

/** What this client gets of a log it knows the key of. */
const fetch = async (x, key, ms = 1500) => {
  const core = x.store.get({ key: b4a.from(key, 'hex') });
  await core.ready();
  core.replicate(x.conn);
  return core.get(0, { timeout: ms }).then((b) => !!b, () => false);
};

test('only who shows the key of a space gets its logs', async (t) => {
  const w = await world(t);
  const [a, b, stranger] = [await w.client(), await w.client(), await w.client()];
  const s = crypto.keyPair();
  const reader = crypto.keyPair();
  const x = await a.core(2000);
  a.say(s, { t: 'keep', cores: [of(x)], reader: hex(reader.publicKey) });
  await until(() => a.last(s)?.cores[x.key] === 2, 'kept');
  // The server is the only one to have it from.
  assert.equal(await fetch(stranger, x.key), false);
  stranger.say(crypto.keyPair(), { t: 'keep', cores: [{ key: x.key, length: 2 }] });
  assert.equal(await fetch(stranger, x.key), false);
  b.say(reader, { t: 'read' });
  await until(() => b.found(reader), 'read');
  assert.deepEqual(b.found(reader).cores, { [x.key]: 2 });
  assert.equal(await fetch(b, x.key), true);
  // A stopped app says so to those with its link, and to nobody else.
  a.say(s, { t: 'keep', cores: [of(x)], ended: true });
  const late = await w.client();
  late.say(reader, { t: 'read' });
  assert.equal(await fetch(late, x.key), true);
  const old = await w.client();
  assert.equal(await fetch(old, x.key), false);
});

test('when a group moves on, who is not in it any more gets nothing there and adds nothing', async (t) => {
  const w = await world(t);
  const [a, b, out] = [await w.client(), await w.client(), await w.client()];
  const s = crypto.keyPair();
  const [x, y] = [await a.core(2000), await out.core(1000)];
  a.say(s, { t: 'keep', cores: [of(x)] });
  b.say(s, { t: 'keep', cores: [] });
  out.say(s, { t: 'keep', cores: [of(y)] });
  await until(() => a.last(s)?.cores[y.key] === 1 && out.last(s)?.cores[x.key] === 2, 'all three');
  a.say(s, { t: 'keep', cores: [of(x)], note: 'moved', ended: [a.device, b.device] });
  await until(() => out.conn.destroyed, 'let go');
  const stored = w.server.metrics().stored_bytes;
  // Back, with the same device.
  const again = await w.client({ keyPair: out.keyPair });
  const z = await again.core(3000);
  again.say(s, { t: 'keep', cores: [of(z)] });
  await until(() => again.last(s), 'an answer');
  assert.deepEqual([again.last(s).cores, again.last(s).notes], [{}, { [a.device]: 'moved' }]);
  again.say(s, { t: 'read' });
  assert.equal(await fetch(again, x.key), false);
  assert.equal(w.server.metrics().stored_bytes, stored);
  assert.equal(b.last(s).cores[x.key], 2);
});

test('an invite is closed as soon as nobody shows it any more', async (t) => {
  const w = await world(t);
  const [a, b] = [await w.client(), await w.client()];
  const s = crypto.keyPair();
  const box = random();
  a.say(s, { t: 'keep', cores: [], boxes: [{ id: box, expires: later() }] });
  await until(() => a.last(s), 'open');
  a.say(s, { t: 'keep', cores: [], boxes: [], n: 2 });
  await until(() => a.last(s).n === 2, 'closed');
  b.msg.send({ t: 'knock', box, data: 'aa' });
  await sleep(500);
  assert.deepEqual(a.last(s).knocks, []);
});
