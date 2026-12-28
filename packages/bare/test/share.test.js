// Share links (SPEC 6.5): one phone serves an app, another fetches it with the
// link. Engines on a local HyperDHT testnet, then two Bare processes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import b4a from 'b4a';
import createTestnet from 'hyperdht/testnet.js';
import { setup, start, until } from './helpers.js';
import hcrypto from 'hypercore-crypto';
const topicOf = (key) => hcrypto.discoveryKey(key);
import { spawnProcess, bareBin } from './client.js';
import { parseAppLink, makeLink } from '../src/link.js';

const zipOf = (n, seed = 1) => {
  // Random bytes: a zip is already compressed, so this is the honest size.
  const b = crypto.randomBytes(n);
  b[0] = seed;
  return b;
};

test('share: the sender serves, a receiver with the link fetches; a wrong secret reads nothing', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const zip = zipOf(1024 * 1024 + 123);
  const s = await a.shareApp('tip-splitter', { base64: zip.toString('base64'), name: 'Tip Splitter', version: 'v1' });
  assert.match(s.link, /^https:\/\/hatch\.mempoolsurfer\.com\/a\/[0-9a-f]{16}#/);
  assert.deepEqual(await b.linkPeek(s.link), { kind: 'app', id: s.id, name: 'Tip Splitter', icon: null, color: null, group: null, role: null, from: 'Jorik', known: false, mine: false, here: null }, 'Jorik is not in a group with b: the name is only what the link says');
  // The same app shares under the same link, and an unchanged package is not appended again.
  const again = await a.shareApp('tip-splitter', { base64: zip.toString('base64'), name: 'Tip Splitter', version: 'v1' });
  assert.equal(again.link, s.link);

  const t0 = Date.now();
  const got = await b.shareFetch(s.link, { reach: 20000 });
  const ms = Date.now() - t0;
  console.log(`  fetched ${zip.length} bytes in ${ms} ms on the testnet (engine ms ${got.ms})`);
  assert.deepEqual(fs.readFileSync(got.path), zip);
  assert.equal(got.name, 'Tip Splitter');
  assert.equal(got.from, 'Jorik');
  assert.equal(got.version, 'v1');
  assert.ok(got.path.startsWith(b.dir), 'the zip stays in the engine folder');
  const progress = b.events.filter((e) => e.type === 'shareProgress' && e.id === s.id);
  assert.ok(progress.length > 2 && progress.at(-1).got === progress.at(-1).total, 'progress events up to the end');

  // The core key and topic without the secret: the blocks do not open.
  const p = parseAppLink(s.link);
  const forged = makeLink('https://hatch.mempoolsurfer.com', { id: p.id, key: p.key, secret: b4a.alloc(32, 9), name: 'Tip Splitter' });
  await assert.rejects(b.shareFetch(forged, { reach: 20000 }), (e) => e.code === 'BAD_SECRET');
  // A share id that does not match the key: refused before any network.
  const wrongId = makeLink('https://hatch.mempoolsurfer.com', { id: '0000000000000000', key: p.key, secret: p.secret });
  assert.throws(() => b.shareFetch(wrongId), (e) => e.code === 'BAD_LINK');
  assert.deepEqual(a.shareList().map((x) => x.appId), ['tip-splitter']);
});

test('share: re-sharing after a change serves the new version under the same link', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const v1 = zipOf(200 * 1024, 1);
  const v2 = zipOf(300 * 1024, 2);
  const s1 = await a.shareApp('notes', { base64: v1.toString('base64'), name: 'Notes', version: 'v1' });
  assert.deepEqual(fs.readFileSync((await b.shareFetch(s1.link, { reach: 20000 })).path), v1);
  const s2 = await a.shareApp('notes', { base64: v2.toString('base64'), name: 'Notes', version: 'v2' });
  assert.equal(s2.link, s1.link);
  const got = await b.shareFetch(s1.link, { reach: 20000 });
  assert.equal(got.version, 'v2');
  assert.deepEqual(fs.readFileSync(got.path), v2);
});

test('share: the sender is offline, the receiver hears so after the reach timeout', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const { link } = await a.shareApp('hello', { base64: zipOf(10 * 1024).toString('base64'), name: 'Hello' });
  await a.close();
  const t0 = Date.now();
  await assert.rejects(b.shareFetch(link, { reach: 3000 }), (e) => e.code === 'NOT_REACHABLE');
  const waited = Date.now() - t0;
  assert.ok(waited < 10000, `gave up after ${waited} ms`);
  // The sender comes back (Hatch opened again): the link works, served from disk.
  const a2 = await s.start(s.dirs[0]);
  s.engines[0] = a2;
  assert.equal(a2.shareList().length, 1);
  const got = await b.shareFetch(link, { reach: 20000 });
  assert.equal(got.name, 'Hello');
});

test('stop sharing: new fetches get STOPPED, followers keep their copy and hear "no longer updated"', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const { link, at } = await a.shareApp('hello', { base64: zipOf(10 * 1024).toString('base64'), name: 'Hello', version: 'h1' });
  assert.ok(at > 0);
  await b.shareFetch(link, { reach: 20000 });
  await b.shareFollow(link, { appId: 'hello', version: 'h1' });
  assert.deepEqual(a.shareList({ appId: 'hello' }).map((x) => x.scope), [null]);
  assert.equal(await a.shareStop('hello'), true);
  assert.equal(await a.shareStop('hello'), false, 'already stopped');
  assert.deepEqual(a.shareList(), []);
  // The secret is gone from the sender's records.
  assert.ok(!fs.readFileSync(path.join(a.dir, 'shares.json'), 'utf-8').includes(b4a.toString(parseAppLink(link).secret, 'hex')));
  await until(() => b.events.find((e) => e.type === 'shareStopped' && e.appId === 'hello'), 20000, 'shareStopped');
  assert.deepEqual(b.shareFollowList(), [], 'the follow ended');
  // Nobody new can fetch it, now or after the sender restarts.
  const c = await s.start(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-groups-')), 'Ana');
  s.engines.push(c);
  await assert.rejects(c.shareFetch(link, { reach: 20000 }), (e) => e.code === 'STOPPED');
  await a.close();
  const a2 = await s.start(s.dirs[0]);
  s.engines[0] = a2;
  await assert.rejects(c.shareFetch(link, { reach: 20000 }), (e) => e.code === 'STOPPED');
  // Sharing again makes a new link.
  const again = await a2.shareApp('hello', { base64: zipOf(10 * 1024).toString('base64'), name: 'Hello', version: 'h2' });
  assert.notEqual(again.link, link);
  assert.equal((await c.shareFetch(again.link, { reach: 20000 })).version, 'h2');
});

test('authenticity: only the share core\'s key can feed a follower, even someone holding the link', async (t) => {
  const s = await setup(3);
  t.after(s.teardown);
  const [a, b, mallory] = s.engines;
  const { link } = await a.shareApp('notes', { base64: zipOf(20 * 1024).toString('base64'), name: 'Notes', version: 'n1' });
  await b.shareFetch(link, { reach: 20000 });
  await b.shareFollow(link, { appId: 'notes', version: 'n1' });
  const p = parseAppLink(link);
  // Mallory has the whole link but not the core's signing key: the core is not writable for her.
  const theirs = mallory.store.get({ key: p.key });
  await theirs.ready();
  assert.equal(theirs.writable, false);
  await assert.rejects(theirs.append(b4a.from('forged')));
  await theirs.close();
  // She serves her own core, sealed with the stolen secret, on the share's topic.
  const fake = mallory.store.get({ name: 'fake' });
  await fake.ready();
  const { seal } = await import('../src/shares.js');
  const sodium = (await import('sodium-native')).default;
  const k = b4a.alloc(32);
  sodium.crypto_generichash(k, b4a.from('hatch-share-v1'), p.secret);
  const evil = zipOf(1024, 9);
  await fake.append([seal(evil, k), seal(b4a.from(JSON.stringify({ v: 1, start: 0, blocks: 1, size: evil.length, sha256: 'x', name: 'Notes', from: 'Jorik', version: 'evil' })), k)]);
  mallory.swarm.join(topicOf(p.key), { server: true, client: false });
  await new Promise((r) => setTimeout(r, 3000));
  assert.ok(!b.events.some((e) => e.type === 'shareUpdate' && e.version === 'evil'), 'no version from another writer');
  // The real sender still gets through.
  await a.shareApp('notes', { base64: zipOf(20 * 1024, 2).toString('base64'), name: 'Notes', version: 'n2' });
  await until(() => b.events.find((e) => e.type === 'shareUpdate' && e.version === 'n2'), 20000, 'real update');
});

test('follow: the receiver hears about the sender\'s new version and gets it; restart keeps following', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const v1 = zipOf(150 * 1024, 1);
  const { link } = await a.shareApp('tip-splitter', { base64: v1.toString('base64'), name: 'Tip Splitter', version: 'aaaa' });
  const first = await b.shareFetch(link, { reach: 20000 });
  assert.equal(first.version, 'aaaa');
  // Installed here as "tip-splitter-2" (a received app may get a new id).
  await b.shareFollow(link, { appId: 'tip-splitter-2', version: first.version });
  assert.deepEqual(b.shareFollowList().map((f) => [f.appId, f.version]), [['tip-splitter-2', 'aaaa']]);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!b.events.some((e) => e.type === 'shareUpdate'), 'no event for the version already installed');

  // The sender changes the app: same link, new version.
  const v2 = zipOf(220 * 1024, 2);
  const t0 = Date.now();
  await a.shareApp('tip-splitter', { base64: v2.toString('base64'), name: 'Tip Splitter', version: 'bbbb' });
  const ev = await until(() => b.events.find((e) => e.type === 'shareUpdate' && e.version === 'bbbb'), 20000, 'shareUpdate');
  console.log(`  update noticed ${Date.now() - t0} ms after the sender appended it`);
  assert.equal(ev.appId, 'tip-splitter-2');
  assert.equal(ev.from, 'Jorik');
  const got = await b.shareFollowGet('tip-splitter-2');
  assert.deepEqual(fs.readFileSync(got.path), v2);
  assert.equal(got.version, 'bbbb');
  b.shareFollowSet('tip-splitter-2', 'bbbb');

  // The receiver restarts while the sender changes it again: on start it still follows and hears.
  await b.close();
  const v3 = zipOf(90 * 1024, 3);
  await a.shareApp('tip-splitter', { base64: v3.toString('base64'), name: 'Tip Splitter', version: 'cccc' });
  const b2 = await s.start(s.dirs[1]);
  s.engines[1] = b2;
  await until(() => b2.events.find((e) => e.type === 'shareUpdate' && e.version === 'cccc'), 20000, 'update after restart');
  assert.deepEqual(fs.readFileSync((await b2.shareFollowGet('tip-splitter-2')).path), v3);
  // A local fork (or a deleted app): unfollow, nothing more arrives.
  assert.equal(await b2.shareUnfollow('tip-splitter-2'), true);
  assert.deepEqual(b2.shareFollowList(), []);
  await assert.rejects(b2.shareFollowGet('tip-splitter-2'), (e) => e.code === 'NOT_FOLLOWING');
});

const runtime = process.env.HATCH_BARE_RUNTIME ?? (bareBin() ? 'bare' : 'node');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-share-'));

test(`share between two groups processes (${runtime}): fetched with the link, refused without the secret`, async (t) => {
  const testnet = await createTestnet(3);
  const bootstrap = testnet.bootstrap.map((x) => `${x.host}:${x.port}`).join(',');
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
  const zip = zipOf(3 * 1024 * 1024);
  const file = path.join(da, 'out.hatch');
  fs.writeFileSync(file, zip);
  const s = await a.call('shareApp', 'tip-splitter', { path: file, name: 'Tip Splitter' });
  assert.equal((await b.call('linkPeek', s.link)).from, 'Jorik');
  const t0 = Date.now();
  const got = await b.call('shareFetch', s.link, { reach: 20000 });
  console.log(`  ${runtime}: fetched ${zip.length} bytes in ${Date.now() - t0} ms between processes`);
  assert.deepEqual(fs.readFileSync(got.path), zip);
  const p = parseAppLink(s.link);
  const forged = makeLink('https://hatch.mempoolsurfer.com', { id: p.id, key: p.key, secret: b4a.alloc(32, 7) });
  await assert.rejects(b.call('shareFetch', forged, { reach: 20000 }), (e) => e.code === 'BAD_SECRET');
  // Apps cannot share or fetch: only Hatch can.
  await assert.rejects(b.callAs('tip-splitter', 'shareFetch', s.link), /cannot call shareFetch/);
  await assert.rejects(a.callAs('tip-splitter', 'shareApp', 'x', { path: '/etc/hosts' }), /cannot call shareApp/);
});

test('the sender\'s Hatch is killed and starts again: the link works without waiting for the dead connection to time out', async (t) => {
  const testnet = await createTestnet(3);
  const bootstrap = testnet.bootstrap.map((x) => `${x.host}:${x.port}`).join(',');
  const [da, db] = [tmp(), tmp()];
  const sender = async () => {
    const p = spawnProcess('node', ['groups', '--dir', da, '--bootstrap', bootstrap]);
    await p.waitEvent((e) => e.type === 'ready');
    return p;
  };
  let a = await sender();
  const b = await start(db, testnet, 'Sam');
  t.after(async () => {
    a.kill();
    await b.close();
    await testnet.destroy();
    for (const d of [da, db]) fs.rmSync(d, { recursive: true, force: true });
  });
  const { link } = await a.call('shareApp', 'notes', { base64: zipOf(10 * 1024).toString('base64'), name: 'Notes', version: 'v1' });
  await b.shareFetch(link, { reach: 20000 });
  a.kill(); // no goodbye: to the receiver the connection looks open for some 15 s more
  await a.exited;
  a = await sender();
  assert.equal(b.swarm.connections.size, 1, 'the dead connection still looks open');
  const t0 = Date.now();
  assert.equal((await b.shareFetch(link, { reach: 45000 })).version, 'v1');
  console.log(`  back after ${Date.now() - t0} ms`);
  assert.ok(Date.now() - t0 < 14000, `fetched ${Date.now() - t0} ms after the sender came back`);
});
