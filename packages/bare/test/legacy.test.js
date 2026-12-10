// The one-time import of what apps kept before the one data layer (legacy.js):
// fixtures in each old format, laid out as on the phone (files/hatch/{data,
// store,shared,groups}), into a temp engine; records read through the new API;
// a second start imports nothing again. Old groups (test/fixtures/old-group.js)
// keep their keys and members.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import Corestore from 'corestore';
import * as Y from 'yjs';
import createTestnet from 'hyperdht/testnet.js';
import { Engine } from '../src/engine.js';
import { readLegacy } from '../src/legacy.js';
import { Group } from './fixtures/old-group.js';
import { until } from './helpers.js';

const hex = (b) => b4a.toString(b, 'hex');
const P = (ns) => ({ scope: 'personal', ns });

function tmpRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-legacy-'));
  for (const d of ['data', 'store', 'shared', 'groups']) fs.mkdirSync(path.join(root, d));
  return root;
}

// A hang fails the test instead of stalling the run.
const T = { timeout: 60000 };

const DAY = 24 * 60 * 60 * 1000;
const BIG = Array.from({ length: 900 }, (_, i) => ({ at: 1_700_000_000_000 + i * 60000, note: 'x'.repeat(80) })); // > 64 KB as one value

/** The old stores of two apps, written as DataStore.kt, LocalState.kt and the old kit wrote them. */
function writeOldPersonal(root) {
  // hatch.data: break-my-vaping owns vaping.puffs; home wrote one of its records; one was changed, one deleted.
  const puffs = [
    { meta: { owner: 'break-my-vaping', created: 1_700_000_000_000 } },
    { id: 'p1', at: 1_700_000_000_000, app: 'break-my-vaping', v: { strength: 3 } },
    { id: 'p2', at: 1_700_000_100_000, app: 'home', v: { strength: 6 } },
    { id: 'p3', at: 1_700_000_200_000, app: 'break-my-vaping', v: { strength: 1 } },
    { id: 'p1', at: 1_700_000_000_000, app: 'break-my-vaping', v: { strength: 4, note: 'after lunch' } },
    { id: 'p3', del: 1 },
  ];
  fs.writeFileSync(path.join(root, 'data', 'vaping.puffs.jsonl'), puffs.map((x) => JSON.stringify(x)).join('\n') + '\n{"id":"torn"');
  fs.writeFileSync(path.join(root, 'data', '_grants.json'), JSON.stringify({ home: { 'vaping.puffs': true } }));
  // useStore / hatch.store
  fs.writeFileSync(path.join(root, 'store', 'break-my-vaping.json'), JSON.stringify({ lastTab: 'week', 'quit date': '2026-12-01', goal: { daily: 10 } }));
  fs.writeFileSync(path.join(root, 'store', 'pomodoro.json'), JSON.stringify({ minutes: 25 }));
  // useShared (a Yjs update log, one base64 update per line, as the old kit appended them)
  const doc = new Y.Doc();
  const lines = [];
  doc.on('update', (u) => lines.push(b4a.toString(b4a.from(u), 'base64')));
  doc.getMap('shared').set('streak', 12);
  doc.getMap('shared').set('settings', { units: 'mg', dark: true });
  doc.getMap('shared').set('history', BIG);
  doc.getArray('list:cravings').push([{ when: 'morning', level: 2 }, { when: 'night', level: 5 }]);
  doc.getArray('list:cravings').push([{ when: 'noon', level: 1 }]);
  doc.getText('text:journal').insert(0, 'Day one. ');
  doc.getText('text:journal').insert(9, 'Hard.');
  doc.getMap('custom').set('a', 1);
  doc.getMap('shared').set('big', { rows: BIG });
  lines.push('not base64 or yjs');
  fs.writeFileSync(path.join(root, 'shared', 'break-my-vaping.log'), lines.join('\n') + '\n');
  doc.destroy();
}

/** An old-format group on one device's store, with one record and one file. */
async function oldGroup(groupsDir, { appId, name, key = null, encryptionKey = null }) {
  const store = new Corestore(path.join(groupsDir, 'store'));
  await store.ready();
  const kp = await store.createKeyPair('hatch-device');
  const device = hex(kp.publicKey);
  const ns = hex(crypto.randomBytes(8));
  encryptionKey ??= crypto.randomBytes(32);
  const group = new Group({ store: store.namespace('g-' + ns), key, encryptionKey });
  await group.ready();
  const rec = { ns, key: group.id, encryptionKey: hex(encryptionKey), appId, at: 1_700_000_000_000 };
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(path.join(groupsDir, 'groups.json'), 'utf-8'));
  } catch {}
  fs.writeFileSync(path.join(groupsDir, 'groups.json'), JSON.stringify([...list, rec]));
  fs.writeFileSync(path.join(groupsDir, 'me.json'), JSON.stringify({ name }));
  return { store, group, device, rec };
}

test('import: hatch.data, useStore and useShared come over as records, once', T, async (t) => {
  const root = tmpRoot();
  writeOldPersonal(root);
  const testnet = await createTestnet(3);
  const before = fs.readdirSync(root, { recursive: true }).sort();
  const engines = [];
  t.after(async () => {
    for (const e of engines) await e.close().catch(() => {});
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const open = async () => {
    const e = new Engine({ dir: path.join(root, 'groups'), legacyRoot: root, swarm: { bootstrap: testnet.bootstrap } });
    engines.push(e);
    await e.ready();
    return e;
  };
  let a = await open();
  const ns = 'break-my-vaping';

  // hatch.data: newest version wins, deletes stay deleted, timestamps kept, a torn line skipped
  const puffs = await a.records({ ...P(ns), c: 'vaping.puffs', order: 'oldest', limit: 50 });
  assert.deepEqual(puffs.items.map((r) => [r.id, r.at, r.strength, r.note]), [
    ['p1', 1_700_000_000_000, 4, 'after lunch'],
    ['p2', 1_700_000_100_000, 6, undefined],
  ]);
  const tot = await a.totals({ ...P(ns), c: 'vaping.puffs' });
  assert.deepEqual([tot.count, tot.sum], [2, { strength: 10 }]);
  // useStore: one record per key, the old key kept
  const store = await a.records({ ...P(ns), c: 'store', order: 'id', limit: 50 });
  assert.deepEqual(store.items.map((r) => [r.id, r.key, r.value]), [
    ['goal', 'goal', { daily: 10 }],
    ['lastTab', 'lastTab', 'week'],
    ['quit_date', 'quit date', '2026-12-01'],
  ]);
  assert.equal((await a.get({ ...P('pomodoro'), c: 'store', id: 'minutes' })).value, 25);
  // useShared: map keys; an array too big for one record became list items
  const shared = await a.records({ ...P(ns), c: 'shared', order: 'id', limit: 50 });
  assert.deepEqual(shared.items.map((r) => [r.id, r.value]), [
    ['big', undefined],
    ['settings', { units: 'mg', dark: true }],
    ['streak', 12],
  ]);
  const history = await a.records({ ...P(ns), c: 'lists', order: 'id', prefix: 'history-', limit: 500 });
  const rest = await a.records({ ...P(ns), c: 'lists', order: 'id', prefix: 'history-', limit: 500, after: history.next });
  const all = [...history.items, ...rest.items];
  assert.equal(all.length, BIG.length);
  assert.deepEqual(all.slice(0, 2).map((r) => [r.list, r.index, r.value.at]), [['history', 0, BIG[0].at], ['history', 1, BIG[1].at]]);
  // useSharedList and useSharedText, and a custom root of hatch.shared.doc()
  const cravings = await a.records({ ...P(ns), c: 'lists', order: 'id', prefix: 'cravings-', limit: 50 });
  assert.deepEqual(cravings.items.map((r) => r.value.when), ['morning', 'night', 'noon']);
  assert.equal((await a.get({ ...P(ns), c: 'texts', id: 'journal' })).text, 'Day one. Hard.');
  assert.deepEqual((await a.get({ ...P(ns), c: 'doc', id: 'custom' })).value, { a: 1 });
  // A value too big for one record that is not a list: a JSON file the record points to
  const big = await a.get({ ...P(ns), c: 'shared', id: 'big' });
  assert.equal(big.key, 'big');
  assert.equal(big.value, undefined);
  const bigFile = await a.fileGet({ ref: big.file, ns });
  assert.equal(JSON.parse(fs.readFileSync(bigFile.path, 'utf-8')).value.rows.length, BIG.length);

  // The report and the catalog say where each collection came from
  const report = a.importReport();
  assert.equal(report.records, 2 + 3 + 1 + 3 + BIG.length + 3 + 1 + 1);
  assert.deepEqual(report.skipped.map((s) => s.what), ['useShared: 1 unreadable update line(s)']);
  const cat = await a.catalog({ ns });
  assert.deepEqual(Object.fromEntries(cat.map((x) => [x.c, x.old])), { doc: 'hatch.shared', lists: 'useSharedList', 'vaping.puffs': 'hatch.data', shared: 'useShared', store: 'useStore', texts: 'useSharedText' });

  // Once: a record deleted after the import does not come back on the next start
  await a.del({ ...P(ns), c: 'vaping.puffs', id: 'p2' });
  await a.close();
  a = await open();
  assert.equal(await a.get({ ...P(ns), c: 'vaping.puffs', id: 'p2' }), null);
  assert.equal((await a.totals({ ...P(ns), c: 'store' })).count, 3);
  assert.equal(a.importReport().at, report.at, 'the marker from the first start');

  // The old files are all still there, unchanged in name
  const after = fs.readdirSync(root, { recursive: true });
  for (const f of before) assert.ok(after.includes(f), `kept ${f}`);
});

test('readLegacy: nothing there, nothing to do', T, async () => {
  const root = tmpRoot();
  try {
    assert.deepEqual(await readLegacy(root), { ops: [], skipped: [], collections: [] });
    assert.deepEqual(await readLegacy(path.join(root, 'missing')), { ops: [], skipped: [], collections: [] });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('old groups keep their keys and members: records, files, and new writes sync', T, async (t) => {
  const rootA = tmpRoot();
  const rootB = tmpRoot();
  const down = []; // run in reverse at the end: engines close before the testnet goes
  t.after(async () => {
    for (const f of down.reverse()) await f().catch(() => {});
  });
  down.push(async () => {
    fs.rmSync(rootA, { recursive: true, force: true });
    fs.rmSync(rootB, { recursive: true, force: true });
  });
  // Two phones on the old Hatch in one Trip Split group (replicated directly, no swarm).
  const A = await oldGroup(path.join(rootA, 'groups'), { appId: 'trip-split', name: 'Jorik' });
  await A.group.append({ t: 'meta', name: 'Lisbon', appId: 'trip-split', appName: 'Trip Split', creator: A.device, memberName: 'Jorik', at: 1_700_000_000_000 });
  // Close each Autobase before its store, also if the test fails early: a store
  // closed under an open Autobase can leave its drain loop spinning in
  // microtasks, which starves timers and hangs the whole file.
  const closeOld = async (X) => {
    await X.group.close().catch(() => {});
    await X.store.close().catch(() => {});
  };
  down.push(() => closeOld(A));
  const B = await oldGroup(path.join(rootB, 'groups'), { appId: 'trip-split', name: 'Sam', key: A.group.key, encryptionKey: b4a.from(A.rec.encryptionKey, 'hex') });
  down.push(() => closeOld(B));
  const s1 = A.store.replicate(true);
  const s2 = B.store.replicate(false);
  s1.pipe(s2).pipe(s1);
  await A.group.append({ t: 'member', device: B.device, writer: hex(B.group.writerKey), name: 'Sam', at: 1_700_000_000_500 });
  const blob = await A.group.blobs.put(b4a.from('receipt bytes'));
  const file = { core: hex(A.group.blobs.core.key), blob, size: 13, name: 'receipt.txt', type: 'text/plain' };
  await A.group.append({ t: 'put', c: 'expenses', id: 'e1', v: { what: 'Dinner', cents: 4200, file }, at: 1_700_000_001_000 });
  await until(async () => {
    await B.group.update();
    return B.group.writable;
  }, 15000, 'B a writer');
  await B.group.append({ t: 'put', c: 'expenses', id: 'e2', v: { what: 'Taxi', cents: 1800 }, at: 1_700_000_002_000 });
  await B.group.append({ t: 'patch', c: 'expenses', id: 'e1', v: { split: ['a', 'b'] } });
  await until(async () => {
    await A.group.update();
    return (await A.group.get('c/expenses/e2')) && (await A.group.get('c/expenses/e1'))?.v?.split;
  }, 15000, 'A has B\'s writes');
  s1.destroy();
  s2.destroy();
  await closeOld(A);
  await closeOld(B);

  // Both phones update.
  const testnet = await createTestnet(3);
  down.push(() => testnet.destroy());
  const a = new Engine({ dir: path.join(rootA, 'groups'), legacyRoot: rootA, swarm: { bootstrap: testnet.bootstrap } });
  const b = new Engine({ dir: path.join(rootB, 'groups'), legacyRoot: rootB, swarm: { bootstrap: testnet.bootstrap } });
  down.push(() => a.close());
  down.push(() => b.close());
  await a.ready();
  await b.ready();
  assert.equal(a.device, A.device, 'same device key');
  const gid = A.rec.key;
  assert.deepEqual((await a.list({ appId: 'trip-split' })).map((g) => g.id), [gid]);
  const info = await a.info(gid);
  assert.equal(info.name, 'Lisbon');
  assert.deepEqual(info.members.map((m) => m.name).sort(), ['Jorik', 'Sam']);
  const S = { scope: gid };
  const page = await a.records({ ...S, c: 'expenses', order: 'oldest', limit: 50 });
  assert.deepEqual(page.items.map((r) => [r.id, r.what, r.cents, r.at]), [
    ['e1', 'Dinner', 4200, 1_700_000_001_000],
    ['e2', 'Taxi', 1800, 1_700_000_002_000],
  ]);
  assert.deepEqual(page.items[0].split, ['a', 'b']);
  const tot = await a.totals({ ...S, c: 'expenses' });
  assert.deepEqual([tot.count, tot.sum], [2, { cents: 6000 }]);
  // The old file reference now names its scope, and the file opens from the old files core.
  const ref = page.items[0].file;
  assert.equal(ref.hatchFile, 1);
  assert.equal(ref.scope, gid);
  const got = await a.fileGet({ ref, ns: '_' });
  assert.equal(fs.readFileSync(got.path, 'utf-8'), 'receipt bytes');
  assert.deepEqual(a.importReport().groups, [{ key: gid, appId: 'trip-split' }]);

  // Still one group with the same members: a new write on B reaches A over the swarm.
  await b.put({ ...S, c: 'expenses', id: 'e3', v: { what: 'Coffee', cents: 300 } });
  await until(async () => (await a.get({ ...S, c: 'expenses', id: 'e3' }))?.cents === 300, 30000, 'B\'s new write on A');
  assert.equal((await a.totals({ ...S, c: 'expenses' })).count, 3);
  assert.equal((await b.totals({ ...S, c: 'expenses' })).count, 3);
});

// Re-homing: DataStore.kt gave a collection to the app that appended first, and
// a home widget often did. Such a collection goes to the app that wrote most of it.
const HOME_PUFFS = [
  { meta: { owner: 'home', created: 1_700_000_000_000 } },
  { id: 'p1', at: 1_700_000_000_000, app: 'home', v: { strength: 2 } },
  { id: 'p2', at: 1_700_000_100_000, app: 'break-my-vaping', v: { strength: 5 } },
  { id: 'p3', at: 1_700_000_200_000, app: 'break-my-vaping', v: { strength: 7 } },
  { id: 'p1', at: 1_700_000_000_000, app: 'break-my-vaping', v: { strength: 3 } },
];
const jsonl = (lines) => lines.map((x) => JSON.stringify(x)).join('\n') + '\n';

test('readLegacy: a collection owned by home (or nobody) goes to the app that wrote most of it', T, async () => {
  const root = tmpRoot();
  try {
    fs.writeFileSync(path.join(root, 'data', 'vaping.puffs.jsonl'), jsonl(HOME_PUFFS));
    // home with only home versions: stays with home
    fs.writeFileSync(path.join(root, 'data', 'home.notes.jsonl'), jsonl([{ meta: { owner: 'home' } }, { id: 'n1', at: 1, app: 'home', v: { t: 'a' } }]));
    // no owner line: the writing app; no owner and no app: skipped as before
    fs.writeFileSync(path.join(root, 'data', 'water.glasses.jsonl'), jsonl([{ id: 'g1', at: 1, app: 'water', v: { ml: 250 } }, { id: 'g2', at: 2, app: 'home', v: { ml: 200 } }]));
    fs.writeFileSync(path.join(root, 'data', 'orphan.jsonl'), jsonl([{ id: 'o1', at: 1, v: { x: 1 } }]));
    const { ops, skipped, collections } = await readLegacy(root);
    const where = (c) => [...new Set(ops.filter((o) => o.c === c).map((o) => o.ns))];
    assert.deepEqual(where('vaping.puffs'), ['break-my-vaping']);
    assert.deepEqual(ops.filter((o) => o.c === 'vaping.puffs').map((o) => [o.id, o.at, o.v.strength]), [['p2', 1_700_000_100_000, 5], ['p3', 1_700_000_200_000, 7], ['p1', 1_700_000_000_000, 3]]);
    assert.deepEqual(where('home.notes'), ['home']);
    assert.deepEqual(where('water.glasses'), ['water']);
    assert.deepEqual(skipped, [{ app: null, what: 'hatch.data orphan', why: 'no owner app' }]);
    assert.deepEqual(collections.filter((x) => x.from !== undefined).map((x) => [x.from, x.ns, x.c]), [['home', 'break-my-vaping', 'vaping.puffs'], [null, 'water', 'water.glasses']]);
    // the top-up reads only what re-homing moves
    const top = await readLegacy(root, { only: 'rehomed' });
    assert.deepEqual([...new Set(top.ops.map((o) => o.ns + '/' + o.c))], ['break-my-vaping/vaping.puffs', 'water/water.glasses']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a phone imported before re-homing (v1 marker) gets a top-up of the re-homed collections only, once', T, async (t) => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, 'data', 'vaping.puffs.jsonl'), jsonl(HOME_PUFFS));
  fs.writeFileSync(path.join(root, 'data', 'home.notes.jsonl'), jsonl([{ meta: { owner: 'home' } }, { id: 'n1', at: 1, app: 'home', v: { t: 'a' } }]));
  fs.writeFileSync(path.join(root, 'store', 'break-my-vaping.json'), JSON.stringify({ lastTab: 'week', goal: 10 }));
  const testnet = await createTestnet(3);
  const engines = [];
  t.after(async () => {
    for (const e of engines) await e.close().catch(() => {});
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, 'groups');
  const events = [];
  const open = async (legacyRoot) => {
    const e = new Engine({ dir, legacyRoot, swarm: { bootstrap: testnet.bootstrap }, onEvent: (ev) => events.push(ev) });
    engines.push(e);
    await e.ready();
    return e;
  };
  const ns = 'break-my-vaping';

  // The state the v1 import left, and what the person did since the update.
  let a = await open(null);
  for (const [id, at, strength] of [['p1', 1_700_000_000_000, 3], ['p2', 1_700_000_100_000, 5], ['p3', 1_700_000_200_000, 7]]) await a.put({ ...P('home'), c: 'vaping.puffs', id, v: { strength }, at });
  await a.put({ ...P('home'), c: 'home.notes', id: 'n1', v: { t: 'a' }, at: 1 });
  await a.put({ ...P(ns), c: 'store', id: 'lastTab', v: { key: 'lastTab', value: 'month' } }); // changed since; `goal` deleted since
  await a.put({ ...P(ns), c: 'vaping.puffs', id: 'p2', v: { strength: 9, note: 'edited' }, at: 1_700_000_100_000 }); // same id, changed after the update
  const v1 = {
    v: 1, at: 1_765_000_000_000, records: 6,
    collections: [{ ns: 'home', c: 'vaping.puffs', old: 'hatch.data', count: 3 }, { ns: 'home', c: 'home.notes', old: 'hatch.data', count: 1 }, { ns, c: 'store', old: 'useStore', count: 2 }],
    skipped: [{ app: 'pomodoro', what: 'useStore', why: 'the file does not parse' }], groups: [],
  };
  fs.writeFileSync(path.join(dir, 'imported.json'), JSON.stringify(v1));
  await a.close();

  a = await open(root);
  const puffs = await a.records({ ...P(ns), c: 'vaping.puffs', order: 'oldest', limit: 50 });
  assert.deepEqual(puffs.items.map((r) => [r.id, r.at, r.strength, r.note]), [
    ['p1', 1_700_000_000_000, 3, undefined],
    ['p2', 1_700_000_100_000, 9, 'edited'],
    ['p3', 1_700_000_200_000, 7, undefined],
  ]);
  // store/ and shared/ untouched; the home copy is still there
  const store = await a.records({ ...P(ns), c: 'store', order: 'id', limit: 50 });
  assert.deepEqual(store.items.map((r) => [r.id, r.value]), [['lastTab', 'month']]);
  assert.equal((await a.totals({ ...P('home'), c: 'vaping.puffs' })).count, 3);
  // the marker: v2, v1's report with the re-homed collection in place of the home copy
  const report = a.importReport();
  assert.equal(report.v, 2);
  assert.equal(report.at, v1.at);
  assert.equal(report.records, 6 + 2);
  assert.deepEqual(report.collections.map((x) => [x.ns, x.c, x.old, x.count]), [['home', 'home.notes', 'hatch.data', 1], [ns, 'store', 'useStore', 2], [ns, 'vaping.puffs', 'hatch.data', 2]]);
  assert.deepEqual(report.rehomed, [{ from: 'home', ns, c: 'vaping.puffs', count: 2, found: 3 }]);
  assert.deepEqual(report.skipped, v1.skipped);
  assert.deepEqual(Object.fromEntries((await a.catalog({ ns })).map((x) => [x.c, x.old])), { store: 'useStore', 'vaping.puffs': 'hatch.data' });
  assert.equal((await a.catalog({ ns: 'home' })).find((x) => x.c === 'vaping.puffs').old, undefined);
  // the outcome as log lines: names and counts, no values
  const ev = events.find((x) => x.type === 'import' && x.mode === 'topup');
  assert.ok(ev.lines.includes('re-homed home/vaping.puffs -> break-my-vaping/vaping.puffs: 2 added of 3'), ev.lines.join('\n'));
  assert.ok(!JSON.stringify(ev).includes('edited'));

  // A second start: nothing more
  await a.del({ ...P(ns), c: 'vaping.puffs', id: 'p3' });
  await a.close();
  events.length = 0;
  a = await open(root);
  assert.equal(await a.get({ ...P(ns), c: 'vaping.puffs', id: 'p3' }), null);
  assert.deepEqual(a.importReport(), report);
  assert.deepEqual(events.filter((x) => x.type === 'import').map((x) => x.mode), ['done']);
});

test('fresh install: a home-owned collection lands with its app; one only home wrote stays with home', T, async (t) => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, 'data', 'vaping.puffs.jsonl'), jsonl(HOME_PUFFS));
  fs.writeFileSync(path.join(root, 'data', 'home.notes.jsonl'), jsonl([{ meta: { owner: 'home' } }, { id: 'n1', at: 1, app: 'home', v: { t: 'a' } }]));
  const testnet = await createTestnet(3);
  const e = new Engine({ dir: path.join(root, 'groups'), legacyRoot: root, swarm: { bootstrap: testnet.bootstrap } });
  t.after(async () => {
    await e.close().catch(() => {});
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await e.ready();
  assert.equal((await e.totals({ ...P('break-my-vaping'), c: 'vaping.puffs' })).count, 3);
  assert.equal((await e.totals({ ...P('home'), c: 'vaping.puffs' })).count, 0);
  assert.equal((await e.get({ ...P('home'), c: 'home.notes', id: 'n1' })).t, 'a');
  const r = e.importReport();
  assert.equal(r.v, 2);
  assert.deepEqual(r.rehomed, [{ from: 'home', ns: 'break-my-vaping', c: 'vaping.puffs', count: 3, found: 3 }]);
});
