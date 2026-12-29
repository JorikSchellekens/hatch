#!/usr/bin/env node
// The look-over pass (engine.mjs #review, SPEC 4.4): after a new app passes its
// checks, hatchd asks a phone for pictures of its screens and gives Claude one
// bounded review and fix turn. Fake claude (test/fake-claude.mjs) and this script
// playing the phone, which answers self-tests with placeholder pictures.
//
//   node hatchd/test/review.mjs     about 20 s
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { journalProblems } from './journalCheck.mjs';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-review-'));
const port = 7300 + Math.floor(Math.random() * 300);
const tokenFile = path.join(root, 'private-token');
fs.writeFileSync(tokenFile, 'test-token');
const typesPack = process.env.HATCH_TYPES || path.join(root, 'types.json');
if (!process.env.HATCH_TYPES) execFileSync(process.execPath, [path.join(here, '..', 'types', 'build-pack.mjs'), typesPack], { stdio: 'ignore' });
const daemon = spawn('node', [path.join(here, '..', 'src', 'index.mjs')], {
  env: {
    ...process.env,
    HATCH_ROOT: root,
    HATCH_STRICT: '1',
    HATCH_TOKEN_FILE: tokenFile,
    HATCH_PORT: String(port),
    HATCH_RENDER_WAIT_MS: '800',
    HATCH_DATA_FILE: path.join(root, 'private-collections.json'),
    HATCH_PRIVATE: path.join(root, 'private'),
    HATCH_TYPES: typesPack,
    HATCH_CLAUDE: JSON.stringify(['node', path.join(here, 'fake-claude.mjs')]),
    HATCH_REVIEW: 'new',
    HATCH_REVIEW_MAX_MS: '3000',
    HATCH_STATIC_CHECKS: 'off',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
daemon.stdout.on('data', (d) => (log += d));
daemon.stderr.on('data', (d) => (log += d));

let failures = 0;
const ok = (c, what) => {
  console.log(`${c ? 'PASS' : 'FAIL'} ${what}`);
  if (!c) failures++;
};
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
      if (m.type === 'selfTest') {
        fs.rmSync(m.dir, { recursive: true, force: true });
        fs.mkdirSync(m.dir, { recursive: true });
        const shot = path.join(m.dir, 'shot-0.jpg');
        fs.writeFileSync(shot, 'fake jpeg');
        send({ type: 'selfTestResult', testId: m.testId, report: { ok: true, shots: [{ file: shot, what: 'opening screen' }], taps: [], errors: [] } });
      }
    });
    ws.on('error', () => (left > 0 ? setTimeout(() => tryIt(left - 1), 200) : reject(new Error('no hatchd'))));
  };
  tryIt(30);
});
const settle = (requestId) =>
  new Promise((resolve) => {
    const t = setInterval(() => {
      const m = msgs.find((x) => x.requestId === requestId && ['done', 'error', 'needs'].includes(x.type));
      if (m) (clearInterval(t), resolve(m));
    }, 50);
  });
const src = (id) => fs.readFileSync(path.join(root, 'apps', id, 'index.tsx'), 'utf8');

try {
  // 1. A new app is looked over: pictures, one review turn, the polish kept and committed.
  send({ type: 'prompt', appId: null, text: 'a counter', pick: 'new', requestId: 'n1' });
  const d1 = await settle('n1');
  const id1 = d1.appId;
  ok(d1.type === 'done', `new app done (${d1.type})`);
  ok(msgs.some((m) => m.requestId === 'n1' && m.type === 'tool' && m.summary === 'Polishing the details…'), 'the bar says "Polishing the details…"');
  const reviewPrompt = fs.readFileSync(path.join(root, 'apps', id1, '.hatch', 'last-review-prompt.txt'), 'utf8');
  ok(/shot-0\.jpg/.test(reviewPrompt) && /premium checklist/.test(reviewPrompt), 'the review prompt lists the pictures and the checklist');
  ok(src(id1).includes('polished'), 'the polish is kept');
  ok(d1.answer === 'Done it.' || /Done it/.test(d1.answer), `the reply is the making turn's, not the review's ("${d1.answer}")`);
  ok(d1.phases?.review > 0 && d1.reviewed === 'changed', `the look-over has its time and its end (${d1.phases?.review} ms, ${d1.reviewed})`);
  ok(/look-over: changed/.test(fs.readFileSync(path.join(root, 'logs', `${id1}.log`), 'utf8')), 'the app log records the look-over');
  ok(/turn: model /.test(fs.readFileSync(path.join(root, 'logs', `${id1}.log`), 'utf8')), 'the app log records the model of each turn');

  // 2. A review that breaks the build is dropped: the app is as it was before the review.
  send({ type: 'prompt', appId: null, text: 'a timer REVIEW_BREAK', pick: 'new', requestId: 'n2' });
  const d2 = await settle('n2');
  ok(d2.type === 'done' && d2.reviewed === 'dropped (checks failed)', `a breaking review is dropped (${d2.type}, ${d2.reviewed})`);
  ok(src(d2.appId).includes('v1'), 'the app is the pre-review version');

  // 3. A review that runs past HATCH_REVIEW_MAX_MS is cut off and put back.
  send({ type: 'prompt', appId: null, text: 'a clock REVIEW_SLOW', pick: 'new', requestId: 'n3' });
  // The limit is 3 s here; the fake review writes, then takes 9 s: a slow machine may be late, but never that late.
  const d3 = await settle('n3');
  ok(d3.type === 'done' && d3.reviewed === 'dropped (time)', `a slow review is cut off and the turn finishes (${d3.type}, ${d3.reviewed}, ${d3.phases?.review} ms)`);
  ok(src(d3.appId).includes('v1') && !src(d3.appId).includes('half polished'), 'its half-done edit is put back');
  ok(d3.phases.review < 7000, 'within the bound');
  // The app still takes changes afterwards (its claude process was stopped and restarts).
  send({ type: 'prompt', appId: d3.appId, text: 'make it blue', requestId: 'c3' });
  const c3 = await settle('c3');
  ok(c3.type === 'done', `the next change works (${c3.type})`);
  const { lines, bad } = await journalProblems(root, msgs);
  ok(lines.length > 0 && !bad.length, `the journal has ${lines.length} lines, every failure with a code and a reason, every total the sum of its phases ${bad.slice(0, 5).join('\n')}`);
} finally {
  ws.close();
  daemon.kill('SIGTERM');
}
if (failures) console.log(log.slice(-3000));
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
