#!/usr/bin/env node
// Makes apps off the phone with real Claude (the Mac's Claude Code sign-in) and
// pictures them (research, not shipped). Runs the hatchd of <checkout> in a temp
// Hatch root laid out like the phone's (apps/CLAUDE.md, sdk/), plays the phone
// over the WebSocket (opens new apps, reports renders, answers self-test
// requests with the web renderer), sends each prompt as a new app, one at a
// time, and records how long each took.
//
//   node research/premium/gen.mjs <checkout> <outDir> [promptIndex,...]
//
// Writes <outDir>/<n>/{app/ (the app's files), shots/, result.json} and <outDir>/results.json.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, closeBrowser } from './render/render.mjs';
import { PROMPTS } from './prompts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [checkoutArg, outArg, pick] = process.argv.slice(2);
const checkout = path.resolve(checkoutArg);
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });
const WebSocket = (await import(path.join(checkout, 'node_modules/ws/index.js'))).default;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-premium-'));
fs.mkdirSync(path.join(root, 'apps'), { recursive: true });
fs.copyFileSync(path.join(checkout, 'sdk/miniapp-CLAUDE.md'), path.join(root, 'apps/CLAUDE.md'));
fs.cpSync(path.join(checkout, 'sdk'), path.join(root, 'sdk'), { recursive: true });
const tokenFile = path.join(root, 'private-token');
fs.writeFileSync(tokenFile, 'premium-test-token');
const typesPack = path.join(root, 'types.json');
execFileSync(process.execPath, [path.join(checkout, 'hatchd/types/build-pack.mjs'), typesPack], { stdio: 'ignore' });
const port = 7900 + Math.floor(Math.random() * 90);
const env = {
  ...process.env,
  HATCH_ROOT: root,
  HATCH_TOKEN_FILE: tokenFile,
  HATCH_PORT: String(port),
  HATCH_DATA_FILE: path.join(root, 'private-collections.json'),
  HATCH_PRIVATE: path.join(root, 'private'),
  HATCH_TYPES: typesPack,
};
const daemon = spawn('node', [path.join(checkout, 'hatchd/src/index.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
const dlog = fs.createWriteStream(path.join(out, 'hatchd.log'));
daemon.stdout.pipe(dlog);
daemon.stderr.pipe(dlog);

let ws;
const listeners = new Set();
await new Promise((resolve, reject) => {
  const tryIt = (left) => {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: 'premium-test-token', caps: { selfTest: true } })));
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.type === 'hello') resolve();
      onPhone(m);
      for (const l of listeners) l(m);
    });
    ws.on('error', () => (left > 0 ? setTimeout(() => tryIt(left - 1), 300) : reject(new Error('no hatchd'))));
  };
  tryIt(40);
});
const send = (m) => ws.send(JSON.stringify(m));
const selfTests = [];

function onPhone(m) {
  if (m.type === 'appReady') send({ type: 'open', appId: m.appId });
  if (m.type === 'bundled') {
    // The phone renders each bundle; here every bundle counts as opened (renders are pictured after).
    const code = fs.readFileSync(path.join(root, 'apps', m.appId, 'dist', 'app.js'), 'utf8');
    const seq = Number(/^\/\/ hatch-bundle (\d+)/.exec(code)?.[1]);
    send({ type: 'rendered', appId: m.appId, ok: true, seq });
  }
  if (m.type === 'selfTest') {
    const t0 = Date.now();
    render(path.join(root, 'apps', m.appId), m.dir, { taps: Math.max(2, m.taps || 0) }).then((report) => {
      selfTests.push({ appId: m.appId, ms: Date.now() - t0, shots: report.shots.length, errors: report.errors.length });
      send({ type: 'selfTestResult', testId: m.testId, report });
    });
  }
}

function modelOf(appId) {
  // The model each turn ran on, from Claude Code's own session file.
  try {
    const { sessionId } = JSON.parse(fs.readFileSync(path.join(root, 'apps', appId, '.hatch/session.json'), 'utf8'));
    const projects = path.join(os.homedir(), '.claude/projects');
    for (const d of fs.readdirSync(projects)) {
      const f = path.join(projects, d, `${sessionId}.jsonl`);
      if (fs.existsSync(f)) {
        const models = new Set();
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
          const mm = /"model":"([^"]+)"/.exec(line);
          if (mm && line.includes('"type":"assistant"')) models.add(mm[1]);
        }
        return [...models];
      }
    }
  } catch {}
  return null;
}

async function make(n, text) {
  const requestId = `p${n}-${Date.now()}`;
  const t0 = Date.now();
  const events = [];
  let appId = null;
  const done = new Promise((resolve) => {
    const l = (m) => {
      if (m.requestId !== requestId && !(appId && m.appId === appId && ['tool', 'fixing'].includes(m.type))) return;
      if (m.type === 'started') appId = m.appId;
      if (['started', 'appReady', 'fixing', 'done', 'error', 'needs'].includes(m.type) || (m.type === 'tool' && m.summary)) events.push({ t: Date.now() - t0, type: m.type, summary: m.summary, stage: m.stage });
      if (['done', 'error', 'needs'].includes(m.type)) {
        listeners.delete(l);
        resolve(m);
      }
    };
    listeners.add(l);
  });
  send({ type: 'prompt', appId: null, text, pick: 'new', requestId });
  const end = await done;
  const ms = Date.now() - t0;
  const dir = path.join(out, String(n));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const result = { n, text, appId, ok: end.type === 'done', ms, rounds: end.rounds ?? null, timing: end.timing ?? null, engineModel: end.model ?? null, message: end.message ?? null, detail: end.detail ?? null, model: null, events };
  if (appId && fs.existsSync(path.join(root, 'apps', appId))) {
    fs.cpSync(path.join(root, 'apps', appId), path.join(dir, 'app'), { recursive: true, filter: (s) => !/\/(dist|node_modules)(\/|$)/.test(s) });
    result.model = modelOf(appId);
    result.manifest = JSON.parse(fs.readFileSync(path.join(root, 'apps', appId, 'app.json'), 'utf8'));
    const r = await render(path.join(root, 'apps', appId), path.join(dir, 'shots'), { taps: 3 });
    result.render = { ok: r.ok, shots: r.shots.map((s) => ({ file: path.relative(out, s.file), what: s.what })), errors: r.errors.map((e) => e.error.slice(0, 300)) };
  }
  // The engine's own per-turn timing line, when it logs one.
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result, null, 1));
  console.log(`${n} ${result.ok ? 'ok' : 'FAILED'} ${Math.round(ms / 1000)} s ${appId} ${result.model ?? ''}`);
  return result;
}

const which = pick ? pick.split(',').map(Number) : PROMPTS.map((_, i) => i);
const results = [];
for (const i of which) results.push(await make(i, PROMPTS[i]));
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ checkout, commit: execFileSync('git', ['-C', checkout, 'rev-parse', '--short', 'HEAD']).toString().trim(), when: new Date().toISOString(), results, selfTests }, null, 1));
await closeBrowser();
daemon.kill('SIGTERM');
ws.close();
console.log(`root kept at ${root}`);
process.exit(0);
