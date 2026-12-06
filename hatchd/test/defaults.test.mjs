// Built-in apps follow the APK (hatchd/src/defaults.mjs): an old home with no
// stamp is updated with layout.json untouched, the same version changes
// nothing, a home the owner changed is kept. Real git in a temp folder.
// `bun test hatchd/test/defaults.test.mjs`.
import { beforeEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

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

test('home the owner changed: their version stays, nothing committed, said once in the log', async () => {
  const mine = 'export default function Home() { return null; } // my weather row\n';
  fs.writeFileSync(path.join(home, 'index.tsx'), mine);
  await git.commitPaths(['home/'], 'add a weather row');
  const head = sh('rev-parse', 'HEAD');
  const lines = [];
  const [r] = await D.updateAll({ log: (id, l) => lines.push(`${id}: ${l}`) });
  expect(r.result).toBe('kept');
  expect(r.changed).toEqual(['index.tsx']);
  expect(read('index.tsx')).toBe(mine);
  expect(read('menus.tsx')).toBe(OLD['menus.tsx']);
  expect(fs.existsSync(path.join(home, 'drawerMotion.ts'))).toBe(false);
  expect(read('dist/app.js')).toBe('// old bundle\n');
  expect(read('layout.json')).toBe(LAYOUT);
  expect(sh('rev-parse', 'HEAD')).toBe(head);
  expect(lines.length).toBe(1);
  // Next start: still kept, not logged again.
  const [again] = await D.updateAll({ log: (id, l) => lines.push(l) });
  expect(again.result).toBe('kept');
  expect(lines.length).toBe(1);
});

test('an added code file counts as a change too', async () => {
  fs.writeFileSync(path.join(home, 'weather.tsx'), 'export const W = 1;\n');
  const [r] = await D.updateAll();
  expect(r.result).toBe('kept');
  expect(r.changed).toEqual(['weather.tsx']);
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
