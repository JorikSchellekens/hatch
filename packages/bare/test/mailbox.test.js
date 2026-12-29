// Groups and shared apps with a mailbox (packages/mailbox): what works while the other phone is away,
// what the server learns, and that nothing depends on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import createTestnet from 'hyperdht/testnet.js';
import { MailboxServer } from '../../mailbox/src/server.js';
import { start, until } from './helpers.js';
import { importInto } from '../src/backup/job.js';
import { Mailbox, PROTOCOL, spaceKeys, writeNote } from '../src/mailbox.js';
import Corestore from 'corestore';
import DHT from 'hyperdht';
import Protomux from 'protomux';
import c from 'compact-encoding';
import hyper from 'hypercore-crypto';

const hex = (x) => Buffer.from(x).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A test network with a mailbox. `phone(name)` starts one, or starts it again. */
async function world(t, limits = {}) {
  const testnet = await createTestnet(3);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-mailbox-'));
  const open = new Set();
  const seed = crypto.randomBytes(32);
  const w = {
    testnet,
    root,
    async serve() {
      w.server = new MailboxServer({ dir: path.join(root, 'server'), seed, dht: { bootstrap: testnet.bootstrap, port: 0, host: '127.0.0.1', local: true }, limits, tick: 200 });
      w.key = (await w.server.ready()).key;
      return w.server;
    },
    async phone(name, opts = {}) {
      const e = await start(path.join(root, name), testnet, name, { server: w.key, ...opts });
      open.add(e);
      const close = e.close.bind(e);
      e.close = () => (open.delete(e), close());
      /** The phone is put away: what it wrote has a moment to go out. */
      e.away = async () => {
        // On a busy machine a moment is not enough; the phone's job goes on with it (`unsent`), the tests have none.
        for (let i = 0; i < 5; i++) await e._flush();
        await e.suspend();
        await e.close();
      };
      return e;
    },
  };
  await w.serve();
  t.after(async () => {
    for (const e of [...open]) await e.close().catch(() => {});
    await w.also?.close().catch(() => {});
    await w.server.close().catch(() => {});
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return w;
}
const has = (e, g, id) => e.t.get(g, 'notes', id).catch(() => null);

test('a change and a file arrive although the two phones are never on at the same time', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  let b = await w.phone('Ben');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await b.join((await a.invite(g.id)).link);
  await b.away();
  const ref = await a.t.filePut(g.id, { base64: Buffer.from('a photo').toString('base64'), name: 'p.jpg' });
  await a.t.put(g.id, 'notes', 'one', { text: 'hello', photo: ref });
  await a.away();

  b = await w.phone('Ben');
  const got = await until(() => has(b, g.id, 'one'), 15000, 'the change');
  assert.equal(got.text, 'hello');
  assert.equal(fs.readFileSync((await b.t.fileGet(g.id, got.photo)).path, 'utf-8'), 'a photo');
  await b.t.put(g.id, 'notes', 'two', { text: 'back' });
  await b.away();
  a = await w.phone('Anna');
  await until(() => has(a, g.id, 'two'), 15000, 'the answer');
});

test('an invite opened while everyone is away finishes by itself: the link is remembered, the member answers from a background job', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await a.t.put(g.id, 'notes', 'one', { text: 'hello' });
  const { link } = await a.invite(g.id);
  await a.away();

  let b = await w.phone('Ben');
  await assert.rejects(b.join(link, { appId: 'trip', timeout: 1500 }), { code: 'NOBODY_ONLINE' });
  assert.equal(b.joins()[0].link, link);
  await b.away();

  a = await w.phone('Anna', { asleep: true });
  const t0 = Date.now();
  await a.catchUp(20000);
  assert.ok(a.events.some((e) => e.type === 'joined' && e.name === 'Ben'));
  await a.close();

  b = await w.phone('Ben', { asleep: true });
  await b.catchUp(20000);
  assert.ok(Date.now() - t0 < 20000, `both jobs in ${Date.now() - t0} ms`);
  const done = await until(() => b.events.find((e) => e.type === 'joinDone'), 5000, 'the join');
  assert.deepEqual([done.group, done.link, done.name], [g.id, link, 'Trip']);
  assert.equal((await has(b, g.id, 'one')).text, 'hello');
  assert.equal((await b.info(g.id)).writable, true);
  assert.deepEqual(b.joins(), []);
});

test('a phone put back from a backup returns to its group although nobody is on at the same time', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  let b = await w.phone('Ben');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await b.join((await a.invite(g.id)).link);
  await a.t.put(g.id, 'notes', 'one', { n: 1 });
  await until(() => has(b, g.id, 'one'), 15000, 'both have it');
  const out = path.join(w.root, 'backup');
  await b.exportData({ dir: out });
  await b.away(); // and this phone is gone
  await a.away();

  await importInto(path.join(w.root, 'Ben 2'), out);
  let n = await w.phone('Ben 2', { server: null }); // the backup knows the group's server
  assert.equal(n.waitingGroups().length, 1);
  await until(() => [...n.seeking][0]?.mailbox.open, 15000, 'the server');
  await sleep(500);
  await n.away();
  a = await w.phone('Anna', { asleep: true });
  await a.catchUp(20000);
  await a.away();
  n = await w.phone('Ben 2', { server: null });
  await until(() => n.scopes.has(g.id) && !n.waitingGroups().length, 20000, 'being let in');
  await until(() => has(n, g.id, 'one'), 15000, 'the note is there');
});

test('a link that was stopped lets nobody in, also through the mailbox', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  const { link, id } = await a.invite(g.id);
  await a.suspend();
  const b = await w.phone('Ben');
  await assert.rejects(b.join(link, { timeout: 1000 }), { code: 'NOBODY_ONLINE' });
  await a.uninvite(g.id, id);
  await a.resume();
  await sleep(3000);
  assert.equal((await a.info(g.id)).members.length, 1);
  assert.equal(b.joins().length, 1);
  assert.equal(b.forgetJoin(link), true);
  assert.deepEqual(b.joins(), []);
});

test('removing someone: the others follow to the new keys one by one, whoever is away when; the removed phone gets nothing new', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  let b = await w.phone('Ben');
  const c = await w.phone('Cleo');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  const { link } = await a.invite(g.id);
  await b.join(link);
  await c.join(link);
  await until(async () => (await b.info(g.id)).members.length === 3, 15000, 'three people');
  await b.away();
  const next = await a.remove(g.id, c.device);
  await a.t.put(next.id, 'notes', 'secret', { text: 'not for Cleo' });
  await a.away();

  b = await w.phone('Ben');
  await until(async () => (await b.list()).some((x) => x.id === next.id), 15000, 'the new group');
  await b.away();
  a = await w.phone('Anna');
  assert.deepEqual((await a.list()).map((x) => x.id), [next.id]);
  await until(async () => (await a.info(next.id)).members.length === 2, 15000, 'Ben let in');
  await a.away();
  b = await w.phone('Ben');
  await until(() => has(b, next.id, 'secret'), 15000, 'what was written meanwhile');
  await until(async () => (await b.info(next.id)).writable, 15000, 'Ben can write');
  assert.ok(!c.scopes.has(next.id));
  // The old group is closed at the server: it keeps no new logs and no invites for it.
  const old = [...w.server.spaces.values()].find((s) => s.closed);
  assert.ok(old && !Object.keys(old.boxes).length);
});

test('someone taken out of a group hears so from the server while nobody else is on, and files from before stay for the others', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  let b = await w.phone('Ben');
  let c = await w.phone('Cleo');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  const { link } = await a.invite(g.id);
  await b.join(link);
  await c.join(link);
  await until(async () => (await b.info(g.id)).members.length === 3, 15000, 'three people');
  const ref = await a.t.filePut(g.id, { base64: Buffer.from('a photo').toString('base64'), name: 'p.jpg' });
  await a.t.put(g.id, 'notes', 'one', { photo: ref });
  await until(() => has(b, g.id, 'one'), 15000, 'the note');
  await c.away();
  const next = await a.remove(g.id, c.device);
  await until(async () => (await b.list()).some((x) => x.id === next.id && x.canChange), 15000, 'Ben in the new group');
  await b.away();
  await a.away();

  c = await w.phone('Cleo');
  await until(async () => (await c.info(g.id)).removed, 15000, 'Cleo hears it');
  assert.equal(c.scopes.get(g.id).mailbox, null);
  b = await w.phone('Ben');
  const { photo } = await until(() => has(b, next.id, 'one'), 15000, 'the note in the new group');
  assert.equal(fs.readFileSync((await b.t.fileGet(next.id, photo)).path, 'utf-8'), 'a photo');
});

test('the server cannot say that a friend has a change: only their own signed note does', async (t) => {
  const w = await world(t);
  const a = await w.phone('Anna');
  const b = await w.phone('Ben');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await b.join((await a.invite(g.id)).link);
  await until(async () => (await a.info(g.id)).sync.state === 'current', 15000, 'up to date');
  await b.away();
  await a.t.put(g.id, 'notes', 'one', { n: 1 });
  await until(async () => (await a.info(g.id)).sync.state === 'sent', 15000, 'sent');
  const e = a.scopes.get(g.id);
  const mine = hex(e.scope.writerKey).slice(0, 16);
  const all = { read: { [mine]: 1e6 } };
  const { cores } = e.mailbox.state(e.space);
  const key = e.scope.encryptionKey;
  // A made up one, one that another phone signed, and one that has everything but the group's key.
  for (const note of ['x', writeNote(all, key, hyper.keyPair()), writeNote(all, crypto.randomBytes(32), b.keyPair), { read: {} }, null]) {
    await a._heard(e, { cores, notes: { [b.device]: note }, knocks: [] });
    assert.deepEqual((await a.info(g.id)).sync, { state: 'sent', waiting: [b.device] });
  }
  await a._heard(e, { cores, notes: { [b.device]: writeNote(all, key, b.keyPair) }, knocks: [] });
  assert.deepEqual((await a.info(g.id)).sync.waiting, []);
});

test('a shared app: opened, updated and stopped while the sender is away; only the newest version is kept', async (t) => {
  const w = await world(t);
  const zip = (n) => Buffer.concat(Array.from({ length: 4000 }, (_, i) => crypto.createHash('sha512').update(`v${n} ${i}`).digest())).toString('base64');
  let a = await w.phone('Anna');
  const { link } = await a.shareApp('tips', { base64: zip(1), name: 'Tips', version: '1' });
  await a.away();
  let b = await w.phone('Ben');
  const got = await b.shareFetch(link, { reach: 10000 });
  assert.ok(fs.readFileSync(got.path).equals(Buffer.from(zip(1), 'base64')));
  await b.shareFollow(link, { appId: 'tips', version: '1' });
  await b.away();
  const before = w.server.metrics().stored_bytes;
  for (const v of [2, 3, 4]) {
    a = await w.phone('Anna');
    await a.shareApp('tips', { base64: zip(v), name: 'Tips', version: String(v) });
    await a.away();
  }
  assert.ok(w.server.metrics().stored_bytes < before * 1.5, `${before} -> ${w.server.metrics().stored_bytes}`);
  b = await w.phone('Ben');
  await until(() => b.events.find((e) => e.type === 'shareUpdate' && e.version === '4'), 15000, 'the update');
  assert.ok(fs.readFileSync((await b.shareFollowGet('tips')).path).equals(Buffer.from(zip(4), 'base64')));
  await b.shareFollowSet('tips', '4');
  await b.away();
  a = await w.phone('Anna');
  await a.shareStop('tips');
  await a.away();
  b = await w.phone('Ben');
  await until(() => b.events.find((e) => e.type === 'shareStopped'), 15000, 'the end');
  await assert.rejects(b.shareFetch(link, { reach: 10000 }), { code: 'STOPPED' });
});

test('the server holds no names, text or keys, and nothing of the personal data', async (t) => {
  const w = await world(t);
  const a = await w.phone('Annabella');
  const b = await w.phone('Benedetto');
  await a.put({ ns: 'notes', c: 'notes', id: 'mine', v: { text: 'personalwords' } });
  const g = await a.create({ appId: 'tripsplitter', name: 'Lisbontrip' });
  await b.join((await a.invite(g.id)).link);
  await a.t.filePut(g.id, { base64: Buffer.from('filewords filewords').toString('base64'), name: 'filename.txt' });
  await a.t.put(g.id, 'notes', 'one', { text: 'groupwords' });
  await b.away();
  await a.away();
  await w.server.close();
  const all = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : all.push(fs.readFileSync(path.join(d, f.name)))));
  walk(path.join(w.root, 'server'));
  const bytes = Buffer.concat(all);
  assert.ok(bytes.length > 1000);
  const rec = a.index.find((r) => r.key === g.id);
  for (const word of ['Annabella', 'Benedetto', 'personalwords', 'tripsplitter', 'Lisbontrip', 'filewords', 'filename', 'groupwords', rec.encryptionKey]) assert.equal(bytes.includes(word), false, word);
  assert.equal(bytes.includes(Buffer.from(rec.encryptionKey, 'hex')), false);
  // The owner's own scope: not even its key.
  const own = a.index.find((r) => r.kind === 'personal');
  assert.equal(bytes.includes(own.key) || bytes.includes(Buffer.from(own.key, 'hex')), false);
});

test('without the server everything works as before between phones that are on together, and picks up when it is back', async (t) => {
  const w = await world(t);
  await w.server.close();
  let a = await w.phone('Anna');
  const b = await w.phone('Ben');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await b.join((await a.invite(g.id)).link, { timeout: 20000 });
  await a.t.put(g.id, 'notes', 'one', { n: 1 });
  await until(() => has(b, g.id, 'one'), 15000, 'directly');
  const { link } = await a.shareApp('tips', { base64: Buffer.from('zip').toString('base64'), version: '1' });
  assert.equal((await b.shareFetch(link)).version, '1');
  await w.serve();
  await until(() => a.mailboxes.get(w.key).open, 30000, 'the server again');
  await b.away();
  await a.t.put(g.id, 'notes', 'two', { n: 2 });
  await a.away();
  await until(() => has2(w, g.id, 'two'), 20000, 'through it');
  async function has2(world_, id, rec) {
    has2.b ??= await world_.phone('Ben');
    return has(has2.b, id, rec);
  }
});

test('phones of which one has no server, or an older Hatch, still sync directly', async (t) => {
  const w = await world(t);
  const a = await w.phone('Anna');
  const old = await w.phone('Olaf');
  assert.equal((await old.setServer({ use: 'off' })).use, 'off');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await old.join((await a.invite(g.id)).link, { timeout: 20000 });
  assert.equal(old.mailboxes.size, 0);
  await old.t.put(g.id, 'notes', 'from old', { n: 1 }).catch(() => {});
  await old.t.put(g.id, 'notes', 'fromold', { n: 1 });
  await until(() => has(a, g.id, 'fromold'), 15000, 'from the old one');
  // Someone who can only be met directly: the background job stays its whole time for them.
  await old.close();
  await a.suspend();
  const t0 = Date.now();
  await a.catchUp(3000);
  assert.ok(Date.now() - t0 >= 3000);
});

test('the background job ends as soon as this phone and the server have the same', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  let b = await w.phone('Ben');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await b.join((await a.invite(g.id)).link);
  await b.away();
  await a.t.put(g.id, 'notes', 'one', { n: 1 });
  await a.away();
  b = await w.phone('Ben', { asleep: true });
  const t0 = Date.now();
  await b.catchUp(60000);
  assert.ok(Date.now() - t0 < 10000, `${Date.now() - t0} ms`);
  assert.ok(await has(b, g.id, 'one'));
  assert.ok(b.swarm.suspended);
});

test('what the screen may say: waiting, sent, up to date, no connection', async (t) => {
  const w = await world(t);
  const a = await w.phone('Anna');
  let b = await w.phone('Ben');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  const sync = async () => (await a.info(g.id)).sync;
  assert.equal(await sync(), null);
  await b.join((await a.invite(g.id)).link);
  await until(async () => (await sync()).state === 'current', 15000, 'up to date');
  await b.away();
  await a.t.put(g.id, 'notes', 'one', { n: 1 });
  await until(async () => (await sync()).state === 'sent', 15000, 'sent');
  assert.deepEqual((await sync()).waiting, [b.device]);
  b = await w.phone('Ben');
  await until(async () => (await sync()).state === 'current', 15000, 'fetched');
  await b.away();
  await w.server.close();
  await until(() => !a.mailboxes.get(w.key).open, 20000, 'the server gone');
  await a.t.put(g.id, 'notes', 'two', { n: 2 });
  assert.deepEqual(await sync(), { state: 'waiting', waiting: [b.device] });
  await a.suspend();
  assert.equal((await sync()).state, 'offline');
  const { text } = await a.report();
  for (const secret of ['Anna', 'Ben', 'Trip', g.id, a.device, b.device, w.key, '127.0.0.1']) assert.equal(text.includes(secret), false, secret);
  assert.match(text, /Group 1: 2 people, 0 others here/);
});

test('the person turns the server off, on, or uses their own; what they brought goes with them', async (t) => {
  const w = await world(t);
  let a = await w.phone('Anna');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await a.shareApp('tips', { base64: Buffer.from('zip').toString('base64'), version: '1' });
  await until(() => w.server.metrics().cores === 2 && w.server.metrics().stored_bytes > 0, 15000, 'kept');
  assert.deepEqual(await a.getServer(), { use: 'hatch', key: null, hatch: true, connected: true });
  await a.setServer({ use: 'off' });
  await until(() => w.server.metrics().spaces === 0 && w.server.metrics().stored_bytes === 0, 5000, 'gone from the server');
  await a.close();
  a = await w.phone('Anna');
  assert.equal(a.mailboxes.size, 0);
  assert.equal((await a.info(g.id)).writable, true);
  await assert.rejects(a.setServer({ use: 'own', key: 'x' }), { code: 'BAD_ARGS' });

  const other = new MailboxServer({ dir: path.join(w.root, 'own'), seed: crypto.randomBytes(32), dht: { bootstrap: w.testnet.bootstrap, port: 0, host: '127.0.0.1', local: true }, tick: 200 });
  const { key } = await other.ready();
  w.also = other;
  assert.equal((await a.setServer({ use: 'own', key })).key, key);
  // The group stays where the others in it look; a new one goes to the person's own.
  await until(() => w.server.metrics().spaces === 2, 15000, 'back where they were');
  const g2 = await a.create({ appId: 'trip', name: 'Another' });
  await until(() => other.metrics().stored_bytes > 0, 15000, 'on their own');
  const { link } = await a.invite(g2.id);
  await a.away();
  // Someone with the usual server follows the link to that one.
  const b = await w.phone('Ben');
  await assert.rejects(b.join(link, { timeout: 1500 }), { code: 'NOBODY_ONLINE' });
  a = await w.phone('Anna');
  await until(() => b.events.find((e) => e.type === 'joinDone'), 20000, 'the join');
  assert.equal(b.index.find((r) => r.key === g2.id).server, key);
});

test('written with no server in reach: Hatch is told to try again when there is a network', async (t) => {
  const w = await world(t);
  const a = await w.phone('Anna');
  const g = await a.create({ appId: 'trip', name: 'Trip' });
  await a.suspend();
  assert.equal(a.events.some((e) => e.type === 'unsent'), false);
  await a.resume();
  await w.server.close();
  await until(() => !a.mailboxes.get(w.key).open, 20000, 'gone');
  await a.t.put(g.id, 'notes', 'one', { n: 1 });
  await a.suspend();
  assert.ok(a.events.some((e) => e.type === 'unsent'));
});

test('a server that talks without end, or says far too much, is let go and left alone for a while', async (t) => {
  const testnet = await createTestnet(3);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-mailbox-'));
  const [there, here] = [new DHT({ bootstrap: testnet.bootstrap }), new DHT({ bootstrap: testnet.bootstrap })];
  const store = new Corestore(root);
  t.after(async () => {
    await store.close();
    for (const d of [there, here]) await d.destroy();
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const space = spaceKeys(crypto.randomBytes(32));
  const maker = hex(crypto.randomBytes(32));
  for (const flood of [
    (msg, id) => {
      for (let i = 0; i < 20_000; i++) msg.send({ t: 'state', space: id, n: i, cores: Object.fromEntries(Array.from({ length: 5 }, () => [hex(crypto.randomBytes(32)), 1])), notes: {}, knocks: [] });
    },
    (msg, id) => msg.send({ t: 'state', space: id, cores: {}, notes: { [maker]: 'x'.repeat(2_000_000) }, knocks: [] }),
  ]) {
    let lines = 0;
    let id = null;
    const server = there.createServer((conn) => {
      lines++;
      conn.on('error', () => {});
      const channel = Protomux.from(conn).createChannel({ protocol: PROTOCOL });
      const msg = channel.addMessage({ encoding: c.json, onmessage: () => {} });
      channel.open();
      conn.opened.then(() => flood(msg, id));
    });
    await server.listen(hyper.keyPair());
    const m = new Mailbox({ dht: () => here, key: server.publicKey, keyPair: hyper.keyPair(), store });
    let running = 0;
    let most = 0;
    let heard = 0;
    id = m.add({
      keyPair: space,
      maker,
      list: async () => ({ cores: [] }),
      hear: async () => {
        heard++;
        most = Math.max(most, ++running);
        await sleep(20);
        running--;
      },
    });
    m.on();
    await until(() => lines === 1 && !m.conn, 15000, 'let go');
    await sleep(2500);
    assert.equal(lines, 1);
    assert.ok(most <= 1 && heard < 300, `${most} at once, ${heard} in all`);
    assert.ok((m.rooms.get(id)?.keys.size ?? 0) <= 5);
    await m.close();
    await server.close();
  }
});
