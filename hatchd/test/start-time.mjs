#!/usr/bin/env node
// How long hatchd takes to start after a Hatch update (the after-update path):
// the built-in apps (home, automations, swapshop) are installed at an older
// commit, this checkout's copies are staged in .shipped like DefaultApps.kt
// does, and HATCH_APK_VERSION is new. Prints, from spawn: the first output
// line, "@@hatch:starting", "@@hatch:ready", the first accepted hello, and the
// end of the start-up work (built-in apps merged, glyphs checked).
//
//   node hatchd/test/start-time.mjs              plain update of untouched apps
//   node hatchd/test/start-time.mjs --merge      home's index.tsx changed by the owner: a merge turn (fake claude)
//   OLD=<git ref> node hatchd/test/start-time.mjs   install the built-in apps from that ref (default HEAD~40)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import WebSocket from 'ws';
import { updatedPhone } from './updateFixture.mjs';

const merge = process.argv.includes('--merge');
const { root, port, env, cmd: [cmd, ...args] } = await updatedPhone({ merge: merge ? 'conflict' : null });
const oldRef = process.env.OLD || 'HEAD~40';

const t0 = Date.now();
const at = {};
const mark = (k) => (at[k] ??= Date.now() - t0);
const d = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = '';
d.stdout.on('data', (x) => {
  mark('firstLine');
  out += x;
  if (out.includes('@@hatch:starting')) mark('starting');
  if (out.includes('@@hatch:ready')) mark('ready');
  if (out.includes('start-up work done')) mark('setupDone');
});
d.stderr.on('data', (x) => (out += x));

// The phone: tries to connect every 200 ms, as the bar does once the engine says ready.
const hello = new Promise((resolve) => {
  const tryIt = () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: 'test-token', caps: {} })));
    ws.on('message', (data) => {
      const m = JSON.parse(String(data));
      if (m.type === 'hello') {
        mark('hello');
        resolve(ws);
      }
    });
    ws.on('error', () => setTimeout(tryIt, 200));
  };
  tryIt();
});
const ws = await hello;
const deadline = Date.now() + 5 * 60_000;
// A hatchd without the early line did all of it before ready.
while (at.setupDone === undefined && !(at.starting === undefined && at.ready !== undefined) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
ws.close();
d.kill();
console.log(JSON.stringify({ scenario: merge ? 'merge' : 'plain', old: oldRef, ms: at }));
if (process.env.SHOW_LOG) console.log(out);
fs.rmSync(root, { recursive: true, force: true });
process.exit(0);
