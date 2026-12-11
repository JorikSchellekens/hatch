#!/usr/bin/env node
// A turn asked while hatchd's start-up work still runs (it serves first since
// 0.8.21): right after a Hatch update home's update is a three-way merge, and
// the phone asks the Hatch agent on home for a new app at once. Both must land
// whole: the merge keeps the owner's file and brings the update, the
// turn starts only after the start-up work and its commit holds only its own
// app, and nothing is left uncommitted.
//
//   node hatchd/test/startup-race.mjs     fake claude, about 10 s (SHOW_LOG=1: hatchd's output)
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { OWNER_LINE, updatedPhone } from './updateFixture.mjs';

const { root, port, env, cmd: [cmd, ...args] } = await updatedPhone({ merge: 'clean' });
const d = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = '';
d.stdout.on('data', (x) => (out += x));
d.stderr.on('data', (x) => (out += x));

let failures = 0;
const ok = (cond, what) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${what}`);
  if (!cond) failures++;
};
const msgs = [];
const ws = await new Promise((resolve) => {
  const tryIt = () => {
    const w = new WebSocket(`ws://127.0.0.1:${port}`);
    w.on('open', () => w.send(JSON.stringify({ type: 'hello', token: 'test-token', caps: {} })));
    w.on('message', (data) => {
      const m = JSON.parse(String(data));
      msgs.push(m);
      if (m.type === 'hello') resolve(w);
    });
    w.on('error', () => setTimeout(tryIt, 100));
  };
  tryIt();
});
const hello = msgs.find((m) => m.type === 'hello');
ok(hello.startup != null, `hello while the start-up work runs (startup: ${JSON.stringify(hello.startup)})`);

// Ask at once, as the bar would.
const requestId = 'race-1';
ws.send(JSON.stringify({ type: 'prompt', appId: null, text: 'make me a counter', requestId }));
const until = (match, ms = 60000) =>
  new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const m = msgs.find(match);
      if (m) return resolve(m);
      if (Date.now() - t0 > ms) return reject(new Error('timeout'));
      setTimeout(tick, 50);
    };
    tick();
  });
let end;
try {
  end = await until((m) => m.requestId === requestId && ['done', 'error', 'needs'].includes(m.type));
  await until((m) => m.type === 'startup' && m.step === null);
} catch (e) {
  ok(false, `the turn and the start-up work end (${e.message})`);
  console.log(out);
  d.kill();
  process.exit(1);
}
const idx = (match) => msgs.findIndex(match);
const waited = idx((m) => m.type === 'tool' && m.requestId === requestId && m.queued);
const setupDone = idx((m) => m.type === 'startup' && m.step === null);
// "started" is the bar's acknowledgment, sent at once; the turn's own work shows as style/tool lines.
const ran = idx((m) => m.requestId === requestId && (m.type === 'style' || (m.type === 'tool' && !m.queued)));
ok(waited >= 0 && waited < setupDone, 'the turn said it waits while the start-up work runs');
ok(ran > setupDone, 'the turn ran after the start-up work, not during it');

const apps = path.join(root, 'apps');
const sh = (...a) => execFileSync('git', ['-C', apps, ...a], { encoding: 'utf8' });
ok(end.type === 'done' && end.commit, `the turn is done with commit ${end?.commit}`);
const id = msgs.find((m) => m.type === 'appCreated' && m.requestId === requestId)?.appId;
const turnFiles = sh('show', '--format=', '--name-only', end.commit).trim().split('\n');
ok(/Hatch-Apps: home, counter/.test(sh('log', '-1', '--format=%B', end.commit)), 'the turn commit carries its own message (Hatch-Apps: home, counter)');
ok(id && turnFiles.every((f) => f.startsWith(`${id}/`) || f === 'home/NOTES.md'), `the turn commit holds only its own changes: ${turnFiles.join(', ')}`);

const log = sh('log', '--format=%h%x1f%B%x1e').split('\x1e').map((x) => x.trim()).filter(Boolean);
const mergeCommit = log.find((c) => /Hatch-Update:/.test(c) && /Hatch-Merged|your home screen/.test(c));
ok(!!mergeCommit, 'home\'s update merge is one commit of its own');
const mergeHash = mergeCommit?.split('\x1f')[0];
let after = false;
try {
  sh('merge-base', '--is-ancestor', mergeHash, end.commit);
  after = true;
} catch {}
ok(after, 'the turn commit is after the merge');
const homeIndex = sh('show', 'HEAD:home/index.tsx');
const shipped = fs.readFileSync(path.join(root, '.shipped', 'home', 'index.tsx'), 'utf8');
const shippedLine = shipped.split('\n').find((l) => l.trim().length > 20 && homeIndex.includes(l));
ok(sh('show', 'HEAD:home/mine.ts').includes(OWNER_LINE), 'the owner\'s file in home survived the merge and the turn');
ok(!!shippedLine, 'home has the shipped update');
ok(/updated Automations|Hatch updated/.test(sh('log', '--format=%s', '--', 'automations/')), 'the automations update landed as its own commit');
const dirty = sh('status', '--porcelain').trim();
ok(dirty === '', `nothing left uncommitted${dirty ? `: ${dirty}` : ''}`);

ws.close();
d.kill();
if (failures || process.env.SHOW_LOG) console.log(out);
if (failures) {
  console.log(`${failures} failed`);
  process.exit(1);
}
fs.rmSync(root, { recursive: true, force: true });
console.log('startup race: all passed');
process.exit(0);
