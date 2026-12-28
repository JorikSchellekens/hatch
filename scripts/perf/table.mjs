#!/usr/bin/env bun
// Everything Hatch costs on a phone, as one table, over adb:
//
//   bun scripts/perf/table.mjs --serial DEVICE [--runs 3] [--window 20] [--json out.json]
//   bun scripts/perf/table.mjs --serial DEVICE --drive --apps water,budget [--opens 5]
//   bun scripts/perf/table.mjs --compare before.json after.json
//
// By default it only reads: nothing is written, cleared, started, stopped or touched on the
// phone, and the numbers are for the state it is in (the table says which: what is in front,
// screen, heat). Two flags do more:
//   --drive   opens the apps named in --apps, presses Back and Home, and swipes the drawer.
//             It stops as soon as something other than Hatch is in front.
//   --cold N  stops Hatch N times and times home coming back. Not while a change is running.
//   --journal also reads the times in /sdcard/Hatch/logs/journal.jsonl.
// The output has numbers and process roles only: apps are "app 1", "app 2" in the order given.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { at, cpuTicks, diskstats, frameDelta, frameRow, gfxinfo, journalTimes, median, meminfo, openTimes, processes, pssByPid, wakeLocks } from './parse.mjs';

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const arg = (name, fallback) => (has(name) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const usage = () => {
  console.error('usage: table.mjs --serial DEVICE [--runs 3] [--window 20] [--json FILE] [--drive --apps a,b [--opens 5]] [--cold N] [--journal] | --compare BEFORE.json AFTER.json');
  process.exit(2);
};

if (has('compare')) {
  const [a, b] = argv.slice(argv.indexOf('--compare') + 1, argv.indexOf('--compare') + 3).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  if (!a || !b) usage();
  console.log(compare(a, b));
  process.exit(0);
}

const serial = arg('serial');
const pkg = arg('package', 'dev.hatch');
const runs = Number(arg('runs', '3'));
const windowS = Number(arg('window', '20'));
const opens = Number(arg('opens', '5'));
const cold = Number(arg('cold', '0'));
const apps = arg('apps', '').split(',').filter(Boolean);
const out = arg('json');
if (!serial || !/^[\w.:-]+$/.test(serial) || !/^[A-Za-z][\w.]+$/.test(pkg) || !apps.every((a) => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(a)) || ![runs, windowS, opens].every((n) => n > 0) || !(cold >= 0)) usage();
if (has('drive') && !apps.length) usage();

const sh = (cmd) => {
  try {
    return execFileSync(process.env.ADB || 'adb', ['-s', serial, 'shell', cmd], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    throw new Error(`The phone did not answer: ${cmd.split(' ').slice(0, 2).join(' ')}`); // never the app's id
  }
};
const quiet = (cmd) => {
  try {
    return sh(cmd);
  } catch {
    return '';
  }
};
const SPEED = Number(process.env.PERF_TEST_SPEED || 1); // tests only: shortens every wait
const sleep = (s) => new Promise((r) => setTimeout(r, (s * 1000) / SPEED));
const first = (text, re) => re.exec(text)?.[1] ?? null;
const ticksPerS = Number(quiet('getconf CLK_TCK')) || 100;
const ps = () => processes(sh('ps -A -o PID,PPID,USER,RSS,NAME'), pkg);
const gfx = () => gfxinfo(sh(`dumpsys gfxinfo ${pkg}`));

/** What is in front, as a kind and never a name. */
function front() {
  const f = first(quiet('dumpsys window | grep mCurrentFocus'), /mCurrentFocus=Window\{\S+ \S+ ([^}]+)\}/) ?? '';
  if (!f.startsWith(`${pkg}/`)) return 'not Hatch';
  return /MiniApp/.test(f) ? 'a mini-app' : /Home/.test(f) ? 'home' : 'Hatch';
}

function conditions() {
  const battery = quiet('dumpsys battery');
  const mem = quiet('cat /proc/meminfo');
  const mib = (key) => Math.round(Number(first(mem, new RegExp(`${key}:\\s+(\\d+)`))) / 1024);
  return {
    front: front(),
    screenOn: /mWakefulness=Awake/.test(quiet('dumpsys power | grep mWakefulness=')),
    batteryC: Number(first(battery, /^\s*temperature: (\d+)/m)) / 10,
    batteryPct: Number(first(battery, /^\s*level: (\d+)/m)),
    charging: /powered: true/.test(battery),
    thermal: Number(first(quiet('dumpsys thermalservice | grep "Thermal Status"'), /(\d+)/) ?? NaN),
    ramMib: mib('MemTotal'),
    availableMib: mib('MemAvailable'),
    phoneSwapUsedMib: mib('SwapTotal') - mib('SwapFree'),
  };
}

function device() {
  const p = quiet(`dumpsys package ${pkg}`);
  const size = quiet('wm size');
  const apk = quiet(`pm path ${pkg}`).split('\n').map((l) => l.replace(/^package:/, '').trim()).find((l) => /^\/data\/app\/[\w./=~+-]+\.apk$/.test(l));
  const nativeDir = apk?.replace(/\/[^/]+$/, '/lib');
  const du = (dir) => Number(first(quiet(`du -sk ${dir} 2>/dev/null`), /^(\d+)/) ?? NaN);
  return {
    model: quiet('getprop ro.product.model').trim(),
    android: quiet('getprop ro.build.version.release').trim(),
    build: Number(first(p, /versionCode=(\d+)/)),
    version: first(p, /versionName=(\S+)/),
    compiled: first(quiet(`dumpsys package dexopt | grep -A 3 "\\[${pkg}\\]"`), /status=([\w-]+)/),
    screen: first(size, /Override size: (\S+)/) ?? first(size, /Physical size: (\S+)/),
    // Four bytes a pixel: one full-screen buffer. Windows hold several.
    sizesKib: {
      apk: apk ? Math.round(Number(quiet(`stat -c %s ${apk}`)) / 1024) : null,
      nativeLibs: nativeDir ? du(nativeDir) : null,
      hatchFolder: du('/sdcard/Hatch'),
      history: du('/sdcard/Hatch/apps/.git'),
      logs: du('/sdcard/Hatch/logs'),
    },
    reported: diskstats(quiet('dumpsys diskstats'), pkg),
  };
}

/** Memory by process. Asking makes the processes do some work, so never inside a timed window. */
function memory() {
  const list = ps();
  const all = pssByPid(sh('dumpsys meminfo'), list.map((p) => p.pid));
  const main = list.find((p) => p.role === 'main');
  return {
    processes: list.map((p) => ({ role: p.role, rssKib: p.rssKib, pssKib: all[p.pid]?.pss ?? null, swapKib: all[p.pid]?.swap ?? null })),
    main: main ? meminfo(sh(`dumpsys meminfo ${main.pid}`)) : null,
    gpuCacheBytes: gfx().gpuCacheBytes,
    wakeLocks: wakeLocks(quiet('dumpsys power')),
  };
}

/** CPU by process and frames drawn while nobody does anything. */
async function still() {
  const g0 = gfx();
  await sleep(2); // the dump itself costs the app a little
  const read = () => {
    const list = ps();
    const files = list.map((p) => `/proc/${p.pid}/stat`).join(' ');
    const text = quiet(`cat /proc/uptime ${files} 2>/dev/null; true`);
    return { list, up: Number(first(text, /^([\d.]+) /)), ticks: cpuTicks(text) };
  };
  const a = read();
  await sleep(windowS);
  const b = read();
  const seconds = b.up - a.up;
  const byRole = {};
  for (const p of b.list) {
    const t = (b.ticks[p.pid] ?? 0) - (a.ticks[p.pid] ?? 0);
    byRole[p.role] = (byRole[p.role] ?? 0) + (1000 * t) / ticksPerS;
  }
  const f = frameDelta(g0, gfx());
  // CPU ms per minute, so windows of different lengths compare.
  const perMinute = Object.fromEntries(Object.entries(byRole).map(([k, ms]) => [k, Math.round((ms * 60) / seconds)]));
  return { seconds, cpuMsPerMinute: perMinute, framesPerS: f ? Math.round((10 * f.frames) / (seconds + 2)) / 10 : null };
}

const stopIfAway = () => {
  if (front() === 'not Hatch') throw new Error('Something other than Hatch is in front, so nothing more was touched.');
};
const logSince = (t, ...tags) => quiet(`logcat -d -T '${t}' -s ${tags.join(' ')}`);
const now = () => sh("date '+%m-%d %H:%M:%S.000'").trim();

async function drive() {
  const c = conditions();
  if (!c.screenOn || c.front === 'not Hatch') throw new Error('Unlock the phone and go to Hatch home first.');
  const [w, h] = (device().screen ?? '').split('x').map(Number);
  if (!(w > 0 && h > 0)) throw new Error('The screen size is not known');
  const home = async () => {
    sh('input keyevent KEYCODE_HOME');
    await sleep(1.5);
    stopIfAway();
  };
  const swipe = (from, to, ms) => sh(`input swipe ${Math.round(w * 0.46)} ${Math.round(h * from)} ${Math.round(w * 0.46)} ${Math.round(h * to)} ${ms}`);
  const result = { before: memory(), apps: [], drawer: {}, after: null };
  await home();
  for (const app of apps) {
    const frames = [];
    const times = [];
    const back = [];
    for (let i = 0; i < opens; i++) {
      stopIfAway();
      await sleep(1); // a new second, so the log of the open before is not read again
      const t = now();
      const g = gfx();
      sh(`am start -n ${pkg}/.MainActivity -a dev.hatch.OPEN --es id ${app}`);
      await sleep(2);
      stopIfAway();
      const g1 = gfx();
      frames.push(frameDelta(g, g1));
      const o = openTimes(logSince(t, 'HatchOpen', 'ActivityTaskManager'), pkg);
      times.push({ displayed: o.displayed.at(-1) ?? null, held: o.held.at(-1) ?? null, ready: o.ready.at(-1) ?? null });
      await home();
      back.push(frameDelta(g1, gfx()));
    }
    result.apps.push({ opens: times, frames: frameRow(frames), goingHome: frameRow(back) });
  }
  const open = [];
  const scroll = [];
  for (let i = 0; i < opens + 1; i++) {
    await home();
    let g = gfx();
    swipe(0.56, 0.21, 150);
    await sleep(1.5);
    stopIfAway();
    let g1 = gfx();
    open.push(frameDelta(g, g1));
    g = g1;
    for (let k = 0; k < 4; k++) (swipe(0.54, 0.19, 200), await sleep(0.5));
    for (let k = 0; k < 4; k++) (swipe(0.21, 0.54, 200), await sleep(0.5));
    stopIfAway();
    scroll.push(frameDelta(g, gfx()));
  }
  await home();
  result.drawer = { first: frameRow(open.slice(0, 1)), open: frameRow(open.slice(1)), scroll: frameRow(scroll) };
  await sleep(10);
  result.after = memory();
  return result;
}

async function coldStarts() {
  const times = [];
  for (let i = 0; i < cold; i++) {
    if (wakeLocks(quiet('dumpsys power')).includes('hatch:engine')) throw new Error('A change is running: Hatch was not stopped.');
    const t = now();
    sh(`am force-stop ${pkg}`);
    await sleep(3);
    sh('input keyevent KEYCODE_HOME');
    let ms = null;
    for (let n = 0; n < 40 && ms == null; n++) {
      await sleep(0.5);
      const m = [...logSince(t, 'ReactNativeJS').matchAll(/home first full frame (\d+) ms \(/g)].at(-1);
      if (m) ms = +m[1];
    }
    times.push(ms);
    await sleep(20); // engine, data and spare instance are up before the next one
  }
  return times;
}

// ---- the table -------------------------------------------------------------------

const mib = (kib) => (kib == null || Number.isNaN(kib) ? null : Math.round(kib / 102.4) / 10);

/** [what, unit, median, worst, how many reads]. A row without a number says "-", never 0. */
function rows(r) {
  const list = [];
  const add = (what, unit, xs) => {
    const v = xs.filter((x) => x != null && !Number.isNaN(x));
    list.push({ what, unit, median: median(v), worst: at(v, 1), reads: v.length });
  };
  const s = r.device.sizesKib;
  add('APK', 'MiB', [mib(s.apk)]);
  add('Native libraries, unpacked', 'MiB', [mib(s.nativeLibs)]);
  add('Hatch folder', 'MiB', [mib(s.hatchFolder)]);
  add('Change history (git)', 'MiB', [mib(s.history)]);
  add("Hatch's own data, as Android counts it", 'MiB', [r.device.reported ? mib(r.device.reported.data / 1024) : null]);
  const mem = r.runs.map((x) => x.memory);
  const total = (m) => (m.processes.length && m.processes.every((p) => p.pssKib != null) ? mib(m.processes.reduce((n, p) => n + p.pssKib, 0)) : null);
  add('All of Hatch, PSS', 'MiB', mem.map(total));
  add('All of Hatch, RSS (shared pages counted more than once)', 'MiB', mem.map((m) => mib(m.processes.reduce((n, p) => n + p.rssKib, 0))));
  const roles = [...new Set(mem.flatMap((m) => m.processes.map((p) => p.role)))];
  for (const role of roles) {
    const sum = (m, key) => {
      const ps = m.processes.filter((p) => p.role === role);
      return ps.length && ps.every((p) => p[key] != null) ? mib(ps.reduce((n, p) => n + p[key], 0)) : null;
    };
    add(`${role}, PSS`, 'MiB', mem.map((m) => sum(m, 'pssKib')));
    add(`${role}, processes`, '', mem.map((m) => m.processes.filter((p) => p.role === role).length));
  }
  const main = mem.map((m) => m.main).filter(Boolean);
  for (const [what, key] of [['in swap', 'swap'], ['graphics', 'graphics'], ['native heap', 'native'], ['Java heap', 'java'], ['code', 'code'], ['private other', 'other'], ['system (swapped pages land here)', 'system'], ['bitmaps', 'bitmapsKib']]) add(`main: ${what}`, 'MiB', main.map((m) => mib(m[key])));
  for (const [what, key] of [['EGL mtrack', 'eglTrack'], ['GL mtrack', 'glTrack'], ['Gfx dev', 'gfxDev']]) add(`main: graphics, ${what}`, 'MiB', main.map((m) => mib(m.detail[key]?.pss)));
  add('main: GPU caches', 'MiB', mem.map((m) => (m.gpuCacheBytes == null ? null : mib(m.gpuCacheBytes / 1024))));
  for (const [what, key] of [['views', 'views'], ['windows', 'viewRoots'], ['activities', 'activities'], ['bitmaps', 'bitmaps']]) add(`main: number of ${what}`, '', main.map((m) => m[key]));
  const st = r.runs.map((x) => x.still);
  for (const role of [...new Set(st.flatMap((x) => Object.keys(x.cpuMsPerMinute)))]) add(`Doing nothing: ${role} CPU`, 'ms/min', st.map((x) => x.cpuMsPerMinute[role]));
  add('Doing nothing: frames drawn', 'per s', st.map((x) => x.framesPerS));
  add('Wake locks held', '', mem.map((m) => m.wakeLocks.length));
  if (r.cold) add('Home, cold: first full frame', 'ms', r.cold);
  if (r.drive) {
    const frames = (what, f) => {
      for (const [k, unit] of [['p50', 'ms'], ['p90', 'ms'], ['p99', 'ms'], ['worst', 'ms'], ['jankyPct', '%']]) add(`${what}: ${k === 'jankyPct' ? 'janky frames' : `frame ${k}`}`, unit, [f[k]]);
    };
    r.drive.apps.forEach((a, i) => {
      add(`app ${i + 1}: first open`, 'ms', a.opens.slice(0, 1).map((o) => o.displayed));
      add(`app ${i + 1}: opened again`, 'ms', a.opens.slice(1).map((o) => o.displayed));
      add(`app ${i + 1}: first draw held`, 'ms', a.opens.map((o) => o.held));
      frames(`app ${i + 1}`, a.frames);
      frames(`app ${i + 1}, going home`, a.goingHome);
    });
    frames('Drawer, first open', r.drive.drawer.first);
    frames('Drawer, opened again', r.drive.drawer.open);
    frames('Drawer scroll', r.drive.drawer.scroll);
    const grew = (key) => (r.drive.after.main && r.drive.before.main ? mib(r.drive.after.main[key] - r.drive.before.main[key]) : null);
    add('main: PSS added by this', 'MiB', [grew('pss')]);
    add('main: graphics added by this', 'MiB', [grew('graphics')]);
  }
  if (r.journal) {
    add('Journal: engine start-up work', 'ms', r.journal.start);
    add('Journal: after-update check, per app', 'ms', r.journal.check);
    add('Journal: a change, whole', 'ms', r.journal.turn);
    for (const [p, xs] of Object.entries(r.journal.phases)) add(`Journal: a change, ${p}`, 'ms', xs);
  }
  return list;
}

const cell = (v) => (v == null ? '-' : String(v));
function markdown(r) {
  const c = (x) => `${x.front} in front, screen ${x.screenOn ? 'on' : 'off'}, battery ${x.batteryPct}% at ${x.batteryC} C${x.charging ? ', charging' : ''}, thermal status ${x.thermal}, ${x.availableMib} of ${x.ramMib} MiB memory free, phone swap ${x.phoneSwapUsedMib} MiB used`;
  return [
    `${r.device.model}, Android ${r.device.android}, ${r.device.screen}. Hatch build ${r.device.build}, compiled "${r.device.compiled ?? 'unknown'}". ${r.runs.length} reads, ${windowS} s still each.`,
    `Start: ${c(r.start)}.`,
    `End: ${c(r.end)}.`,
    '',
    '| What | Median | Worst | Reads |',
    '|---|---|---|---|',
    ...r.rows.map((x) => `| ${x.what} | ${cell(x.median)}${x.unit && x.median != null ? ` ${x.unit}` : ''} | ${cell(x.worst)} | ${x.reads} |`),
  ].join('\n');
}

function compare(a, b) {
  const state = (r) => `build ${r.device.build}, ${r.start.front} in front, ${r.start.batteryC} to ${r.end.batteryC} C, thermal ${r.start.thermal} to ${r.end.thermal}`;
  const notes = [];
  if (a.device.model !== b.device.model) notes.push('Different phones: do not compare.');
  if (a.start.front !== b.start.front || a.start.screenOn !== b.start.screenOn) notes.push('Different states: memory and idle rows do not compare.');
  if (a.start.thermal !== b.start.thermal || Math.abs(a.start.batteryC - b.start.batteryC) > 2) notes.push('Different heat: times do not compare.');
  const names = [...new Set([...a.rows, ...b.rows].map((x) => x.what))];
  const row = (r, what) => r.rows.find((x) => x.what === what);
  return [
    `Before: ${state(a)}.`,
    `After: ${state(b)}.`,
    ...notes,
    '',
    '| What | Before (worst) | After (worst) | Change |',
    '|---|---|---|---|',
    ...names.map((what) => {
      const [x, y] = [row(a, what), row(b, what)];
      const d = x?.median != null && y?.median != null ? Math.round(10 * (y.median - x.median)) / 10 : null;
      const show = (v) => (v?.median == null ? '-' : `${v.median} (${v.worst})`);
      return `| ${what}${(x ?? y).unit ? `, ${(x ?? y).unit}` : ''} | ${show(x)} | ${show(y)} | ${d == null ? '-' : d > 0 ? `+${d}` : d} |`;
    }),
  ].join('\n');
}

const result = { at: new Date().toISOString(), device: device(), start: conditions(), runs: [] };
if (!ps().length) {
  console.error(`${pkg} is not running on this phone`);
  process.exit(1);
}
try {
  for (let i = 0; i < runs; i++) result.runs.push({ still: await still(), memory: memory() });
  if (has('drive')) result.drive = await drive();
  if (cold) result.cold = await coldStarts();
  if (has('journal')) result.journal = journalTimes(quiet('tail -n 3000 /sdcard/Hatch/logs/journal.jsonl'));
} catch (e) {
  result.stopped = e.message;
  console.error(e.message);
  process.exitCode = 1;
}
result.end = conditions();
result.rows = rows(result);
if (out) fs.writeFileSync(out, JSON.stringify(result, null, 2));
console.log(markdown(result));
