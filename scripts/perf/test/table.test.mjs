import { afterAll, expect, setDefaultTimeout, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entries, parts } from '../apk-size.mjs';
import { frameDelta, frameRow } from '../parse.mjs';

setDefaultTimeout(60_000); // each test starts hundreds of small processes
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-table-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const here = import.meta.dirname;
const adb = path.join(dir, 'adb');
fs.writeFileSync(adb, `#!/bin/sh\nexec bun ${JSON.stringify(path.join(here, 'fake-adb.mjs'))} "$@"\n`, { mode: 0o755 });

let n = 0;
function table(args, env = {}) {
  const log = path.join(dir, `log-${n++}`);
  const json = path.join(dir, `out-${n}.json`);
  fs.writeFileSync(log, '');
  const r = spawnSync('bun', [path.join(here, '../table.mjs'), '--serial', 'X', '--runs', '2', '--window', '1', '--json', json, ...args], { encoding: 'utf8', env: { ...process.env, ADB: adb, FAKE_ADB_LOG: log, PERF_TEST_SPEED: '1000', ...env } });
  return { ...r, commands: fs.readFileSync(log, 'utf8'), json, data: fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, 'utf8')) : null };
}
const row = (r, what) => r.data.rows.find((x) => x.what === what);
const PRIVATE = /secret|bank|SecretThing/;
const TOUCHES = /^(am |input |pm (?!path)|rm |logcat -c|settings|.*\breset\b)/m;

test('only reads by default, and says what each process is', () => {
  const r = table(['--journal']);
  expect(r.status).toBe(0);
  expect(r.commands).not.toMatch(TOUCHES);
  expect(row(r, 'All of Hatch, PSS').median).toBe(678.7); // 695,000 KiB
  expect(row(r, 'bun (hatchd), PSS').median).toBe(58.6);
  expect(row(r, 'bun (Claude tools), PSS').median).toBe(48.8);
  expect(row(r, 'main: in swap').median).toBe(253.9);
  expect(row(r, 'main: number of views').median).toBe(1255);
  expect(row(r, 'main: GPU caches').median).toBe(50);
  expect(row(r, 'Doing nothing: main CPU').median).toBeGreaterThan(0);
  expect(row(r, 'Doing nothing: frames drawn').median).toBeGreaterThan(0);
  expect(row(r, 'Journal: a change, claude').median).toBe(50000);
  expect(r.data.start.front).toBe('home');
});

test('no app name, window title or journal text leaves the phone', () => {
  const r = table(['--journal', '--drive', '--apps', 'secretapp', '--opens', '2']);
  expect(r.status).toBe(0);
  expect(r.stdout + r.stderr + JSON.stringify(r.data)).not.toMatch(PRIVATE);
  expect(row(r, 'app 1: first open').median).toBe(1020);
  expect(row(r, 'app 1: first draw held').median).toBe(180);
  expect(row(r, 'Drawer scroll: frame p50').median).toBe(5);
});

test('driving stops when something else is in front', () => {
  const r = table(['--drive', '--apps', 'water'], { FAKE_ADB_FRONT: 'com.secret.bank/.Main' });
  expect(r.status).toBe(1);
  expect(r.commands).not.toMatch(/^(am|input) /m);
  expect(r.stdout + r.stderr).not.toMatch(PRIVATE);
});

test('Hatch is never stopped while a change is running', () => {
  expect(table(['--cold', '1'], { FAKE_ADB_TURN: '1' }).commands).not.toMatch(/force-stop/);
  const r = table(['--cold', '1']);
  expect(r.commands).toMatch(/force-stop dev\.hatch/);
  expect(row(r, 'Home, cold: first full frame').median).toBe(900);
});

test('names from the command line cannot reach the shell', () => {
  expect(table(['--drive', '--apps', 'a;rm -rf /']).status).toBe(2);
  expect(table(['--package', 'dev.hatch;ls']).status).toBe(2);
});

test('comparing two tables says when they do not compare', () => {
  const a = table([]);
  const b = table([], { FAKE_ADB_FRONT: 'dev.hatch/dev.hatch.runtime.MiniAppActivity' });
  const r = spawnSync('bun', [path.join(here, '../table.mjs'), '--compare', a.json, b.json], { encoding: 'utf8' });
  expect(r.status).toBe(0);
  expect(r.stdout).toMatch(/Different states/);
  expect(r.stdout).toMatch(/\| All of Hatch, PSS, MiB \| 678\.7 \(678\.7\) \| 678\.7 \(678\.7\) \| 0 \|/);
});

test('frames between two reads', () => {
  const d = frameDelta({ frames: 10, janky: 1, histogram: { 5: 9, 40: 1 } }, { frames: 20, janky: 3, histogram: { 5: 17, 40: 3 } });
  expect(frameRow([d, null])).toEqual({ frames: 10, jankyPct: 20, p50: 5, p90: 40, p99: 40, worst: 40 });
  expect(frameDelta({ frames: 10, janky: 0, histogram: {} }, { frames: 2, janky: 0, histogram: {} })).toBeNull(); // Hatch restarted in between
});

test('an APK is counted by part', () => {
  const at = path.join(dir, 'apk');
  fs.mkdirSync(path.join(at, 'lib/arm64-v8a'), { recursive: true });
  fs.writeFileSync(path.join(at, 'lib/arm64-v8a/liba.so'), Buffer.alloc(5000));
  fs.writeFileSync(path.join(at, 'classes2.dex'), Buffer.alloc(300));
  spawnSync('zip', ['-qr', 'a.apk', 'lib', 'classes2.dex'], { cwd: at });
  const p = parts(entries(fs.readFileSync(path.join(at, 'a.apk'))));
  expect(p['native libraries'].raw).toBe(5000);
  expect(p['native libraries'].packed).toBeLessThan(5000);
  expect(p['classes (dex)'].raw).toBe(300);
});

test('the glass is measured state by state, and the screen rate is put back', () => {
  const log = path.join(dir, 'glass-log');
  const run = (args, env = {}) => {
    fs.writeFileSync(log, '');
    return spawnSync('bun', [path.join(here, '../glass.mjs'), '--serial', 'X', '--times', '2', ...args], { encoding: 'utf8', env: { ...process.env, ADB: adb, FAKE_ADB_LOG: log, PERF_TEST_SPEED: '1000', ...env } });
  };
  const r = run(['--look', 'frost', '--hz', '60']);
  expect(r.stderr).toBe('');
  expect(r.stdout).toMatch(/frost, screen at 120 Hz \(asked 60\)/);
  expect(r.stdout).toMatch(/\| opening \| \d+ \| 5 \|.*\| 2 \|/); // 20 ms of GPU for ten frames
  expect(r.stdout).toMatch(/something keeps drawing/);
  expect(fs.readFileSync(log, 'utf8').trim().split('\n').filter((l) => l.startsWith('settings put')).at(-1)).toBe('settings put system min_refresh_rate 120.0');
  const other = run(['--look', 'frost'], { FAKE_ADB_FRONT: 'com.secret.bank/.Main' });
  expect(other.status).toBe(1);
  expect(fs.readFileSync(log, 'utf8')).not.toMatch(/^input (tap|swipe|motionevent)/m);
  expect(run(['--look', 'a;ls']).status).toBe(2);
});
