// Backup and restore, end to end, on a made-up phone: its /sdcard/Hatch, Hatch's
// private files and a running data engine, backed up into a folder or a file and
// put back on another phone (SPEC 13).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { newCode, readCode, keysOf, seal, open, cut } from '../src/backup/seal.js';
import { backupToFolder, backupToFile, keep, readJson, writeJson, snapTime } from '../src/backup/backup.js';
import Corestore from 'corestore';
import { sets, look, prepare, finish, undo, forget, told, cancel, sweep, copies, here } from '../src/backup/restore.js';
import { Folder, readFile } from '../src/backup/stores.js';
import { belongs } from '../src/backup/sources.js';

const temps = [];
const temp = (name = 'x') => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `hatch-backup-${name}-`));
  temps.push(d);
  return d;
};
test.after(() => temps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const write = (f, s) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof s === 'string' || Buffer.isBuffer(s) ? s : JSON.stringify(s));
};
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'H', GIT_AUTHOR_EMAIL: 'h@l', GIT_COMMITTER_NAME: 'H', GIT_COMMITTER_EMAIL: 'h@l' } }).toString().trim();

function app(p, id, { name = id, origin, body = `export default () => '${id}';\n` } = {}) {
  write(path.join(p.hatch, 'apps', id, 'app.json'), { name, ...(origin ? { origin } : {}) });
  write(path.join(p.hatch, 'apps', id, 'index.tsx'), body);
  write(path.join(p.hatch, 'apps', id, 'dist/app.js'), `/* ${id} */`.repeat(200));
  write(path.join(p.hatch, 'apps', id, '.hatch/chat.jsonl'), `{"t":1,"text":"make ${id}"}\n`);
  write(path.join(p.hatch, 'apps', id, '.hatch/session.json'), { sessionId: 'SECRET-session' });
  write(path.join(p.hatch, 'apps', id, '.hatch/grants.json'), { camera: true });
}

/** A phone with a home screen, own apps, a received one, history, automations and app files. */
function phone({ apps = 4 } = {}) {
  const root = temp('phone');
  const p = { hatch: path.join(root, 'sdcard/Hatch'), priv: path.join(root, 'files') };
  p.data = path.join(p.priv, 'hatch/backup/data');
  p.dir = path.join(p.priv, 'hatch/backup');
  app(p, 'home', { name: 'Home' });
  write(path.join(p.hatch, 'apps/home/layout.json'), { version: 1, dock: [], pages: [{ items: [{ type: 'mini', id: 'app-0', x: 1, y: 2 }] }] });
  for (let i = 0; i < apps; i++) app(p, `app-${i}`, { name: `App ${i}` });
  app(p, 'from-sam', { name: 'From Sam', origin: 'received' });
  write(path.join(p.hatch, 'apps/PREFERENCES.md'), '- Big buttons\n');
  write(path.join(p.hatch, 'apps/.gitignore'), '.hatch/\ndist/\nnode_modules/\n');
  const cwd = path.join(p.hatch, 'apps');
  git(cwd, 'init', '-q');
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-qm', 'first');
  write(path.join(cwd, 'app-0/index.tsx'), 'changed\n');
  git(cwd, 'commit', '-qam', 'second');
  write(path.join(p.hatch, 'theme.json'), { seed: '#123456' });
  write(path.join(p.hatch, 'engine.json'), { model: 'opus', otherParts: 'always' });
  write(path.join(p.hatch, 'removed/old-app/.hatch/chat.jsonl'), '{}\n');
  write(path.join(p.hatch, '.shipped/home/app.json'), {});
  write(path.join(p.hatch, 'engine/big'), 'no');
  const h = path.join(p.priv, 'hatch');
  write(path.join(h, 'received.json'), { 'from-sam': { name: 'From Sam', from: 'Sam', at: 5 }, tried: { name: 'Tried', from: 'Sam', at: 6, share: 'ab'.repeat(8), trial: { link: 'https://x/a/1#y', version: 'v1', at: 6 } } });
  write(path.join(h, 'own-apps.json'), { v: 1, ids: ['home', ...Array.from({ length: apps }, (_, i) => `app-${i}`)] });
  write(path.join(h, 'rules/runtime/app-0.json'), { rules: [{ id: 'morning' }] });
  write(path.join(h, 'rules/state.json'), { morning: { on: true } });
  write(path.join(h, 'rules/places.json'), { home: { lat: 1, lon: 2 } });
  write(path.join(h, 'rules/access.json'), { SECRET: 'access' });
  write(path.join(h, 'grants/app-0.json'), { SECRET: 'grant' });
  write(path.join(h, 'workers/app-1/state.bin'), crypto.randomBytes(1000));
  write(path.join(h, 'groups/store/LOG'), 'SECRET store');
  write(path.join(h, 'notifications.jsonl'), 'SECRET notification');
  write(path.join(p.priv, 'home/.claude/.credentials.json'), 'SECRET token');
  write(path.join(p.priv, 'hatchd-token'), 'SECRET hatchd');
  write(path.join(p.priv, 'SQLite/app.db'), crypto.randomBytes(300000));
  write(path.join(p.priv, 'SQLite/app.db-wal'), crypto.randomBytes(5000));
  write(path.join(p.priv, 'SQLite/app.db-shm'), 'shared memory');
  write(path.join(p.priv, 'stores/.moved.json'), { done: true });
  write(path.join(p.priv, 'stores/app-0/SQLite/app.db'), crypto.randomBytes(3000));
  write(path.join(p.priv, 'stores/from-sam/notes.txt'), 'of an app from Sam');
  write(path.join(p.priv, 'photos-of-app/a.jpg'), crypto.randomBytes(700000));
  const old = Date.now() / 1000 - 3600;
  const age = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? age(path.join(d, e.name)) : fs.utimesSync(path.join(d, e.name), old, old)));
  age(root);
  p.records = { note: 'milk' };
  // The data engine's part has tests of its own (carry.test.js): here it is one file.
  p.exportData = async () => {
    const f = path.join(p.data, 'data.json');
    const s = JSON.stringify(p.records);
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== s) write(f, s);
    return { files: [] };
  };
  return p;
}
const empty = () => {
  const root = temp('new');
  const p = { hatch: path.join(root, 'sdcard/Hatch'), priv: path.join(root, 'files') };
  fs.mkdirSync(path.join(p.hatch, 'apps'), { recursive: true });
  fs.mkdirSync(path.join(p.priv, 'hatch'), { recursive: true });
  return p;
};
const importData = async (dir, data) => {
  write(path.join(dir, 'made.json'), fs.readFileSync(path.join(data, 'data.json'), 'utf8'));
  return { records: 1 };
};

const code = newCode();
const keys = keysOf(code);
const SET = 'Pixel 9 ab12';
let clock = Date.now();
const back = (p, store, o = {}) => backupToFolder({ store, set: SET, keys, places: p, dir: p.dir, exportData: p.exportData, phone: 'Pixel 9', now: () => (clock += 1000), ...o });
const restore = async (store, to, o = {}) => {
  const l = await look({ store, set: SET, keys, ...o });
  await prepare({ store, set: SET, keys, name: l.name, places: to, importData, ...o });
  return finish(to);
};
/** path -> bytes, of everything a backup should hold. */
function tree(p) {
  const out = {};
  const go = (place, root, rel = '') => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) go(place, root, r);
      else if (belongs(place, r)) out[`${place}/${r}`] = crypto.createHash('sha1').update(fs.readFileSync(path.join(root, r))).digest('hex');
    }
  };
  go('hatch', p.hatch);
  go('priv', p.priv);
  return out;
}
/** What settle() rewrites is compared by meaning elsewhere. */
const same = (a, b) => {
  for (const k of ['hatch/engine.json', 'hatch/apps/home/layout.json', 'priv/hatch/received.json', 'priv/hatch/own-apps.json']) {
    delete a[k];
    delete b[k];
  }
  assert.deepEqual(b, a);
};
const all = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));

test('the code: easy to type, slips are told from wrong codes', () => {
  assert.match(code, /^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
  assert.equal(readCode(` ${code.toLowerCase().replaceAll('-', ' ')} `), code);
  assert.equal(readCode(code.replaceAll('0', 'O').replaceAll('1', 'l')), code);
  assert.throws(() => readCode(code.slice(0, 12)), { code: 'SHORT' });
  let caught = 0;
  for (let i = 0; i < 200; i++) {
    const s = code.replaceAll('-', '').split('');
    const at = i % 20;
    s[at] = s[at] === '7' ? '8' : '7';
    try {
      readCode(s.join(''));
    } catch (e) {
      caught += e.code === 'TYPO';
    }
  }
  assert.ok(caught >= 190, `${caught} of 200 slips caught`);
  assert.notEqual(keysOf(newCode()).id, keys.id);
});

test('home comes back with its places kept for Android apps, and without widgets this phone does not have', async () => {
  const p = phone({ apps: 1 });
  const layout = path.join(p.hatch, 'apps/home/layout.json');
  const items = [{ type: 'app', key: 'maps/.Main#0', x: 0, y: 0 }, { type: 'folder', id: 'f', items: [{ type: 'shortcut', package: 'chat', shortcutId: 's' }], x: 1, y: 0 }, { type: 'widget', widgetId: 7, x: 0, y: 1 }, { type: 'widget', widgetId: 8, x: 0, y: 2 }];
  write(layout, { version: 1, dock: [null, { type: 'app', key: 'mail/.Main#0' }], pages: [{ items }] });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const to = empty();
  write(path.join(to.hatch, 'apps/home/layout.json'), { version: 1, dock: [], pages: [{ items: [{ type: 'widget', widgetId: 8, x: 0, y: 0 }] }] });
  await restore(store, to);
  const l = readJson(path.join(to.hatch, 'apps/home/layout.json'));
  assert.deepEqual(l.pages[0].items, items.filter((i) => i.widgetId !== 7));
  assert.deepEqual(l.waiting.keys, ['mail/.Main#0', 'maps/.Main#0', 'chat']);
  assert.ok(l.waiting.until > Date.now());
});

test("each app's databases come back whole, and what this phone's apps had is set aside, not mixed in", async () => {
  const p = phone({ apps: 1 });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const to = empty();
  write(path.join(to.priv, 'stores/app-0/SQLite/other.db'), 'this phone');
  write(path.join(to.priv, 'stores/.moved.json'), { done: false });
  await restore(store, to);
  assert.deepEqual(fs.readdirSync(path.join(to.priv, 'stores')).sort(), ['.moved.json', 'app-0', 'from-sam']);
  assert.deepEqual(fs.readFileSync(path.join(to.priv, 'stores/app-0/SQLite/app.db')), fs.readFileSync(path.join(p.priv, 'stores/app-0/SQLite/app.db')));
  assert.equal(fs.existsSync(path.join(to.priv, 'stores/app-0/SQLite/other.db')), false);
  assert.deepEqual(readJson(path.join(to.priv, 'stores/.moved.json')), { done: true });
  assert.equal(fs.readFileSync(path.join(to.priv, 'hatch/before-restore', readJson(path.join(to.priv, 'hatch/restore.json')).id, 'stores/app-0/SQLite/other.db'), 'utf8'), 'this phone');
});

test('sealing: another name, another code or one changed byte opens nothing', () => {
  const box = seal(keys, 'p-1', Buffer.from('hello'));
  assert.equal(open(keys, 'p-1', box).toString(), 'hello');
  assert.throws(() => open(keys, 'p-2', box), { code: 'DAMAGED' });
  assert.throws(() => open(keysOf(newCode()), 'p-1', box), { code: 'DAMAGED' });
  box[30] ^= 1;
  assert.throws(() => open(keys, 'p-1', box), { code: 'DAMAGED' });
});

test('a whole phone comes back on a new one, and nothing secret was in the backup', async () => {
  const p = phone();
  const store = new Folder(temp('folder'));
  const r = await back(p, store);
  assert.deepEqual([r.missing, r.older, r.apart], [[], [], []]);
  const [s] = await sets(store);
  assert.equal(s.phone, 'Pixel 9');
  const l = await look({ store, set: s.set, keys });
  assert.deepEqual(l.apps.find((a) => a.id === 'from-sam'), { id: 'from-sam', name: 'From Sam', received: true });
  assert.equal(l.apps.find((a) => a.id === 'app-0').received, undefined);
  const to = empty();
  assert.deepEqual(here(to), { apps: 0, used: false });
  const plan = await restore(store, to);
  assert.equal(plan.step, 'done');
  same(tree(p), tree(to));
  for (const f of all(path.dirname(path.dirname(to.hatch)))) assert.ok(!fs.readFileSync(f).includes('SECRET'), f);
  assert.equal(git(path.join(to.hatch, 'apps'), 'log', '--format=%s'), 'second\nfirst');
  assert.equal(git(path.join(to.hatch, 'apps'), 'status', '--porcelain'), 'M home/layout.json'); // saved as the person drags, always
  git(path.join(to.hatch, 'apps'), 'fsck', '--strict');
  assert.deepEqual(readJson(path.join(to.hatch, 'engine.json')), { model: 'opus' });
  assert.deepEqual(readJson(path.join(to.priv, 'hatch/received.json'))['from-sam'], { name: 'From Sam', from: 'Sam', at: 5 });
  assert.deepEqual(readJson(path.join(to.priv, 'hatch/received.json')).tried, readJson(path.join(p.priv, 'hatch/received.json')).tried);
  assert.ok(!readJson(path.join(to.priv, 'hatch/own-apps.json')).ids.includes('from-sam'));
  assert.deepEqual(readJson(path.join(to.priv, 'hatch/groups/made.json')), { note: 'milk' });
  sweep(to);
  assert.ok(!fs.existsSync(path.join(to.hatch, '.restore')) && !fs.existsSync(path.join(to.priv, 'hatch/restoring')));
});

test('the next backup writes only what changed; the same phone writes nothing', async () => {
  const p = phone();
  const store = new Folder(temp('folder'));
  const first = await back(p, store);
  assert.equal((await back(p, store)).unchanged, true);
  fs.appendFileSync(path.join(p.hatch, 'apps/app-1/.hatch/chat.jsonl'), '{"t":2}\n');
  // One change in the middle of a database: the pieces around it are not written again.
  const db = path.join(p.priv, 'photos-of-app/big.bin');
  write(db, crypto.randomBytes(20e6));
  await back(p, store);
  const fd = fs.openSync(db, 'r+');
  fs.writeSync(fd, Buffer.from('changed'), 0, 7, 9e6);
  fs.closeSync(fd);
  const r = await back(p, store);
  assert.ok(r.wrote < 1.3e6, `${r.wrote} bytes for a change of 7`);
  assert.ok(first.wrote > 9e5);
  const to = empty();
  await restore(store, to);
  same(tree(p), tree(to));
});

test('wrong code, no backup and a newer format are told apart', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  await assert.rejects(sets(store), { code: 'NOT_ONE' });
  await back(p, store);
  await assert.rejects(look({ store, set: SET, keys: keysOf(newCode()) }), { code: 'WRONG_CODE' });
  write(path.join(dir, SET, 'about.json'), { hatch: 2, key: keys.id, phone: 'x' });
  await assert.rejects(sets(store), { code: 'NEWER' });
  await assert.rejects(look({ store, set: SET, keys }), { code: 'NEWER' });
});

test('every changed byte is found, and nothing of the phone is touched', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  await back(p, store);
  const to = phone({ apps: 2 });
  const before = tree(to);
  const { name } = await look({ store, set: SET, keys });
  for (const n of fs.readdirSync(path.join(dir, SET)).filter((x) => x.startsWith('p-'))) {
    const f = path.join(dir, SET, n);
    const good = fs.readFileSync(f);
    for (const bad of [Buffer.concat([good.subarray(0, 5000), Buffer.from([good[5000] ^ 1]), good.subarray(5001)]), good.subarray(0, good.length / 2), Buffer.alloc(0), null]) {
      if (bad) fs.writeFileSync(f, bad);
      else fs.rmSync(f);
      await assert.rejects(prepare({ store, set: SET, name, keys, places: to, importData }), { code: 'DAMAGED' });
      fs.writeFileSync(f, good);
    }
  }
  assert.equal(finish(to), null);
  assert.deepEqual(tree(to), before);
  // A damaged newest snapshot: the one before it is offered.
  write(path.join(p.hatch, 'theme.json'), { seed: '#ffffff' });
  await back(p, store);
  const newest = fs.readdirSync(path.join(dir, SET)).filter((x) => x.startsWith('s-')).sort().at(-1);
  fs.writeFileSync(path.join(dir, SET, newest), 'broken');
  const l = await look({ store, set: SET, keys });
  assert.equal(l.name, name);
  assert.equal(l.older, true);
});

test('stopped after any write: the backup before is whole, and the next run goes on', async () => {
  const p = phone({ apps: 2 });
  const dir = temp('folder');
  const store = new Folder(dir);
  await back(p, store);
  const good = tree(p);
  write(path.join(p.priv, 'photos-of-app/new.bin'), crypto.randomBytes(11e6));
  let writes = 0;
  let stopAt = 0;
  // Cut short like a phone that dies: half of the object is there.
  const dying = Object.assign(Object.create(store), {
    async put(set, name, bytes) {
      if (++writes === stopAt) {
        await store.put(set, name, bytes.subarray(0, bytes.length / 2));
        throw Object.assign(new Error('gone'), { code: 'DEAD' });
      }
      return store.put(set, name, bytes);
    },
  });
  for (stopAt = 1; stopAt <= 6; stopAt++) {
    writes = 0;
    const r = await back(p, dying).then((x) => x, (e) => e);
    if (!(r instanceof Error)) break;
    assert.equal(r.code, 'NOT_WRITTEN');
    const to = empty();
    if (stopAt < 4) {
      await restore(store, to);
      same({ ...good }, tree(to));
    }
  }
  assert.ok(stopAt > 1 && stopAt <= 6);
  const to = empty();
  await restore(store, to);
  same(tree(p), tree(to));
});

test('a folder that loses or changes packs is found out and filled again', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  await back(p, store);
  const packs = () => fs.readdirSync(path.join(dir, SET)).filter((x) => x.startsWith('p-'));
  fs.rmSync(path.join(dir, SET, packs()[0]));
  assert.equal((await back(p, store)).unchanged, undefined);
  let to = empty();
  await restore(store, to);
  same(tree(p), tree(to));
  // Same size, other bytes: found by reading a few old packs again each time.
  const f = path.join(dir, SET, packs()[0]);
  const b = fs.readFileSync(f);
  b[100] ^= 1;
  fs.writeFileSync(f, b);
  await back(p, store);
  to = empty();
  await restore(store, to);
  same(tree(p), tree(to));
});

test('no room: on the other side and on this phone', async () => {
  const p = phone({ apps: 1 });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const full = Object.assign(Object.create(store), {
    put: async () => {
      throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    },
  });
  write(path.join(p.hatch, 'theme.json'), { seed: '#000000' });
  await assert.rejects(back(p, full), { code: 'NO_SPACE' });
  const to = phone({ apps: 1 });
  const before = tree(to);
  await assert.rejects(
    restore(store, to, {
      free: (_, need) => {
        assert.ok(need > 1e6);
        throw Object.assign(new Error(), { code: 'NO_ROOM' });
      },
    }),
    { code: 'NO_ROOM' }
  );
  assert.deepEqual(tree(to), before);
});

test('older ones: the last three and one a week, and no pack is left that nothing needs', async () => {
  const day = 86400000;
  const name = (t) => `s-${String(Math.floor(t / day)).padStart(8, '0')}-${new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15)}-aaaaaa`;
  const now = Date.UTC(2026, 5, 30);
  const kept = [...keep(Array.from({ length: 60 }, (_, i) => name(now - i * day)))].sort().reverse();
  // A Tuesday: today, two more, and the Sundays before.
  assert.deepEqual(kept, [0, 1, 2, 9, 16, 23].map((d) => name(now - d * day)));

  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  for (let i = 0; i < 12; i++) {
    write(path.join(p.priv, 'photos-of-app/a.jpg'), crypto.randomBytes(700000));
    fs.utimesSync(path.join(p.priv, 'photos-of-app/a.jpg'), 1e6 + i, 1e6 + i);
    await back(p, store);
  }
  const names = fs.readdirSync(path.join(dir, SET));
  assert.ok(names.filter((n) => n.startsWith('s-')).length <= 4);
  const size = all(dir).reduce((n, f) => n + fs.statSync(f).size, 0);
  assert.ok(size < 5e6, `${size} bytes for three versions`);
  const to = empty();
  await restore(store, to);
  same(tree(p), tree(to));
});

test('putting back over a phone with apps keeps what was there until it is let go', async () => {
  const p = phone({ apps: 2 });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const to = phone({ apps: 6 });
  const before = tree(to);
  assert.ok(here(to).apps > 0);
  // Only the apps that came with Hatch, and a home screen in use: that is replaced too. Without the list of own apps (Hatch was removed) the others still count.
  const few = empty();
  for (const [f, text] of [['.shipped/chores/app.json', '{}'], ['apps/chores/app.json', '{}'], ['apps/home/app.json', '{}'], ['.shipped/home/app.json', '{}']]) write(path.join(few.hatch, f), text);
  assert.deepEqual(here(few), { apps: 0, used: false });
  write(path.join(few.hatch, 'apps/home/layout.json'), '{}');
  assert.deepEqual(here(few), { apps: 0, used: true });
  write(path.join(few.hatch, 'apps/mine/app.json'), '{}');
  assert.deepEqual(here(few), { apps: 1, used: true });
  const plan = await restore(store, to);
  assert.equal(plan.step, 'done');
  same(tree(p), tree(to));
  assert.ok(!fs.existsSync(path.join(to.priv, 'hatch/grants')), 'answers given to the apps before do not count for these');
  assert.equal(forget(to), false);
  undo(to);
  assert.equal(finish(to).step, 'undone');
  assert.deepEqual(tree(to), before);
  assert.ok(fs.existsSync(path.join(to.priv, 'hatch/grants/app-0.json')));
  await restore(store, to);
  assert.equal(forget(to, { now: Date.now() + 8 * 86400000 }), true);
  assert.ok(!fs.existsSync(path.join(to.hatch, '.before-restore')));
  assert.throws(() => undo(to), { code: 'NOTHING' });
});

test('stopped at any rename, the next start finishes; one that cannot be done goes back', async () => {
  const p = phone({ apps: 2 });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const real = fs.renameSync;
  let finished = false;
  for (let stop = 1; !finished; stop++) {
    const to = phone({ apps: 3 });
    const { name } = await look({ store, set: SET, keys });
    await prepare({ store, set: SET, name, keys, places: to, importData });
    let n = 0;
    // The process dies: nothing after this rename runs, not even the way back.
    fs.renameSync = (...a) => {
      if (n >= stop) throw Object.assign(new Error('dead'), { code: 'DEAD' });
      n++;
      return real(...a);
    };
    try {
      finish(to);
      finished = true;
    } catch {}
    fs.renameSync = real;
    if (!finished) {
      // A real death leaves the plan as it was: "in".
      const plan = readJson(path.join(to.priv, 'hatch/restore.json'));
      assert.equal(plan.step, 'in');
      assert.equal(finish(to).step, 'done', `stopped after ${stop}`);
    }
    same(tree(p), tree(to));
  }
  const to = phone({ apps: 3 });
  const before = tree(to);
  const { name } = await look({ store, set: SET, keys });
  await prepare({ store, set: SET, name, keys, places: to, importData });
  fs.renameSync = (a, b) => {
    if (b.endsWith('/hatch/rules') && a.includes('restoring')) throw Object.assign(new Error('no'), { code: 'EACCES' });
    return real(a, b);
  };
  const plan = finish(to);
  fs.renameSync = real;
  assert.equal(plan.step, 'failed');
  assert.deepEqual(tree(to), before);
});

test('a backup made to do harm: no answers, no paths out, a received app stays one', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  // The one who made it says Sam's app is the person's own, and adds files a backup never holds.
  write(path.join(p.priv, 'hatch/received.json'), { 'app-0': { local: true } });
  write(path.join(p.priv, 'hatch/own-apps.json'), { v: 1, ids: ['home', 'app-0', 'from-sam', '../x', 7] });
  write(path.join(p.hatch, 'apps/from-sam/app.json'), { name: 'From Sam' });
  await back(p, store);
  const { name } = await look({ store, set: SET, keys });
  const snap = JSON.parse(open(keys, name, fs.readFileSync(path.join(dir, SET, name))));
  const any = snap.files.find((f) => f.rel.endsWith('index.tsx'));
  const evil = ['priv:hatch/grants/app-0.json', 'priv:hatch/data/_grants.json', 'priv:hatch/rules/access.json', 'priv:hatch/rules/code.json', 'priv:home/.claude/x', 'priv:hatchd-token', 'priv:../out', 'priv:a/../../out', 'priv:/abs', 'hatch:apps/app-0/.hatch/grants.json', 'hatch:apps/app-0/.HATCH/grants.json', 'hatch:APPS/app-0/x', 'hatch:apps/.git/hooks/pre-commit', 'hatch:apps/.git/config', 'hatch:apps/.git/objects/info/alternates', 'hatch:apps/app-0/.git/config', 'hatch:engine/x', 'hatch:.shipped/x', 'elsewhere:x', 'priv:hatch/restore.json'];
  for (const e of evil) {
    const i = e.indexOf(':');
    snap.files.push({ ...any, place: e.slice(0, i), rel: e.slice(i + 1) });
  }
  fs.writeFileSync(path.join(dir, SET, name), seal(keys, name, Buffer.from(JSON.stringify(snap))));
  const to = empty();
  write(path.join(to.priv, 'hatch/received.json'), { 'from-sam': { name: 'From Sam', from: 'Sam', at: 1 } });
  await restore(store, to);
  const got = all(path.dirname(path.dirname(to.hatch))).filter((f) => !f.endsWith('.before-restore')).map((f) => f.slice(path.dirname(path.dirname(to.hatch)).length));
  for (const f of got) assert.ok(!/grants|access|code\.json|hooks|alternates|\.claude|hatchd-token|\/out|\/abs|engine\/|\.shipped|\.HATCH|APPS|\.git\/config/.test(f), f);
  assert.equal(readJson(path.join(to.priv, 'hatch/received.json'))['from-sam'].from, 'Sam');
  assert.deepEqual(readJson(path.join(to.priv, 'hatch/own-apps.json')).ids, ['app-0', 'home']);
});

test('a file is read as it was when it cannot be read whole, and a busy database keeps its last good version', async () => {
  const p = phone({ apps: 1 });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const good = tree(p);
  const db = path.join(p.priv, 'SQLite/app.db');
  const real = fs.closeSync;
  // Something writes to the database each time it has been read.
  fs.closeSync = (fd) => {
    real(fd);
    fs.appendFileSync(db, 'x');
  };
  fs.appendFileSync(db, 'x');
  const r = await back(p, store).finally(() => (fs.closeSync = real));
  assert.deepEqual(r.older, ['priv/SQLite/app.db', 'priv/SQLite/app.db-wal']);
  assert.deepEqual(r.missing, []);
  const to = empty();
  await restore(store, to);
  assert.equal(tree(to)['priv/SQLite/app.db'], good['priv/SQLite/app.db']);
  assert.equal(tree(to)['priv/SQLite/app.db-wal'], good['priv/SQLite/app.db-wal']);
});

const DAY = 86400000;
const opens = (store, set, k) => look({ store, set, keys: k }).then((l) => l.name, (e) => e.code);

test('another code never touches the folder of the one before', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  await back(p, store);
  const mine = fs.readdirSync(path.join(dir, SET)).sort();
  const other = keysOf(newCode());
  for (let i = 0; i < 6; i++) {
    write(path.join(p.hatch, 'theme.json'), { seed: `#00000${i}` });
    await back(p, store, { keys: other });
  }
  assert.deepEqual(fs.readdirSync(path.join(dir, SET)).sort(), mine);
  assert.match(await opens(store, SET, keys), /^s-/);
  const all = await sets(store);
  assert.equal(all.length, 2);
  assert.match(await opens(store, all.find((s) => s.set !== SET).set, other), /^s-/);
  // Back to the first code (a restore taken back): its own folder goes on.
  await back(p, store);
  assert.equal((await sets(store)).length, 2);
  assert.ok(fs.readdirSync(path.join(dir, SET)).length > mine.length);
});

test('a snapshot that does not open is not deleted for it, nor any pack while it is there', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  const T = Date.UTC(2026, 5, 1);
  const at = (d) => ({ now: () => T + d * DAY });
  const names = (x) => fs.readdirSync(path.join(dir, SET)).filter((n) => n.startsWith(x)).sort();
  const change = (i) => write(path.join(p.priv, 'photos-of-app/a.jpg'), crypto.randomBytes(500000 + i));
  await back(p, store, at(0));
  const [first] = names('s-');
  const packs = names('p-');
  fs.writeFileSync(path.join(dir, SET, first), 'broken');
  for (let i = 1; i < 3; i++) {
    change(i);
    await back(p, store, at(i));
  }
  assert.ok(names('s-').includes(first));
  for (const n of packs) assert.ok(names('p-').includes(n));
  for (let i = 3; i < 60; i += 4) {
    change(i);
    await back(p, store, at(i));
  }
  assert.ok(!names('s-').includes(first), 'it went when it was old');
  assert.ok(names('p-').length < 15, `${names('p-').length} packs`);
  // about.json lost or damaged: the same folder, for something in it opens.
  fs.writeFileSync(path.join(dir, SET, 'about.json'), '');
  await back(p, store, at(61));
  assert.equal(fs.readdirSync(dir).length, 1);
  assert.match(await opens(store, SET, keys), /^s-/);
});

test('a folder that cannot be read fails, and an empty phone never pushes out a full one', async () => {
  const p = phone({ apps: 1 });
  const store = new Folder(temp('folder'));
  const files = twoFiles();
  await back(p, store);
  const f = { ...p, dir: path.join(temp('state'), 'x') };
  await toFile(f, files);
  write(path.join(p.hatch, 'theme.json'), { seed: '#111111' });
  await toFile(f, files);
  const good = [0, 1].map((i) => fs.readFileSync(files.path(i)));
  for (const d of [p.hatch, path.join(p.hatch, 'apps'), path.join(p.hatch, 'apps/app-0'), path.join(p.priv, 'SQLite')]) {
    fs.chmodSync(d, 0);
    await assert.rejects(back(p, store), { code: 'UNREADABLE' }, d);
    await assert.rejects(toFile(f, files), { code: 'UNREADABLE' }, d);
    fs.chmodSync(d, 0o755);
  }
  const apps = path.join(p.hatch, 'apps');
  fs.renameSync(apps, `${apps}-away`);
  await assert.rejects(back(p, store), { code: 'UNREADABLE' });
  fs.mkdirSync(apps);
  await assert.rejects(back(p, store), { code: 'EMPTY' });
  await assert.rejects(toFile(f, files), { code: 'EMPTY' });
  assert.deepEqual([0, 1].map((i) => fs.readFileSync(files.path(i))), good);
  assert.ok((await look({ store, set: SET, keys })).apps.length > 1);
});

test('day after day: a version of each of the last weeks stays', async () => {
  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  const T = Date.UTC(2026, 2, 4, 3, 10);
  for (let i = 0; i < 45; i++) {
    write(path.join(p.hatch, 'theme.json'), { seed: `#0000${10 + i}` });
    await back(p, store, { now: () => T + i * DAY });
    const ages = fs.readdirSync(path.join(dir, SET)).filter((n) => n.startsWith('s-')).map((n) => Math.round((T + i * DAY - snapTime(n)) / DAY)).sort((a, b) => a - b);
    assert.ok(ages.length <= 8, `${ages}`);
    if (i > 35) {
      assert.deepEqual(ages.slice(0, 3), [0, 1, 2]);
      for (let w = 1; w < 5; w++) assert.ok(ages.some((a) => a >= w * 7 - 6 && a <= w * 7 + 6), `day ${i}: ${ages}`);
      assert.ok(ages.at(-1) >= 21 && ages.at(-1) < 42, `day ${i}: ${ages}`);
    }
  }
});

test('a private file that is written to while it is read is never kept torn', async () => {
  const p = phone({ apps: 1 });
  const N = 8 << 20;
  const db = path.join(p.priv, 'SQLite/lone.db');
  const version = (v) => {
    const b = crypto.randomBytes(N);
    b[0] = b[N - 1] = v;
    return b;
  };
  write(db, version(1));
  const plain = new Folder(temp('folder'));
  // Written to in place while its first pieces are being saved: once, or every time.
  const busy = (times) => Object.assign(Object.create(plain), {
    async put(set, name, bytes) {
      if (name.startsWith('p-') && times-- > 0) fs.writeFileSync(db, version(times + 10), { flag: 'r+' });
      return plain.put(set, name, bytes);
    },
  });
  const whole = async () => {
    const to = empty();
    await restore(plain, to);
    const f = path.join(to.priv, 'SQLite/lone.db');
    if (!fs.existsSync(f)) return null;
    const b = fs.readFileSync(f);
    assert.equal(b[0], b[N - 1]);
    return b[0];
  };
  let r = await back(p, busy(Infinity));
  assert.deepEqual(r.missing, ['priv/SQLite/lone.db']);
  assert.equal(await whole(), null);
  r = await back(p, busy(1));
  assert.deepEqual([r.missing, r.older], [[], []]);
  assert.equal(await whole(), 10);
  fs.writeFileSync(db, version(3));
  r = await back(p, busy(Infinity));
  assert.deepEqual([r.missing, r.older], [[], ['priv/SQLite/lone.db']]);
  assert.equal(await whole(), 10);
});

test('a log that appears next to a database while it is read is taken along', async () => {
  const p = phone({ apps: 1 });
  const db = path.join(p.priv, 'SQLite/new.db');
  write(db, 'one');
  const store = new Folder(temp('folder'));
  const real = fs.openSync;
  fs.openSync = (f, ...a) => {
    if (f === db && !fs.existsSync(`${db}-wal`)) fs.writeFileSync(`${db}-wal`, 'log');
    return real(f, ...a);
  };
  await back(p, store).finally(() => (fs.openSync = real));
  const to = empty();
  await restore(store, to);
  assert.equal(fs.readFileSync(path.join(to.priv, 'SQLite/new.db-wal'), 'utf8'), 'log');
});

test('another place starts from nothing, and what does not open is not called a backup', async () => {
  const p = phone({ apps: 1 });
  // An app that keeps files does not always say how large one is.
  const silent = () => Object.assign(twoFiles(), { size: async () => null });
  const one = silent();
  const two = silent();
  for (const f of [two]) for (const i of [0, 1]) fs.writeFileSync(f.path(i), '');
  await toFile(p, one);
  assert.equal((await toFile(p, one)).unchanged, true);
  assert.equal((await toFile(p, two)).unchanged, undefined);
  const to = empty();
  await restore(await fromFile(two, 0), to);
  same(tree(p), tree(to));
  // The last one is damaged where it is kept: it is made again, and the good one stays until then.
  write(path.join(p.hatch, 'theme.json'), { seed: '#222222' });
  await toFile(p, two);
  const good = fs.readFileSync(two.path(0));
  fs.writeFileSync(two.path(1), 'gone');
  assert.equal((await toFile(p, two)).unchanged, undefined);
  assert.deepEqual(fs.readFileSync(two.path(0)), good);
  await fromFile(two, 1);
  // The same in a folder: another place, or a list that changed there.
  const a = new Folder(temp('folder'));
  const dir = temp('folder');
  const b = new Folder(dir);
  await back(p, a, { place: 'a' });
  assert.equal((await back(p, a, { place: 'a' })).unchanged, true);
  assert.equal((await back(p, b, { place: 'b' })).unchanged, undefined);
  const [snap] = fs.readdirSync(path.join(dir, SET)).filter((n) => n.startsWith('s-'));
  const f = path.join(dir, SET, snap);
  const bytes = fs.readFileSync(f);
  bytes[40] ^= 1;
  fs.writeFileSync(f, bytes);
  assert.equal((await back(p, b, { place: 'b' })).unchanged, undefined);
  assert.match(await opens(b, SET, keys), /^s-/);
  // A folder that does not say how large its files are.
  const quiet = Object.assign(Object.create(b), { list: async (s) => (await b.list(s)).map((o) => (s === undefined ? o : { ...o, size: -1 })) });
  assert.equal((await back(p, quiet, { place: 'b' })).unchanged, true);
  // A place that says yes and keeps something else.
  const liar = Object.assign(Object.create(b), { put: (s, n, x) => b.put(s, n, n.startsWith('s-') ? Buffer.concat([x, x]) : x) });
  write(path.join(p.hatch, 'theme.json'), { seed: '#333333' });
  await assert.rejects(back(p, liar, { place: 'b' }), { code: 'NOT_WRITTEN' });
});

test('a second restore keeps how the phone was before the first', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 2 }), store);
  const to = phone({ apps: 5 });
  const before = tree(to);
  await restore(store, to);
  assert.ok(!readJson(path.join(to.priv, 'hatch/restore.json')).swept);
  sweep(to);
  assert.ok(readJson(path.join(to.priv, 'hatch/restore.json')).swept);
  const between = tree(to);
  write(path.join(to.priv, 'made-since/x.txt'), 'new');
  // One that cannot be done leaves the first as it was, and it can still be taken back.
  const real = fs.renameSync;
  fs.renameSync = (a, b) => {
    if (b.endsWith('/hatch/rules') && a.includes('restoring')) throw Object.assign(new Error('no'), { code: 'EACCES' });
    return real(a, b);
  };
  const bad = await restore(store, to).finally(() => (fs.renameSync = real));
  assert.equal(bad.step, 'done');
  assert.ok(bad.failed);
  told(to);
  sweep(to);
  assert.equal(readJson(path.join(to.priv, 'hatch/restore.json')).failed, undefined);
  assert.deepEqual(tree(to), { ...between, 'priv/made-since/x.txt': tree(to)['priv/made-since/x.txt'] });
  await restore(store, to);
  sweep(to);
  assert.ok(!fs.existsSync(path.join(to.priv, 'made-since')));
  undo(to);
  assert.equal(finish(to).step, 'undone');
  assert.deepEqual(tree(to), before);
  sweep(to);
  // What was made since is not in place any more, but not deleted either before a week is over.
  assert.ok(fs.readdirSync(path.join(to.priv, 'hatch/before-restore')).some((n) => fs.existsSync(path.join(to.priv, 'hatch/before-restore', n, 'made-since/x.txt'))));
  assert.equal(forget(to), false);
  assert.equal(forget(to, { now: Date.now() + 8 * 86400000 }), true);
  assert.ok(!fs.existsSync(path.join(to.hatch, '.before-restore')) && !fs.existsSync(path.join(to.priv, 'hatch/before-restore')));
});

test('a restore that fails while it is prepared leaves the one before to be taken back', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 3 });
  const before = tree(to);
  await restore(store, to);
  await assert.rejects(restore(store, to, { importData: async () => { throw new Error('no'); } }));
  undo(to);
  finish(to);
  assert.deepEqual(tree(to), before);
});

/** Runs `fn` while `broken(op, path)` names the error that file operation gives. */
function faulty(broken, fn) {
  const real = {};
  const ops = { renameSync: 2, mkdirSync: 1, rmdirSync: 1, openSync: 1, writeFileSync: 1 };
  for (const [op, paths] of Object.entries(ops)) {
    real[op] = fs[op];
    fs[op] = (...a) => {
      const code = broken(op, a.slice(0, paths).filter((x) => typeof x === 'string'), a);
      if (code) throw Object.assign(new Error(`${code} ${op}`), { code });
      return real[op](...a);
    };
  }
  try {
    return { r: fn() };
  } catch (err) {
    return { err };
  } finally {
    Object.assign(fs, real);
  }
}

test('no access or a full disk, from any moment on: whole on one side, or it says so and goes on later', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const plan = (p) => readJson(path.join(p.priv, 'hatch/restore.json'));
  const kinds = {
    access: (to) => (op, paths) => paths.some((x) => x.startsWith(to.hatch)) && 'EACCES',
    // Full: nothing new can be made. What only changes its name still can.
    full: () => (op, paths, a) => ((op === 'mkdirSync' && !fs.existsSync(paths[0])) || op === 'writeFileSync' || (op === 'openSync' && a[1] === 'w')) && 'ENOSPC',
    // The process is ended there.
    dead: () => () => 'DEAD',
  };
  const copy = (from) => {
    const root = temp('copy');
    fs.cpSync(path.dirname(from.priv), root, { recursive: true, preserveTimestamps: true });
    const at = (x) => path.join(root, path.relative(path.dirname(from.priv), x));
    return { hatch: at(from.hatch), priv: at(from.priv) };
  };
  const ready = { in: phone({ apps: 1 }) };
  const mine = tree(ready.in);
  const l = await look({ store, set: SET, keys });
  await prepare({ store, set: SET, keys, name: l.name, places: ready.in, importData });
  ready.out = copy(ready.in);
  finish(ready.out);
  sweep(ready.out);
  undo(ready.out);
  const restored = tree(ready.out);
  const seen = new Set();
  for (const [kind, make] of Object.entries(kinds)) {
    for (const way of ['in', 'out']) {
      // Before anything moves one in six will do, after that every single one.
      let step = 6;
      for (let stop = 0, clean = false; !clean; stop += step) {
        const to = copy(ready[way]);
        const start = way === 'in' ? mine : restored;
        let n = 0;
        let hit = false;
        const fault = make(to);
        const { r, err } = faulty((...x) => {
          const code = n++ >= stop && fault(...x);
          hit ||= !!code;
          return code;
        }, () => finish(to));
        clean = !hit;
        const at = `${kind} ${way} ${stop}`;
        const now = plan(to);
        if (err) {
          assert.equal(err.code, { access: 'NO_ACCESS', full: 'NO_ROOM', dead: 'STUCK' }[kind], at);
          if (now.moving && step > 1) {
            stop = Math.max(-1, stop - step);
            step = 1;
            continue;
          }
          if (!now.moving) assert.deepEqual(tree(to), start, at);
          seen.add(`${kind} ${way} ${now.moving ? 'halfway' : 'untouched'}`);
          assert.equal(finish(to).step, way === 'in' ? 'done' : 'undone', at);
        } else seen.add(`${kind} ${way} ${r.step}`);
        const end = plan(to);
        if (end.step === 'done' && way === 'in') {
          undo(to);
          finish(to);
        }
        if (end.failed && way === 'out') {
          assert.deepEqual(tree(to), start, at);
          undo(to);
          finish(to);
        }
        assert.deepEqual(tree(to), mine, at);
        assert.ok(!fs.existsSync(path.join(to.priv, 'hatch/restore.room')), at);
      }
    }
  }
  for (const s of ['access in untouched', 'access in halfway', 'access out untouched', 'access out halfway', 'full in untouched', 'full out untouched', 'dead out halfway']) assert.ok(seen.has(s), `${s}: ${[...seen]}`);
});

test('one thing that cannot be put back: taking a restore back leaves the restore as it was, and says so', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 2 });
  await restore(store, to);
  const restored = tree(to);
  undo(to);
  const { r } = faulty((op, paths) => op === 'renameSync' && paths[1]?.endsWith('/sdcard/Hatch/apps') && paths[0].includes('.before-restore') && !paths[0].includes('/now-') && 'EIO', () => finish(to));
  assert.equal(r.step, 'done');
  assert.ok(r.failed && r.stays);
  assert.deepEqual(tree(to), restored);
  told(to);
  assert.equal(readJson(path.join(to.priv, 'hatch/restore.json')).stays, undefined);
  undo(to);
  assert.equal(finish(to).step, 'undone');
});

test('a restore, or taking one back, that cannot be done now can be let go', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 2 });
  const mine = tree(to);
  const full = { free: () => { throw Object.assign(new Error('full'), { code: 'NO_ROOM' }); } };
  const l = await look({ store, set: SET, keys });
  const pre = () => prepare({ store, set: SET, keys, name: l.name, places: to, importData });
  const file = path.join(to.priv, 'hatch/restore.json');
  await pre();
  assert.throws(() => finish(to, full), { code: 'NO_ROOM' });
  assert.equal(cancel(to), true);
  assert.equal(readJson(file).step, 'kept');
  assert.ok(!fs.existsSync(path.join(to.hatch, '.restore')));
  assert.deepEqual(tree(to), mine);
  await pre();
  finish(to);
  undo(to);
  assert.throws(() => finish(to, full), { code: 'NO_ROOM' });
  assert.equal(cancel(to), true);
  assert.equal(readJson(file).step, 'done');
  await pre();
  assert.equal(cancel(to), true);
  assert.equal(readJson(file).step, 'done');
  undo(to);
  finish(to);
  assert.deepEqual(tree(to), mine);
  writeJson(file, { step: 'in', moving: true, moves: [], id: 'x' });
  assert.equal(cancel(to), false);
});

test('what was kept or fetched is deleted by something else: nothing moves, and it is told by name', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const l = await look({ store, set: SET, keys });
  const gone = (to, f) => fs.rmSync(path.join(to.hatch, f), { recursive: true });
  const kept = (to) => `.before-restore/${readJson(path.join(to.priv, 'hatch/restore.json')).id}`;
  for (const [what, names] of [[(to) => '.before-restore', ['apps/app-1', 'theme.json']], [(to) => `${kept(to)}/apps/app-1`, ['apps/app-1']], [(to) => `${kept(to)}/apps/app-1/index.tsx`, ['apps/app-1']], [(to) => `${kept(to)}/theme.json`, ['theme.json']]]) {
    const to = phone({ apps: 2 });
    await restore(store, to);
    const restored = tree(to);
    gone(to, what(to));
    undo(to);
    const r = finish(to);
    assert.ok(r.step === 'done' && r.failed && r.stays && !r.moving);
    for (const n of names) assert.ok(r.lost.includes(n), `${n} in ${r.lost}`);
    assert.deepEqual(tree(to), restored);
    told(to);
    assert.equal(readJson(path.join(to.priv, 'hatch/restore.json')).lost, undefined);
  }
  for (const f of ['.restore', '.restore/apps/app-0', '.restore/apps/app-0/index.tsx']) {
    const to = phone({ apps: 2 });
    const mine = tree(to);
    await prepare({ store, set: SET, keys, name: l.name, places: to, importData });
    gone(to, f);
    const r = finish(to);
    assert.equal(r.step, 'failed');
    assert.ok(r.lost.includes('apps/app-0'));
    assert.deepEqual(tree(to), mine);
  }
});

test('nothing is deleted while an app is missing that should be there; one the person removed does not count', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 2 }), store);
  const to = phone({ apps: 4 });
  await restore(store, to);
  const kept = path.join(to.hatch, '.before-restore', readJson(path.join(to.priv, 'hatch/restore.json')).id, 'apps/app-3/app.json');
  const later = { now: Date.now() + 8 * 86400000 };
  fs.renameSync(path.join(to.hatch, 'apps'), path.join(to.hatch, 'elsewhere'));
  assert.equal(sweep(to), false);
  assert.equal(forget(to, later), false);
  assert.throws(() => forget(to, { all: true }), { code: 'FEWER' });
  assert.ok(copies(to).only.some((a) => a.id === 'app-3' && a.name === 'App 3'));
  assert.ok(fs.existsSync(kept));
  fs.renameSync(path.join(to.hatch, 'elsewhere'), path.join(to.hatch, 'apps'));
  fs.renameSync(path.join(to.hatch, 'apps/app-1'), path.join(to.hatch, 'app-1'));
  assert.equal(forget(to, later), false);
  assert.ok(fs.existsSync(kept));
  fs.renameSync(path.join(to.hatch, 'app-1'), path.join(to.hatch, 'removed/app-1'));
  assert.equal(forget(to, later), true);
  assert.ok(!fs.existsSync(kept));
});

test('each copy has a week of its own; the person can delete all of them, also while an app is missing', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 2 });
  const file = path.join(to.priv, 'hatch/restore.json');
  const DAY = 86400000;
  await restore(store, to);
  undo(to);
  finish(to);
  await restore(store, to);
  sweep(to);
  const p = readJson(file);
  assert.equal(p.copies.length, 3);
  assert.equal(p.size, copies(to).size);
  assert.ok(p.size > 0);
  writeJson(file, { ...p, copies: p.copies.map((c, i) => ({ ...c, at: Date.now() - [9, 8, 1][i] * DAY })) });
  assert.equal(forget(to), true);
  const q = readJson(file);
  assert.deepEqual([q.step, q.copies.map((c) => c.id)], ['done', [p.id]]);
  assert.ok(q.size < p.size);
  assert.equal(forget(to), false);
  fs.rmSync(path.join(to.hatch, 'apps'), { recursive: true });
  assert.equal(forget(to, { now: Date.now() + 8 * DAY }), false);
  const { only } = copies(to);
  assert.ok(only.length > 0);
  assert.throws(() => forget(to, { all: true, known: only.slice(1).map((a) => a.id) }), { code: 'FEWER' });
  assert.equal(forget(to, { all: true, known: only.map((a) => a.id) }), true);
  assert.ok(!fs.existsSync(path.join(to.hatch, '.before-restore')) && !fs.existsSync(file));
});

test('what is made while a restore waits is kept with the rest, and comes back', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 2 });
  fs.rmSync(path.join(to.priv, 'photos-of-app'), { recursive: true });
  const l = await look({ store, set: SET, keys });
  await prepare({ store, set: SET, keys, name: l.name, places: to, importData });
  write(path.join(to.priv, 'photos-of-app/a.jpg'), 'mine'); // a name the backup has
  write(path.join(to.priv, 'since/x.txt'), 'mine too'); // and one it has not
  const mine = tree(to);
  finish(to);
  sweep(to);
  undo(to);
  assert.equal(finish(to).step, 'undone');
  assert.deepEqual(tree(to), mine);
});

test('a plan is on the disk before it has its name', () => {
  const real = { fsyncSync: fs.fsyncSync, renameSync: fs.renameSync };
  const did = [];
  fs.fsyncSync = (fd) => (did.push(fs.fstatSync(fd).isDirectory() ? 'sync folder' : 'sync file'), real.fsyncSync(fd));
  fs.renameSync = (...a) => (did.push('rename'), real.renameSync(...a));
  const f = path.join(temp('plan'), 'restore.json');
  try {
    writeJson(f, { a: 1 });
  } finally {
    Object.assign(fs, real);
  }
  assert.deepEqual(did, ['sync file', 'rename', 'sync folder']);
  assert.deepEqual(readJson(f), { a: 1 });
});

test('a clock that was a year ahead: the backup made last is still the newest', async () => {
  const T = Date.UTC(2026, 5, 1);
  const p = phone({ apps: 1 });
  const store = new Folder(temp('folder'));
  const files = twoFiles();
  const f = { ...p, dir: path.join(temp('state'), 'x') };
  for (const d of [365, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    write(path.join(p.hatch, 'theme.json'), { seed: `#0000${10 + d}` });
    await back(p, store, { now: () => T + d * DAY });
    if (d === 365 || d < 3) await backupToFile({ files, keys, places: f, dir: f.dir, exportData: f.exportData, phone: 'x', now: () => T + d * DAY });
  }
  const l = await look({ store, set: SET, keys });
  assert.equal(l.at, T + 12 * DAY);
  assert.equal(l.older, false);
  assert.equal((await sets(store))[0].at, T + 12 * DAY);
  const to = empty();
  await restore(store, to);
  same(tree(p), tree(to));
  // What this phone remembers is lost: of the two files the older one is written over, not the one with the earlier date.
  fs.rmSync(f.dir, { recursive: true });
  const newest = fs.readFileSync(files.path(0));
  await backupToFile({ files, keys, places: f, dir: f.dir, exportData: f.exportData, phone: 'x', now: () => T + 3 * DAY });
  assert.deepEqual(fs.readFileSync(files.path(0)), newest);
});

test('two files: read in full once a week, and what was written before a stop only has to be read', async () => {
  const p = phone({ apps: 1 });
  write(path.join(p.priv, 'photos-of-app/b.jpg'), crypto.randomBytes(3e6));
  const files = twoFiles();
  const plain = files.read;
  let bytes = 0;
  files.read = async function* (i) {
    for await (const b of plain(i)) {
      bytes += b.length;
      yield b;
    }
  };
  let t = Date.now();
  const night = async (days = 1) => {
    t += days * DAY;
    bytes = 0;
    return backupToFile({ files, keys, places: p, dir: p.dir, exportData: p.exportData, phone: 'x', now: () => t });
  };
  const first = await night();
  assert.equal(first.checked, t);
  const size = await files.size(0);
  const since = t;
  for (let i = 0; i < 6; i++) {
    const r = await night();
    assert.deepEqual([r.unchanged, r.checked, bytes], [true, since, 0]);
  }
  let r = await night();
  assert.deepEqual([r.unchanged, r.checked, bytes], [true, t, size]);
  // Changed: only what was written is read back.
  write(path.join(p.hatch, 'theme.json'), { seed: '#010203' });
  await night();
  assert.equal(bytes, await files.size(1));
  // Of the wrong size: read in full, and found out.
  fs.appendFileSync(files.path(1), 'x');
  fs.truncateSync(files.path(1), 5000);
  r = await night();
  assert.equal(r.unchanged, undefined);
  // Stopped while it is read back: the next run reads it and writes nothing.
  write(path.join(p.hatch, 'theme.json'), { seed: '#040506' });
  const good = files.read;
  files.read = async function* () {
    throw Object.assign(new Error('stopped'), { code: 'NO_PLACE' });
  };
  await assert.rejects(night());
  files.read = good;
  files.begin = async () => assert.fail('writes again');
  r = await night();
  assert.deepEqual([r.unchanged, r.checked], [true, t]);
});

test('while the shared storage is not there yet, nothing is carried out', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 2 });
  const file = path.join(to.priv, 'hatch/restore.json');
  const l = await look({ store, set: SET, keys });
  await prepare({ store, set: SET, keys, name: l.name, places: to, importData });
  const plan = readJson(file);
  fs.renameSync(to.hatch, `${to.hatch}-later`);
  assert.throws(() => finish(to), { code: 'NO_ACCESS' });
  assert.deepEqual(readJson(file), plan);
  fs.renameSync(`${to.hatch}-later`, to.hatch);
  assert.equal(finish(to).step, 'done');
});

test('counting goes on where it was stopped, so many files are counted once however often it is ended', async () => {
  const store = new Folder(temp('folder'));
  await back(phone({ apps: 1 }), store);
  const to = phone({ apps: 1 });
  for (let d = 0; d < 30; d++) for (let f = 0; f < 5; f++) write(path.join(to.hatch, `apps/app-0/d${d}/f${f}`), 'x');
  const l = await look({ store, set: SET, keys });
  await prepare({ store, set: SET, keys, name: l.name, places: to, importData });
  const names = ['renameSync', 'mkdirSync', 'writeFileSync', 'appendFileSync', 'unlinkSync', 'rmSync', 'openSync'];
  const real = Object.fromEntries([...names, 'readdirSync', 'existsSync', 'readFileSync'].map((n) => [n, fs[n]]));
  const kept = path.join(to.priv, 'hatch/restore.counted');
  const many = {}; // folder -> how often it was read
  const ended = new Set(); // in which part of the work
  let goes = 0;
  for (let done = false; !done; goes++) {
    let left = 25;
    let dead = false;
    const end = () => {
      dead = true;
      throw Object.assign(new Error('ended'), { code: 'ENDED' });
    };
    // Ended like a process is: from then on it does nothing more.
    for (const n of names) fs[n] = (...a) => (dead ? end() : real[n](...a));
    fs.readdirSync = (dir, ...a) => {
      if (dead) end();
      if (/\/app-0\/d\d+$/.test(dir)) {
        if (left-- === 0) end();
        many[dir] = (many[dir] ?? 0) + 1;
      }
      return real.readdirSync(dir, ...a);
    };
    const was = real.existsSync(kept) ? real.readFileSync(kept, 'utf8') : '';
    try {
      done = finish(to, { every: 0 }).step === 'done';
    } catch {
      const now = real.readFileSync(kept, 'utf8');
      ended.add(now.split('\n')[0].split(' ').at(-1));
      assert.ok(now.split('\n')[0] !== was.split('\n')[0] || now.length > was.length, 'nothing was added');
    } finally {
      Object.assign(fs, real);
    }
    assert.ok(goes < 6);
  }
  assert.deepEqual([...ended], ['before', 'after']);
  // Once where it was, and once where it went, because it was ended meanwhile.
  assert.equal(Object.keys(many).length, 60);
  for (const [dir, n] of Object.entries(many)) assert.equal(n, 1, `${dir} was read ${n} times`);
  assert.ok(!fs.existsSync(kept));
});

test('taking a restore back only renames, and goes on after being stopped anywhere', async () => {
  const p = phone({ apps: 1 });
  const store = new Folder(temp('folder'));
  await back(p, store);
  const real = { rename: fs.renameSync, rm: fs.rmSync };
  for (let stop = 1, finished = false; !finished; stop++) {
    const to = phone({ apps: 2 });
    const before = tree(to);
    await restore(store, to);
    undo(to);
    let n = 0;
    fs.rmSync = () => {
      throw new Error('deletes at the start');
    };
    fs.renameSync = (...a) => {
      if (n >= stop) throw Object.assign(new Error('dead'), { code: 'DEAD' });
      n++;
      return real.rename(...a);
    };
    try {
      finish(to);
      finished = true;
    } catch (err) {
      assert.equal(err.code, 'STUCK');
    }
    fs.renameSync = real.rename;
    if (!finished) {
      const plan = readJson(path.join(to.priv, 'hatch/restore.json'));
      assert.equal(plan.step, 'out');
      assert.equal(sweep(to), false);
      assert.equal(finish(to).step, 'undone', `stopped after ${stop}`);
    }
    fs.rmSync = real.rm;
    assert.deepEqual(tree(to), before);
  }
});

test("a worker's own store never travels, in or out", async () => {
  const p = phone({ apps: 2 });
  const at = path.join(p.priv, 'hatch/workers/app-0');
  const cores = new Corestore(path.join(at, 'deep/cores'));
  await cores.ready();
  await cores.get({ name: 'log' }).append('x');
  write(path.join(at, 'key.json'), { secret: 'SECRET' });
  write(path.join(p.priv, 'hatch/workers/app-1/film.mp4'), 'film');
  const store = new Folder(temp('folder'));
  const r = await back(p, store);
  await cores.close();
  assert.deepEqual(r.apart, ['App 0']);
  const { name } = await look({ store, set: SET, keys });
  const file = path.join(store.dir, SET, name);
  const snap = JSON.parse(open(keys, name, fs.readFileSync(file)));
  const workers = () => snap.files.filter((f) => f.rel.startsWith('hatch/workers/')).map((f) => f.rel);
  assert.deepEqual(workers(), ['hatch/workers/app-1/film.mp4', 'hatch/workers/app-1/state.bin']);
  // Put in by hand, it still does not come back.
  const any = snap.files[0];
  for (const rel of ['hatch/workers/app-0/cores/CORESTORE', 'hatch/workers/app-0/key.json']) snap.files.push({ ...any, place: 'priv', rel });
  fs.writeFileSync(file, seal(keys, name, Buffer.from(JSON.stringify(snap))));
  const to = empty();
  await restore(store, to);
  assert.deepEqual(fs.readdirSync(path.join(to.priv, 'hatch/workers')), ['app-1']);
});

/** Two files, as Drive gives them. */
function twoFiles() {
  const dir = temp('files');
  const f = (i) => path.join(dir, `${i}.hatchbackup`);
  let fd = null;
  const files = {
    path: f,
    failAfter: Infinity,
    size: async (i) => (fs.existsSync(f(i)) ? fs.statSync(f(i)).size : 0),
    begin: async (i) => (fd = fs.openSync(f(i), 'w')),
    write: async (b) => {
      if ((files.failAfter -= b.length) < 0) throw Object.assign(new Error('gone'), { code: 'NO_PLACE' });
      fs.writeSync(fd, b);
    },
    end: async () => fs.closeSync(fd),
    async *read(i) {
      const b = fs.readFileSync(f(i));
      for (let o = 0; o < b.length; o += 100000) yield b.subarray(o, o + 100000);
    },
  };
  return files;
}
const toFile = (p, files) => backupToFile({ files, keys, places: p, dir: p.dir, exportData: p.exportData, phone: 'Pixel 9', now: () => (clock += 1000) });
const fromFile = async (files, i) => {
  const store = new Folder(temp('taken'));
  await readFile(files.read(i), (name, bytes) => store.put(SET, name, bytes));
  return store;
};

test('into a file: whole each time, the two in turn, a cut one never takes the good one with it', async () => {
  const p = phone({ apps: 2 });
  const files = twoFiles();
  await toFile(p, files);
  assert.equal((await toFile(p, files)).unchanged, true);
  assert.equal(await files.size(1), 0);
  const good = tree(p);
  write(path.join(p.hatch, 'theme.json'), { seed: '#abcdef' });
  files.failAfter = 500000;
  await assert.rejects(toFile(p, files));
  files.failAfter = Infinity;
  await assert.rejects(fromFile(files, 1), { code: 'CUT' });
  let to = empty();
  await restore(await fromFile(files, 0), to);
  same({ ...good }, tree(to));
  await toFile(p, files);
  to = empty();
  await restore(await fromFile(files, 1), to);
  same(tree(p), tree(to));
  write(path.join(p.hatch, 'theme.json'), { seed: '#fedcba' });
  await toFile(p, files);
  to = empty();
  await restore(await fromFile(files, 0), to);
  same(tree(p), tree(to));
  const b = fs.readFileSync(files.path(0));
  b[b.length >> 1] ^= 1;
  fs.writeFileSync(files.path(0), b);
  await assert.rejects(fromFile(files, 0), { code: 'DAMAGED' });
  fs.writeFileSync(files.path(0), 'a photo');
  await assert.rejects(fromFile(files, 0), { code: 'NOT_ONE' });
  fs.writeFileSync(files.path(0), 'HATCH BACKUP 2\n{}');
  await assert.rejects(fromFile(files, 0), { code: 'NEWER' });
});

test('cutting: the same pieces whatever comes in between', () => {
  const b = crypto.randomBytes(6e6);
  const pieces = (x) => {
    const out = [];
    for (let o = 0; o < x.length; ) {
      const n = cut(x.subarray(o), true);
      out.push(crypto.createHash('sha1').update(x.subarray(o, o + n)).digest('hex'));
      o += n;
    }
    return out;
  };
  const a = pieces(b);
  const c = new Set(pieces(Buffer.concat([b.subarray(0, 3e6), Buffer.from('one more line'), b.subarray(3e6)])));
  assert.ok(a.filter((x) => !c.has(x)).length <= 3);
});

test('thousands of files', async (t) => {
  const p = phone({ apps: 3 });
  for (let i = 0; i < 6000; i++) write(path.join(p.hatch, `apps/app-${i % 3}/.hatch/snaps/${i}.json`), JSON.stringify({ i, tags: Array.from({ length: 20 }, (_, k) => [`t${k}`, i * k, k]) }));
  for (let i = 0; i < 60; i++) write(path.join(p.priv, `photos-of-app/${i}.jpg`), crypto.randomBytes(1e6));
  const total = Object.keys(tree(p)).length;
  const dir = temp('folder');
  const store = new Folder(dir);
  const time = async (fn) => {
    const s = performance.now();
    const r = await fn();
    return [Math.round(performance.now() - s), r];
  };
  const [first, a] = await time(() => back(p, store));
  fs.appendFileSync(path.join(p.hatch, 'apps/app-1/.hatch/chat.jsonl'), '{"t":3}\n');
  const [second, b] = await time(() => back(p, store));
  const to = empty();
  const [third] = await time(() => restore(store, to));
  same(tree(p), tree(to));
  t.diagnostic(`${total} files: first ${first} ms, ${a.wrote} bytes in ${fs.readdirSync(path.join(dir, SET)).length} objects; one line changed ${second} ms, ${b.wrote} bytes; restore ${third} ms; most memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
});
