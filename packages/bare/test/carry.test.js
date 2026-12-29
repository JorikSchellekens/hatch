// What the data engine gives to a backup and how it comes back (../src/carry.js):
// records, files and groups on a new device, next to people who are still online.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, until, groupOf } from './helpers.js';
import { spawnProcess, bareBin } from './client.js';
import { importInto } from '../src/backup/job.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-carry-'));
const plain = (list) => list.map(({ by, ...r }) => r);

test('records, files and groups come back on a new phone, and nobody is left with two of one phone', { timeout: 120000 }, async () => {
  const { engines, start, teardown } = await setup(2);
  const [a, b] = engines;
  const out = temp();
  const dir = temp();
  try {
    const alone = await a.create({ appId: 'trips', name: 'Only me' });
    const { id } = await groupOf([a, b], { name: 'Friends' });
    const photo = Buffer.from('a photo '.repeat(9000));
    const ref = await a.t.filePut('personal', { base64: photo.toString('base64'), name: 'a.jpg', type: 'image/jpeg' });
    await a.t.put('personal', 'notes', 'n1', { text: 'milk', photo: ref, more: [ref, 1], group: alone.id }, 1000);
    for (let i = 0; i < 450; i += 150) await a.write({ ns: 'log', ops: Array.from({ length: 150 }, (_, k) => ({ t: 'put', c: 'days', id: `d${i + k}`, v: { n: i + k }, at: 5000 + i + k })) });
    await a.t.put(alone.id, 'costs', 'c1', { eur: 12 }, 7);
    const shared = await a.t.filePut(id, { base64: photo.toString('base64') });
    await a.t.put(id, 'photos', 'p1', { shared }, 8);
    await b.t.put(id, 'photos', 'p2', { text: 'from Sam' }, 9);
    await until(() => a.t.get(id, 'photos', 'p2'));
    await until(() => b.t.get(id, 'photos', 'p1'));

    const first = await a.exportData({ dir: out });
    assert.equal(first.files.length, 2);
    // Again: no file is written that the backup has, and what says the same keeps its time.
    const f = path.join(out, 'personal/log.jsonl');
    fs.utimesSync(f, 1, 1);
    fs.rmSync(path.join(out, 'files'), { recursive: true });
    assert.deepEqual(await a.exportData({ dir: out, have: first.files }), first);
    assert.deepEqual(fs.readdirSync(path.join(out, 'files')), []);
    assert.equal(fs.statSync(f).mtimeMs, 1000);
    await a.exportData({ dir: out });
    for (const n of fs.readdirSync(out, { recursive: true })) if (n.endsWith('.json')) assert.ok(!fs.readFileSync(path.join(out, n), 'utf8').includes(a.index[0].encryptionKey));
    const old = a.device;
    const had = plain(await a.records({ ns: 'log', c: 'days', limit: 500 }).then((r) => r.items));
    await a.close(); // the old phone is gone

    const r = await importInto(dir, out);
    assert.deepEqual(r, { records: 451, groups: 1, waiting: 1 });
    const n = await start(dir);
    engines.push(n);
    assert.notEqual(n.device, old);
    assert.equal(n.me.name, 'Jorik');
    assert.deepEqual(plain(await n.records({ ns: 'log', c: 'days', limit: 500 }).then((x) => x.items)), had);
    const note = await n.t.get('personal', 'notes', 'n1');
    assert.equal(note.at, 1000);
    for (const x of [note.photo, note.more[0]]) assert.deepEqual(fs.readFileSync((await n.t.fileGet('personal', x)).path), photo);
    const [mine] = (await n.list()).filter((g) => g.name === 'Only me');
    assert.equal(note.group, mine.id, 'the app finds its group under its new id');
    assert.equal((await n.t.get(mine.id, 'costs', 'c1')).eur, 12);
    assert.equal(mine.creator, n.device);

    // The group with Sam: a new member, let in because Sam is online.
    await until(async () => n.scopes.has(id) && !n.waitingGroups().length, 60000, 'being let in');
    await until(() => n.t.get(id, 'photos', 'p2'));
    await n.t.put(id, 'photos', 'p3', { text: 'new phone' }, 10);
    await until(() => b.t.get(id, 'photos', 'p3'));
    await b.t.put(id, 'photos', 'p4', { text: 'hello again' }, 11);
    await until(() => n.t.get(id, 'photos', 'p4'));
    // A file only the old phone had is there again, for Sam too.
    const again = await until(async () => {
      const x = await b.t.get(id, 'photos', 'p1');
      return x.shared.core !== shared.core && x;
    });
    assert.deepEqual(fs.readFileSync((await b.t.fileGet(id, again.shared)).path), photo);
  } finally {
    await teardown();
    for (const d of [out, dir]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('the old phone still on: two phones in the group, both heard', { timeout: 120000 }, async () => {
  const { engines, start, teardown } = await setup(2);
  const [a, b] = engines;
  const out = temp();
  const dir = temp();
  try {
    const { id } = await groupOf([a, b]);
    await a.exportData({ dir: out });
    // Written after the backup: only the group has it.
    await a.t.put(id, 'x', 'later', { n: 1 });
    await importInto(dir, out);
    const n = await start(dir);
    engines.push(n);
    await until(() => n.scopes.has(id) && !n.waitingGroups().length, 60000, 'being let in');
    await until(() => n.t.get(id, 'x', 'later'));
    await Promise.all([a.t.put(id, 'x', 'old', { n: 2 }), n.t.put(id, 'x', 'new', { n: 3 })]);
    for (const e of [a, b, n]) await until(async () => (await e.t.query(id, 'x')).length === 3, 30000, 'all three records');
  } finally {
    await teardown();
    for (const d of [out, dir]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('a next phone comes back as what its person was: to use, or only to look', { timeout: 120000 }, async () => {
  const { engines, start, teardown } = await setup(3);
  const [a, b, c] = engines;
  const dirs = [];
  const dir = () => dirs[dirs.push(temp()) - 1];
  /** e is lost; its last backup goes into a new phone. */
  const next = async (e, out) => {
    const to = dir();
    await e.close();
    await importInto(to, out);
    const n = await start(to);
    engines.push(n);
    await until(() => n.scopes.has(id) && !n.waitingGroups().length, 60000, 'being let in');
    return n;
  };
  const { id } = await groupOf([a, b], { name: 'Flat 3' });
  const [forB, forC] = [dir(), dir()];
  try {
    await c.join((await a.invite(id, { role: 'look' })).link, { timeout: 30000 });
    const links = (await a.invites(id)).length;
    await until(async () => (await b.info(id)).members.length === 3, 15000, 'c in the group');
    await b.exportData({ dir: forB });
    await until(async () => (await a.scopes.get(id).scope.list('i/rejoin-')).length === 2 && (await c.scopes.get(id).scope.list('i/rejoin-')).length === 2, 15000, 'the invites');
    await c.exportData({ dir: forC });
    const of = (d) => JSON.parse(fs.readFileSync(path.join(d, 'data.json'), 'utf8')).groups[0].rejoin;
    assert.notEqual(of(forB), of(forC));
    // The same again adds nothing, and nobody is shown these as links that were sent.
    await b.exportData({ dir: forB });
    assert.equal((await b.scopes.get(id).scope.list('i/rejoin-')).length, 2);
    assert.equal((await a.invites(id)).length, links);
    const [b2, c2] = [await next(b, forB), await next(c, forC)];
    assert.equal((await b2.info(id)).role, 'use');
    assert.equal((await c2.info(id)).role, 'look');
    await b2.t.put(id, 'x', '1', { n: 1 });
    await until(() => a.t.get(id, 'x', '1'));
    await until(() => c2.t.get(id, 'x', '1'));
    await assert.rejects(c2.t.put(id, 'x', '2', { n: 2 }), { code: 'READ_ONLY' });
  } finally {
    await teardown();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('nobody comes: the group waits, is in the next backup too, and can be started again', { timeout: 120000 }, async () => {
  const { engines, start, teardown } = await setup(2);
  const [a, b] = engines;
  const dirs = [temp(), temp(), temp(), temp()];
  try {
    const { id } = await groupOf([a, b], { name: 'Friends' });
    const ref = await b.t.filePut(id, { base64: Buffer.from('from Sam').toString('base64') });
    await b.t.put(id, 'x', '1', { ref });
    await until(() => a.t.get(id, 'x', '1'));
    await a.t.fileGet(id, ref);
    await a.exportData({ dir: dirs[0] });
    await a.close();
    await b.close();
    await importInto(dirs[1], dirs[0]);
    let n = await start(dirs[1]);
    engines.push(n);
    assert.deepEqual(n.waitingGroups(), [{ id, name: 'Friends', appId: 'trip-splitter' }]);
    assert.deepEqual(await n.list(), []);
    // Backed up and restored once more before anyone came.
    await n.exportData({ dir: dirs[2] });
    await n.close();
    await importInto(dirs[3], dirs[2]);
    n = await start(dirs[3]);
    engines.push(n);
    const g = await n.startGroupAgain(id);
    assert.equal(g.name, 'Friends');
    assert.equal(g.members.length, 1);
    const r = await n.t.get(g.id, 'x', '1');
    assert.equal(fs.readFileSync((await n.t.fileGet(g.id, r.ref)).path, 'utf8'), 'from Sam');
    assert.deepEqual(n.waitingGroups(), []);
  } finally {
    await teardown();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('joining the other device after a restore: what it has is newer and stays', { timeout: 120000 }, async () => {
  const { engines, start, teardown } = await setup(1);
  const [tablet] = engines;
  const out = temp();
  const dir = temp();
  try {
    await tablet.t.put('personal', 'n', '1', { text: 'old' });
    await tablet.t.put('personal', 'n', '2', { text: 'only in the backup' });
    await tablet.exportData({ dir: out });
    await tablet.t.put('personal', 'n', '1', { text: 'new' });
    await importInto(dir, out);
    const n = await start(dir);
    engines.push(n);
    const { code } = await tablet.deviceInvite();
    const r = await n.joinDevice(code, { timeout: 60000 });
    assert.equal(r.copied, 0);
    assert.equal((await n.t.get('personal', 'n', '1')).text, 'new');
  } finally {
    await teardown();
    for (const d of [out, dir]) fs.rmSync(d, { recursive: true, force: true });
  }
});

const runtime = process.env.HATCH_BARE_RUNTIME ?? (bareBin() ? 'bare' : 'node');

test(`the real processes (${runtime}): Hatch runs the engine and the backup job, and puts a phone back`, { timeout: 120000 }, async (t) => {
  const root = temp();
  const p = (...x) => path.join(root, ...x);
  const put = (f, s) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, s), fs.utimesSync(f, 1e9, 1e9));
  put(p('sd/apps/notes/app.json'), '{"name":"Notes"}');
  put(p('sd/apps/notes/index.tsx'), 'x');
  put(p('sd/apps/notes/big.bin'), Buffer.alloc(9e6, 'big'));
  put(p('files/hatch/own-apps.json'), '{"v":1,"ids":["notes"]}');
  fs.mkdirSync(p('new/hatch'), { recursive: true });
  fs.mkdirSync(p('newsd'), { recursive: true });
  const running = [];
  t.after(() => {
    running.forEach((x) => x.kill());
    fs.rmSync(root, { recursive: true, force: true });
  });
  const start = async (args, onAsk) => {
    const x = spawnProcess(runtime, args, onAsk);
    running.push(x);
    await x.waitEvent((e) => e.type === 'ready');
    return x;
  };
  const groups = (dir) => start(['groups', '--dir', dir, '--bootstrap', '127.0.0.1:1', '--asleep', '1']);
  let engine = await groups(p('files/hatch/groups'));
  await engine.call('put', { ns: 'notes', c: 'n', id: '1', v: { text: 'hi' } });
  // This side does what Backup.kt does: the picked folder and files, and the running engine.
  const reading = {};
  const ask = (m, bytes) => {
    const f = () => p('cloud', m.set, m.name);
    const one = () => p(`one-${m.file}`);
    switch (m.op) {
      case 'list':
        if (!m.set) return fs.existsSync(p('cloud')) ? fs.readdirSync(p('cloud')) : [];
        return fs.existsSync(p('cloud', m.set)) ? fs.readdirSync(p('cloud', m.set)).map((name) => ({ name, size: fs.statSync(p('cloud', m.set, name)).size })) : [];
      case 'put': return put(f(), bytes);
      case 'get': return fs.readFileSync(f());
      case 'del': return fs.rmSync(f());
      case 'export': return engine.call('exportData', { dir: m.dir, have: m.have });
      case 'size': return fs.existsSync(one()) ? fs.statSync(one()).size : 0;
      case 'begin': return (reading.out = one()), fs.writeFileSync(one(), '');
      case 'write': return fs.appendFileSync(reading.out, bytes);
      case 'end': return null;
      case 'open': return (reading.in = fs.readFileSync(one())), (reading.at = 0), null;
      case 'read': return Buffer.from(reading.in.subarray(reading.at, (reading.at += 1e6)));
    }
  };
  const job = (hatch, priv) => start(['backup', '--hatch', hatch, '--priv', priv], ask);
  let j = await job(p('sd'), p('files'));
  const code = await j.call('newCode');
  const first = await j.call('backup', { kind: 'folder', set: 'Pixel', place: '["a"]', code, phone: 'Pixel' });
  assert.deepEqual([first.missing, first.older, first.apart], [[], [], []]);
  assert.equal((await j.call('backup', { kind: 'folder', set: 'Pixel', place: '["a"]', code, phone: 'Pixel' })).unchanged, true);
  for (const kind of ['folder', 'file']) {
    const [sd, priv] = [p(`${kind}-sd`), p(`${kind}-files`)];
    fs.mkdirSync(path.join(priv, 'hatch'), { recursive: true });
    fs.mkdirSync(sd);
    if (kind === 'file') {
      await j.call('backup', { kind, set: 'Pixel', place: '["b","c"]', code, phone: 'Pixel' });
      j = await job(sd, priv);
      await j.call('take');
    } else j = await job(sd, priv);
    const [s] = await j.call('sets', kind);
    await assert.rejects(j.call('look', { kind, set: s.set, code: await j.call('newCode') }), { code: 'WRONG_CODE' });
    const l = await j.call('look', { kind, set: s.set, code });
    assert.deepEqual(l.apps, [{ id: 'notes', name: 'Notes' }]);
    const made = await j.call('prepare', { kind, set: s.set, name: l.name, code });
    assert.deepEqual(made.data, { records: 1, groups: 0, waiting: 0 });
    j = await job(sd, priv);
    assert.equal((await j.call('finish')).step, 'done');
    assert.equal(fs.statSync(path.join(sd, 'apps/notes/big.bin')).size, 9e6);
    const other = await groups(path.join(priv, 'hatch/groups'));
    assert.equal((await other.call('get', { ns: 'notes', c: 'n', id: '1' })).text, 'hi');
    j = await job(p('sd'), p('files'));
  }
});
