// Built-in apps follow the APK (hatchd/src/defaults.mjs): an old home with no
// stamp is updated with layout.json untouched, the same version changes
// nothing, a home the owner changed is merged three ways (clean, conflict
// resolved, conflict that fails and keeps the owner's copy). Real git in a
// temp folder; `finish` stands in for the engine's checks and Claude turn.
// `bun test hatchd/test/defaults.test.mjs`.
import { beforeEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleApp } from '../bundler/bundle.mjs';
import { smokeCheck } from '../src/smoke.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-defaults-unit-'));
process.env.HATCH_ROOT = root;
process.env.HATCH_PRIVATE = path.join(root, 'private');

const D = await import('../src/defaults.mjs');
const git = await import('../src/git.mjs');
const { appVersion } = createRequire(import.meta.url)('../../app/plugins/shippedVersions.js');

const apps = path.join(root, 'apps');
const home = path.join(apps, 'home');
const shipped = path.join(root, '.shipped');

// The home an old APK installed (no drawerMotion.ts, an older index.tsx).
const OLD = {
  'app.json': JSON.stringify({ id: 'home', name: 'Home', icon: 'home', color: '#1F9E89', entry: 'index.tsx' }, null, 2) + '\n',
  'index.tsx': 'export default function Home() { return null; } // old drawer\n',
  'menus.tsx': 'export const menus = 1;\n',
  'NOTES.md': '# Home\n',
};
// What this APK ships.
const NEW = {
  'app.json': JSON.stringify({ id: 'home', name: 'Home', icon: 'home', color: '#1F9E89', entry: 'index.tsx', bar: 'auto' }, null, 2) + '\n',
  'index.tsx': "import { settleOpen } from './drawerMotion';\nexport default function Home() { return null; } // new drawer\n",
  'drawerMotion.ts': 'export const settleOpen = () => true;\n',
  'menus.tsx': 'export const menus = 2;\n',
  'NOTES.md': '# Home\nNew notes.\n',
};
const LAYOUT = '{ "grid": { "columns": 5 }, "dock": ["owner", "choices"] }\n';

function writeTree(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
}
const read = (f) => fs.readFileSync(path.join(home, f), 'utf8');
const sh = (...args) => execFileSync('git', ['-c', 'safe.directory=*', ...args], { cwd: apps, encoding: 'utf8' }).trim();

/** Fresh phone: the old home installed and committed, layout.json moved since; this APK staged. */
async function phone() {
  fs.rmSync(root, { recursive: true, force: true });
  writeTree(home, { ...OLD, 'layout.json': '{ "first": "layout" }\n', 'dist/app.js': '// old bundle\n' });
  await git.ensureRepo();
  fs.writeFileSync(path.join(home, 'layout.json'), LAYOUT); // the owner arranged things after the first commit
  fs.mkdirSync(path.join(home, '.hatch'), { recursive: true });
  fs.writeFileSync(path.join(home, '.hatch', 'chat.jsonl'), '{"role":"user"}\n');
  // Staged by DefaultApps.kt: the APK's copy, dist included, then versions.json.
  writeTree(path.join(shipped, 'home'), { ...NEW, 'dist/app.js': '// new bundle\n' });
  const v = appVersion(path.join(shipped, 'home'), null, null);
  // The repo shipped OLD before: its hashes are "known".
  for (const [f, text] of Object.entries(OLD)) v.known[f] = [...(v.known[f] || []), D.blobHash(Buffer.from(text))];
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify({ home: v }));
  return v;
}

beforeEach(async () => {
  await phone();
});

test('no stamp: home is updated, layout.json and .hatch/ untouched, one change in history', async () => {
  const before = sh('rev-parse', 'HEAD');
  const [r] = await D.updateAll();
  expect(r.result).toBe('updated');
  for (const f of ['index.tsx', 'drawerMotion.ts', 'menus.tsx', 'app.json', 'NOTES.md']) expect(read(f)).toBe(NEW[f]);
  expect(read('dist/app.js')).toBe('// new bundle\n');
  expect(read('layout.json')).toBe(LAYOUT);
  expect(read('.hatch/chat.jsonl')).toBe('{"role":"user"}\n');
  expect(JSON.parse(read('.hatch/default.json')).version).toBe(JSON.parse(fs.readFileSync(path.join(shipped, 'versions.json'), 'utf8')).home.version);
  // One commit on top, with code files only (layout.json stays the owner's, uncommitted as before).
  expect(sh('rev-list', '--count', `${before}..HEAD`)).toBe('1');
  const files = sh('show', '--name-only', '--format=', 'HEAD').split('\n').sort();
  expect(files).toEqual(['home/NOTES.md', 'home/app.json', 'home/drawerMotion.ts', 'home/index.tsx', 'home/menus.tsx']);
  const [top] = await git.history('home');
  expect(top.message).toBe('Hatch updated your home screen');
  expect(top.summary).toBe('Hatch updated your home screen');
  // Go back works: the parent has the old code, and the owner's layout stays.
  await git.restoreTo('home', `${top.commit}^`);
  expect(read('index.tsx')).toBe(OLD['index.tsx']);
  expect(fs.existsSync(path.join(home, 'drawerMotion.ts'))).toBe(false);
  expect(read('layout.json')).toBe(LAYOUT);
});

test('Go back over a change that moved things on home does bring the old layout back', async () => {
  fs.writeFileSync(path.join(home, 'layout.json'), '{ "asked": "before" }\n');
  await git.commitPaths(['home/'], 'before');
  const before = sh('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(home, 'layout.json'), '{ "asked": "put Maps in the dock" }\n');
  await git.commitPaths(['home/'], 'put Maps in the dock');
  await git.restoreTo('home', before);
  expect(read('layout.json')).toBe('{ "asked": "before" }\n');
});

test('same version: nothing changes', async () => {
  await D.updateAll();
  const head = sh('rev-parse', 'HEAD');
  const stamp = read('.hatch/default.json');
  const [r] = await D.updateAll();
  expect(r.result).toBe('current');
  expect(sh('rev-parse', 'HEAD')).toBe(head);
  expect(read('.hatch/default.json')).toBe(stamp);
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
});

test('a fresh install of this version: stamped, no commit', async () => {
  for (const [f, text] of Object.entries(NEW)) fs.writeFileSync(path.join(home, f), text);
  await git.commitPaths(['home/'], 'Hatch apps');
  const head = sh('rev-parse', 'HEAD');
  const [r] = await D.updateAll();
  expect(r.result).toBe('current');
  expect(sh('rev-parse', 'HEAD')).toBe(head);
  expect(fs.existsSync(path.join(home, '.hatch', 'default.json'))).toBe(true);
});

test('home the owner changed on the same line: no one to resolve it, so their version stays and the update waits', async () => {
  const mine = 'export default function Home() { return null; } // my weather row\n';
  fs.writeFileSync(path.join(home, 'index.tsx'), mine);
  await git.commitPaths(['home/'], 'add a weather row');
  const head = sh('rev-parse', 'HEAD');
  const lines = [];
  const [r] = await D.updateAll({ log: (id, l) => !l.startsWith('recorded') && lines.push(`${id}: ${l}`) });
  expect(r.result).toBe('kept');
  expect(r.waiting).toBe(true);
  expect(r.conflicts).toEqual(['index.tsx']);
  expect(read('index.tsx')).toBe(mine);
  expect(read('menus.tsx')).toBe(OLD['menus.tsx']);
  expect(fs.existsSync(path.join(home, 'drawerMotion.ts'))).toBe(false);
  expect(read('dist/app.js')).toBe('// old bundle\n');
  expect(read('layout.json')).toBe(LAYOUT);
  expect(sh('rev-parse', 'HEAD')).toBe(head);
  expect(sh('status', '--porcelain', '--', 'home/index.tsx', 'home/menus.tsx', 'home/drawerMotion.ts')).toBe('');
  expect(lines.length).toBe(1);
  // Next start: still waiting, not logged again.
  const [again] = await D.updateAll({ log: (id, l) => !l.startsWith('recorded') && lines.push(l) });
  expect(again.result).toBe('kept');
  expect(lines.length).toBe(1);
});

test('an added code file of the owner stays, and the rest is updated', async () => {
  fs.writeFileSync(path.join(home, 'weather.tsx'), 'export const W = 1;\n');
  const [r] = await D.updateAll({ finish: async () => ({ ok: true }) });
  expect(r.result).toBe('updated');
  expect(read('weather.tsx')).toBe('export const W = 1;\n');
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
  expect(read('drawerMotion.ts')).toBe(NEW['drawerMotion.ts']);
});

// ---- the three-way merge (SPEC 0: owners change home and still get fixes) ----

const DRAWER_OLD = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\n';
const DRAWER_NEW = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: the scrubber fix\n';

/** Ships drawer.tsx too: DRAWER_OLD in the old home (committed, known), `newDrawer` in this APK. */
async function shipDrawer(newDrawer = DRAWER_NEW) {
  fs.writeFileSync(path.join(home, 'drawer.tsx'), DRAWER_OLD);
  await git.commitPaths(['home/drawer.tsx'], 'Hatch apps (drawer)');
  // null: this APK has no drawer.tsx any more.
  if (newDrawer !== null) writeTree(path.join(shipped, 'home'), { 'drawer.tsx': newDrawer });
  const v = appVersion(path.join(shipped, 'home'), null, null);
  for (const [f, text] of Object.entries({ ...OLD, 'drawer.tsx': DRAWER_OLD })) v.known[f] = [...(v.known[f] || []), D.blobHash(Buffer.from(text))];
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify({ home: v }));
  return v;
}

/** The owner asks for a change to drawer.tsx (a turn commits it). */
async function ownerEdits(text) {
  fs.writeFileSync(path.join(home, 'drawer.tsx'), text);
  await git.commitPaths(['home/'], 'make the letters bigger');
  return sh('rev-parse', 'HEAD');
}

test('clean merge: the owner\'s line and Hatch\'s fix both land, as one change with Go back', async () => {
  await shipDrawer();
  const mine = 'line 1: bigger letters\nline 2\nline 3\nline 4\nline 5\nline 6\n';
  const head = await ownerEdits(mine);
  const calls = [];
  const [r] = await D.updateAll({ finish: async (a) => (calls.push(a), { ok: true }) });
  expect(r.result).toBe('updated');
  expect(r.merged).toBe(true);
  expect(calls.length).toBe(1);
  expect(calls[0].conflicts).toEqual([]);
  expect(calls[0].merged).toEqual(['drawer.tsx']);
  expect(read('drawer.tsx')).toBe('line 1: bigger letters\nline 2\nline 3\nline 4\nline 5\nline 6: the scrubber fix\n');
  // The untouched files came along too.
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
  expect(read('drawerMotion.ts')).toBe(NEW['drawerMotion.ts']);
  expect(read('layout.json')).toBe(LAYOUT);
  expect(sh('rev-list', '--count', `${head}..HEAD`)).toBe('1');
  const [top] = await git.history('home');
  expect(top.message).toBe('Hatch updated your home screen');
  expect(sh('show', '--name-only', '--format=', 'HEAD')).not.toContain('home/layout.json');
  expect(D.waitingUpdate('home')).toBe(null);
  // Go back: the owner's version as it was, layout untouched.
  await git.restoreTo('home', `${top.commit}^`);
  expect(read('drawer.tsx')).toBe(mine);
  expect(read('layout.json')).toBe(LAYOUT);
});

test('conflict resolved: Claude gets the marked file, keeps the owner\'s intent, the checks pass, one change', async () => {
  await shipDrawer();
  const mine = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine, red letters\n';
  const head = await ownerEdits(mine);
  let seen = null;
  const resolved = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: the scrubber fix, red letters\n';
  const [r] = await D.updateAll({
    finish: async (a) => {
      seen = { ...a, text: read('drawer.tsx') };
      fs.writeFileSync(path.join(home, 'drawer.tsx'), resolved); // the Claude turn
      return { ok: true };
    },
  });
  expect(seen.conflicts).toEqual(['drawer.tsx']);
  expect(seen.text).toContain('<<<<<<< yours');
  expect(seen.text).toContain('||||||| shipped before');
  expect(seen.text).toContain('>>>>>>> Hatch update');
  expect(r.result).toBe('updated');
  expect(r.conflicts).toEqual(['drawer.tsx']);
  expect(read('drawer.tsx')).toBe(resolved);
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
  expect(sh('rev-list', '--count', `${head}..HEAD`)).toBe('1');
  expect(sh('log', '-1', '--format=%B')).toContain('Hatch-Merged: resolved');
  expect(JSON.parse(read('.hatch/default.json')).version).toBe(D.shippedVersion('home').version);
});

test('the update says where things went, from its own notes, whatever the person\'s notes say', () => {
  const dir = path.join(root, 'notes');
  writeTree(dir, { 'NOTES.md': '# Home\n\n## Where things went\n\n- The list: appList.tsx.\n- Its letters: letterOf.\n\n## More\nno\n' });
  expect(D.whereThingsWent(dir)).toBe('- The list: appList.tsx.\n- Its letters: letterOf.');
  const real = D.whereThingsWent(path.resolve(import.meta.dir, '../../apps-default/home'));
  for (const f of ['drawer.tsx', 'drawerMotion.ts', 'drawerPull.ts', 'letterScrub.ts', 'settings.tsx']) expect(real).toContain(f);
  expect(real.length).toBeLessThan(4000);
  expect(D.whereThingsWent(path.join(root, 'nowhere'))).toBe('');
});

test('a file where most of the owner\'s places conflict is the update\'s whole, with their own diff; one with few stays marked', async () => {
  const dir = path.join(root, 'many');
  const file = (row) => Array.from({ length: 60 }, (_, i) => row(i) ?? `line ${i}`).join('\n') + '\n';
  const base = file(() => null);
  const theirs = file((i) => (i < 40 && i % 2 === 0 ? `new ${i}` : null));
  const shippedDir = path.join(dir, 'shipped');
  const appDir = path.join(path.dirname(home), 'many');
  const plan = async (mine) => {
    writeTree(shippedDir, { 'index.tsx': theirs });
    writeTree(appDir, { 'index.tsx': base });
    await git.commitPaths(['many/'], 'many as shipped');
    writeTree(appDir, { 'index.tsx': mine });
    const h = D.blobHash(Buffer.from(base));
    return D.planMerge(appDir, shippedDir, { files: { 'index.tsx': D.blobHash(Buffer.from(theirs)) }, known: { 'index.tsx': [h] } }, { 'index.tsx': h });
  };
  const most = await plan(file((i) => ([4, 10, 16, 50].includes(i) ? `mine ${i}` : null)));
  expect(String(most.write[0].data)).toBe(theirs);
  expect(most.conflicts).toEqual(['index.tsx']);
  expect(most.redo.map((r) => [r.f, r.lines])).toEqual([['index.tsx', 8]]);
  expect(most.redo[0].diff).toContain('-line 10\n+mine 10\n');
  const few = await plan(file((i) => ([4, 44, 48, 52].includes(i) ? `mine ${i}` : null)));
  expect(few.redo).toEqual([]);
  expect(String(few.write[0].data)).toContain('<<<<<<<');
  fs.rmSync(appDir, { recursive: true, force: true });
});

test('a file the owner changed that the update dropped: its change is moved by the turn, never lost without a word', async () => {
  await shipDrawer(null);
  const mine = 'line 1: bigger letters\nline 2\nline 3\nline 4\nline 5\nline 6\n';
  await ownerEdits(mine);
  // Nobody to move it: their home stays as it was, and it still has its drawer.
  const [kept] = await D.updateAll({ finish: async () => ({ ok: false, reason: 'no one to resolve it' }) });
  expect(kept.waiting).toBe(true);
  expect(read('drawer.tsx')).toBe(mine);
  expect(read('index.tsx')).toBe(OLD['index.tsx']);
  let seen = null;
  const r = await D.retryOne('home', {
    finish: async (a) => {
      seen = a;
      fs.rmSync(path.join(home, 'drawer.tsx'));
      return { ok: true };
    },
  });
  expect(seen.gone).toEqual(['drawer.tsx']);
  expect(seen.moves).toBe(''); // these notes say nothing of it
  expect(r.result).toBe('updated');
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
});

test('conflict that fails keeps the owner\'s copy exactly, waits, and Try again runs it once more', async () => {
  await shipDrawer();
  const mine = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine, red letters\n';
  const head = await ownerEdits(mine);
  const lines = [];
  let calls = 0;
  const [r] = await D.updateAll({
    log: (_id, l) => !l.startsWith('recorded') && lines.push(l),
    finish: async () => {
      calls++;
      // The Claude turn wrote something that does not pass the checks.
      fs.writeFileSync(path.join(home, 'drawer.tsx'), 'broken(');
      fs.mkdirSync(path.join(home, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(home, 'dist', 'app.js'), '// half-merged bundle\n');
      fs.writeFileSync(path.join(home, 'extra.tsx'), 'export const x = 1;\n');
      return { ok: false, reason: 'the app could not be built' };
    },
  });
  expect(r.result).toBe('kept');
  expect(r.waiting).toBe(true);
  // Every file back to the owner's, their bundle too, nothing committed.
  expect(read('drawer.tsx')).toBe(mine);
  expect(read('index.tsx')).toBe(OLD['index.tsx']);
  expect(fs.existsSync(path.join(home, 'drawerMotion.ts'))).toBe(false);
  expect(fs.existsSync(path.join(home, 'extra.tsx'))).toBe(false);
  expect(read('dist/app.js')).toBe('// old bundle\n');
  expect(read('layout.json')).toBe(LAYOUT);
  expect(sh('rev-parse', 'HEAD')).toBe(head);
  expect(sh('status', '--porcelain', '--', 'home/')).toBe('');
  expect(D.waitingUpdate('home')).toEqual({ version: D.shippedVersion('home').version, conflicts: ['drawer.tsx'], reason: 'the app could not be built' });
  expect(lines.length).toBe(1);
  expect(lines[0]).toContain('your version stays');
  // A restart does not try again on its own.
  const [again] = await D.updateAll({ finish: async () => (calls++, { ok: true }) });
  expect(again.result).toBe('kept');
  expect(calls).toBe(1);
  // Markers left behind count as a failure too.
  const marked = await D.retryOne('home', { finish: async () => (calls++, { ok: true }) });
  expect(calls).toBe(2);
  expect(marked.result).toBe('kept');
  expect(marked.reason).toContain('conflict markers');
  expect(read('drawer.tsx')).toBe(mine);
  expect(D.waitingUpdate('home')).not.toBe(null);
  // Try again in Changes, and this time the turn resolves it.
  const fixed = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: the scrubber fix, red letters\n';
  const done = await D.retryOne('home', {
    finish: async () => {
      calls++;
      fs.writeFileSync(path.join(home, 'drawer.tsx'), fixed);
      return { ok: true };
    },
  });
  expect(done.result).toBe('updated');
  expect(read('drawer.tsx')).toBe(fixed);
  expect(D.waitingUpdate('home')).toBe(null);
});

test('nobody signed in: an update that needs Claude is not tried and not marked, and goes once somebody is', async () => {
  await shipDrawer();
  const mine = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine, red letters\n';
  await ownerEdits(mine);
  let calls = 0;
  const finish = async () => (calls++, { ok: false, reason: 'Not logged in. Please run /login' });
  const [r] = await D.updateAll({ finish, signedOut: async () => true });
  expect(r.login).toBe(true);
  expect(calls).toBe(0);
  expect(read('drawer.tsx')).toBe(mine);
  expect(D.waitingUpdate('home')).toBeNull();
  // A try of an older Hatch ended so: it counts for nothing.
  await D.updateAll({ finish });
  expect(D.NOT_SIGNED_IN.test(D.waitingUpdate('home').reason)).toBe(true);
  const [again] = await D.updateAll({ finish: async () => (fs.writeFileSync(path.join(home, 'drawer.tsx'), 'x\n'), { ok: true }) });
  expect(again.result).toBe('updated');
});

test('cut off under its turn: tried again without being asked, three times in all', async () => {
  await shipDrawer();
  const mine = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine, red letters\n';
  await ownerEdits(mine);
  let calls = 0;
  const cut = () => D.updateAll({ finish: async () => (calls++, { ok: false, cut: true, reason: 'claude exited (143)' }) }).then(([r]) => r);
  expect((await cut()).again).toBe(true);
  expect(read('drawer.tsx')).toBe(mine);
  expect((await cut()).again).toBe(true);
  expect((await cut()).again).toBe(undefined);
  await cut();
  expect(calls).toBe(3);
  // A phone cut off by an older Hatch has only the reason: it is taken up again too.
  const stamp = path.join(home, '.hatch', 'default.json');
  const { cut: _, ...old } = JSON.parse(fs.readFileSync(stamp, 'utf8'));
  fs.writeFileSync(stamp, JSON.stringify(old));
  const fixed = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: the scrubber fix, red letters\n';
  const [r] = await D.updateAll({ finish: async () => (fs.writeFileSync(path.join(home, 'drawer.tsx'), fixed), { ok: true }) });
  expect(r.result).toBe('updated');
  expect(D.waitingUpdate('home')).toBe(null);
});

test('hatchd stopped in the middle of a merge: the next start merges the owner\'s version, not the half', async () => {
  await shipDrawer();
  const mine = 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine, red letters\n';
  await ownerEdits(mine);
  // The process that never comes back: its merge is on disk and its finish does not end.
  await new Promise((started) => void D.updateAll({ finish: () => (started(), new Promise(() => {})) }));
  expect(read('drawer.tsx')).toContain('<<<<<<<');
  fs.writeFileSync(path.join(home, 'dist', 'app.js'), '// half\n');
  let seen = '';
  const [r] = await D.updateAll({ finish: async () => ((seen = read('drawer.tsx')), { ok: false, reason: 'no' }) });
  expect(seen.match(/<<<<<<</g).length).toBe(1);
  expect(r.result).toBe('kept');
  expect(read('drawer.tsx')).toBe(mine);
  expect(read('dist/app.js')).toBe('// old bundle\n');
  expect(fs.existsSync(path.join(home, '.hatch', 'before-merge'))).toBe(false);
});

test('both added the same function in different places: the clean merge does not build, and the reason is the real error', async () => {
  // As on the owner's phone (2026-12-10): their Search at the end of drawer.tsx, Hatch's
  // near the top. git merges both without a marker; the build fails on the second one.
  const base = 'export function Drawer() {\n  return null;\n}\n';
  const mine = `${base}\nfunction Search() {\n  return 'mine';\n}\n`;
  const shippedDrawer = `function Search() {\n  return 'shipped';\n}\n\n${base.replace('return null', 'return Search()')}`;
  fs.writeFileSync(path.join(home, 'drawer.tsx'), base);
  await git.commitPaths(['home/drawer.tsx'], 'Hatch apps (drawer)');
  const head = await ownerEdits(mine);
  writeTree(path.join(shipped, 'home'), { 'drawer.tsx': shippedDrawer, 'index.tsx': "import { Drawer } from './drawer';\nexport default function Home() { return Drawer(); }\n" });
  const v = appVersion(path.join(shipped, 'home'), null, null);
  for (const [f, text] of Object.entries({ ...OLD, 'drawer.tsx': base })) v.known[f] = [...(v.known[f] || []), D.blobHash(Buffer.from(text))];
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify({ home: v }));
  const lines = [];
  // No finish given: the default one builds the merge (no Claude).
  const [r] = await D.updateAll({ log: (_id, l) => !l.startsWith('recorded') && lines.push(l) });
  expect(r.result).toBe('kept');
  expect(r.conflicts).toEqual([]);
  const why = /drawer\.tsx:\d+:9: The symbol "Search" has already been declared/;
  expect(r.reason).toMatch(why);
  expect(r.reason).not.toMatch(/built: *$/);
  expect(lines[0]).toMatch(why);
  expect(D.waitingUpdate('home').reason).toMatch(why);
  expect(read('drawer.tsx')).toBe(mine);
  expect(sh('rev-parse', 'HEAD')).toBe(head);
});

test('a failure never waits without a reason', async () => {
  await shipDrawer();
  await ownerEdits('line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine\n');
  const cut = await D.retryOne('home', { finish: async () => ({ ok: false, reason: 'checks: The app could not be built:' }) });
  expect(cut.reason).toBe('checks: The app could not be built: (no details were given)');
  const none = await D.retryOne('home', { finish: async () => ({ ok: false }) });
  expect(none.reason).toBe('the checks did not pass (no reason was given)');
  const thrown = await D.retryOne('home', {
    finish: async () => {
      throw new Error('');
    },
  });
  expect(thrown.reason).toBe('the checks did not pass (no reason was given)');
  expect(D.waitingUpdate('home').reason).toBe(thrown.reason);
});

test('owner-deleted app is not revived, waiting or not; an owner-deleted file stays deleted', async () => {
  await shipDrawer();
  await ownerEdits('line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine\n');
  // An owner-deleted file stays deleted in a merge.
  fs.rmSync(path.join(home, 'menus.tsx'));
  await git.commitPaths(['home/'], 'remove the menus');
  const [r] = await D.updateAll({ finish: async () => ({ ok: false, reason: 'no' }) });
  expect(r.result).toBe('kept');
  const ok = await D.retryOne('home', {
    finish: async () => {
      fs.writeFileSync(path.join(home, 'drawer.tsx'), 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6: mine + fix\n');
      return { ok: true };
    },
  });
  expect(ok.result).toBe('updated');
  expect(fs.existsSync(path.join(home, 'menus.tsx'))).toBe(false);
  // Then the owner deletes home altogether (with an update waiting for another version).
  const v = D.shippedVersion('home');
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify({ home: { ...v, version: 'next-version' } }));
  fs.writeFileSync(path.join(home, '.hatch', 'default.json'), JSON.stringify({ version: v.version, waiting: 'next-version', conflicts: ['drawer.tsx'] }));
  fs.rmSync(home, { recursive: true, force: true });
  const out = await D.updateAll({ finish: async () => ({ ok: true }) });
  expect(out[0].result).toBe('skipped');
  const retried = await D.retryOne('home', { finish: async () => ({ ok: true }) });
  expect(retried.result).toBe('skipped');
  expect(fs.existsSync(home)).toBe(false);
  expect(D.waitingUpdate('home')).toBe(null);
});

test('changed NOTES.md and app.json name do not block: notes kept, name kept, code updated', async () => {
  fs.writeFileSync(path.join(home, 'NOTES.md'), '# Home\nThe owner likes five columns.\n');
  const manifest = JSON.parse(OLD['app.json']);
  manifest.name = 'My Home';
  fs.writeFileSync(path.join(home, 'app.json'), JSON.stringify(manifest, null, 2) + '\n');
  const [r] = await D.updateAll();
  expect(r.result).toBe('updated');
  expect(read('NOTES.md')).toBe('# Home\nThe owner likes five columns.\n');
  const m = JSON.parse(read('app.json'));
  expect(m.name).toBe('My Home');
  expect(m.bar).toBe('auto');
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
});

/** Ships ui.json in this APK (SPEC 3.4), with `oldUi` as an earlier shipped version. */
function shipUi(oldUi, newUi) {
  writeTree(path.join(shipped, 'home'), { 'ui.json': newUi });
  const v = appVersion(path.join(shipped, 'home'), null, null);
  for (const [f, text] of Object.entries({ ...OLD, 'ui.json': oldUi })) v.known[f] = [...(v.known[f] || []), D.blobHash(Buffer.from(text))];
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify({ home: v }));
}

test('ui.json the owner changed ("make the bar smaller") is kept and does not block', async () => {
  shipUi('{ "version": 1 }\n', '{ "version": 1, "bar": { "size": 1 } }\n');
  fs.writeFileSync(path.join(home, 'ui.json'), '{ "version": 1, "bar": { "size": 0.8, "align": "left" } }\n');
  const [r] = await D.updateAll();
  expect(r.result).toBe('updated');
  expect(read('ui.json')).toBe('{ "version": 1, "bar": { "size": 0.8, "align": "left" } }\n');
  expect(read('index.tsx')).toBe(NEW['index.tsx']);
});

test('ui.json as shipped is brought to the new version; a home without one gets it', async () => {
  shipUi('{ "version": 1 }\n', '{ "version": 1, "bar": { "size": 1 } }\n');
  fs.writeFileSync(path.join(home, 'ui.json'), '{ "version": 1 }\n');
  await D.updateAll();
  expect(read('ui.json')).toBe('{ "version": 1, "bar": { "size": 1 } }\n');
  await phone();
  shipUi('{ "version": 1 }\n', '{ "version": 1, "bar": { "size": 1 } }\n');
  await D.updateAll();
  expect(read('ui.json')).toBe('{ "version": 1, "bar": { "size": 1 } }\n');
});

test('a file the new version dropped is removed when unchanged', async () => {
  const gone = 'export const old = 1;\n';
  fs.writeFileSync(path.join(home, 'oldbits.ts'), gone);
  await git.commitPaths(['home/'], 'Hatch apps 2');
  const versions = JSON.parse(fs.readFileSync(path.join(shipped, 'versions.json'), 'utf8'));
  versions.home.known['oldbits.ts'] = [D.blobHash(Buffer.from(gone))];
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify(versions));
  const [r] = await D.updateAll();
  expect(r.result).toBe('updated');
  expect(fs.existsSync(path.join(home, 'oldbits.ts'))).toBe(false);
  expect(sh('show', '--name-only', '--format=', 'HEAD')).toContain('home/oldbits.ts');
});

test('a half-staged copy is skipped', async () => {
  fs.rmSync(path.join(shipped, 'home', 'drawerMotion.ts'));
  const [r] = await D.updateAll();
  expect(r.result).toBe('skipped');
  expect(read('index.tsx')).toBe(OLD['index.tsx']);
});

test('a home git never tracked gets a "before" change first, so Go back cannot remove it', async () => {
  sh('rm', '-r', '-q', '--cached', 'home');
  sh('commit', '-q', '-m', 'untrack');
  const [r] = await D.updateAll();
  expect(r.result).toBe('updated');
  const items = await git.history('home');
  expect(items[0].message).toBe('Hatch updated your home screen');
  expect(items[1].message).toBe('Home before the Hatch update');
});

test('an app that is not installed (deleted by the owner) is not brought back', async () => {
  const versions = JSON.parse(fs.readFileSync(path.join(shipped, 'versions.json'), 'utf8'));
  versions.hello = { ...versions.home };
  fs.writeFileSync(path.join(shipped, 'versions.json'), JSON.stringify(versions));
  const out = await D.updateAll();
  expect(out.find((x) => x.appId === 'hello').result).toBe('skipped');
  expect(fs.existsSync(path.join(apps, 'hello'))).toBe(false);
});


test('the shipped Home bundle passes the same smoke check used after updating', async () => {
  const fixture = path.join(root, 'shipped-home-test');
  fs.cpSync(fileURLToPath(new URL('../../apps-default/home/', import.meta.url)), fixture, {
    recursive: true,
    filter: (source) => path.basename(source) !== 'dist',
  });
  await bundleApp(fixture, { verify: smokeCheck });
  expect(fs.existsSync(path.join(fixture, 'dist/app.js'))).toBe(true);
});
