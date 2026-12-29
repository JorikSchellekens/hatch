// Random sequences of everything that can happen around a restore: restores, taking them back,
// sweeping, letting go, being stopped at any step, folders deleted by something else, no access,
// a full disk, and files made in between. After every step: what the person had is in place, in a
// kept copy, or told by name; what is in place is all from one side; and Hatch can open.
//
//   RESTORE_RUNS=5000 node --test packages/bare/test/restore.random.test.js
//   RESTORE_SEED=<printed> RESTORE_RUNS=1 ... plays one sequence again
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newCode, keysOf } from '../src/backup/seal.js';
import { backupToFolder, readJson } from '../src/backup/backup.js';
import { look, prepare, finish, undo, forget, told, cancel, sweep, copies, PLAN, KEPT } from '../src/backup/restore.js';
import { Folder } from '../src/backup/stores.js';

const RUNS = Number(process.env.RESTORE_RUNS ?? 40);
const SEED = Number(process.env.RESTORE_SEED ?? Date.now() % 1e9);
const STEPS = 25;
const DAY = 86400000;
const real = { ...fs };
const root = real.mkdtempSync(path.join(os.tmpdir(), 'hatch-restore-random-'));
test.after(() => real.rmSync(root, { recursive: true, force: true }));

const keys = keysOf(newCode());
let serial = 0;
const write = (f) => {
  real.mkdirSync(path.dirname(f), { recursive: true });
  const token = `T${++serial}`;
  real.writeFileSync(f, f.endsWith('.json') ? JSON.stringify({ name: token }) : token);
};
const app = (p, id) => ['app.json', 'index.tsx', '.hatch/chat.jsonl'].forEach((f) => write(path.join(p.hatch, 'apps', id, f)));
const phone = (dir) => ({ hatch: path.join(dir, 'Hatch'), priv: path.join(dir, 'files'), data: path.join(dir, 'files/hatch/backup/data'), dir: path.join(dir, 'files/hatch/backup') });

/** path -> token of every file under a folder. */
function tokens(dir, skip = [], rel = '', out = {}) {
  let names = [];
  try {
    names = real.readdirSync(path.join(dir, rel), { withFileTypes: true });
  } catch {}
  for (const e of names) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (skip.includes(r)) continue;
    if (e.isDirectory()) tokens(dir, skip, r, out);
    else {
      const t = /T\d+/.exec(real.readFileSync(path.join(dir, r), 'latin1').slice(0, 40))?.[0];
      if (t) out[r] = t;
    }
  }
  return out;
}
const both = (p, sub) => Object.fromEntries(['hatch', 'priv'].flatMap((w) => Object.entries(sub(w)).map(([r, t]) => [`${w}/${r}`, t])));
const live = (p) => both(p, (w) => tokens(p[w], ['.restore', '.before-restore', 'hatch/restoring', 'hatch/before-restore', 'hatch/backup', 'hatch/restore.json', 'hatch/restore.json.tmp', 'hatch/restore.counted']));
const kept = (p) => new Set(['.before-restore', 'hatch/before-restore'].flatMap((d, i) => Object.values(tokens(path.join(i ? p.priv : p.hatch, d)))));
/** How the plan calls the thing a file belongs to. */
const nameOf = (rel) => /^hatch\/((?:apps|removed)\/[^/]+)/.exec(rel)?.[1] ?? rel.split('/')[1];

async function backups() {
  const list = [];
  for (const ids of [['home', 'a', 'b'], ['home', 'b', 'c', 'd']]) {
    const p = phone(path.join(root, `from-${list.length}`));
    ids.forEach((id) => app(p, id));
    write(path.join(p.hatch, 'theme.json'));
    for (const f of ['note.txt', 'stores/b/x.txt', `only-${list.length}.txt`, 'hatch/rules/state.json']) write(path.join(p.priv, f));
    real.writeFileSync(path.join(p.priv, 'hatch/own-apps.json'), JSON.stringify({ v: 1, ids }));
    const store = new Folder(path.join(root, `store-${list.length}`));
    await backupToFolder({ store, set: 's 1', keys, places: p, dir: p.dir, phone: 'P', exportData: async () => (write(path.join(p.data, 'data.json')), { files: [] }) });
    const b = { store, name: (await look({ store, set: 's 1', keys })).name };
    // What has to come back is what is on that phone's own disk, not what a restore made of it.
    list.push({ ...b, holds: live(p) });
  }
  return list;
}
const importData = async (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'made.json'), 'T0');
  return {};
};

/** What the phone does to every file operation: ends at one, has no access, or is full. */
const fault = { p: null, kind: null, after: 0, hit: false };
const err = (code) => Object.assign(new Error(code), { code });
const READS = ['lstatSync', 'statSync', 'readdirSync', 'readFileSync'];
const WRITES = ['renameSync', 'mkdirSync', 'rmdirSync', 'openSync', 'writeSync', 'writeFileSync', 'appendFileSync', 'unlinkSync', 'rmSync', 'utimesSync'];
const mine = (args) => args.some((a) => typeof a === 'string' && (a === fault.p.hatch || a.startsWith(fault.p.hatch + '/')));
/** Node's own functions call each other through the same object: those calls, and the test's, are left alone. */
const quiet = (fn) => {
  const was = fault.off;
  fault.off = true;
  try {
    return fn();
  } finally {
    fault.off = was;
  }
};
for (const name of [...READS, ...WRITES]) {
  fs[name] = (...args) => {
    if (!fault.kind || fault.off) return real[name](...args);
    const w = WRITES.includes(name);
    if (fault.wait) { // count from when things begin to move
      if (name === 'renameSync' && args[1].endsWith(PLAN)) fault.wait = false;
      return quiet(() => real[name](...args));
    }
    if (w) fault.after--;
    if (fault.after >= 0) return quiet(() => real[name](...args));
    if (fault.kind === 'crash' && w) {
      if (name === 'rmSync' && !fault.hit && real.existsSync(args[0]) && real.statSync(args[0]).isDirectory()) quiet(() => real.readdirSync(args[0]).slice(1).forEach((n) => real.rmSync(path.join(args[0], n), { recursive: true, force: true })));
      fault.hit = true;
      throw err('EIO');
    }
    if (fault.kind === 'access' && mine(args)) throw ((fault.hit = true), err('EACCES'));
    if (fault.kind === 'full' && ['mkdirSync', 'openSync', 'writeSync', 'writeFileSync', 'appendFileSync'].includes(name) && !(name === 'openSync' && args[1] === 'r')) throw ((fault.hit = true), err('ENOSPC'));
    return quiet(() => real[name](...args));
  };
}
fs.fsyncSync = () => {}; // a process is stopped here, not a phone
fs.existsSync = (p) => (fault.kind === 'access' && !fault.off && !fault.wait && fault.after < 0 && mine([p]) ? false : real.existsSync(p));

const count = {};
const saw = (what) => (count[what] = (count[what] ?? 0) + 1);

async function sequence(seed, from) {
  let s = seed >>> 0;
  const rnd = (n) => {
    s = (s + 0x6d2b79f5) >>> 0; // mulberry32
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const dir = path.join(root, `run-${seed}`);
  const p = phone(dir);
  ['home', 'a', 'z'].forEach((id) => app(p, id));
  write(path.join(p.hatch, 'theme.json'));
  for (const f of ['note.txt', 'stores/a/x.txt', 'hatch/grants/a.json', 'hatch/data/x.txt']) write(path.join(p.priv, f));
  fault.p = p;

  const plan = () => { try { return JSON.parse(real.readFileSync(path.join(p.priv, PLAN), 'utf8')); } catch { return null; } };
  const log = [];
  let had = new Set(Object.values(live(p))); // every file the person had
  let before = null; // in place when the move that is going on began
  let origin = null; // in place before the first restore that can be taken back
  let which = null; // the backup that is being put back
  let deleted = {}; // by something else, while it was moving or aside: file -> name
  const say = (m) => `${m}\nseed ${seed}: RESTORE_SEED=${seed} RESTORE_RUNS=1\n${log.join('\n')}\nplan ${JSON.stringify(plan(), (k, v) => (k === 'moves' || k === 'before' ? undefined : v))}`;
  const named = (t, was) => (plan()?.lost ?? []).some((n) => n === was || n === 'apps' || n === 'removed');

  /** Everything that must be in place is, or was deleted by something else and is told by name. */
  const inPlace = (want, what) => {
    const now = live(p);
    for (const [rel, t] of Object.entries(want)) if (now[rel] !== t) assert.ok(deleted[t] && named(t, nameOf(rel)), say(`${what}: ${rel} is ${now[rel]}, not ${t}, and nobody says so`));
  };

  /** In place, in a kept copy (not one that is being deleted), or on its way while things are moving. */
  const somewhere = () => new Set([...Object.values(live(p)), ...(plan()?.step === 'over' ? [] : kept(p)), ...(plan()?.moving ? [path.join(p.hatch, '.restore'), path.join(p.priv, 'hatch/restoring')].flatMap((d) => Object.values(tokens(d))) : [])]);

  const counted = () => real.existsSync(path.join(p.priv, 'hatch/restore.counted'));
  const start = (free) => {
    const was = plan();
    const waits = ['in', 'out'].includes(was?.step);
    if (waits && !was.moving) before = live(p);
    let r;
    try {
      // Written down after every folder half the time: the next go counts on from there.
      const on = counted();
      r = finish(p, { ...(free ? { free } : {}), every: rnd(2) ? 0 : 1000 });
      if (on) saw('counting went on');
    } catch (e) {
      assert.ok(['NO_ACCESS', 'NO_ROOM', 'STUCK'].includes(e.code), say(`threw ${e.stack}`));
    } finally {
      fault.kind = null; // what follows only looks
    }
    if (!waits) return;
    const now = plan();
    if (['in', 'out'].includes(now.step)) {
      saw(now.moving ? 'halfway' : 'not begun');
      if (!now.moving) assert.deepEqual(live(p), before, say('changed although it could not begin'));
      else assert.ok(fault.hit, say('halfway without a reason'));
      return;
    }
    if (now.failed) {
      saw(now.lost ? 'refused or back, told by name' : 'back to how it was');
      inPlace(before, 'went back');
    } else if (was.step === 'in') {
      saw(was.before ? 'second restore' : 'restored');
      if (!was.before) origin = before;
      inPlace(from[which].holds, 'restored');
      const aside = kept(p);
      if (!was.before) for (const [rel, t] of Object.entries(origin)) if (deleted[t] && !aside.has(t) && live(p)[rel] !== t) assert.ok(named(t, nameOf(rel)), say(`the kept copy misses ${rel} and nobody says so`));
    } else {
      saw('taken back');
      const l = live(p);
      for (const [rel, t] of Object.entries(origin)) assert.equal(l[rel], t, say(`taken back: ${rel}`));
    }
  };

  const ops = {
    async restore() {
      if (['in', 'out'].includes(plan()?.step)) return;
      const n = rnd(2);
      try {
        await prepare({ ...from[n], set: 's 1', keys, places: p, importData });
      } catch (e) {
        if (!fault.hit) throw e;
      }
      if (plan()?.step === 'in') which = n;
    },
    start: () => start(rnd(8) ? null : () => { throw err('ENOSPC'); }),
    undo: () => plan()?.step === 'done' && undo(p),
    sweep: () => sweep(p),
    told: () => told(p),
    cancel: () => cancel(p),
    keep: () => letGo(rnd(3) ? 'read' : 'not read'),
    week: () => letGo(false),
    day: () => {
      const c = plan()?.copies ?? [];
      return letGo(false, c.length ? c[rnd(c.length)].at + KEPT : 0); // some are a week old, others not
    },
  };
  const letGo = (all, at = Date.now() + 8 * DAY) => {
    const was = plan();
    const now = live(p);
    const young = new Set([...Object.values(now), ...(was?.copies ?? []).filter((c) => at - c.at < KEPT).flatMap((c) => Object.values(tokens(path.join(p.hatch, '.before-restore', c.id))).concat(Object.values(tokens(path.join(p.priv, 'hatch/before-restore', c.id)))))]);
    const only = quiet(() => copies(p)).only.map((a) => a.id);
    const is = (id) => now[`hatch/apps/${id}/app.json`] || real.existsSync(path.join(p.hatch, 'removed', id));
    try {
      if (all) forget(p, { all: true, known: all === 'read' ? only : [] });
      else forget(p, { now: at });
    } catch (e) {
      if (e.code !== 'FEWER' && !fault.hit) throw e;
      if (e.code === 'FEWER') saw('not let go: an app is missing');
    } finally {
      fault.kind = null;
      const after = plan();
      const left = (after?.copies ?? []).filter((c) => c.at).length;
      if (after && after.step !== 'over' && left < (was?.copies ?? []).filter((c) => c.at).length) {
        saw('one copy let go, others stay');
        for (const id of was.live ?? []) assert.ok(is(id), say(`let go while ${id} is missing`));
        for (const c of was.copies) if (at - c.at < KEPT) assert.ok(after.copies.some((x) => x.id === c.id && x.at === c.at), say(`the copy ${c.id} is not a week old`));
        const there = somewhere();
        for (const t of had) if (!there.has(t)) assert.ok(deleted[t] || !young.has(t), say(`${t} was in a copy that is not a week old`));
        had = new Set([...had].filter((t) => there.has(t)));
      }
      if (was && was.step !== 'over' && (!after || after.step === 'over')) {
        saw('let go');
        if (all) assert.ok(all === 'read' || !only.length, say('let go without a word about the apps that were only there'));
        else {
          assert.ok(Object.keys(now).some((r) => r.endsWith('/app.json')), say('let go with no app in place'));
          for (const id of was.live ?? []) assert.ok(is(id), say(`let go while ${id} is missing`));
          for (const c of was.copies ?? []) assert.ok(at - c.at >= KEPT, say(`let go of ${c.id}, not a week old`));
        }
        had = new Set(Object.values(live(p)));
      }
    }
  };
  const made = {
    app: () => app(p, `new-${++serial}`),
    file: () => write(path.join(p.priv, `made-${++serial}.txt`)),
    note: () => write(path.join(p.priv, 'note.txt')),
    edit: () => write(path.join(p.hatch, 'apps/home/index.tsx')),
    less: () => {
      const f = [path.join(p.priv, 'note.txt'), path.join(p.priv, 'stores'), path.join(p.hatch, 'theme.json')][rnd(3)];
      real.rmSync(f, { recursive: true, force: true });
    },
    theme: () => write(path.join(p.hatch, 'theme.json')),
    remove: () => {
      const id = real.readdirSync(path.join(p.hatch, 'apps')).find((n) => n !== 'home');
      if (!id) return;
      real.rmSync(path.join(p.hatch, 'removed', id), { recursive: true, force: true });
      real.mkdirSync(path.join(p.hatch, 'removed'), { recursive: true });
      real.renameSync(path.join(p.hatch, 'apps', id), path.join(p.hatch, 'removed', id));
    },
  };
  /** A cleaner, or the person in a file manager: only what is on shared storage. */
  const clean = () => {
    const all = [''];
    const go = (rel, deep) => {
      for (const e of real.existsSync(path.join(p.hatch, rel)) ? real.readdirSync(path.join(p.hatch, rel), { withFileTypes: true }) : []) {
        const r = path.join(rel, e.name);
        all.push(r);
        if (e.isDirectory() && deep) go(r, deep - 1);
      }
    };
    go('', 5);
    const aside = all.filter((r) => r.startsWith('.'));
    const whole = aside.filter((r) => r.split('/').length < 4); // while things move, whole parts more often
    const list = plan()?.moving && whole.length && rnd(2) ? whole : rnd(3) && aside.length ? aside : all;
    const rel = list[rnd(list.length)];
    const gone = tokens(path.join(p.hatch, rel));
    const one = rel && real.statSync(path.join(p.hatch, rel)).isFile() ? { '': /T\d+/.exec(real.readFileSync(path.join(p.hatch, rel), 'latin1'))?.[0] } : gone;
    real.rmSync(path.join(p.hatch, rel), { recursive: true, force: true });
    for (const t of Object.values(one)) if (t) deleted[t] = true;
    return rel || 'all of Hatch';
  };

  for (let i = 0; i < STEPS; i++) {
    Object.assign(fault, { kind: null, hit: false });
    const now = plan();
    const moving = now?.moving === true;
    const waits = ['in', 'out'].includes(now?.step);
    if (!moving) { // Hatch is open: it makes its folder and home when they are not there
      real.mkdirSync(path.join(p.hatch, 'apps'), { recursive: true });
      for (const f of ['app.json', 'index.tsx']) if (!real.existsSync(path.join(p.hatch, 'apps/home', f))) write(path.join(p.hatch, 'apps/home', f));
    }
    const n = rnd(100);
    if (n < (moving ? 40 : 12)) log.push(`${i} deleted by something else: ${clean()}`);
    else if (moving && n < 60) {
      // Hatch is closed, another app or a computer is not: something new, also where something is still to come.
      const free = [`apps/late-${++serial}/app.json`, 'theme.json', 'removed/late/x'].map((f) => path.join(p.hatch, f)).concat(path.join(p.priv, 'note.txt')).filter((f) => !real.existsSync(f));
      const f = free[rnd(free.length)];
      log.push(`${i} made while things move: ${path.relative(dir, f)}`);
      write(f);
      had.add(`T${serial}`);
      saw('made while things move');
      continue;
    } else if (n < 32 && !moving) {
      const what = Object.keys(made)[rnd(7)];
      log.push(`${i} made: ${what}`);
      real.rmSync(path.join(p.priv, 'hatch/restore.counted'), { force: true }); // Hatch opens with a restore still to do (Backup.kt)
      made[what]();
    } else {
      const names = moving ? ['start'] : waits ? ['start', 'start', 'start', 'cancel', 'sweep', 'week'] : now?.step === 'done' ? ['undo', 'undo', 'restore', 'sweep', 'told', 'keep', 'week', 'day', 'day', 'start'] : ['restore', 'restore', 'restore', 'sweep', 'told', 'keep', 'week', 'day', 'start'];
      const what = names[rnd(names.length)];
      const kind = what === 'restore' && rnd(3) ? null : [null, null, 'crash', 'crash', 'access', 'full'][rnd(6)];
      const wait = what === 'start' && waits && !moving && rnd(2) === 1;
      const at = rnd(rnd(3) ? 80 : 12);
      log.push(`${i} ${what}${kind ? `, ${kind} at ${at}${wait ? ' of the moves' : ''}` : ''}`);
      // What the person sees in place before a write replaces nothing: only made.* and clean() change files.
      const l = live(p);
      if (!moving) for (const t of Object.values(l)) had.add(t);
      Object.assign(fault, { kind, after: at, wait, hit: false });
      try {
        await ops[what]();
      } catch (e) {
        if (e.code === 'ERR_ASSERTION' || !fault.hit) throw e.code === 'ERR_ASSERTION' ? e : new Error(say(e.stack));
      }
      if (fault.hit) saw(`${kind} during ${what}`);
      Object.assign(fault, { kind: null });
      const there = somewhere();
      for (const t of had) if (!there.has(t)) assert.ok(deleted[t], say(`${t} is gone after ${what}`));
      for (const t of had) if (!there.has(t)) had.delete(t);
      continue;
    }
    // What the person or something else replaced or deleted is no longer had.
    const there = somewhere();
    for (const t of had) if (!there.has(t)) had.delete(t);
    if (!moving) for (const t of Object.values(live(p))) had.add(t);
  }
  // Whatever happened, with nothing in the way the next start opens.
  Object.assign(fault, { kind: null, hit: false });
  if (!plan()?.moving) real.mkdirSync(p.hatch, { recursive: true });
  log.push('last start');
  start();
  assert.ok(!['in', 'out'].includes(plan()?.step), say('Hatch does not open'));
  real.rmSync(dir, { recursive: true, force: true });
}

test('nothing is ever silently gone, whatever happens around a restore', { timeout: 3_600_000 }, async (t) => {
  t.diagnostic(`seed ${SEED}, ${RUNS} sequences of ${STEPS} steps`);
  const from = await backups();
  for (let i = 0; i < RUNS; i++) await sequence(SEED + i, from);
  t.diagnostic(JSON.stringify(count));
});
