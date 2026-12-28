#!/usr/bin/env node
// What makes a change quick (design/INSTANT.md), and that quick is never untrue: the change is
// on screen while Claude still writes its reply only after every check, nothing is Done before
// the turn ends, Stop and failures put it back; and a knob is turned at once, with Undo.
// The real hatchd, fake claude, and this script as the phone.
//
//   node hatchd/test/instant.mjs     about 40 s
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { journalProblems } from './journalCheck.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-instant-'));
const port = 7650 + Math.floor(Math.random() * 200);
fs.writeFileSync(path.join(root, 'private-token'), 'test-token');
const types = process.env.HATCH_TYPES || path.join(root, 'types.json');
if (!process.env.HATCH_TYPES) execFileSync(process.execPath, [path.join(here, '..', 'types', 'build-pack.mjs'), types], { stdio: 'ignore' });
const appsDir = path.join(root, 'apps');
const ID = 'tiles';
const dir = path.join(appsDir, ID);
const SRC = `import { Screen, Text } from '@hatch/kit';\nimport knobs from './knobs.json';\nexport default function App() {\n  if (knobs.size.value === 48) throw new Error('no 48');\n  return <Screen><Text>{knobs.title.value + knobs.size.value}</Text></Screen>;\n}\n`;
const SPEC = { title: { label: 'Title', say: ['title'], type: 'text', value: 'Tiles' }, size: { label: 'Tile size', say: ['tiles'], type: 'number', min: 40, max: 80, step: 8, value: 64 } };
fs.mkdirSync(path.join(dir, '.hatch'), { recursive: true });
fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ id: ID, name: 'Tiles', entry: 'index.tsx', origin: 'local' }, null, 2));
fs.writeFileSync(path.join(dir, 'index.tsx'), SRC);
fs.writeFileSync(path.join(dir, 'knobs.json'), JSON.stringify(SPEC, null, 2));
const home = path.join(appsDir, 'home');
fs.cpSync(path.join(here, '../../apps-default/home'), home, { recursive: true, filter: (p) => !/node_modules|dist/.test(p) });
const LAYOUT = { version: 1, grid: { columns: 4, rows: 5, iconSize: 56, labels: true, shape: 'system', themedIcons: false, iconPack: null }, dock: [null], pages: [{ items: [] }], glance: true, addNewApps: true, hidden: [], known: [] };
const layoutFile = path.join(home, 'layout.json');
fs.writeFileSync(layoutFile, JSON.stringify(LAYOUT, null, 2) + '\n');
fs.mkdirSync(path.join(root, 'private'));
fs.writeFileSync(path.join(root, 'private', 'own-apps.json'), JSON.stringify({ v: 1, ids: [ID, 'home'] }));
fs.writeFileSync(path.join(root, 'private', 'after-update.json'), JSON.stringify({ key: 'apk:500:1', version: '500', apps: {} })); // no update to check after

const daemon = spawn('node', [path.join(here, '..', 'src', 'index.mjs')], {
  env: {
    ...process.env, HATCH_ROOT: root, HATCH_STRICT: '1', HATCH_APK_VERSION: '500', HATCH_APK_STAMP: '1', HATCH_TOKEN_FILE: path.join(root, 'private-token'), HATCH_PORT: String(port), HATCH_RENDER_WAIT_MS: '1500',
    HATCH_DATA_FILE: path.join(root, 'private-collections.json'), HATCH_PRIVATE: path.join(root, 'private'), HATCH_TYPES: types, HATCH_REVIEW: 'off', HATCH_AFTER_UPDATE_WAIT_MS: '0',
    HATCH_CLAUDE: JSON.stringify(['node', path.join(here, 'fake-claude.mjs')]), FAKE_PROMPTS: path.join(root, 'prompts.jsonl'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
for (const s of [daemon.stdout, daemon.stderr]) s.on('data', (d) => (log += d));
let failures = 0;
const ok = (c, what) => {
  console.log(`${c ? 'PASS' : 'FAIL'} ${what}`);
  if (!c) failures++;
};
const msgs = [];
let ws;
let refuse = null; // (code) => error text: a build the phone could not show
const send = (m) => ws.send(JSON.stringify(m));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await new Promise((resolve, reject) => {
  const tryIt = (left) => {
    ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => send({ type: 'hello', token: 'test-token', caps: {} }));
    ws.on('message', (d) => {
      const m = { ...JSON.parse(String(d)), at: performance.now() };
      if (m.type === 'bundled') {
        m.code = fs.readFileSync(path.join(appsDir, m.appId, 'dist', 'app.js'), 'utf8');
        const error = refuse?.(m.code);
        setTimeout(() => send({ type: 'rendered', appId: m.appId, ok: !error, error, seq: m.seq }), 50);
      }
      msgs.push(m);
      if ((m.type === 'hello' && !m.startup) || (m.type === 'startup' && m.step === null)) resolve();
    });
    ws.on('error', () => (left > 0 ? setTimeout(() => tryIt(left - 1), 200) : reject(new Error(`no hatchd: ${log.slice(-800)}`))));
  };
  tryIt(50);
});
const until = async (pred, ms = 30000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(15)) {
    const m = msgs.find(pred);
    if (m) return m;
  }
  throw new Error(`timed out waiting for ${pred}\n${log.slice(-1500)}`);
};
let n = 0;
async function ask(text, appId, extra = {}) {
  const requestId = `i${++n}`;
  const from = msgs.length;
  const t0 = performance.now();
  send({ type: 'prompt', appId, text, requestId, ...extra });
  const end = await until((m) => m.requestId === requestId && ['done', 'error', 'needs'].includes(m.type));
  const builds = msgs.slice(from).filter((m) => m.type === 'bundled' && m.appId === (appId ?? 'home'));
  return { requestId, end, ms: Math.round(end.at - t0), builds, all: msgs.slice(from) };
}
const git = (...a) => execFileSync('git', ['-C', appsDir, ...a], { encoding: 'utf8' }).trim();
const src = (f = 'index.tsx') => fs.readFileSync(path.join(dir, f), 'utf8');
const prompts = () => (fs.existsSync(path.join(root, 'prompts.jsonl')) ? fs.readFileSync(path.join(root, 'prompts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

try {
  send({ type: 'open', appId: ID });
  send({ type: 'open', appId: 'home' });
  await ask('start', ID); // so everything is in history
  fs.writeFileSync(path.join(dir, 'index.tsx'), SRC);
  await until((m) => m.type === 'bundled' && m.appId === ID && m.code.includes('no 48'));

  // ---- knobs ----
  let asked = prompts().length;
  let r = await ask('Make the tiles bigger', ID);
  ok(r.end.type === 'done' && r.end.commit && r.end.style === 'dispatch' && r.end.line === 'Tile size: bigger', `a knob: "${r.end.line}", ${r.ms} ms, on screen after ${Math.round(r.builds[0]?.at - r.end.at + r.ms)} ms`);
  ok(JSON.parse(src('knobs.json')).size.value === 72 && r.builds.length === 1 && /72/.test(r.builds[0].code), 'the value, and one build with it');
  ok(prompts().length === asked, 'Claude was not asked');
  ok(git('show', '--name-only', '--format=%s', 'HEAD') === `Make the tiles bigger\n\n${ID}/knobs.json`, 'one change in history, only that file');
  send({ type: 'restore', appId: ID, commit: `${r.end.commit}^`, requestId: 'u1' });
  await until((m) => m.type === 'restored' && m.requestId === 'u1');
  ok(JSON.parse(src('knobs.json')).size.value === 64, 'Undo takes it back');
  refuse = (code) => (/value: 56|"value": 56/.test(code) ? 'boom' : null);
  r = await ask('Make the tiles smaller', ID);
  refuse = null;
  ok(r.end.type === 'done' && JSON.parse(src('knobs.json')).size.value === 64 && prompts().length === asked + 1, 'a value the app cannot show goes back, and Claude gets the words');
  const failed = fs.readFileSync(path.join(root, 'logs', 'journal.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((l) => l.kind === 'knob' && l.outcome === 'failed');
  ok(failed?.code === 'not-turned' && /boom/.test(failed.reason), 'and the journal says why');
  fs.writeFileSync(path.join(dir, 'index.tsx'), SRC);

  // Home: the layout the person dragged is kept apart from the knob, so Undo gives it back.
  fs.writeFileSync(layoutFile, JSON.stringify({ ...LAYOUT, hidden: ['dragged'] }, null, 2) + '\n');
  asked = prompts().length;
  r = await ask('hide the names under the icons', null);
  let now = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
  ok(r.end.commit && now.grid.labels === false && now.hidden[0] === 'dragged' && r.end.line === 'Names under icons: off', `home's layout through the same knobs (${r.end.line}, ${r.ms} ms, ${JSON.stringify(r.end.phases)})`);
  send({ type: 'restore', appId: 'home', commit: `${r.end.commit}^`, requestId: 'u2' });
  await until((m) => m.type === 'restored' && m.requestId === 'u2');
  now = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
  ok(now.grid.labels === true && now.hidden[0] === 'dragged', 'Undo brings the names back and keeps what was dragged');

  r = await ask('make the bar smaller', null);
  ok(r.end.commit && JSON.parse(fs.readFileSync(path.join(home, 'ui.json'), 'utf8')).bar.size === 0.85 && r.builds.at(-1).ms === 0, `a file home only reads needs no build (${r.ms} ms, ${JSON.stringify(r.end.phases)})`);

  // The look of every app.
  r = await ask('dark mode', ID);
  ok(r.end.appId === 'theme' && r.end.theme.mode === 'dark' && r.end.line === 'Every app: dark' && JSON.parse(fs.readFileSync(path.join(root, 'theme.json'), 'utf8')).mode === 'dark', `the shared look (${r.ms} ms)`);
  send({ type: 'restore', appId: 'theme', commit: `${r.end.commit}^`, requestId: 'u3' });
  ok(!(await until((m) => m.type === 'restored' && m.requestId === 'u3')).theme.mode, 'its Undo too');
  ok(prompts().length === asked, 'none of these asked Claude');
  r = await ask('make the tiles bigger', ID, { target: { label: 'Title', component: 'Text' } });
  ok(prompts().length === asked + 1, 'pointing at something is for Claude');

  // ---- shown while Claude still writes ----
  r = await ask('EARLY[plain]', ID);
  const shown = r.builds.find((b) => b.code.includes('early plain'));
  const replied = (x) => x.all.find((m) => m.type === 'text' && m.requestId === x.requestId && /Here it is/.test(m.delta)).at;
  ok(r.end.type === 'done' && shown?.at < replied(r) && r.builds.length === 1, `on screen ${Math.round(r.end.at - shown?.at)} ms before the turn ends, built once`);
  ok(r.end.commit && r.end.answer === 'Here it is.' && git('log', '-1', '--format=%b').includes('Hatch-Summary: Early plain'), 'one Done, with the reply and the summary');
  ok(Object.values(r.end.phases).reduce((a, b) => a + b, 0) === r.end.ms, 'the phases still add up');
  r = await ask('EARLY[more]', ID);
  ok(r.end.type === 'done' && src().includes('late more') && r.builds.at(-1).code.includes('late more'), 'more edits after all: checked again, and that is what is there');
  r = await ask('EARLY[two]', ID);
  ok(r.builds.length === 1 && r.builds[0].at > replied(r), 'without the line nothing is shown before Claude is done');
  r = await ask('EARLY[broken]', ID);
  ok(r.end.type === 'done' && r.end.rounds === 1 && r.builds.every((b) => !b.code.includes('early broken')), 'a change that does not build is never on screen; the fix round is as always');
  r = await ask('EARLY[gone]', ID);
  ok(r.end.type === 'done' && r.end.commit && src().includes('early gone') && r.end.answer === 'Early gone.', `the reply never came: the checked change stays (${r.end.type} ${r.end.detail ?? ''})`);
  const before = src();
  const stopId = `i${++n}`;
  let from = msgs.length;
  send({ type: 'prompt', appId: ID, text: 'EARLY[stopped]', requestId: stopId });
  await until((m) => msgs.indexOf(m) >= from && m.type === 'bundled' && m.code.includes('early stopped'));
  send({ type: 'cancel', requestId: stopId });
  const stop = await until((m) => m.requestId === stopId && m.type === 'done');
  await until((m) => msgs.indexOf(m) >= from && m.type === 'bundled' && !m.code.includes('early stopped'));
  ok(stop.stopped && !stop.commit && src() === before && !fs.readFileSync(path.join(dir, 'dist', 'app.js'), 'utf8').includes('early stopped'), 'Stop after it was shown puts it back, on screen too');

  // ---- a new app fills in ----
  r = await ask('FILL_IN', null);
  const fills = r.all.filter((m) => m.type === 'bundled' && m.appId === 'filled').map((m) => ['first screen', 'second step', 'whole app'].find((w) => m.code.includes(w)) ?? 'other');
  ok(r.end.type === 'done' && JSON.stringify(fills) === JSON.stringify(['first screen', 'second step', 'whole app']), `a new app made on home: ${fills.join(', then ')}; the step with a type error stayed off the screen`);
  const readies = r.all.filter((m) => m.type === 'appReady');
  ok(readies.length === 1 && readies[0].appId === 'filled' && r.all.indexOf(readies[0]) < r.all.findIndex((m) => m.type === 'bundled' && m.code.includes('second step')), 'it opens once, with its first screen');
  ok(r.end.created?.[0] === 'filled' && r.end.commit, 'one Done and one change in history, at the end');

  // ---- what Claude is given ----
  const given = prompts().filter((p) => p.cwd === ID && p.given);
  ok(/The files of this app, whole/.test(given[0].given) && given[0].given.includes(`name="index.tsx"`), 'the first request of a conversation carries the files');
  send({ type: 'newConversation', appId: ID });
  await sleep(200);
  await ask('one', ID);
  await ask('two', ID);
  const [one, two] = prompts().slice(-2);
  ok(one.given?.includes('name="index.tsx"') && !two.given, 'a new conversation gets them again, the next request does not');
  fs.writeFileSync(path.join(dir, 'other.ts'), 'export const x = 1;\n');
  await ask('make the tiles bigger', ID);
  await ask('three', ID);
  const three = prompts().at(-1).given ?? '';
  ok(/changed since your last turn/.test(three) && three.includes('other.ts') && three.includes('name="knobs.json"') && !three.includes('name="index.tsx"'), 'then only what changed without Claude, a turned knob too');
  // From someone else: nothing of it goes in as the person's words.
  fs.cpSync(dir, path.join(appsDir, 'gift'), { recursive: true, filter: (p) => !/\.hatch|dist/.test(p) });
  fs.writeFileSync(path.join(appsDir, 'gift', 'app.json'), JSON.stringify({ id: 'gift', name: 'Gift', entry: 'index.tsx', origin: 'received' }));
  asked = prompts().length;
  await ask('make the tiles smaller', 'gift');
  ok(prompts().length === asked + 1 && !prompts().at(-1).given, "an app from someone else: no knobs, and its files are not in Claude's request");

  await sleep(300);
  const { lines, bad } = journalProblems(root, msgs);
  ok(lines.length > 0 && !bad.length, `the journal's ${lines.length} lines are whole ${bad.slice(0, 5).join('\n')}`);
} catch (e) {
  ok(false, String(e?.stack || e));
} finally {
  ws.close();
  daemon.kill('SIGTERM');
}
if (failures) console.log(log.slice(-3000));
console.log(failures ? `${failures} failed` : 'all passed');
fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(failures ? 1 : 0);
