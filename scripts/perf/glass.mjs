#!/usr/bin/env bun
// What the glass bar costs on a phone, over adb, one state at a time:
//
//   bun scripts/perf/glass.mjs --serial DEVICE --look frost [--hz 60,120] [--times 10] [--window 20] [--json FILE]
//
// --look is only a label: first ask Hatch for the look (bar.material in home's ui.json), then run
// this once for each: solid and frost.
// It presses the bar, opens and leaves it, brings up the list of apps and swipes home's pages; it types nothing. It stops when
// something other than Hatch's home is in front. --hz sets the screen's rate and puts it back.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { frameDelta, frameRow, gfxinfo, gpuBusyMs, meminfo } from './parse.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const serial = arg('serial');
const look = arg('look');
const pkg = arg('package', 'dev.hatch');
const rates = arg('hz', '').split(',').filter(Boolean).map(Number);
const times = Number(arg('times', '10'));
const windowS = Number(arg('window', '20'));
if (!/^[\w.:-]+$/.test(serial ?? '') || !/^[a-z-]+$/.test(look ?? '') || !/^[A-Za-z][\w.]+$/.test(pkg) || !rates.every((r) => r >= 30 && r <= 240) || !(times > 0) || !(windowS > 0)) {
  console.error('usage: glass.mjs --serial DEVICE --look LABEL [--hz 60,120] [--times 10] [--window 20] [--json FILE]');
  process.exit(2);
}

const sh = (cmd) => execFileSync(process.env.ADB || 'adb', ['-s', serial, 'shell', cmd], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
const SPEED = Number(process.env.PERF_TEST_SPEED || 1); // tests only: shortens every wait
const sleep = (s) => new Promise((r) => setTimeout(r, (s * 1000) / SPEED));
const uid = Number(/(?:userId|appId)=(\d+)/.exec(sh(`dumpsys package ${pkg}`))?.[1]);
const read = () => ({ frames: gfxinfo(sh(`dumpsys gfxinfo ${pkg}`)), gpu: gpuBusyMs(sh('dumpsys gpu --gpuwork'), uid) });
const [W, H] = /(\d+)x(\d+)\s*$/.exec(sh('wm size').trim()).slice(1).map(Number);
const bar = `${Math.round(W * 0.36)} ${Math.round(H * 0.932)}`;

function onHome() {
  if (!new RegExp(`mCurrentFocus=.* ${pkg.replaceAll('.', '\\.')}/\\S*Home`).test(sh('dumpsys window | grep mCurrentFocus'))) throw new Error("Hatch's home is not in front, so nothing more was touched.");
}
const goHome = async () => (sh('input keyevent KEYCODE_HOME'), await sleep(2));

/** Frames and GPU time of `act`, done `n` times. `before` and `after` are not counted. */
async function measure(n, act, before, after) {
  const deltas = [];
  let gpu = 0;
  const from = Date.now();
  for (let i = 0; i < n; i++) {
    await before?.();
    onHome();
    const a = read();
    await act();
    const b = read();
    deltas.push(frameDelta(a.frames, b.frames));
    gpu = gpu == null || a.gpu == null || b.gpu == null ? null : gpu + b.gpu - a.gpu;
    await after?.();
  }
  const row = frameRow(deltas);
  return { ...row, gpuMsPerFrame: gpu == null || !row.frames ? null : Math.round((100 * gpu) / row.frames) / 100, seconds: Math.round((Date.now() - from) / 1000) };
}

async function states() {
  const out = {};
  await goHome();
  await sleep(3);
  out['at rest'] = await measure(1, () => sleep(windowS));
  // Cancelled before a hold would start to listen, so it neither opens the bar nor uses the microphone.
  out.pressed = await measure(times, async () => (sh(`input motionevent DOWN ${bar}; sleep 0.15; input motionevent CANCEL ${bar}`), await sleep(0.8)));
  out.opening = await measure(times, async () => (sh(`input tap ${bar}`), await sleep(1)), goHome);
  out.closing = await measure(times, goHome, async () => (await goHome(), sh(`input tap ${bar}`), await sleep(1.5)));
  out['open, nothing typed'] = await measure(1, () => sleep(windowS), async () => (sh(`input tap ${bar}`), await sleep(2)), goHome);
  // The whole list: thrown up from the middle of home, scrolled, and pulled down again.
  const x = Math.round(W * 0.46);
  const swipe = (from, to, ms) => sh(`input swipe ${x} ${Math.round(H * from)} ${x} ${Math.round(H * to)} ${ms}`);
  out['list, up'] = await measure(times, async () => (swipe(0.56, 0.21, 150), await sleep(1)), null, goHome);
  out['list, slow finger'] = await measure(times, async () => (swipe(0.75, 0.15, 900), await sleep(1)), null, goHome);
  out['list, scrolled'] = await measure(times, async () => (swipe(0.7, 0.3, 200), await sleep(0.7), swipe(0.3, 0.7, 200), await sleep(0.7)), async () => (swipe(0.56, 0.21, 150), await sleep(1)), goHome);
  out['list, down'] = await measure(times, async () => (swipe(0.2, 0.7, 200), await sleep(1)), async () => (swipe(0.56, 0.21, 150), await sleep(1)), goHome);
  const y = Math.round(H * 0.6);
  const [l, r] = [Math.round(W * 0.2), Math.round(W * 0.8)];
  out['turning pages'] = await measure(times, async () => (sh(`input swipe ${r} ${y} ${l} ${y} 200`), await sleep(1), sh(`input swipe ${l} ${y} ${r} ${y} 200`), await sleep(1)));
  return out;
}

const KEYS = ['peak_refresh_rate', 'min_refresh_rate'];
const saved = rates.length ? KEYS.map((k) => [k, sh(`settings get system ${k}`).trim()]) : [];
const result = { look, runs: [] };
try {
  for (const hz of rates.length ? rates : [null]) {
    if (hz) for (const k of KEYS) sh(`settings put system ${k} ${hz}`);
    await sleep(2);
    // What the screen really does: phones may ignore the setting.
    const real = Number(/(?:mActiveRenderFrameRate|renderFrameRate)[= ]([\d.]+)/.exec(sh('dumpsys display'))?.[1] ?? NaN);
    result.runs.push({ asked: hz, screenHz: Number.isNaN(real) ? null : Math.round(real), states: await states() });
  }
} finally {
  for (const [k, v] of saved) sh(v && v !== 'null' ? `settings put system ${k} ${v}` : `settings delete system ${k}`);
}
const pid = sh(`pidof ${pkg}`).trim().split(' ')[0];
const m = pid ? meminfo(sh(`dumpsys meminfo ${pid}`)) : null;
result.memoryKib = m && { pss: m.pss, graphics: m.graphics, native: m.native, bitmaps: m.bitmapsKib };

if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify(result, null, 2));
const cell = (v) => v ?? '-';
for (const run of result.runs) {
  console.log(`\n${look}, screen at ${cell(run.screenHz)} Hz${run.asked ? ` (asked ${run.asked})` : ''}`);
  console.log('| State | Frames | p50 ms | p90 ms | p99 ms | Janky % | GPU ms a frame |\n|---|---|---|---|---|---|---|');
  for (const [k, r] of Object.entries(run.states)) console.log(`| ${k} | ${r.frames} | ${cell(r.p50)} | ${cell(r.p90)} | ${cell(r.p99)} | ${cell(r.jankyPct)} | ${cell(r.gpuMsPerFrame)} |`);
  const still = run.states['at rest'].frames;
  console.log(still ? `At rest: ${still} frames in ${windowS} s. It should be none: something keeps drawing.` : 'At rest: nothing drawn.');
}
if (m) console.log(`\nMemory of Hatch's process, KiB: ${Object.entries(result.memoryKib).map(([k, v]) => `${k} ${cell(v)}`).join(', ')}`);
