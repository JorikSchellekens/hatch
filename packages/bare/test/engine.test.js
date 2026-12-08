import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { setup, until, groupOf } from './helpers.js';
import { parseLink } from '../src/link.js';

const recs = async (e, id, c) => (await e.query(id, c)).sort((x, y) => x.id.localeCompare(y.id));

test('invite, join, and records sync both ways', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const g = await a.create({ appId: 'trip-splitter', appName: 'Trip Splitter', name: 'Trip to Lisbon' });
  const { link } = await a.invite(g.id);
  const peek = b.peek(link);
  assert.equal(peek.group, 'Trip to Lisbon');
  assert.equal(peek.from, 'Jorik');
  assert.ok(link.startsWith('https://hatch.mempoolsurfer.com/j/'));
  assert.ok(!link.split('#')[0].includes(parseLink(link).invite), 'the secret is only in the fragment');
  const t0 = Date.now();
  const info = await b.join(link, { timeout: 30000 });
  console.log(`  join took ${Date.now() - t0} ms on the testnet`);
  assert.equal(info.id, g.id);
  assert.equal(info.appId, 'trip-splitter');
  assert.ok(info.writable);
  await a.put(g.id, 'trip.expenses', 'e1', { what: 'Dinner', amount: 60, paidBy: a.device });
  await b.put(g.id, 'trip.expenses', 'e2', { what: 'Taxi', amount: 20, paidBy: b.device });
  for (const e of [a, b]) await until(async () => (await e.query(g.id, 'trip.expenses')).length === 2, 15000, 'two expenses');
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
  await a.put(id, 'shop.items', 'milk', { name: 'Milk', done: false });
  for (const e of [b, c]) await until(() => e.get(id, 'shop.items', 'milk'), 15000, 'milk');
  // Everyone goes offline and changes different things.
  await a.suspend(); await b.suspend(); await c.suspend();
  await a.patch(id, 'shop.items', 'milk', { done: true });
  await b.patch(id, 'shop.items', 'milk', { name: 'Oat milk' });
  await c.put(id, 'shop.items', 'bread', { name: 'Bread', done: false });
  await b.put(id, 'shop.items', 'eggs', { name: 'Eggs' });
  await a.del(id, 'shop.items', 'eggs'); // not there for a yet: false, no-op
  await a.resume(); await b.resume(); await c.resume();
  const want = JSON.stringify([['bread', 'Bread', false], ['eggs', 'Eggs', undefined], ['milk', 'Oat milk', true]]);
  for (const e of engines) {
    await until(async () => JSON.stringify((await recs(e, id, 'shop.items')).map((r) => [r.id, r.name, r.done])) === want, 30000, 'merged list');
  }
  await c.del(id, 'shop.items', 'bread');
  for (const e of engines) await until(async () => !(await e.get(id, 'shop.items', 'bread')), 15000, 'bread gone');
});

test('files: put on one phone, fetched on demand by another', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const { id } = await groupOf(engines, { appId: 'photos', name: 'Lisbon photos' });
  const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
  const ref = await a.filePut(id, { base64: bytes.toString('base64'), name: 'sunset.jpg', type: 'image/jpeg' });
  await a.put(id, 'feed.posts', 'p1', { caption: 'Sunset', photo: ref });
  const post = await until(() => b.get(id, 'feed.posts', 'p1'), 15000, 'post');
  const got = await b.fileGet(id, post.photo);
  assert.equal(fs.readFileSync(got.path).length, bytes.length);
  assert.ok(got.path.startsWith(b.dir), 'files stay in the engine folder');
});

test('the app travels in the group as its share link; members follow it', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const { id } = await groupOf(engines);
  const v1 = Buffer.from('PK fake app zip ' + 'x'.repeat(5000));
  const { link } = await a.shareApp('trip-splitter', { base64: v1.toString('base64'), version: 'v1', name: 'Trip Splitter' });
  await a.setApp(id, { link, version: 'v1', name: 'Trip Splitter' });
  await assert.rejects(b.setApp(id, { link, version: 'v2' }), /Only the person who made the group/);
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
  await a.shareApp('trip-splitter', { base64: v2.toString('base64'), version: 'v2', name: 'Trip Splitter' });
  await until(() => b.events.find((e) => e.type === 'shareUpdate' && e.version === 'v2'), 20000, 'update');
  assert.deepEqual(fs.readFileSync((await b.shareFollowGet('trip-splitter')).path), v2);
});

test('remove a member: the rest move to a new key, the removed one sees nothing new', async (t) => {
  const { engines, teardown } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const { id } = await groupOf(engines, { appId: 'chat', name: 'Friends' });
  await a.put(id, 'chat.messages', 'm1', { text: 'hi all' });
  const { link } = await a.shareApp('chat', { base64: Buffer.from('PK chat').toString('base64'), version: 'c1', name: 'Chat' });
  await a.setApp(id, { link, version: 'c1', name: 'Chat' });
  for (const e of [b, c]) await until(() => e.get(id, 'chat.messages', 'm1'), 15000, 'm1');
  const moved = await a.remove(id, c.device);
  assert.equal((await a.appInfo(moved.id)).link, link, 'the app link moves with the group');
  assert.notEqual(moved.id, id);
  // b follows to the new group and can write there.
  await until(async () => (await b.list({ appId: 'chat' })).some((g) => g.id === moved.id && g.writable), 30000, 'b in new group');
  assert.ok(await b.get(moved.id, 'chat.messages', 'm1'), 'history copied');
  await b.put(moved.id, 'chat.messages', 'm2', { text: 'new secret' });
  await until(() => a.get(moved.id, 'chat.messages', 'm2'), 15000, 'm2 at a');
  // c is out: marked removed, never gets the new key.
  await until(async () => (await c.info(id)).removed, 15000, 'c removed');
  assert.ok(!(await c.list()).some((g) => g.id === moved.id));
  await assert.rejects(c.put(id, 'chat.messages', 'm3', { text: 'x' }), /no longer in this group/);
  const names = (await a.info(moved.id)).members.map((m) => m.name).sort();
  assert.deepEqual(names, ['Jorik', 'Sam']);
});

test('groups survive a restart', async (t) => {
  const s = await setup(2);
  t.after(s.teardown);
  const [a, b] = s.engines;
  const { id } = await groupOf(s.engines, { appId: 'chores' });
  await b.put(id, 'chores.tasks', 't1', { name: 'Bins' });
  await until(() => a.get(id, 'chores.tasks', 't1'), 15000, 't1');
  await b.close();
  const b2 = await s.start(s.dirs[1]);
  s.engines[1] = b2;
  assert.equal(b2.device, b.device, 'same device key after restart');
  assert.equal(b2.me.name, 'Sam');
  assert.ok(await b2.get(id, 'chores.tasks', 't1'));
  await a.put(id, 'chores.tasks', 't2', { name: 'Dishes' });
  await until(() => b2.get(id, 'chores.tasks', 't2'), 20000, 't2 after restart');
});
