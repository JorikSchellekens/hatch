import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { setup, until, groupOf } from './helpers.js';
import { parseLink } from '../src/link.js';

const recs = async (e, id, c) => (await e.t.query(id, c)).sort((x, y) => x.id.localeCompare(y.id));

test('invite, join, and records sync both ways', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const g = await a.create({ appId: 'trip-splitter', appName: 'Trip Splitter', name: 'Trip to Lisbon' });
  const { link } = await a.invite(g.id);
  const peek = await b.linkPeek(link);
  assert.equal(peek.group, 'Trip to Lisbon');
  assert.equal(peek.from, 'Jorik');
  assert.ok(link.startsWith('https://hatch.mempoolsurfer.com/a/'));
  assert.ok(!link.split('#')[0].includes(parseLink(link).invite), 'the secret is only in the fragment');
  const t0 = Date.now();
  const info = await b.join(link, { timeout: 30000 });
  console.log(`  join took ${Date.now() - t0} ms on the testnet`);
  assert.equal(info.id, g.id);
  assert.equal(info.appId, 'trip-splitter');
  assert.ok(info.writable);
  await a.t.put(g.id, 'trip.expenses', 'e1', { what: 'Dinner', amount: 60, paidBy: a.device });
  await b.t.put(g.id, 'trip.expenses', 'e2', { what: 'Taxi', amount: 20, paidBy: b.device });
  for (const e of [a, b]) await until(async () => (await e.t.query(g.id, 'trip.expenses')).length === 2, 15000, 'two expenses');
  const ra = await recs(a, g.id, 'trip.expenses');
  assert.deepEqual(ra.map((r) => r.what), ['Dinner', 'Taxi']);
  assert.equal(ra[1].by, b.device);
  const ib = await b.info(g.id);
  assert.deepEqual(ib.members.map((m) => m.name).sort(), ['Jorik', 'Sam']);
  await until(async () => (await a.info(g.id)).online === 2, 15000, 'both online');
  assert.ok(a.events.some((e) => e.type === 'joined' && e.name === 'Sam'));
});

test('patch merges fields; delete; offline writes merge on reconnect', async (t) => {
  const { engines, teardown } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const { id } = await groupOf(engines, { appId: 'shopping', name: 'Flat 3' });
  await a.t.put(id, 'shop.items', 'milk', { name: 'Milk', done: false });
  for (const e of [b, c]) await until(() => e.t.get(id, 'shop.items', 'milk'), 15000, 'milk');
  // Everyone goes offline and changes different things.
  await a.suspend(); await b.suspend(); await c.suspend();
  await a.t.patch(id, 'shop.items', 'milk', { done: true });
  await b.t.patch(id, 'shop.items', 'milk', { name: 'Oat milk' });
  await c.t.put(id, 'shop.items', 'bread', { name: 'Bread', done: false });
  await b.t.put(id, 'shop.items', 'eggs', { name: 'Eggs' });
  await a.t.del(id, 'shop.items', 'eggs'); // not there for a yet: false, no-op
  await a.resume(); await b.resume(); await c.resume();
  const want = JSON.stringify([['bread', 'Bread', false], ['eggs', 'Eggs', undefined], ['milk', 'Oat milk', true]]);
  for (const e of engines) {
    await until(async () => JSON.stringify((await recs(e, id, 'shop.items')).map((r) => [r.id, r.name, r.done])) === want, 30000, 'merged list');
  }
  await c.t.del(id, 'shop.items', 'bread');
  for (const e of engines) await until(async () => !(await e.t.get(id, 'shop.items', 'bread')), 15000, 'bread gone');
});

test('files: put on one phone, fetched on demand by another', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const { id } = await groupOf(engines, { appId: 'photos', name: 'Lisbon photos' });
  const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
  const ref = await a.t.filePut(id, { base64: bytes.toString('base64'), name: 'sunset.jpg', type: 'image/jpeg' });
  await a.t.put(id, 'feed.posts', 'p1', { caption: 'Sunset', photo: ref });
  const post = await until(() => b.t.get(id, 'feed.posts', 'p1'), 15000, 'post');
  const got = await b.t.fileGet(id, post.photo);
  assert.equal(fs.readFileSync(got.path).length, bytes.length);
  assert.ok(got.path.startsWith(b.dir), 'files stay in the engine folder');
});

test('the app travels in the group as its share link; members follow it', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const { id } = await groupOf(engines);
  const v1 = Buffer.from('PK fake app zip ' + 'x'.repeat(5000));
  const { link } = await a.shareApp('trip-splitter', { base64: v1.toString('base64'), version: 'v1', name: 'Trip Splitter', scope: id });
  await a.setApp(id, { link, version: 'v1', name: 'Trip Splitter' });
  await assert.rejects(b.setApp(id, { link, version: 'v2' }), /Only the person who made the group/);
  await assert.rejects(b.shareApp('trip-splitter', { base64: v1.toString('base64'), scope: id }), /Only the person who made the group/);
  // A group's share is its own: the direct link of the same app is a different one.
  const direct = await a.shareApp('trip-splitter', { base64: v1.toString('base64'), version: 'v1', name: 'Trip Splitter' });
  assert.notEqual(direct.link, link);
  // The phone that signed the link is in a group with b.
  assert.equal((await b.linkPeek(link)).known, true);
  await assert.rejects(a.setApp(id, { link: 'https://example.com/a/x', version: 'v2' }), (e) => e.code === 'BAD_LINK');
  const app = await until(() => b.appInfo(id), 15000, 'app record');
  assert.equal(app.link, link);
  assert.ok(b.events.some((e) => e.type === 'app'));
  // The member installs it like anyone with the link, and follows it.
  const got = await b.shareFetch(app.link, { reach: 20000 });
  assert.equal(got.version, 'v1');
  assert.deepEqual(fs.readFileSync(got.path), v1);
  await b.shareFollow(app.link, { appId: 'trip-splitter', version: got.version });
  const v2 = Buffer.from('PK fake app zip v2 ' + 'y'.repeat(6000));
  await a.shareApp('trip-splitter', { base64: v2.toString('base64'), version: 'v2', name: 'Trip Splitter', scope: id });
  await until(() => b.events.find((e) => e.type === 'shareUpdate' && e.version === 'v2'), 20000, 'update');
  assert.deepEqual(fs.readFileSync((await b.shareFollowGet('trip-splitter')).path), v2);
});

test('remove a member: the rest move to a new key, the removed one sees nothing new', async (t) => {
  const { engines, teardown, start, dirs } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const { id } = await groupOf(engines, { appId: 'chat', name: 'Friends' });
  await a.t.put(id, 'chat.messages', 'm1', { text: 'hi all' });
  const { link } = await a.shareApp('chat', { base64: Buffer.from('PK chat v1').toString('base64'), version: 'c1', name: 'Chat', scope: id });
  await a.setApp(id, { link, version: 'c1', name: 'Chat' });
  const direct = await a.shareApp('chat', { base64: Buffer.from('PK chat v1').toString('base64'), version: 'c1', name: 'Chat' });
  for (const e of [b, c]) await until(() => e.t.get(id, 'chat.messages', 'm1'), 15000, 'm1');
  // b and c installed the app from the group's link and follow it.
  for (const e of [b, c]) {
    await e.shareFetch(link, { reach: 20000 });
    await e.shareFollow(link, { appId: 'chat', version: 'c1' });
  }
  const moved = await a.remove(id, c.device);
  // The app's group share rotated: a new link in the new group; the old one stopped.
  const next = (await a.appInfo(moved.id)).link;
  assert.ok(next && next !== link, 'a new link for the new group');
  assert.equal((await a.appInfo(moved.id)).version, 'c1');
  assert.deepEqual(a.shareList({ appId: 'chat' }).map((x) => x.scope).sort(), [moved.id, null].sort());
  await until(() => c.events.find((e) => e.type === 'shareStopped' && e.appId === 'chat'), 20000, 'c stops getting updates');
  // The old group never gets the app again (that would reach the removed phone).
  await assert.rejects(a.shareApp('chat', { base64: Buffer.from('PK chat v1').toString('base64'), version: 'c1', scope: id }), (e) => e.code === 'MOVED');
  await assert.rejects(a.setApp(id, { link: next, version: 'c1' }), (e) => e.code === 'MOVED');
  await assert.rejects(c.shareFetch(link, { reach: 20000 }), (e) => e.code === 'STOPPED');
  // b follows the new link (what Hatch does on the group's "app" event) and gets the next change.
  await until(async () => (await b.list({ appId: 'chat' })).some((g) => g.id === moved.id), 30000, 'b in new group');
  await until(() => b.appInfo(moved.id), 20000, 'new app record at b');
  await b.shareFollow((await b.appInfo(moved.id)).link, { appId: 'chat', version: 'c1' });
  await a.shareApp('chat', { base64: Buffer.from('PK chat v2').toString('base64'), version: 'c2', name: 'Chat', scope: moved.id });
  await until(() => b.events.find((e) => e.type === 'shareUpdate' && e.version === 'c2'), 20000, 'b gets c2');
  // The direct link is untouched by the rotation.
  assert.equal((await c.shareFetch(direct.link, { reach: 20000 })).version, 'c1');
  assert.notEqual(moved.id, id);
  // b follows to the new group and can write there.
  await until(async () => (await b.list({ appId: 'chat' })).some((g) => g.id === moved.id && g.writable), 30000, 'b in new group');
  assert.ok(await b.t.get(moved.id, 'chat.messages', 'm1'), 'history copied');
  await b.t.put(moved.id, 'chat.messages', 'm2', { text: 'new secret' });
  await until(() => a.t.get(moved.id, 'chat.messages', 'm2'), 15000, 'm2 at a');
  // c is out: marked removed, never gets the new key.
  await until(async () => (await c.info(id)).removed, 15000, 'c removed');
  assert.ok(!(await c.list()).some((g) => g.id === moved.id));
  await assert.rejects(c.t.put(id, 'chat.messages', 'm3', { text: 'x' }), /no longer in this group/);
  // What c had is still there to read, also after a restart, until c takes it off the phone.
  const has = async (e) => {
    const [g] = await e.list({ appId: 'chat' });
    assert.deepEqual([g.id, g.name, g.removed, g.canChange], [id, 'Friends', true, false]);
    assert.deepEqual((await e.records({ scope: id, c: 'chat.messages' })).items.map((r) => r.text), ['hi all']);
  };
  await has(c);
  await c.close();
  const c2 = await start(dirs[2]);
  engines[2] = c2;
  await has(c2);
  await c2.leave(id);
  assert.deepEqual(await c2.list(), []);
  const names = (await a.info(moved.id)).members.map((m) => m.name).sort();
  assert.deepEqual(names, ['Jorik', 'Sam']);
});

test('groups survive a restart', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const { id } = await groupOf(s.engines, { appId: 'chores' });
  await b.t.put(id, 'chores.tasks', 't1', { name: 'Bins' });
  await until(() => a.t.get(id, 'chores.tasks', 't1'), 15000, 't1');
  await b.close();
  const b2 = await s.start(s.dirs[1]);
  s.engines[1] = b2;
  assert.equal(b2.device, b.device, 'same device key after restart');
  assert.equal(b2.me.name, 'Sam');
  assert.ok(await b2.t.get(id, 'chores.tasks', 't1'));
  await a.t.put(id, 'chores.tasks', 't2', { name: 'Dishes' });
  await until(() => b2.t.get(id, 'chores.tasks', 't2'), 20000, 't2 after restart');
});

test('a second link to the same group works, and the first one still does', async () => {
  const { engines, teardown } = await setup(3);
  const [a, b, c] = engines;
  try {
    const g = await a.create({ appId: 'trip', name: 'Trip' });
    const one = await a.invite(g.id);
    const two = await a.invite(g.id);
    await b.join(two.link, { appId: 'trip', timeout: 30000 });
    await c.join(one.link, { appId: 'trip', timeout: 30000 });
    assert.equal((await a.info(g.id)).members.length, 3);
  } finally {
    await teardown();
  }
});
