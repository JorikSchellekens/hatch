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
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');
const { appVersion } = createRequire(import.meta.url)('../../app/plugins/shippedVersions.js');
const merge = process.argv.includes('--merge');
const oldRef = process.env.OLD || 'HEAD~40';
const ids = ['home', 'automations', 'swapshop'];

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-start-'));
const port = 7900 + Math.floor(Math.random() * 90);
const tokenFile = path.join(root, 'private-token');
fs.writeFileSync(tokenFile, 'test-token');
fs.mkdirSync(path.join(root, 'private'), { recursive: true });

const sh = (args, opts = {}) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
const { bundleApp } = await import('../bundler/bundle.mjs');

// The old install: each built-in app as it was at oldRef, with its bundle.
for (const id of ids) {
  const rel = `apps-default/${id}`;
  if (!sh(['ls-tree', '--name-only', oldRef, '--', rel]).trim()) continue;
  const dest = path.join(root, 'apps', id);
  fs.mkdirSync(dest, { recursive: true });
  const tar = path.join(root, `${id}.tar`);
  sh(['archive', '-o', tar, oldRef, rel]);
  execFileSync('tar', ['-xf', tar, '-C', dest, '--strip-components=2']);
  fs.rmSync(tar);
  await bundleApp(dest);
}
if (merge) fs.appendFileSync(path.join(root, 'apps', 'home', 'index.tsx'), '\n// the owner asked for this line\n');
execFileSync('git', ['init', '-q'], { cwd: path.join(root, 'apps') });
execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: path.join(root, 'apps') });
execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'old install'], { cwd: path.join(root, 'apps') });

// This APK's copies, staged the way DefaultApps.kt does it (dist included, versions.json last).
const versions = {};
for (const id of ids) {
  const src = path.join(repo, 'apps-default', id);
  const dest = path.join(root, '.shipped', id);
  fs.cpSync(src, dest, { recursive: true, filter: (p) => !p.includes(`${path.sep}node_modules`) });
  await bundleApp(dest);
  versions[id] = appVersion(src, repo, `apps-default/${id}`);
}
fs.writeFileSync(path.join(root, '.shipped', 'versions.json'), JSON.stringify(versions));
// The previous APK already ran once here.
fs.writeFileSync(path.join(root, 'private', 'after-update.json'), JSON.stringify({ key: 'apk:249:1', version: '249', apps: {} }));

const env = {
  ...process.env,
  HATCH_ROOT: root,
  HATCH_TOKEN_FILE: tokenFile,
  HATCH_PORT: String(port),
  HATCH_PRIVATE: path.join(root, 'private'),
  HATCH_DATA_FILE: path.join(root, 'private-collections.json'),
  HATCH_APK_VERSION: '258',
  HATCH_APK_STAMP: '2',
  HATCH_RENDER_WAIT_MS: '1500',
  HATCH_REVIEW: 'off',
  CLAUDE_CONFIG_DIR: path.join(root, 'claude-config'),
  HATCH_CLAUDE: JSON.stringify(['node', path.join(here, 'fake-claude.mjs')]),
  FAKE_PROMPTS: path.join(root, 'prompts.jsonl'),
};
const [cmd, ...args] = process.env.HATCHD_CMD ? JSON.parse(process.env.HATCHD_CMD) : ['node', path.join(here, '..', 'src', 'index.mjs')];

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
