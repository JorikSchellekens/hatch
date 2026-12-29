// A home screen someone sent (SPEC 6.5, hatchd/src/sharedHome.mjs): applied
// only after the owner chose it (offer.json from Share.kt), as one change
// with Go back; the owner's layout and .hatch/ stay unless they chose theirs.
// Real git in a temp folder. `bun test hatchd/test/sharedHome.test.mjs`.
import { beforeEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-sharedhome-unit-'));
process.env.HATCH_ROOT = root;
process.env.HATCH_PRIVATE = path.join(root, 'private');

const H = await import('../src/sharedHome.mjs');
const git = await import('../src/git.mjs');

const apps = path.join(root, 'apps');
const home = path.join(apps, 'home');
const MANIFEST = (extra = {}) => JSON.stringify({ id: 'home', name: 'Home', icon: 'home', color: '#1F9E89', entry: 'index.tsx', ...extra }, null, 2) + '\n';
const MINE = {
  'app.json': MANIFEST(),
  'index.tsx': 'export default function Home() { return null; } // mine\n',
  'drawer.tsx': 'export const mine = 1;\n',
  'ui.json': '{ "version": 1, "bar": { "align": "center" } }\n',
  'NOTES.md': '# Home\nMine.\n',
  'wallpaper.png': 'png bytes',
  'dist/app.js': '// my bundle\n',
};
const THEIRS = {
  'app.json': MANIFEST({ origin: 'received', from: 'Sam' }),
  'index.tsx': 'export default function Home() { return null; } // theirs\n',
  'grid.tsx': 'export const theirs = 1;\n',
  'ui.json': '{ "version": 1, "bar": { "align": "left", "size": 0.8 } }\n',
  'NOTES.md': '# Home\nSam made it.\n',
  'layout.json': '{ "grid": { "columns": 5 }, "theirs": true }\n',
  'dist/app.js': '// their bundle\n',
};
const MY_LAYOUT = '{ "grid": { "columns": 4 }, "mine": true }\n';

function writeTree(dir, files) {
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
}
const read = (f) => fs.readFileSync(path.join(home, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(home, f));

async function phone() {
  fs.rmSync(root, { recursive: true, force: true });
  writeTree(home, { ...MINE, 'layout.json': MY_LAYOUT });
  await git.ensureRepo();
  writeTree(home, { '.hatch/chat.jsonl': '{"role":"user"}\n' });
}
function offer(keepLayout, files = THEIRS, from = 'Sam', more = {}) {
  writeTree(H.incomingHome(), { ...files, 'offer.json': JSON.stringify({ from, keepLayout, at: 1, ...more }) });
}

beforeEach(phone);

test('nothing waiting: nothing happens', async () => {
  expect((await H.applySharedHome()).result).toBe('none');
  expect(read('index.tsx')).toBe(MINE['index.tsx']);
});

test('Try it: their home with my layout, one change, Go back brings mine back', async () => {
  offer(true);
  const r = await H.applySharedHome();
  expect(r.result).toBe('applied');
  expect(read('index.tsx')).toBe(THEIRS['index.tsx']);
  expect(read('grid.tsx')).toBe(THEIRS['grid.tsx']);
  expect(read('ui.json')).toBe(THEIRS['ui.json']); // their bar look comes along
  expect(read('dist/app.js')).toBe(THEIRS['dist/app.js']);
  expect(exists('drawer.tsx')).toBe(false); // my code that theirs does not have
  expect(read('wallpaper.png')).toBe('png bytes'); // my non-code file stays
  expect(read('layout.json')).toBe(MY_LAYOUT);
  expect(read('.hatch/chat.jsonl')).toBe('{"role":"user"}\n');
  const m = JSON.parse(read('app.json'));
  expect(m.origin).toBe('local');
  expect(m.from).toBeUndefined();
  expect(fs.existsSync(H.incomingHome())).toBe(false);
  const [newest] = await git.history('home', 5);
  expect(newest.message).toBe("Use Sam's home screen");
  expect(newest.commit).toBe(r.commit);
  // Go back on the card before it.
  await git.restoreTo('home', `${r.commit}^`);
  expect(read('index.tsx')).toBe(MINE['index.tsx']);
  expect(read('drawer.tsx')).toBe(MINE['drawer.tsx']);
  expect(exists('grid.tsx')).toBe(false);
  expect(read('layout.json')).toBe(MY_LAYOUT);
});

test('Use their layout too: their layout.json; Go back brings mine back', async () => {
  fs.writeFileSync(path.join(home, 'layout.json'), '{ "moved": "since the last commit" }\n');
  offer(false);
  const r = await H.applySharedHome();
  expect(r.result).toBe('applied');
  expect(read('layout.json')).toBe(THEIRS['layout.json']);
  await git.restoreTo('home', `${r.commit}^`);
  expect(read('layout.json')).toBe('{ "moved": "since the last commit" }\n');
});

test('nobody Hatch knows sent it: only the look, never the code', async () => {
  offer(false, { ...THEIRS, 'actions.json': '{}' }, '', { lookOnly: true });
  const r = await H.applySharedHome();
  expect(r.written.sort()).toEqual(['layout.json', 'ui.json']);
  expect(r.removed).toEqual([]);
  for (const f of ['index.tsx', 'drawer.tsx', 'app.json', 'NOTES.md', 'dist/app.js']) expect(read(f)).toBe(MINE[f]);
  expect(exists('grid.tsx') || exists('actions.json')).toBe(false);
  expect(read('ui.json')).toBe(THEIRS['ui.json']);
  await git.restoreTo('home', `${r.commit}^`);
  expect(read('ui.json')).toBe(MINE['ui.json']);
  expect(read('layout.json')).toBe(MY_LAYOUT);
  offer(true, { ...THEIRS, 'ui.json': 'not json' }, '', { lookOnly: true });
  await H.applySharedHome();
  expect(read('ui.json')).toBe(MINE['ui.json']);
});

test('not a runnable home screen: refused, nothing changed', async () => {
  const { 'dist/app.js': _drop, ...noBundle } = THEIRS;
  offer(true, noBundle);
  expect((await H.applySharedHome()).result).toBe('rejected');
  offer(true, { ...THEIRS, 'app.json': MANIFEST({ id: 'tip-splitter' }) });
  expect((await H.applySharedHome()).result).toBe('rejected');
  expect(read('index.tsx')).toBe(MINE['index.tsx']);
  expect(fs.existsSync(H.incomingHome())).toBe(false);
});
