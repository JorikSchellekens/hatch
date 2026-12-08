#!/usr/bin/env bun
// Routing check with real Claude: what the home bar does with each prompt in
// routing-prompts.json (chat, a new app, a change, opening an app). Opt in, not in
// `bun run check`: it spends real turns (a few minutes without the app-making
// prompts, about 15 with them). Needs the claude CLI signed in on this Mac.
//
//   HATCH_ROUTING=1 bun hatchd/test/routing.mjs              every prompt
//   HATCH_ROUTING=1 HATCH_ROUTING_QUICK=1 bun hatchd/test/routing.mjs   skip the "build" ones
//   HATCH_ROUTING=1 HATCH_ROUTING_ONLY=gym bun hatchd/test/routing.mjs  prompts containing "gym"
//
// It plays the phone like harness.mjs: a temp /sdcard/Hatch with the shipped home, the
// apps in "seed" (with usage.json), CLAUDE.md and sdk/ where the APK puts them. "instant"
// prompts run the bar's own matcher (app/src/runtime/openIntent.ts) and never reach hatchd,
// as on the phone. Prints one line per prompt and writes the table to
// hatchd/test/routing-last.json (git-ignored).
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { dayKey } from '../../app/src/runtime/usageCore.ts';
import { openTarget } from '../../app/src/runtime/openIntent.ts';

if (!process.env.HATCH_ROUTING) {
  console.log('Spends real Claude turns. Run with HATCH_ROUTING=1 (see TESTING.md "Routing check").');
  process.exit(0);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
const list = JSON.parse(fs.readFileSync(path.join(here, 'routing-prompts.json'), 'utf8'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-routing-'));
const apps = path.join(root, 'apps');
const port = 7900 + Math.floor(Math.random() * 90);
const tokenFile = path.join(root, 'private-token');
fs.writeFileSync(tokenFile, 'test-token');

// Where the APK puts things (Engine.kt installFiles, defaults.mjs).
fs.mkdirSync(apps, { recursive: true });
fs.cpSync(path.join(repo, 'sdk', 'miniapp-CLAUDE.md'), path.join(apps, 'CLAUDE.md'));
fs.cpSync(path.join(repo, 'sdk'), path.join(root, 'sdk'), { recursive: true });
for (const id of ['home', 'automations']) fs.cpSync(path.join(repo, 'apps-default', id), path.join(apps, id), { recursive: true });

// The seeded apps: a small working app each, and the last 7 days of use.
const DAY = 24 * 60 * 60 * 1000;
for (const a of list.seed) {
  const dir = path.join(apps, a.id);
  fs.mkdirSync(path.join(dir, '.hatch'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ id: a.id, name: a.name, icon: 'star', color: '#3F6FD8', entry: 'index.tsx', origin: 'local' }, null, 2));
  fs.writeFileSync(path.join(dir, 'index.tsx'), `import { Screen, Text } from '@hatch/kit';\nexport default function App() {\n  return <Screen><Text>${a.name}</Text></Screen>;\n}\n`);
  fs.writeFileSync(path.join(dir, 'NOTES.md'), `# ${a.name}\n`);
  const days = {};
  a.sessions.forEach((s, i) => {
    days[dayKey(Date.now() - (a.sessions.length - 1 - i) * DAY)] = { s, ms: a.minutes[i] * 60000, lens: [], quick: 0, taps: {}, dead: {}, screens: {}, scroll: {}, input: {}, err: {}, slow: {} };
  });
  fs.writeFileSync(path.join(dir, '.hatch', 'usage.json'), JSON.stringify({ v: 1, days, labels: {}, raw: [] }));
}

const typesPack = path.join(root, 'types.json');
execFileSync('node', [path.join(here, '..', 'types', 'build-pack.mjs'), typesPack], { stdio: 'ignore' });
const daemon = spawn('node', [path.join(here, '..', 'src', 'index.mjs')], {
  env: {
    ...process.env,
    HATCH_ROOT: root,
    HATCH_TOKEN_FILE: tokenFile,
    HATCH_PORT: String(port),
    HATCH_RENDER_WAIT_MS: '1500',
    HATCH_DATA_FILE: path.join(root, 'private-collections.json'),
    HATCH_PRIVATE: path.join(root, 'private'),
    HATCH_TYPES: typesPack,
    HATCH_REVIEW: 'off',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
daemon.stdout.on('data', (d) => (log += d));
daemon.stderr.on('data', (d) => (log += d));

const msgs = [];
let ws;
const send = (m) => ws.send(JSON.stringify(m));
await new Promise((resolve, reject) => {
  const tryIt = (left) => {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => send({ type: 'hello', token: 'test-token', caps: { selfTest: true } }));
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      msgs.push(m);
      if (m.type === 'hello') resolve();
      phone(m);
    });
    ws.on('error', () => (left > 0 ? setTimeout(() => tryIt(left - 1), 300) : reject(new Error('no hatchd'))));
  };
  tryIt(40);
});

// The phone: new apps open and render, test runs pass with one picture.
const open = new Set();
function phone(m) {
  if (m.type === 'appReady' && !open.has(m.appId)) {
    open.add(m.appId);
    send({ type: 'open', appId: m.appId });
  }
  if (m.type === 'bundled' && open.has(m.appId)) {
    const code = fs.readFileSync(path.join(apps, m.appId, 'dist', 'app.js'), 'utf8');
    const seq = Number(/^\/\/ hatch-bundle (\d+)/.exec(code)?.[1]);
    send({ type: 'rendered', appId: m.appId, ok: true, seq });
  }
  if (m.type === 'selfTest') {
    fs.rmSync(m.dir, { recursive: true, force: true });
    fs.mkdirSync(m.dir, { recursive: true });
    const file = path.join(m.dir, 'shot-0.jpg');
    fs.writeFileSync(file, 'no picture in the routing check');
    const report = { ok: true, width: 1080, height: 2340, density: 3, shots: [{ file, what: 'start' }], taps: [], errors: [], tags: [] };
    fs.writeFileSync(path.join(m.dir, 'report.json'), JSON.stringify(report));
    send({ type: 'selfTestResult', testId: m.testId, report });
  }
}

const settle = (requestId, ms) =>
  new Promise((resolve) => {
    const t0 = Date.now();
    const t = setInterval(() => {
      const m = msgs.find((x) => x.requestId === requestId && ['done', 'error', 'needs'].includes(x.type));
      if (m || Date.now() - t0 > ms) (clearInterval(t), resolve(m ?? { type: 'timeout' }));
    }, 100);
  });

/** Hatch apps on the "phone" now, as the bar lists them. */
function hatchApps() {
  return fs
    .readdirSync(apps)
    .filter((id) => id !== 'home' && fs.existsSync(path.join(apps, id, 'app.json')))
    .map((id) => ({ kind: 'hatch', id, label: JSON.parse(fs.readFileSync(path.join(apps, id, 'app.json'), 'utf8')).name || id }));
}

function outcome(end, requestId) {
  if (end.type !== 'done') return end.type;
  if (end.openApp) return 'open';
  if (end.created?.length || msgs.some((m) => m.requestId === requestId && m.type === 'appCreated')) return 'app';
  if (end.style === 'chat' && !end.commit) return 'chat';
  return 'change';
}

// hatchd's start-up work first (the after-update check of the copied-in home can run a fix
// turn on home, which would queue ahead of the first prompt and skew its time).
for (const t0 = Date.now(); Date.now() - t0 < 300000; ) {
  const n0 = msgs.length;
  send({ type: 'status' });
  await new Promise((r) => setTimeout(r, 2000));
  const st = msgs.slice(n0).find((m) => m.type === 'status');
  if (st && !st.busy) break;
}

const quick = !!process.env.HATCH_ROUTING_QUICK;
const only = process.env.HATCH_ROUTING_ONLY?.toLowerCase();
const rows = [];
let n = 0;
try {
  for (const p of list.prompts) {
    if (quick && p.build) continue;
    if (only && !p.text.toLowerCase().includes(only)) continue;
    const want = [p.expect].flat();
    const t0 = Date.now();
    let got;
    let detail = '';
    const hit = await openTarget(p.text, async () => hatchApps());
    if (hit) {
      got = 'instant';
      detail = hit.kind === 'hatch' ? hit.id : hit.label;
    } else {
      const requestId = `route${++n}`;
      send({ type: 'prompt', appId: null, text: p.text, requestId });
      const end = await settle(requestId, p.build ? 420000 : 180000);
      got = outcome(end, requestId);
      detail = end.openApp ?? end.created?.join(',') ?? '';
      const answer = String(end.answer ?? end.message ?? '');
      const full = fs.existsSync(path.join(apps, 'home', '.hatch', 'chat.jsonl'))
        ? fs.readFileSync(path.join(apps, 'home', '.hatch', 'chat.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.requestId === requestId && e.role === 'assistant').map((e) => e.text).join('\n')
        : answer;
      if (p.mention && !new RegExp(p.mention, 'i').test(full)) got += ` (no "${p.mention}")`;
      detail = [detail, full.replace(/\s+/g, ' ').slice(0, 140)].filter(Boolean).join(' | ');
    }
    const pass = want.includes(got) && (!p.app || detail.startsWith(p.app));
    rows.push({ text: p.text, expect: want, got, pass, s: Math.round((Date.now() - t0) / 1000), detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} ${JSON.stringify(p.text)} -> ${got} (${want.join(' or ')}) ${Math.round((Date.now() - t0) / 1000)} s ${detail}`);
  }
} finally {
  fs.writeFileSync(path.join(here, 'routing-last.json'), JSON.stringify({ at: new Date().toISOString(), rows }, null, 2) + '\n');
  ws.close();
  daemon.kill();
  if (process.env.HATCH_ROUTING_KEEP) console.log(`kept ${root}`);
  else fs.rmSync(root, { recursive: true, force: true });
}
const failed = rows.filter((r) => !r.pass).length;
console.log(`${rows.length - failed}/${rows.length} as expected`);
if (failed && process.env.HATCH_ROUTING_LOG) console.log(log.slice(-4000));
process.exit(failed ? 1 : 0);
