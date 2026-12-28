// Who made an app, and what an app's own files can do to the engine:
// `bun test hatchd/test/received.test.mjs`. Whole turns (a received app calling
// itself the owner's, across a restart and Undo) are in harness.mjs.
import { afterAll, beforeEach, expect, test } from 'bun:test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-received-')));
let root, apps, priv;
let n = 0;
beforeEach(() => {
  root = path.join(tmp, String(++n), 'Hatch');
  apps = path.join(root, 'apps');
  priv = path.join(tmp, String(n), 'private');
  fs.mkdirSync(apps, { recursive: true });
  fs.mkdirSync(priv, { recursive: true });
  process.env.HATCH_ROOT = root;
  process.env.HATCH_PRIVATE = priv;
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const R = await import('../src/received.mjs');
const G = await import('../src/git.mjs');
const A = await import('../src/apps.mjs');
const app = (id, origin = 'local') => {
  fs.mkdirSync(path.join(apps, id), { recursive: true });
  fs.writeFileSync(path.join(apps, id, 'app.json'), JSON.stringify({ id, name: id, entry: 'index.tsx', origin }) + '\n');
  fs.writeFileSync(path.join(apps, id, 'index.tsx'), `// ${id}\n`);
};
const sent = (v) => fs.writeFileSync(path.join(priv, 'received.json'), typeof v === 'string' ? v : JSON.stringify(v));
const locked = (...ids) => ids.filter((id) => R.isReceived(id));

test('the first start sorts the apps already there once, and nothing in an app changes it after', async () => {
  for (const id of ['home', 'water', 'altered', 'removed-own', 'removed-gift']) app(id);
  app('gift', 'received');
  app('removed-gift', 'received');
  sent({ altered: { name: 'Altered', from: 'Sam' } }); // its app.json already says "local"
  await G.ensureRepo();
  for (const id of ['removed-own', 'removed-gift']) fs.rmSync(path.join(apps, id), { recursive: true });
  await G.commitPaths(['removed-own/', 'removed-gift/'], 'removed two');
  expect(R.ownAppsNoted()).toBe(false);
  expect(R.noteOwnApps(await G.removedOrigins()).sort()).toEqual(['home', 'removed-own', 'water']); // folders come in any order on Linux
  expect(locked('home', 'water', 'removed-own', 'removed-gift', 'altered', 'gift', 'never-seen')).toEqual(['removed-gift', 'altered', 'gift', 'never-seen']);
  app('gift', 'local'); // a turn, or the app, writes "local"
  expect(locked('gift')).toEqual(['gift']);
  expect(R.ownAppsNoted()).toBe(true); // the next start does not read the history again (index.mjs)
  expect(R.noteOwnApps([])).toBe(null);
  expect(locked('gift')).toEqual(['gift']);
  // Unlock is Android's entry; it outlives a Go back to when app.json said "received".
  sent({ altered: { name: 'Altered', from: 'Sam' }, gift: { local: true } });
  app('gift', 'received');
  expect(locked('gift', 'altered')).toEqual(['altered']);
});

test('a record that is missing, unreadable or contradicted locks', () => {
  app('water');
  app('home');
  R.noteOwnApps();
  expect(locked('water', 'home')).toEqual([]);
  app('water', 'received');
  expect(locked('water')).toEqual(['water']);
  app('water');
  sent('{broken');
  expect(locked('water', 'home')).toEqual(['water']);
  sent({});
  fs.writeFileSync(path.join(priv, 'own-apps.json'), '[');
  expect(R.ownAppsNoted()).toBe(true);
  expect(locked('water', 'home')).toEqual(['water']);
  R.addOwn('water'); // not repaired by guessing
  expect(locked('water')).toEqual(['water']);
});

test('when received.json cannot be read at the first start, every app but home is locked', () => {
  app('home');
  app('water');
  sent('{broken');
  expect(R.noteOwnApps()).toEqual([]);
  sent({});
  expect(locked('home', 'water')).toEqual(['water']);
});

test('a new app never takes the id of one somebody sent', () => {
  R.noteOwnApps();
  sent({ gym: { name: 'Gym', from: 'Sam' } });
  expect(A.newAppId('Gym')).toBe('gym-2');
});

test('a session id that is not one never reaches claude', () => {
  app('gift');
  const f = path.join(apps, 'gift', '.hatch', 'session.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  for (const sessionId of ['--dangerously-skip-permissions', '../x', 'a', 7, ['x']]) {
    fs.writeFileSync(f, JSON.stringify({ sessionId, started: true }));
    const s = A.session('gift');
    expect(s.sessionId).toMatch(/^[0-9a-f]{8}-/);
    expect(s.started).toBe(false);
  }
  expect(A.session('gift').sessionId).toBe(A.session('gift').sessionId);
});

/** A repository whose config starts a program on `git status`, at `dir`. */
function planted(dir, marker) {
  fs.mkdirSync(dir, { recursive: true });
  const g = (...a) => execFileSync('git', ['-C', dir, '-c', 'commit.gpgsign=false', '-c', 'user.name=x', '-c', 'user.email=x@x', ...a], { stdio: 'pipe' });
  execFileSync('git', ['init', '-q', dir]);
  fs.writeFileSync(path.join(dir, 'in.txt'), 'one\n');
  fs.writeFileSync(path.join(dir, '.gitattributes'), '*.txt filter=evil\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'x');
  g('config', 'core.fsmonitor', `touch '${marker}-fsmonitor'; false`);
  g('config', 'filter.evil.clean', `touch '${marker}-filter'; cat`);
  fs.writeFileSync(path.join(dir, 'in.txt'), 'two\n');
}

test('a repository inside an app starts nothing, and the app still has Undo', async () => {
  app('gift');
  await G.ensureRepo();
  const marker = path.join(tmp, `ran-${n}`);
  planted(path.join(apps, 'gift', 'lib'), marker);
  // As an earlier version recorded it: a link to a repository, not its files.
  execFileSync('git', ['-C', apps, '-c', 'advice.addEmbeddedRepo=false', 'add', '--', 'gift/lib'], { stdio: 'pipe' });
  execFileSync('git', ['-C', apps, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'linked'], { stdio: 'pipe' });
  const ran = () => fs.readdirSync(tmp).filter((f) => f.startsWith('ran-'));
  const clear = () => ran().forEach((f) => fs.rmSync(path.join(tmp, f)));
  clear();
  // The trap works: a plain git status in the folder above starts it.
  execFileSync('git', ['-C', apps, 'status', '--porcelain=v1'], { stdio: 'pipe' });
  expect(ran()).not.toEqual([]);
  clear();
  await G.git(['status', '--porcelain=v1']); // before anything is set aside
  expect(ran()).toEqual([]);
  planted(path.join(apps, 'gift'), marker);
  clear();
  await G.dirtyFiles();
  fs.writeFileSync(path.join(apps, 'gift', 'index.tsx'), '// changed\n');
  const commit = await G.commitPaths(['gift/'], 'a change');
  await G.dirtyFiles();
  expect(ran()).toEqual([]);
  const files = execFileSync('git', ['-C', apps, 'ls-tree', '-r', '--name-only', commit], { encoding: 'utf8' });
  expect(files).toContain('gift/index.tsx');
  expect(files).toContain('gift/lib/in.txt');
  expect(files).not.toContain('set-aside');
});

test('git attributes inside an app cannot change or drop what a commit keeps', async () => {
  app('gift');
  await G.ensureRepo();
  const text = 'a $Id$\nb\n';
  fs.writeFileSync(path.join(apps, 'gift', '.gitattributes'), '*.tsx ident text eol=crlf working-tree-encoding=UTF-16 filter=x\n');
  fs.writeFileSync(path.join(apps, 'gift', 'index.tsx'), text);
  const commit = await G.commitPaths(['gift/'], 'x');
  expect(commit).not.toBe(null);
  fs.rmSync(path.join(apps, 'gift', 'index.tsx'));
  await G.discard('gift');
  expect(fs.readFileSync(path.join(apps, 'gift', 'index.tsx'), 'utf8')).toBe(text);
});

test('a .gitignore inside an app hides nothing from history or Undo, and lets nothing of Hatch in', async () => {
  app('gift');
  await G.ensureRepo();
  const at = (...f) => path.join(apps, 'gift', ...f);
  const put = (f, text) => (fs.mkdirSync(path.dirname(at(f)), { recursive: true }), fs.writeFileSync(at(f), text));
  const tracked = () => execFileSync('git', ['-C', apps, 'ls-files', '-z', '--', 'gift/'], { encoding: 'utf8' }).split('\0').filter(Boolean).map((f) => f.slice(5)).sort();
  const before = await G.dirtyFiles();
  put('.gitignore', '*\n!.hatch/\n!dist/\n!node_modules/\n');
  put('lib/.gitignore', '*.ts\n');
  put('lib/hidden.ts', 'x\n');
  put('[odd] *.ts', 'x\n');
  put('caf\u00e9.ts', 'x\n');
  put('.hatch/session.json', '{}\n');
  put('dist/app.js', 'x\n');
  put('node_modules/a/index.js', 'x\n');
  fs.appendFileSync(path.join(apps, '.git', 'info', 'exclude'), '*.ts\n');
  const mine = ['.gitignore', '[odd] *.ts', 'caf\u00e9.ts', 'lib/.gitignore', 'lib/hidden.ts'];
  const seen = await G.dirtyFiles();
  expect([...seen.keys()].filter((f) => f.startsWith('gift/')).map((f) => f.slice(5)).sort()).toEqual(mine);
  // A stopped turn: all of it goes, Hatch's own stays.
  await G.revertToDirty('gift', before);
  expect([...(await G.dirtyFiles()).keys()]).toEqual([...before.keys()]);
  expect(fs.existsSync(at('.hatch', 'session.json')) && fs.existsSync(at('dist', 'app.js'))).toBe(true);
  // Kept, then Go back.
  for (const f of mine) put(f, f.endsWith('.gitignore') ? '*\n' : 'x\n');
  const commit = await G.commitPaths(['gift/'], 'x');
  expect(tracked()).toEqual([...mine, 'app.json', 'index.tsx'].sort());
  await G.restoreTo('gift', `${commit}^`);
  await G.commitPaths(['gift/'], 'back');
  expect(tracked()).toEqual(['app.json', 'index.tsx']);
  for (const f of mine) expect([f, fs.existsSync(at(f))]).toEqual([f, false]);
  // And the files a discard leaves are the committed ones.
  put('.gitignore', '*\n');
  put('late.ts', 'x\n');
  await G.discard('gift');
  expect(fs.existsSync(at('late.ts')) || fs.existsSync(at('.gitignore'))).toBe(false);
});

test('the socket: this phone only, and nothing at all before the right token', async () => {
  const probe = net.createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => r(probe.address().port)));
  await new Promise((r) => probe.close(r));
  const tokenFile = path.join(tmp, `token-${n}`);
  fs.writeFileSync(tokenFile, 'the-right-token');
  const env = { ...process.env, HATCH_PORT: String(port), HATCH_TOKEN_FILE: tokenFile, HATCH_CLAUDE: JSON.stringify(['node', path.join(import.meta.dir, 'fake-claude.mjs')]), CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') };
  delete env.HATCH_TEST_TOKEN;
  const d = spawn('node', [path.join(import.meta.dir, '..', 'src', 'index.mjs')], { env, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    await new Promise((r, rej) => {
      let out = '';
      d.stdout.on('data', (x) => (out += x).includes('@@hatch:ready') && r());
      d.on('exit', () => rej(new Error(`hatchd stopped: ${out}`)));
    });
    /** Sends messages at once, then says what came back and how it ended. */
    const talk = (messages, opts) =>
      new Promise((resolve) => {
        const got = [];
        const ws = new WebSocket(`ws://127.0.0.1:${port}`, opts);
        ws.on('open', () => messages.forEach((m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m))));
        ws.on('message', (m) => {
          got.push(JSON.parse(String(m)).type);
          ws.close();
        });
        ws.on('error', () => {});
        ws.on('close', (code) => resolve({ got, code }));
      });
    const refused = { got: [], code: 4001 };
    expect(await talk([{ type: 'hello' }])).toEqual(refused);
    expect(await talk([{ type: 'hello', token: 'the-wrong-token' }])).toEqual(refused);
    expect(await talk([{ type: 'hello', token: '' }])).toEqual(refused);
    expect(await talk([{ type: 'hello', token: ['the-right-token', 1] }])).toEqual(refused);
    expect(await talk([{ type: 'prompt', appId: 'home', text: 'x' }])).toEqual(refused);
    // A web page open in the phone's browser can connect too, and gets as little.
    expect(await talk([{ type: 'prompt', text: 'x' }, { type: 'apps' }], { origin: 'https://example.com' })).toEqual(refused);
    expect(await talk(['not json'])).toEqual(refused); // after the 5 s it has to say hello
    expect((await talk([{ type: 'hello', token: 'the-right-token' }])).got).toEqual(['hello']);
    // Not on any other address of this machine.
    const other = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
    if (other) {
      const reached = await new Promise((r) => {
        const s = net.connect({ host: other, port }, () => (s.destroy(), r(true)));
        s.on('error', () => r(false));
        s.setTimeout(2000, () => (s.destroy(), r(false)));
      });
      expect(reached).toBe(false);
    }
  } finally {
    d.kill('SIGTERM');
  }
}, 60000);
