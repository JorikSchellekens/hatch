// One Claude process is kept, closed when Hatch leaves the screen, never one whose
// change is not over; and the bar's first touch starts it (claude.mjs WarmPool, engine.warm).
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-warm-')));
const root = path.join(tmp, 'Hatch');
const cli = path.join(tmp, 'cli.mjs');
// Answers every message with a result, like the CLI's stream-json.
fs.writeFileSync(cli, `import readline from 'node:readline';
const id = process.argv[process.argv.findIndex((a) => a === '--session-id' || a === '--resume') + 1];
for await (const l of readline.createInterface({ input: process.stdin })) {
  if (l.includes('new version of this built-in app')) await new Promise((r) => setTimeout(r, 700));
  console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: id }) + '\\n' + JSON.stringify({ type: 'result', result: 'ok', session_id: id }));
}
`);
Object.assign(process.env, { HOME: tmp, HATCH_ROOT: root, HATCH_PRIVATE: path.join(tmp, 'priv'), HATCH_CLAUDE: JSON.stringify([process.execPath, cli]), HATCH_LEAVE_CLOSE_MS: '150', HATCHD_ENTRY: path.resolve(import.meta.dir, '../src/index.mjs') });
const { WarmPool } = await import('../src/claude.mjs');
const { Engine } = await import('../src/engine.mjs');
const { config } = await import('../src/config.mjs');
const apps = await import('../src/apps.mjs');
for (const id of ['home', 'a', 'b', 'c']) {
  fs.mkdirSync(path.join(root, 'apps', id), { recursive: true });
  fs.writeFileSync(path.join(root, 'apps', id, 'app.json'), JSON.stringify({ name: id }));
  fs.writeFileSync(path.join(root, 'apps', id, 'index.tsx'), '');
}
const pools = [];
afterAll(() => {
  for (const p of pools) p.stopAll();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
const until = async (ok) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 25));
  expect(ok()).toBe(true);
};
const kept = (p) => [...p.procs.keys()].sort();

test('one is kept, never at the cost of a change that is not over', () => {
  const busy = new Set();
  const pool = new WarmPool({ busy: () => busy });
  pools.push(pool);
  const warm = (id) => pool.warm(id, path.join(root, 'apps', id), apps.session(id), {});
  expect(config.maxWarm).toBe(1);
  warm('a');
  warm('b');
  expect(kept(pool)).toEqual(['b']);
  busy.add('b'); // between its checks and a fix, or waiting for an answer: no run on the process now
  warm('c');
  expect(kept(pool)).toEqual(['b', 'c']);
  busy.clear();
  warm('a');
  expect(kept(pool)).toEqual(['a']);
});

test('leaving Hatch closes it after a moment, coming back in time does not', async () => {
  const busy = new Set(['b']);
  const pool = new WarmPool({ busy: () => busy });
  pools.push(pool);
  pool.onScreen(true);
  for (const id of ['b', 'a']) pool.warm(id, path.join(root, 'apps', id), apps.session(id), {});
  const a = pool.procs.get('a');
  pool.onScreen(false);
  pool.onScreen(true); // a photo picker
  await new Promise((r) => setTimeout(r, 300));
  expect(kept(pool)).toEqual(['a', 'b']);
  pool.onScreen(false);
  await until(() => !pool.procs.has('a'));
  expect(a.alive).toBe(false);
  expect(kept(pool)).toEqual(['b']);
  busy.clear(); // its change ended while Hatch was away
  pool.reap();
  expect(kept(pool)).toEqual([]);
});

test('the touch on the bar starts the process the request then uses', async () => {
  const engine = new Engine(() => {});
  pools.push(engine.pool);
  expect(engine.warm({ appId: 'a' })).toBe(true);
  const p = engine.pool.procs.get('a');
  expect(p.alive).toBe(true);
  expect(engine.pool.get('a', apps.appDir('a'), apps.session('a'), { received: false, open: [], closed: null, alone: false })).toBe(p);
  expect(engine.warm({ appId: 'a' })).toBe(true);
  expect(engine.pool.procs.get('a')).toBe(p);
  expect(engine.warm({ appId: '../a' })).toBe(false);
  expect(engine.warm({ appId: 'nothing' })).toBe(false);
  // Home: a request starts a new conversation, so that is the one that waits; the old one is untouched.
  const before = apps.session('home').sessionId;
  engine.warm({ appId: null });
  const h = engine.pool.procs.get('home');
  expect(h.sessionId).not.toBe(before);
  expect(apps.session('home').sessionId).toBe(before);
  engine.turns.set('x', { appId: 'home' });
  expect(engine.warm({ appId: 'home' })).toBe(false); // busy: its own process is left alone
  engine.turns.clear();
  engine.warm({ appId: 'home', chat: true });
  expect(engine.pool.procs.get('home').sessionId).toBe(before);
});

test('the bar is touched while an update of home is being merged: its turn runs to its end', async () => {
  const engine = new Engine(() => {});
  pools.push(engine.pool);
  const update = engine.queued('home', () => engine.resolveUpdate({ appId: 'home', conflicts: ['index.tsx'], merged: ['index.tsx'], version: 'abcdef12' }));
  await until(() => !!engine.pool.procs.get('home')?.turn);
  const p = engine.pool.procs.get('home');
  expect(engine.atRest()).toBe(false);
  expect(engine.warm({ appId: null })).toBe(false);
  engine.pool.warm('home', apps.appDir('home'), { sessionId: 'another', started: false }, {});
  expect(engine.pool.get('home', apps.appDir('home'), { sessionId: 'another', started: false }, { alone: true })).toBe(p);
  engine.pool.warm('a', apps.appDir('a'), apps.session('a'), {}); // trims
  engine.newConversation('home');
  expect(p.alive).toBe(true);
  const r = await update;
  expect(r.reason ?? '').not.toContain('claude exited');
  expect(r.cut).toBe(undefined);
  await until(() => engine.atRest());
  expect(engine.warm({ appId: null })).toBe(true);
}, 30000);

test('a timer that is a millisecond early by the clock still closes it', async () => {
  const pool = new WarmPool({});
  pools.push(pool);
  pool.onScreen(true);
  pool.warm('a', path.join(root, 'apps', 'a'), apps.session('a'), {});
  pool.onScreen(false);
  pool.leftAt += 60_000; // the clock says it is not time yet
  await until(() => !pool.procs.has('a'));
});
