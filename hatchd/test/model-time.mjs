#!/usr/bin/env node
// Which model and effort for which kind of request: the same requests through the real hatchd for
// each pair, each in a fresh folder, and what the journal and the checks say about them.
//
//   bun hatchd/test/model-time.mjs                             fake claude: only proves the script works
//   HATCH_EXPERIMENT_KEY=sk-ant-... bun hatchd/test/model-time.mjs      the real CLI, paid from that API key
//   MODELS=opus:,opus:low,sonnet:low RUNS=5 KINDS=words,look bun hatchd/test/model-time.mjs
//
// It never uses a login: HOME is a new folder, and without a key it only talks to the fake.
// Run RUNS=1 KINDS=words first. Read "right" before "ms": a quick wrong change costs a second turn.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const KEY = process.env.HATCH_EXPERIMENT_KEY;
const RUNS = Number(process.env.RUNS || (KEY ? 3 : 1));
const MODELS = (process.env.MODELS || 'opus:,opus:low,sonnet:,sonnet:low').split(',').map((m) => m.split(':'));
const APP = 'shopping-list';
const read = (apps, f) => fs.readFileSync(path.join(apps, APP, f), 'utf8');
// `right`: what must be true of the files afterwards, beyond Hatch's own checks.
const KINDS = {
  words: { ask: 'Change the placeholder of the field to "What do we need?"', right: (a) => read(a, 'index.tsx').includes('What do we need?') },
  look: { ask: 'Give the rows a little more room and make their text bigger', right: (a, was) => read(a, 'index.tsx') !== was },
  feature: { ask: 'Let me mark something as urgent; urgent things come first', right: (a) => /urgent/i.test(read(a, 'index.tsx')) },
  question: { ask: 'What happens when I tick something?', right: (a, was) => read(a, 'index.tsx') === was },
  newApp: { ask: 'Make a new app that counts my push-ups per day', home: true, right: (a, was, end) => (end.created ?? []).length === 1 },
};
const kinds = (process.env.KINDS || Object.keys(KINDS).join(',')).split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const types = path.join(os.tmpdir(), `hatch-model-types-${process.pid}.json`);
execFileSync(process.execPath, [path.join(repo, 'hatchd/types/build-pack.mjs'), types], { stdio: 'ignore' });

async function run(model, effort, kind) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-model-')));
  const root = path.join(tmp, 'Hatch');
  const apps = path.join(root, 'apps');
  for (const d of [apps, path.join(tmp, 'home'), path.join(tmp, 'private'), path.join(root, 'sdk')]) fs.mkdirSync(d, { recursive: true });
  for (const [base, id] of [['examples', APP], ['apps-default', 'home']]) fs.cpSync(path.join(repo, base, id), path.join(apps, id), { recursive: true, filter: (p) => !/node_modules|\/dist(\/|$)/.test(p) });
  for (const f of ['kit.d.ts', 'hatch.d.ts', 'NATIVE_LIBS.md']) fs.copyFileSync(path.join(repo, 'sdk', f), path.join(root, 'sdk', f));
  fs.copyFileSync(path.join(repo, 'sdk', 'miniapp-CLAUDE.md'), path.join(apps, 'CLAUDE.md'));
  fs.writeFileSync(path.join(tmp, 'private', 'own-apps.json'), JSON.stringify({ v: 1, ids: [APP, 'home'] }));
  fs.writeFileSync(path.join(root, 'engine.json'), JSON.stringify({ model, ...(effort ? { effort } : {}) }));
  fs.writeFileSync(path.join(tmp, 'token'), 't');
  const cli = path.join(tmp, 'claude.sh');
  if (KEY) fs.writeFileSync(cli, `#!/bin/sh\n[ "$1" = auth ] && { echo '{"loggedIn":true,"authMethod":"claude.ai"}'; exit 0; }\nexec ${execFileSync('which', ['claude'], { encoding: 'utf8' }).trim()} "$@"\n`, { mode: 0o755 });
  const port = 8400 + Math.floor(Math.random() * 90);
  const d = spawn('node', [path.join(repo, 'hatchd/src/index.mjs')], {
    env: {
      PATH: process.env.PATH, HOME: path.join(tmp, 'home'), CLAUDE_CONFIG_DIR: path.join(tmp, 'home', '.claude'), GIT_CONFIG_GLOBAL: '/dev/null',
      HATCH_ROOT: root, HATCH_TOKEN_FILE: path.join(tmp, 'token'), HATCH_PORT: String(port), HATCH_PRIVATE: path.join(tmp, 'private'), HATCH_DATA_FILE: path.join(tmp, 'collections.json'), HATCH_TYPES: types, HATCH_REVIEW: 'off',
      HATCH_CLAUDE: JSON.stringify(KEY ? [cli] : ['node', path.join(here, 'fake-claude.mjs')]), ...(KEY ? { ANTHROPIC_API_KEY: KEY } : {}),
    },
    stdio: 'ignore',
  });
  const stop = () => d.kill();
  process.once('exit', stop);
  let ws;
  try {
    const was = read(apps, 'index.tsx');
    const k = KINDS[kind];
    const appId = k.home ? 'home' : APP;
    const t = {};
    const end = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no end after 10 minutes')), 600_000);
      const go = async () => {
        ws.send(JSON.stringify({ type: 'open', appId }));
        ws.send(JSON.stringify({ type: 'warm', appId }));
        await sleep(KEY ? 5000 : 300);
        t.at = performance.now();
        ws.send(JSON.stringify({ type: 'prompt', appId, text: k.ask, requestId: 'm1' }));
      };
      const connect = () => {
        ws = new WebSocket(`ws://127.0.0.1:${port}`);
        ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: 't', caps: {} })));
        ws.on('error', () => (d.exitCode === null ? setTimeout(connect, 200) : reject(new Error('hatchd ended'))));
        ws.on('message', (raw) => {
          const m = JSON.parse(String(raw));
          if ((m.type === 'hello' && !m.startup) || (m.type === 'startup' && m.step === null)) void go();
          if (m.type === 'bundled') {
            if (t.at) t.shown ??= Math.round(performance.now() - t.at);
            ws.send(JSON.stringify({ type: 'rendered', appId: m.appId, ok: true, seq: m.seq }));
          }
          if (m.requestId === 'm1' && ['done', 'error', 'needs'].includes(m.type)) (clearTimeout(timer), resolve(m));
        });
      };
      connect();
    });
    return { ms: Math.round(performance.now() - t.at), shown: t.shown, end: end.type, rounds: end.rounds ?? 0, types: end.typeProblems ?? 0, right: end.type === 'done' && k.right(apps, was, end) };
  } catch (e) {
    return { ms: 0, end: String(e.message), rounds: 0, types: 0, right: false };
  } finally {
    ws?.terminate();
    stop();
    process.off('exit', stop);
    await sleep(400);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

const mid = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? '-';
if (!KEY) console.log('FAKE CLAUDE: these numbers say nothing about any model.\n');
console.log('| Request | Model | Effort | Right | On screen (ms) | Done (ms) | Fix rounds | Type problems |\n|---|---|---|---|---|---|---|---|');
for (const kind of kinds)
  for (const [model, effort] of MODELS) {
    const rs = [];
    for (let i = 0; i < RUNS; i++) rs.push(await run(model, effort, kind));
    const sum = (f) => rs.reduce((n, r) => n + r[f], 0);
    console.log(`| ${kind} | ${model} | ${effort || 'default'} | ${rs.filter((r) => r.right).length}/${RUNS} | ${mid(rs.flatMap((r) => r.shown ?? []))} | ${mid(rs.map((r) => r.ms))} | ${sum('rounds')} | ${sum('types')} |`);
  }
fs.rmSync(types, { force: true });
process.exit(0);
