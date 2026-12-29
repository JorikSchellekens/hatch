// Scenarios for sharing between phones behind NATs (run.sh). Every phone is its own process, spoken to
// like Hatch does on Android. Prints one JSON line per scenario and run, then a table of medians.
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Decoder, encodeJson } from '/repo/packages/bare/src/frames.js';
import { build, nat, use, DHT_HOSTS } from './world.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1] : d);
const only = opt('only', null)?.split(',');
const runs = Number(opt('n', 1));
const withServer = args.includes('--server');
const verbose = args.includes('--verbose');
const SRC = '/under/packages/bare/src/main.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Nothing waits longer than this: past it, it did not happen. */
const LIMIT = 60_000;

async function until(fn, ms = LIMIT, step = 50) {
  const t0 = Date.now();
  for (;;) {
    if (await fn().catch(() => false)) return Date.now() - t0;
    if (Date.now() - t0 > ms) return null;
    await sleep(step);
  }
}

let serverKey = null;
const alive = new Set();
/** A phone's Hatch: its data engine, started in its network. */
function phone(ns, dir, { front = true } = {}) {
  const flags = ['--bootstrap', `${DHT_HOSTS[0]}:49737`, '--dir', dir, '--asleep', front ? '0' : '1'];
  if (serverKey) flags.push('--server', serverKey);
  const child = spawn('ip', ['netns', 'exec', ns, 'node', SRC, 'groups', ...flags], { stdio: ['pipe', 'pipe', 'pipe'] });
  const log = [];
  child.stderr.on('data', (d) => (verbose && process.stderr.write(d), log.push(`${Date.now() % 1e6} ${d}`)));
  alive.add(child);
  let next = 1;
  const waiting = new Map();
  const events = [];
  const dec = new Decoder((m) => {
    if (m.ev) return void events.push({ at: Date.now() % 1e6, ...m.ev });
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.e) w?.reject(Object.assign(new Error(m.e.message), { code: m.e.code }));
    else w?.resolve(m.r);
  }, () => {});
  child.stdout.on('data', (c) => dec.push(c));
  const exited = new Promise((r) => child.on('exit', () => (alive.delete(child), r())));
  const call = (m, ...a) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    child.stdin.write(encodeJson({ id, m, a }));
  });
  return {
    call, events, log, dir, ns,
    put: (scope, id, v) => call('put', { scope, c: 'notes', id, v }),
    has: (scope, id) => call('get', { scope, c: 'notes', id }).then((r) => !!r),
    /** Android ends the process without a word. */
    kill: () => (child.kill('SIGKILL'), exited),
    close: () => (call('close').catch(() => {}), exited),
  };
}

let world = 0;
const dirOf = (name) => {
  const d = `/tmp/w${world}/${name}`;
  fs.mkdirSync(d, { recursive: true });
  return d;
};
async function named(ns, name) {
  const p = phone(ns, dirOf(ns));
  await p.call('setMe', { name });
  return p;
}
/** Phones in one group, joined while everything is easy. */
async function group(...who) {
  nat('easy');
  const ps = [];
  for (const [ns, name] of who) ps.push(await named(ns, name));
  const g = await ps[0].call('create', { appId: 'trip', name: 'Trip' });
  const { link } = await ps[0].call('invite', g.id, {});
  for (const p of ps.slice(1)) await p.call('join', link, { timeout: LIMIT });
  await ps[0].put(g.id, 'first', { n: 1 });
  for (const p of ps.slice(1)) if ((await until(() => p.has(g.id, 'first'))) === null) throw new Error('setup: the group did not form');
  return [g.id, ps, link];
}
/** Hatch leaves the screen and Android ends it a little later. */
const away = async (p) => {
  await sleep(3000);
  await p.call('suspend');
  await p.kill();
};
const back = (p, opts) => phone(p.ns, p.dir, opts);
/** The background job, as Android runs it. How long it kept the network on. */
const job = async (p) => {
  const again = back(p, { front: false });
  await again.call('list');
  const t0 = Date.now();
  await again.call('catchUp', 60_000);
  const ms = Date.now() - t0;
  await again.close();
  return ms;
};

const scenarios = {
  /** Both behind ordinary NATs, both open. */
  async easy() {
    nat('easy');
    const [a, b] = [await named('a', 'Anna'), await named('b', 'Ben')];
    return joinAndTalk(a, b);
  },
  /** Both on networks that change the port for every destination. */
  async bothRandom() {
    nat('random');
    const [a, b] = [await named('a', 'Anna'), await named('b', 'Ben')];
    return joinAndTalk(a, b);
  },
  /** Anna writes and closes Hatch; later Ben opens his. */
  async writerGone() {
    const [g, [a, b]] = await group(['a', 'Anna'], ['b', 'Ben']);
    await away(b);
    await a.put(g, 'later', { n: 1 });
    await away(a);
    const t0 = Date.now();
    const again = back(b);
    return { data: (await until(() => again.has(g, 'later'), 20_000)) && Date.now() - t0 };
  },
  /** Anna sends a link and closes Hatch; Ben opens it; then each phone's background job runs once, Anna's first. */
  async inviteGone() {
    nat('easy');
    const [a, b] = [await named('a', 'Anna'), await named('b', 'Ben')];
    const g = await a.call('create', { appId: 'trip', name: 'Trip' });
    await a.put(g.id, 'first', { n: 1 });
    const { link } = await a.call('invite', g.id, {});
    await away(a);
    const t0 = Date.now();
    const joined = await b.call('join', link, { timeout: 15_000 }).then((r) => r.writable, () => false);
    const out = { joinedAtOnce: joined && Date.now() - t0 };
    if (!joined) {
      await away(b);
      await job(a);
      await job(b);
      const again = back(b);
      out.afterJobs = (await again.call('list')).some((x) => x.id === g.id) && (await again.has(g.id, 'first').catch(() => false));
    }
    return out;
  },
  /** Anna shares an app and closes Hatch; Ben opens the link. */
  async sharerGone() {
    nat('easy');
    const [a, b] = [await named('a', 'Anna'), await named('b', 'Ben')];
    const zip = crypto.randomBytes(300 * 1024);
    const { link } = await a.call('shareApp', 'tips', { base64: zip.toString('base64'), name: 'Tips', version: '1' });
    await away(a);
    const t0 = Date.now();
    const got = await b.call('shareFetch', link, { reach: 20_000, timeout: 30_000 }).catch(() => null);
    return { app: got && fs.readFileSync(got.path).equals(zip) && Date.now() - t0 };
  },
  /** Ben is on Anna's screen; her phone moves from Wi-Fi to mobile data; Ben writes. */
  async moves() {
    const [g, [a, b]] = await group(['a', 'Anna'], ['b', 'Ben']);
    const t0 = Date.now();
    use('a', 1);
    await a.call('network').catch(() => {}); // Android tells Hatch; an older engine does not know the call
    await b.put(g, 'after', { n: 1 });
    const data = (await until(() => a.has(g, 'after'))) && Date.now() - t0;
    use('a', 0);
    return { data };
  },
  /** Anna puts Hatch away and opens it again: until Ben's change is there. */
  async wakes() {
    const [g, [a, b]] = await group(['a', 'Anna'], ['b', 'Ben']);
    await a.call('suspend');
    await sleep(35_000); // an invite was just made: it keeps the network on for half a minute
    await b.put(g, 'meanwhile', { n: 1 });
    if (await a.has(g, 'meanwhile')) throw new Error('setup: still on the network');
    const t0 = Date.now();
    await a.call('resume');
    return { data: (await until(() => a.has(g, 'meanwhile'))) && Date.now() - t0 };
  },
  /** Ben has been quiet since before Anna's Hatch last started; now he writes. */
  async quiet() {
    const [g, [a, b, c]] = await group(['a', 'Anna'], ['b', 'Ben'], ['c', 'Cleo']);
    await b.put(g, 'ben1', { n: 1 });
    if ((await until(() => a.has(g, 'ben1'))) === null) throw new Error('setup');
    for (let i = 0; i < 3; i++) {
      await a.put(g, 'a' + i, { i });
      await c.put(g, 'c' + i, { i });
      await sleep(300);
    }
    await a.close();
    const again = back(a);
    await again.call('list');
    await sleep(4000);
    const t0 = Date.now();
    await b.put(g, 'ben2', { n: 2 });
    return { data: (await until(() => again.has(g, 'ben2'))) && Date.now() - t0 };
  },
  /** Everybody up to date, in the background: how long the job keeps the network on. */
  async idleJob() {
    const [, [a, b]] = await group(['a', 'Anna'], ['b', 'Ben']);
    await sleep(3000);
    await away(a);
    await away(b);
    return { onNetwork: await job(a) };
  },
};

/** Everything both phones and the server know, for a run that failed: printed with it. */
const stateOf = (...phones) =>
  Promise.all(
    phones.map(async (p) => ({ phone: p.ns, now: Date.now() % 1e6, report: (await p.call('report')).text, groups: await p.call('list'), joins: (await p.call('joins')).length, events: p.events.filter((e) => e.type !== 'status'), log: p.log }))
  );

async function joinAndTalk(a, b) {
  const g = await a.call('create', { appId: 'trip', name: 'Trip' });
  const { link } = await a.call('invite', g.id, {});
  const t0 = Date.now();
  const why = await b.call('join', link, { timeout: LIMIT }).then((r) => (r.writable ? null : 'let in, but cannot write'), (err) => `${err.code}: ${err.message}`);
  if (why) return { joined: false, data: false, why, after: Date.now() - t0, state: await stateOf(a, b) };
  const joined = Date.now() - t0;
  const t1 = Date.now();
  await a.put(g.id, 'hello', { n: 1 });
  const data = (await until(() => b.has(g.id, 'hello'))) && Date.now() - t1;
  if (!data) return { joined, data: false, state: await stateOf(a, b) };
  // The phones' own connection, next to whatever the server passes on.
  const how = () => a.call('report').then((r) => /connected: (\d) directly, (\d) through/.exec(r.text).slice(1).map(Number));
  const met = withServer && (await until(async () => (await how()).some(Boolean), 30_000)) !== null && Date.now() - t0;
  return { joined, data, ...(withServer ? { met, relayed: (await how())[1] === 1 } : {}) };
}

build(Number(opt('loss', 0)));
const dht = spawn('ip', ['netns', 'exec', 'inet', 'node', new URL('./dht.mjs', import.meta.url).pathname, ...DHT_HOSTS], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => dht.stdout.once('data', r));
if (withServer) serverKey = await (await import('./server.mjs')).startServer();

const rows = [];
for (const [name, run] of Object.entries(scenarios)) {
  if (only && !only.includes(name)) continue;
  for (let i = 0; i < runs; i++) {
    world++;
    let out;
    try {
      out = await run();
    } catch (err) {
      out = { error: String(err.message) };
    }
    rows.push({ name, ...out });
    console.log(JSON.stringify({ name, run: i + 1, ...out }));
    for (const c of alive) c.kill('SIGKILL');
    await sleep(500);
    execSync(`rm -rf /tmp/w${world}`);
  }
}
const median = (xs) => xs.sort((x, y) => x - y)[Math.floor((xs.length - 1) / 2)];
console.log('\nscenario | what | worked | median ms');
for (const name of new Set(rows.map((r) => r.name))) {
  const mine = rows.filter((r) => r.name === name);
  for (const k of new Set(mine.flatMap((r) => Object.keys(r)).filter((k) => k !== 'name'))) {
    const got = mine.map((r) => r[k]).filter((v) => typeof v === 'number' || v === true);
    const ms = got.filter((v) => typeof v === 'number');
    console.log(`${name} | ${k} | ${got.length}/${mine.length} | ${ms.length ? median(ms) : '-'}`);
  }
}
dht.kill('SIGKILL');
process.exit(0);
