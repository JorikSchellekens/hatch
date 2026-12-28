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
import { backupToFolder, backupToFile, keep, readJson } from '../src/backup/backup.js';
import { sets, look, prepare, finish, undo, forget, here } from '../src/backup/restore.js';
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
  assert.equal(fs.readFileSync(path.join(to.priv, 'hatch/before-restore/stores/app-0/SQLite/other.db'), 'utf8'), 'this phone');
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
  assert.deepEqual(r.left, []);
  const [s] = await sets(store);
  assert.equal(s.phone, 'Pixel 9');
  const l = await look({ store, set: s.set, keys });
  assert.deepEqual(l.apps.find((a) => a.id === 'from-sam'), { id: 'from-sam', name: 'From Sam', received: true });
  assert.equal(l.apps.find((a) => a.id === 'app-0').received, undefined);
  const to = empty();
  assert.equal(here(to).apps, 0);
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
  const name = (t) => `s-${new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15)}-aaaaaa`;
  const now = Date.UTC(2026, 5, 30);
  const kept = [...keep(Array.from({ length: 60 }, (_, i) => name(now - i * day)), now)].sort().reverse();
  assert.deepEqual(kept, [0, 1, 2, 7, 14, 21].map((d) => name(now - d * day)));

  const p = phone({ apps: 1 });
  const dir = temp('folder');
  const store = new Folder(dir);
  for (let i = 0; i < 12; i++) {
    write(path.join(p.priv, 'photos-of-app/a.jpg'), crypto.randomBytes(700000));
    fs.utimesSync(path.join(p.priv, 'photos-of-app/a.jpg'), 1e6 + i, 1e6 + i);
    await back(p, store);
  }
  const names = fs.readdirSync(path.join(dir, SET));
  assert.equal(names.filter((n) => n.startsWith('s-')).length, 3);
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
  assert.deepEqual(r.left, ['priv/SQLite/app.db']);
  const to = empty();
  await restore(store, to);
  assert.equal(tree(to)['priv/SQLite/app.db'], good['priv/SQLite/app.db']);
  assert.equal(tree(to)['priv/SQLite/app.db-wal'], good['priv/SQLite/app.db-wal']);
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
