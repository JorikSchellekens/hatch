// What Hatch last gave each built-in app (hatchd/src/upstream.mjs, refs/upstream/<id>): the
// base of the next merge, and how a phone from before the record gets one. Real git, and
// the engine's own Go back. `bun test hatchd/test/upstream.test.mjs`.
import { beforeEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-upstream-unit-'));
process.env.HATCH_ROOT = root;
process.env.HATCH_PRIVATE = path.join(root, 'private');
process.env.HATCH_CLAUDE = JSON.stringify(['false']); // never the real one

const D = await import('../src/defaults.mjs');
const U = await import('../src/upstream.mjs');
const git = await import('../src/git.mjs');
const { Engine } = await import('../src/engine.mjs');
const { appVersion } = createRequire(import.meta.url)('../../app/plugins/shippedVersions.js');

const apps = path.join(root, 'apps');
const home = path.join(apps, 'home');
const staged = path.join(root, '.shipped', 'home');
const sh = (...args) => execFileSync('git', ['-c', 'safe.directory=*', ...args], { cwd: apps, encoding: 'utf8' }).trim();
const read = (f) => fs.readFileSync(path.join(home, f), 'utf8');
const has = (f) => fs.existsSync(path.join(home, f));
const put = (dir, files) => {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
};

// Four versions Hatch shipped. Lines far apart, so edits in different places merge cleanly.
const body = (top, mid, end) => [`export const top = '${top}';`, ...Array.from({ length: 6 }, (_, i) => `// a${i}`), `export const mid = '${mid}';`, ...Array.from({ length: 6 }, (_, i) => `// b${i}`), `export const end = '${end}';`, ''].join('\n');
const APP = JSON.stringify({ id: 'home', name: 'Home', entry: 'index.tsx' }, null, 2) + '\n';
const INDEX = "import { top } from './row';\nexport default function Home() {\n  return top as any;\n}\n";
const V = [
  { 'app.json': APP, 'index.tsx': INDEX, 'row.ts': body('1', '1', '1') },
  { 'app.json': APP, 'index.tsx': INDEX, 'row.ts': body('1', '2', '1'), 'drawer.ts': 'export const drawer = 2;\n' },
  { 'app.json': APP, 'index.tsx': INDEX, 'row.ts': body('1', '3', '1'), 'drawer.ts': 'export const drawer = 2;\n' },
  { 'app.json': APP, 'index.tsx': INDEX, 'row.ts': body('1', '4', '1'), 'drawer.ts': 'export const drawer = 4;\n' },
];

/** The APK with version `n` is installed: its copy staged, every version up to it known. */
function ship(n) {
  fs.rmSync(staged, { recursive: true, force: true });
  put(staged, { ...V[n], 'dist/app.js': `// bundle ${n}\n` });
  const v = appVersion(staged, null, null);
  for (const old of V.slice(0, n)) for (const [f, text] of Object.entries(old)) v.known[f] = [...new Set([...(v.known[f] || []), D.blobHash(Buffer.from(text))])];
  fs.writeFileSync(path.join(root, '.shipped', 'versions.json'), JSON.stringify({ home: v }));
  return v;
}
const update = async () => (await D.updateAll())[0];
const ask = async (files, text = 'the person asks for a change') => {
  put(home, files);
  return git.commitPaths(['home/'], text);
};
/** The merge of the next version, without landing it: the base it uses, per file. */
const baseText = async (f) => {
  const b = await U.base('home');
  return b?.[f] ? String(await U.blob(b[f])) : null;
};
let engine;
const goBack = async (commit) => {
  const out = [];
  engine.emit = (m) => out.push(m);
  await engine.restore({ appId: 'home', commit, requestId: 'r' });
  return out.find((m) => m.type === 'restored');
};

beforeEach(async () => {
  fs.rmSync(root, { recursive: true, force: true });
  put(home, V[0]);
  await git.ensureRepo();
  engine = new Engine(() => {});
});

const mine = (text, n) => text.replace("end = '1'", `end = 'mine${n ?? ''}'`);

test('every merge starts from the version last taken, also after merged updates', async () => {
  await ask({ 'row.ts': mine(V[0]['row.ts']) });
  for (const n of [1, 2, 3]) {
    ship(n);
    const r = await update();
    expect([n, r.result, r.merged, r.conflicts]).toEqual([n, 'updated', true, []]);
    expect(read('row.ts')).toBe(mine(V[n]['row.ts']));
    expect(await baseText('row.ts')).toBe(V[n]['row.ts']);
  }
  // Nothing of the record is in the app's own history or folder.
  expect(sh('log', '--format=%s', '--', 'home/').split('\n').length).toBe(5);
  expect(sh('status', '--porcelain')).toBe('');
});

test('Go back over an update takes the base back, and what the update had added comes with the next one', async () => {
  const asked = await ask({ 'row.ts': mine(V[0]['row.ts']) });
  ship(1);
  const one = await update();
  expect(has('drawer.ts')).toBe(true);
  await goBack(`${one.commit}^`);
  expect(read('row.ts')).toBe(mine(V[0]['row.ts']));
  expect(has('drawer.ts')).toBe(false);
  expect(await baseText('row.ts')).toBe(V[0]['row.ts']);
  // The same version does not come back by itself.
  expect((await update()).result).toBe('current');
  expect(has('drawer.ts')).toBe(false);
  ship(2);
  expect((await update()).conflicts).toEqual([]);
  expect(read('row.ts')).toBe(mine(V[2]['row.ts']));
  expect(read('drawer.ts')).toBe(V[2]['drawer.ts']);
  // And going forward again: to the first update, then the next version.
  await goBack(one.commit);
  expect(await baseText('row.ts')).toBe(V[1]['row.ts']);
  ship(3);
  expect((await update()).conflicts).toEqual([]);
  expect(read('row.ts')).toBe(mine(V[3]['row.ts']));
  // All the way back, to before the record began.
  await goBack(asked);
  expect(await baseText('row.ts')).toBe(V[0]['row.ts']);
});

test('a file the person deleted stays deleted; one they never had arrives', async () => {
  ship(1);
  await update();
  fs.rmSync(path.join(home, 'drawer.ts'));
  await git.commitPaths(['home/'], 'no drawer please');
  ship(3);
  const r = await update();
  expect(r.result).toBe('updated');
  expect(has('drawer.ts')).toBe(false);
  expect(read('row.ts')).toBe(V[3]['row.ts']);
});

test('byte for byte a shipped file counts as untouched', async () => {
  ship(2);
  await update();
  await ask({ 'row.ts': V[0]['row.ts'] });
  ship(3);
  expect((await update()).conflicts ?? []).toEqual([]);
  expect(read('row.ts')).toBe(V[3]['row.ts']);
});

test('stopped between the commit and the record: the next start finds nothing to merge again', async () => {
  await ask({ 'row.ts': mine(V[0]['row.ts']) });
  ship(1);
  await update();
  const stampAndRef = [read('.hatch/default.json'), sh('rev-parse', 'refs/upstream/home')];
  ship(2);
  await update();
  const head = sh('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(home, '.hatch', 'default.json'), stampAndRef[0]);
  sh('update-ref', 'refs/upstream/home', stampAndRef[1]);
  expect((await update()).result).toBe('current');
  expect(sh('rev-parse', 'HEAD')).toBe(head);
  expect(read('row.ts')).toBe(mine(V[2]['row.ts']));
  expect(await baseText('row.ts')).toBe(V[2]['row.ts']);
});

test('a reset takes the shipped version as the base', async () => {
  await ask({ 'row.ts': mine(V[0]['row.ts']) });
  const v = ship(2);
  fs.mkdirSync(path.join(staged, 'dist'), { recursive: true });
  expect((await D.resetToShipped('home')).result).toBe('reset');
  expect(await baseText('row.ts')).toBe(V[2]['row.ts']);
  expect(D.readStamp('home').version).toBe(v.version);
});

// ---- a phone from before the record ----
// Its history as 0.8.25 left it: commits with Hatch-Update, the stamp, and no ref.
const forget = () => execFileSync('git', ['-c', 'safe.directory=*', 'update-ref', '-d', 'refs/upstream/home'], { cwd: apps });

test('before the record, nothing to merge: the version it is at now is exact', async () => {
  await ask({ 'row.ts': mine(V[0]['row.ts']) });
  ship(1);
  await update();
  ship(2);
  await update();
  forget();
  const head = sh('rev-parse', 'HEAD');
  const files = sh('ls-tree', '-r', 'HEAD');
  expect((await update()).result).toBe('current');
  expect(await baseText('row.ts')).toBe(V[2]['row.ts']);
  // The person's files and history are exactly as they were.
  expect([sh('rev-parse', 'HEAD'), sh('ls-tree', '-r', 'HEAD'), sh('status', '--porcelain')]).toEqual([head, files, '']);
  ship(3);
  expect((await update()).conflicts).toEqual([]);
  expect(read('row.ts')).toBe(mine(V[3]['row.ts']));
});

test('before the record, the update comes with it: the newest shipped file in history', async () => {
  ship(1);
  await update();
  await ask({ 'row.ts': mine(V[1]['row.ts']) });
  forget();
  ship(2);
  expect((await update()).conflicts).toEqual([]);
  expect(read('row.ts')).toBe(mine(V[2]['row.ts']));
});

test('before the record, they went back over an update: its files are not taken as refused', async () => {
  await ask({ 'row.ts': mine(V[0]['row.ts']) });
  ship(1);
  const one = await update();
  await goBack(`${one.commit}^`);
  forget();
  // This APK is the one they went back over.
  expect((await update()).result).toBe('current');
  expect(await baseText('row.ts')).toBe(V[0]['row.ts']);
  expect(await baseText('drawer.ts')).toBe(null);
  forget();
  ship(2);
  expect((await update()).conflicts).toEqual([]);
  expect(read('row.ts')).toBe(mine(V[2]['row.ts']));
  expect(read('drawer.ts')).toBe(V[2]['drawer.ts']);
});

test('an app the person made has no record', async () => {
  ship(1);
  await update();
  put(path.join(apps, 'gym'), { 'app.json': '{"id":"gym","name":"Gym"}\n', 'index.tsx': 'export default () => null;\n' });
  const a = await git.commitPaths(['gym/'], 'gym');
  put(path.join(apps, 'gym'), { 'index.tsx': 'export default () => 1;\n' });
  await git.commitPaths(['gym/'], 'gym 2');
  await engine.restore({ appId: 'gym', commit: a, requestId: 'g' });
  expect(sh('for-each-ref', '--format=%(refname)', 'refs/upstream/')).toBe('refs/upstream/home');
});
