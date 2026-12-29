// Who may do what in a group (design/SHARING.md), against a Hatch that was changed: it writes
// whatever it likes into the group's log, past its own engine's checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import { setup, until, groupOf } from './helpers.js';
import { prove, rejoinKey } from '../src/scope.js';

const hex = (b) => b4a.toString(b, 'hex');
const names = async (e, id) => (await e.t.query(id, 'items')).map((r) => r.what).sort();
const roleOf = async (e, id, device) => (await e.info(id)).members.find((m) => m.id === device)?.role;
const raw = async (e, id, ...ops) => { for (const op of ops) await e.scopes.get(id).scope.append(op); };
/** Waits until everything e has written is in a's view: an honest op of the maker's after it, seen both ways. */
const settled = async (a, b, id) => {
  const mine = b.scopes.get(id).scope.base.local.length;
  await until(async () => {
    const w = await a.scopes.get(id).scope.base.system.get(b.scopes.get(id).scope.writerKey);
    return w && w.length >= mine;
  }, 20000, 'the other log');
};
const put = (id, what) => ({ t: 'put', ns: '_', c: 'items', id, v: { what }, at: 1 });

test('can only look: sees everything, and nothing it writes counts anywhere', async (t) => {
  const { engines: [a, b, c], teardown } = await setup(3);
  t.after(teardown);
  const { id, link } = await groupOf([a, c], { name: 'Flat 3' });
  await a.t.put(id, 'items', 'milk', { what: 'Milk' });
  const look = await a.invite(id, { role: 'look' });
  assert.equal((await b.linkPeek(look.link)).role, 'look');
  const info = await b.join(look.link, { timeout: 30000 });
  assert.deepEqual([info.role, info.canChange], ['look', false]);
  await until(() => b.t.get(id, 'items', 'milk'), 15000, 'milk');
  for (const call of [() => b.t.put(id, 'items', 'x', { what: 'x' }), () => b.t.patch(id, 'items', 'milk', { what: 'x' }), () => b.t.del(id, 'items', 'milk'), () => b.write({ scope: id, ops: [{ t: 'del', c: 'items', id: 'milk' }] }), () => b.t.filePut(id, { base64: 'AAAA' }), () => b.invite(id), () => b.uninvite(id, look.id)])
    await assert.rejects(call(), (e) => e.code === 'READ_ONLY');
  await assert.rejects(b.setRole(id, b.device, 'use'), (e) => e.code === 'NOT_CREATOR');

  const open = (await a.invites(id)).map((i) => i.id).sort();
  const key = hex(crypto.randomBytes(32));
  const friend = crypto.keyPair();
  await raw(b, id,
    put('evil', 'evil'), { t: 'update', c: 'items', id: 'milk', v: { what: 'evil' } }, { t: 'patch', c: 'items', id: 'milk', v: { what: 'evil' } }, { t: 'del', c: 'items', id: 'milk' },
    { t: 'role', device: b.device, role: 'use' }, { t: 'role', device: c.device, role: 'look' }, { t: 'rules' }, { t: 'remove', device: c.device },
    { t: 'invite', id: 'mine', publicKey: key, discoveryKey: key, expires: 9e15, role: 'use' }, { t: 'uninvite', id: open[0] },
    { t: 'member', device: hex(friend.publicKey), writer: key, proof: prove(key, friend.secretKey), invite: open[0], at: 1 },
    { t: 'member', device: b.device, writer: key, proof: prove(key, b.keyPair.secretKey), invite: open[0], at: 1 },
    { t: 'rename', name: 'evil' }, { t: 'app', link: 'evil', version: '1' }, { t: 'moved', key, sealed: {} }, { t: 'meta', creator: b.device, rules: 1 }, { t: 'upgrade', scope: id });
  await settled(a, b, id);
  await settled(c, b, id);
  for (const e of [a, c]) {
    assert.deepEqual(await names(e, id), ['Milk']);
    const now = await e.info(id);
    assert.equal(now.name, 'Flat 3');
    assert.equal(now.moving, false);
    assert.deepEqual(now.members.map((m) => m.role).sort(), ['look', 'maker', 'use']);
    assert.deepEqual((await e.invites(id)).map((i) => i.id).sort(), open);
    assert.equal(await e.appInfo(id), null);
  }
  // Leaving is theirs to do.
  await b.leave(id);
  assert.ok(link);
});

test('the maker changes what someone can do, and back; what was written behind their back stays out', async (t) => {
  const s = await setup(3);
  t.after(s.teardown);
  const [a, b, c] = s.engines;
  const { id, link } = await groupOf([a, b, c]);
  await b.t.put(id, 'items', 'b1', { what: 'before' });
  await until(() => a.t.get(id, 'items', 'b1'), 15000, 'b1');
  await assert.rejects(b.setRole(id, c.device, 'look'), (e) => e.code === 'NOT_CREATOR');
  await raw(b, id, { t: 'role', device: c.device, role: 'look' }, { t: 'role', device: a.device, role: 'look' }, { t: 'remove', device: c.device });
  await settled(a, b, id);
  assert.deepEqual((await a.info(id)).members.map((m) => m.role).sort(), ['maker', 'use', 'use']);

  // b is away when it happens, and keeps writing.
  await b.suspend();
  await a.setRole(id, b.device, 'look');
  await raw(b, id, put('b2', 'after'), { t: 'del', c: 'items', id: 'b1' });
  await b.resume();
  await settled(a, b, id);
  await until(async () => (await roleOf(b, id, b.device)) === 'look', 15000, 'b knows');
  for (const e of [a, c, b]) await until(async () => JSON.stringify(await names(e, id)) === '["before"]', 15000, 'only what they wrote while they could');

  // The link everyone came in with is dead: b cannot come back with it as a new phone.
  assert.deepEqual(await a.invites(id), []);
  const again = await s.start(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-groups-')), 'Not Sam');
  s.engines.push(again);
  await assert.rejects(again.join(link, { timeout: 5000 }), (e) => e.code === 'NOBODY_ONLINE');

  await a.setRole(id, b.device, 'use');
  await until(async () => (await b.info(id)).canChange, 15000, 'b may again');
  await b.t.put(id, 'items', 'b3', { what: 'again' });
  await until(async () => JSON.stringify(await names(a, id)) === '["again","before"]', 15000, 'again');
  await assert.rejects(a.setRole(id, a.device, 'look').then(async () => { if ((await roleOf(a, id, a.device)) === 'maker') throw Object.assign(new Error(), { code: 'STILL' }); }), (e) => e.code === 'STILL');
});

test('letting people in: only with a link of the group, only as what it says, only as themselves', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const { id } = await groupOf([a, b]);
  const look = await a.invite(id, { role: 'look' });
  await until(async () => (await b.invites(id)).length === 2, 15000, 'both links at b');
  const w = () => hex(crypto.randomBytes(32));
  const p = () => crypto.keyPair();
  const join = (kp, writer, more) => ({ t: 'member', device: hex(kp.publicKey), writer, proof: prove(writer, kp.secretKey), at: 1, ...more });
  const [w1, w2, w3, w4, w5, w6, w7] = Array.from({ length: 7 }, w);
  const [p1, p2, p3, p4] = Array.from({ length: 4 }, p);
  await raw(b, id,
    join(p1, w1), // no link
    join(p1, w1, { invite: 'nothere' }),
    join(p2, w2, { invite: look.id, at: look.expires + 1 }), // too late
    { ...join(p3, w3, { invite: look.id }), proof: undefined }, { ...join(p3, w3, { invite: look.id }), proof: prove(w3, b.keyPair.secretKey) },
    { ...join(b.keyPair, w4, { invite: look.id }), device: a.device }, { t: 'member', device: a.device, writer: w5, invite: look.id, at: 1 }, // as the maker
    join(b.keyPair, w6, { invite: look.id }), // a second writer of its own
    join(p4, w7, { invite: look.id, role: 'use' })); // more than the link says
  await settled(a, b, id);
  const members = (await a.info(id)).members;
  assert.deepEqual(members.map((m) => [m.id, m.role]).sort(), [[a.device, 'maker'], [b.device, 'use'], [hex(p4.publicKey), 'look']].sort());
  const scope = a.scopes.get(id).scope;
  assert.deepEqual((await scope.list('w/')).map((x) => x.value).sort(), [a.device, b.device, hex(p4.publicKey)].sort());
  assert.equal(await a.setRole(id, a.device, 'use').then((i) => i.members.find((m) => m.creator).role), 'maker');
});

test('links: several at once, listed, and each can be stopped', async (t) => {
  const { engines: [a, b, c, d], teardown } = await setup(4);
  t.after(teardown);
  const g = await a.create({ appId: 'chores', appName: 'Chores', name: 'Flat 3' });
  const one = await a.invite(g.id);
  const two = await a.invite(g.id, { color: '#FFBE0B', icon: '<svg viewBox="0 0 1 1"></svg>' });
  assert.deepEqual([(await b.linkPeek(two.link)).icon, (await b.linkPeek(two.code)).icon], ['<svg viewBox="0 0 1 1"></svg>', null]);
  console.log(`  a group link is ${two.link.length} characters, its code ${two.code.length}`);
  await b.join(two.link, { timeout: 30000 });
  await c.join(one.code, { timeout: 30000 });
  // The same link again is no second person.
  assert.equal((await b.join(two.link, { timeout: 30000 })).members.length >= 2, true);
  await b.join(one.link, { timeout: 30000 });
  await b.t.put(g.id, 'items', 'x', { what: 'still here' });
  await until(() => a.t.get(g.id, 'items', 'x'), 15000, 'b can still write');
  assert.equal((await a.info(g.id)).members.length, 3);
  const bs = await b.invite(g.id);
  await until(async () => (await c.invites(g.id)).length === 3, 15000, 'three links');
  assert.equal(await c.uninvite(g.id, bs.id), false, "not c's to stop");
  assert.equal(await b.uninvite(g.id, bs.id), true);
  assert.equal(await a.uninvite(g.id, one.id), true);
  assert.equal(await a.uninvite(g.id, two.id), true);
  for (const e of [b, c]) await until(async () => (await e.invites(g.id)).length === 0, 15000, 'none left');
  await assert.rejects(d.join(two.link, { timeout: 4000 }), (e) => e.code === 'NOBODY_ONLINE');
  for (const bad of [{ role: 'maker' }, { role: null }]) await assert.rejects(a.invite(g.id, bad), (e) => e.code === 'BAD_ARGS');
});

test('removing someone keeps what the others can do, and their links die', async (t) => {
  const { engines: [a, b, c, d], teardown } = await setup(4);
  t.after(teardown);
  const { id, link } = await groupOf([a, c]);
  await b.join((await a.invite(id, { role: 'look' })).link, { timeout: 30000 });
  const moved = await a.remove(id, c.device);
  await until(async () => (await b.list()).some((g) => g.id === moved.id && g.writable), 30000, 'b moved along');
  await until(async () => (await b.info(moved.id)).role === 'look', 15000, 'still only looking');
  assert.equal((await b.info(moved.id)).canChange, false);
  await raw(b, moved.id, put('evil', 'evil'));
  await settled(a, b, moved.id);
  assert.deepEqual(await names(a, moved.id), []);
  assert.deepEqual(await a.invites(moved.id), []);
  await assert.rejects(d.join(link, { timeout: 5000 }).then((i) => { if (i.id !== moved.id && i.writable) throw Object.assign(new Error('in'), { code: 'IN' }); }), (e) => e.code !== 'IN');
});

test('a group from before roles: everyone keeps what they had, nobody gets more, and from then on it counts', async (t) => {
  const s = await setup(4);
  t.after(s.teardown);
  const [a, b, c, d] = s.engines;
  // As the Hatch before this one wrote it: no rules in meta, no proof and no invite with a member.
  const old = await a._create('group', { appId: 'chores', appName: 'Chores', name: 'Flat 3' });
  const id = old.scope.id;
  const view = old.scope;
  assert.equal((await view.get('meta')).rules, 1);
  const plain = await a.scopes.get(id);
  assert.ok(plain);
  await a.leave(id);
  const rec = { ns: 'oldgroup', key: null, encryptionKey: hex(crypto.randomBytes(32)), kind: 'group', appId: 'chores', at: 1 };
  const e = await a._open(rec);
  rec.key = e.scope.id;
  a.index.push(rec);
  a._save();
  await e.scope.append({ t: 'meta', kind: 'group', name: 'Flat 3', appId: 'chores', appName: 'Chores', creator: a.device, memberName: 'Jorik', at: 1 });
  await e.scope.update();
  const gid = e.scope.id;
  const invite = await a.invite(gid);
  await assert.rejects(a.invite(gid, { role: 'look' }), (x) => x.code === 'OLD_GROUP');
  await b.join(invite.link, { timeout: 30000 });
  await c.join(invite.link, { timeout: 30000 });
  await b.t.put(gid, 'items', 'x', { what: 'old' });
  await until(() => a.t.get(gid, 'items', 'x'), 15000, 'x');
  // The invite a backup made then, which everyone in the group could make: it lets in to look from now on.
  const early = { t: 'invite', id: 'rejoin-all-1', publicKey: rejoinKey(hex(crypto.randomBytes(32))), discoveryKey: hex(crypto.randomBytes(32)), expires: Date.now() + 1e9, at: 1 };
  await e.scope.append(early);
  await e.scope.append({ t: 'remove', device: c.device, at: 1 });
  await until(async () => (await c.info(gid).catch(() => null))?.removed, 15000, 'c is out');
  assert.equal((await a.scopes.get(gid).scope.get('meta')).rules, undefined);

  await a.close();
  const a2 = await s.start(s.dirs[0]);
  s.engines[0] = a2;
  assert.equal((await a2.scopes.get(gid).scope.get('meta')).rules, 1);
  await until(async () => (await b.scopes.get(gid).scope.get('meta')).rules === 1, 15000, 'b has the rules');
  assert.equal((await b.scopes.get(gid).scope.get('i/' + early.id)).role, 'look');
  assert.deepEqual((await a2.info(gid)).members.map((m) => [m.name, m.role]).sort(), [['Jorik', 'maker'], ['Sam', 'use']]);
  await b.t.put(gid, 'items', 'y', { what: 'new' });
  await until(async () => JSON.stringify(await names(a2, gid)) === '["new","old"]', 15000, 'b still writes');
  // The link sent before still lets people in, as before.
  assert.equal((await d.join(invite.link, { timeout: 30000 })).role, 'use');
  await a2.setRole(gid, b.device, 'look');
  await until(async () => !(await b.info(gid)).canChange, 15000, 'b looks');
  await raw(b, gid, put('evil', 'evil'));
  await settled(a2, b, gid);
  assert.deepEqual(await names(a2, gid), ['new', 'old']);
});

test('who invited whom: whose link it was, not whose phone let them in; it stays when the group moves', async (t) => {
  const { engines: [a, b, c, d], teardown } = await setup(4);
  t.after(teardown);
  const { id } = await groupOf([a, b]);
  const { link } = await b.invite(id);
  await until(async () => (await a.invites(id)).some((i) => i.by === b.device), 15000, 'the invite at the maker');
  await c.join(link, { timeout: 30000 });
  await d.join(link, { timeout: 30000 });
  const invitedBy = async (gid, x) => (await a.info(gid)).members.find((m) => m.id === x.device)?.invitedBy;
  await until(() => invitedBy(id, d), 15000, 'everyone at the maker');
  assert.deepEqual([await invitedBy(id, a), await invitedBy(id, b), await invitedBy(id, c), await invitedBy(id, d)], [null, a.device, b.device, b.device]);
  await a.remove(id, d.device);
  const next = (await a.list()).find((g) => !g.moving && !g.removed)?.id ?? id;
  await until(() => invitedBy(next, c), 20000, 'the group with new keys');
  assert.equal(await invitedBy(next, c), b.device);
});
