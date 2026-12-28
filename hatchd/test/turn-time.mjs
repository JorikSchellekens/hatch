#!/usr/bin/env node
// Where the time of one change goes, on the Mac: the real hatchd and the real claude CLI
// against a stand-in for the Messages API that answers at a fixed pace. Nobody's login is
// used (a fake key, a fresh HOME), so it costs nothing and two versions can be compared.
// The pace is an assumption, the same for every run; what is measured is Hatch's own work
// and how many times Claude has to be asked.
//
//   bun hatchd/test/turn-time.mjs                      this checkout, 3 changes each kind
//   HATCHD_REPO=/other/checkout bun hatchd/test/turn-time.mjs     another version of hatchd
//   TTFT=2000 TOKEN_MS=15 RUNS=5 bun hatchd/test/turn-time.mjs
//   SHOW=1 ...                                         every request to the API, and hatchd's log
//
// The model follows Hatch's instructions: it reads what it was not given, edits, keeps
// NOTES.md, and says the SUMMARY line where the prompt asks for it.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const code = process.env.HATCHD_REPO || repo;
const TTFT = Number(process.env.TTFT || 1500);
const TOKEN_MS = Number(process.env.TOKEN_MS || 15);
const RUNS = Number(process.env.RUNS || 3);
const RENDER_MS = Number(process.env.RENDER_MS || 170); // "new build ... ms" on the S22, median of its log, 2026-12-18
const claudeBin = execFileSync('which', ['claude'], { encoding: 'utf8' }).trim();

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-turntime-')));
const root = path.join(tmp, 'Hatch');
const appsDir = path.join(root, 'apps');
const home = path.join(tmp, 'home');
for (const d of [appsDir, home, path.join(tmp, 'private'), path.join(root, 'sdk')]) fs.mkdirSync(d, { recursive: true });
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, filter: (p) => !/node_modules|\/dist(\/|$)/.test(p) });
const ids = [];
for (const base of ['apps-default', 'examples'])
  for (const id of fs.readdirSync(path.join(code, base))) {
    if (!fs.existsSync(path.join(code, base, id, 'app.json')) || id === 'closed-doors') continue;
    copy(path.join(code, base, id), path.join(appsDir, id));
    const f = path.join(appsDir, id, 'app.json');
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), origin: 'local' }, null, 2) + '\n');
    ids.push(id);
  }
for (const f of ['kit.d.ts', 'hatch.d.ts', 'NATIVE_LIBS.md']) fs.copyFileSync(path.join(code, 'sdk', f), path.join(root, 'sdk', f));
fs.copyFileSync(path.join(code, 'sdk', 'miniapp-CLAUDE.md'), path.join(appsDir, 'CLAUDE.md'));
fs.writeFileSync(path.join(appsDir, 'PREFERENCES.md'), '# What this person likes\n\n- Plain words\n');
fs.writeFileSync(path.join(tmp, 'private', 'own-apps.json'), JSON.stringify({ v: 1, ids }));
fs.writeFileSync(path.join(appsDir, 'shopping-list', 'NOTES.md'), '# Shopping List\n\nProduct: a list you share with who you live with. Signature: the tick that draws itself.\n');
fs.writeFileSync(path.join(tmp, 'token'), 't');
const types = path.join(tmp, 'types.json');
execFileSync(process.execPath, [path.join(code, 'hatchd/types/build-pack.mjs'), types], { stdio: 'ignore' });

// ---- the stand-in for the API ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = 'shopping-list';
const calls = [];
const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text ?? '').join('\n'));
let seq = 0;

function nextStep(messages) {
  let at = messages.length - 1;
  while (at > 0 && !(messages[at].role === 'user' && !(Array.isArray(messages[at].content) && messages[at].content.some((b) => b.type === 'tool_result')))) at--;
  const said = textOf(messages[at].content);
  const since = messages.slice(at + 1).filter((m) => m.role === 'assistant').length;
  const flat = JSON.stringify(messages);
  const dir = path.join(appsDir, APP);
  const use = (name, input) => ({ type: 'tool_use', id: `toolu_${++seq}`, name, input });
  const file = (n) => path.join(dir, n);
  const m = [...said.matchAll(/CHANGE (\d+)/g)].at(-1); // the last: the CLI's own note lists earlier commits
  if (/TALK/.test(said)) return [{ type: 'text', text: 'HATCH: answer\nIt keeps what you still have to buy.' }];
  if (!m) return [{ type: 'text', text: 'ok' }];
  const k = m[1];
  const src = fs.readFileSync(file('index.tsx'), 'utf8');
  const notes = fs.readFileSync(file('NOTES.md'), 'utf8');
  const word = /placeholder="([^"]*)"/.exec(src)?.[0];
  const edit = use('Edit', { file_path: file('index.tsx'), old_string: word, new_string: `placeholder="Add something ${k}"` });
  const note = use('Edit', { file_path: file('NOTES.md'), old_string: notes.split('\n')[0], new_string: `${notes.split('\n')[0].replace(/ \(.*\)$/, '')} (change ${k})` });
  const read = (n) => use('Read', { file_path: file(n) });
  const reply = 'The field now says what to do. ';
  const summary = `SUMMARY: New words in the field ${k}`;
  if (/The files of this app/.test(flat) && /before them/.test(said)) {
    if (since === 0) return [{ type: 'text', text: `HATCH: change\n${/before them/.test(said) ? summary : ''}` }, edit, note];
    return [{ type: 'text', text: /before them/.test(said) ? reply : `${reply}\n${summary}` }];
  }
  const known = flat.includes('tool_result') && messages.slice(0, at).some((x) => JSON.stringify(x).includes('index.tsx'));
  const plan = [...(known ? [] : [[read('NOTES.md'), use('Read', { file_path: path.join(appsDir, 'PREFERENCES.md') }), read('index.tsx')]]), [edit], [note], [{ type: 'text', text: `${reply}\n${summary}` }]];
  const step = plan[Math.min(since, plan.length - 1)];
  return since === 0 ? [{ type: 'text', text: 'HATCH: change' }, ...step] : step;
}

const api = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', async () => {
    if (req.url.includes('count_tokens')) return res.end(JSON.stringify({ input_tokens: 10 }));
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(404);
      return res.end('{}');
    }
    const turn = (body.tools || []).length > 0;
    const content = turn ? nextStep(body.messages) : [{ type: 'text', text: 'ok' }];
    if (turn) {
      const steps = content.map((c) => (c.type === 'text' ? 'say' : c.name)).join('+');
      calls.push({ steps, bytes: raw.length, system: JSON.stringify(body.system ?? '').length, tools: JSON.stringify(body.tools).length, rules: raw.includes('Making Hatch mini-apps') });
      if (process.env.SHOW) console.log('  api:', steps, `${Math.round(raw.length / 1024)} KB, system ${Math.round(calls.at(-1).system / 1024)}, tools ${Math.round(calls.at(-1).tools / 1024)}, rules in it: ${calls.at(-1).rules}`);
      if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, `req-${calls.length}.json`), JSON.stringify(body, null, 1));
    }
    const stop = content.some((c) => c.type === 'tool_use') ? 'tool_use' : 'end_turn';
    const msg = { id: `msg_${++seq}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } };
    if (!body.stream) return res.end(JSON.stringify({ ...msg, content, stop_reason: stop }));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
    if (turn) await sleep(TTFT);
    ev('message_start', { message: msg });
    for (const [i, c] of content.entries()) {
      const out = c.type === 'text' ? c.text : JSON.stringify(c.input);
      ev('content_block_start', { index: i, content_block: c.type === 'text' ? { type: 'text', text: '' } : { ...c, input: {} } });
      if (turn) await sleep((out.length / 4) * TOKEN_MS);
      ev('content_block_delta', { index: i, delta: c.type === 'text' ? { type: 'text_delta', text: out } : { type: 'input_json_delta', partial_json: out } });
      ev('content_block_stop', { index: i });
    }
    ev('message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: 1 } });
    ev('message_stop', {});
    res.end();
  });
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));

// ---- hatchd ----
const port = 8300 + Math.floor(Math.random() * 90);
const trace = path.join(tmp, 'git-trace');
// hatchd asks the CLI whether someone is signed in; everything else is the real CLI.
const cli = path.join(tmp, 'claude.sh');
fs.writeFileSync(cli, `#!/bin/sh\n[ "$1" = auth ] && { echo '{"loggedIn":true,"authMethod":"claude.ai"}'; exit 0; }\nexec ${claudeBin} "$@"\n`, { mode: 0o755 });
const env = {
  ...process.env, HOME: home, HATCH_ROOT: root, HATCH_TOKEN_FILE: path.join(tmp, 'token'), HATCH_PORT: String(port), HATCH_PRIVATE: path.join(tmp, 'private'),
  HATCH_DATA_FILE: path.join(tmp, 'collections.json'), HATCH_TYPES: types, HATCH_REVIEW: 'off', CLAUDE_CONFIG_DIR: path.join(home, '.claude'), HATCH_MODEL: 'default',
  GIT_TRACE: trace, GIT_CONFIG_GLOBAL: '/dev/null',
  HATCH_CLAUDE: JSON.stringify(['env', `ANTHROPIC_BASE_URL=http://127.0.0.1:${api.address().port}`, 'ANTHROPIC_API_KEY=sk-ant-test-fake', 'DISABLE_AUTOUPDATER=1', 'DISABLE_TELEMETRY=1', cli]),
};
const [cmd, ...args] = process.env.HATCHD_CMD ? JSON.parse(process.env.HATCHD_CMD) : ['bun', path.join(code, 'hatchd/src/index.mjs')];
const d = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
process.on('exit', () => d.kill()); // also when this script fails
let logText = '';
for (const s of [d.stdout, d.stderr]) s.on('data', (x) => (logText += x));

const msgs = [];
let ws;
const send = (m) => ws.send(JSON.stringify(m));
let onMsg = () => {};
await new Promise((resolve) => {
  const tryIt = () => {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => send({ type: 'hello', token: 't', caps: {} }));
    ws.on('error', () => setTimeout(tryIt, 200));
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      m.at = performance.now();
      msgs.push(m);
      if ((m.type === 'hello' && !m.startup) || (m.type === 'startup' && m.step === null)) resolve();
      if (m.type === 'bundled') setTimeout(() => send({ type: 'rendered', appId: m.appId, ok: true, seq: m.seq }), RENDER_MS);
      onMsg(m);
    });
  };
  tryIt();
});

async function ask(text, { warm }) {
  if (warm) {
    send({ type: 'warm', appId: APP });
    await sleep(4000);
  }
  const from = calls.length;
  fs.rmSync(trace, { force: true });
  const requestId = `r${++seq}`;
  const t0 = performance.now();
  const at = {};
  const end = new Promise((resolve) => {
    onMsg = (m) => {
      if (m.type === 'bundled' && m.final) at.shown = Math.round(m.at - t0 + RENDER_MS);
      if (m.type === 'style' && m.requestId === requestId) at.style = Math.round(m.at - t0);
      if (['done', 'error', 'needs'].includes(m.type) && m.requestId === requestId) resolve(m);
    };
  });
  send({ type: 'prompt', appId: APP, text, requestId });
  const m = await end;
  at.done = Math.round(m.at - t0);
  await sleep(300);
  const gits = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').split('\n').filter((l) => /trace: built-in: git/.test(l)).length : 0;
  if (m.type !== 'done') console.log(text, m, logText.slice(-1500));
  return { ...at, phases: m.phases ?? {}, asks: calls.length - from, gits, commit: !!m.commit };
}
const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];
function table(name, rs) {
  const phases = [...new Set(rs.flatMap((r) => Object.keys(r.phases)))];
  console.log(`${name} (n=${rs.length}): on screen ${median(rs.map((r) => r.shown ?? 0))} ms, done ${median(rs.map((r) => r.done))} ms, Claude asked ${median(rs.map((r) => r.asks))} times, git run ${median(rs.map((r) => r.gits))} times`);
  console.log(`   ${phases.map((p) => `${p} ${median(rs.map((r) => r.phases[p] ?? 0))}`).join(', ')}`);
}

try {
  send({ type: 'open', appId: APP });
  await sleep(500);
  console.log(`hatchd of ${code}, first word after ${TTFT} ms, ${TOKEN_MS} ms a token, ${ids.length} apps`);
  let k = 0;
  const cold = [];
  const first = [];
  const next = [];
  for (let i = 0; i < RUNS; i++) {
    send({ type: 'newConversation', appId: APP });
    await sleep(300);
    cold.push(await ask(`CHANGE ${++k} the words in the field`, { warm: false }));
  }
  for (let i = 0; i < RUNS; i++) {
    send({ type: 'newConversation', appId: APP });
    await sleep(300);
    first.push(await ask(`CHANGE ${++k} the words in the field`, { warm: true }));
    next.push(await ask(`CHANGE ${++k} the words in the field`, { warm: true }));
  }
  table('Change, Claude not started', cold);
  table('Change, bar touched first, new conversation', first);
  table('Change, same conversation', next);
  const talk = [];
  for (let i = 0; i < RUNS; i++) talk.push(await ask('TALK what is this for?', { warm: true }));
  table('Question', talk);
} finally {
  if (process.env.SHOW) console.log(logText);
  ws.close();
  d.kill();
  api.close();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(0);
