#!/usr/bin/env node
// What one React instance per app costs on a phone: memory and open time with 2, 4 and 8
// open at once, each with the kit loaded. Needs a release build (from 2026-12-16 or later, which logs
// when an app's first screen is there) on a phone with adb:
//
//   node scripts/perf/instances.mjs --serial DEVICE [--counts 2,4,8] [--runs 3] > instances.json
//
// Apps marked as received already run in an instance each, so
// it copies one example app to the phone as bench-1 to bench-8 and opens them one after
// another. Every run starts from a stopped Hatch. Hatch may be the home screen: it comes back
// by itself. The bench apps are removed at the end, also after a failure. Keep the phone
// unlocked and do not touch it; a run with 8 takes a few minutes.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const serial = arg('serial');
const pkg = arg('package', 'dev.hatch');
const counts = arg('counts', '2,4,8').split(',').map(Number);
const runs = Number(arg('runs', '3'));
const example = arg('app', 'water');
if (!serial || !/^[\w.:-]+$/.test(serial) || !/^[A-Za-z][\w.]+$/.test(pkg) || !/^[a-z0-9-]+$/.test(example) || counts.some((n) => !(n > 0)) || !(runs > 0)) {
  console.error('usage: instances.mjs --serial DEVICE [--counts 2,4,8] [--runs 3] [--app water] [--package dev.hatch]');
  process.exit(2);
}

const adb = (...args) => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
const sh = (cmd) => adb('shell', cmd);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (n) => `bench-${n}`;
const APPS = '/sdcard/Hatch/apps';
/** Long enough for Hatch to have drawn home and warmed its one spare instance. */
const SETTLE_MS = Number(arg('settle', '20')) * 1000;
const OPEN_TIMEOUT_MS = 60_000;

const log = () => adb('logcat', '-d', '-v', 'brief', '-s', 'HatchOpen:I', 'HatchInstances:I');

function memory() {
  const app = sh(`dumpsys meminfo ${pkg}`);
  const kib = (text, key) => Number(new RegExp(`${key}:\\s+([\\d,]+)`).exec(text)?.[1].replace(/,/g, '') ?? NaN);
  return {
    pssMib: Math.round(kib(app, 'TOTAL PSS') / 1024),
    swapPssMib: Math.round(kib(app, 'TOTAL SWAP PSS') / 1024),
    availableMib: Math.round(kib(sh('cat /proc/meminfo'), 'MemAvailable') / 1024),
  };
}

/** Opens one app and waits for its first screen. */
async function open(app) {
  adb('logcat', '-c');
  sh(`am start -n ${pkg}/.MainActivity -a dev.hatch.OPEN --es id ${app}`);
  for (const end = Date.now() + OPEN_TIMEOUT_MS; Date.now() < end; await sleep(250)) {
    const m = new RegExp(`${app} ready (\\d+) ms`).exec(log());
    if (m) return { app, readyMs: Number(m[1]) };
  }
  throw new Error(`${app} did not open within ${OPEN_TIMEOUT_MS / 1000} s`);
}

const pid = () => sh(`pidof ${pkg} || true`).trim();

async function measure(count) {
  sh(`am force-stop ${pkg}`);
  await sleep(2000);
  sh(`am start -n ${pkg}/.MainActivity`);
  await sleep(SETTLE_MS);
  const before = memory();
  const started = pid();
  const opens = [];
  for (let n = 1; n <= count; n++) opens.push(await open(id(n)));
  await sleep(SETTLE_MS);
  const after = memory();
  // The first one again: quick when its instance is still there.
  const again = await open(id(1)).catch((e) => ({ error: e.message }));
  return { count, before, after, perInstanceMib: Math.round((after.pssMib - before.pssMib) / count), opens, again, sameProcess: pid() === started };
}

function install(max) {
  execFileSync('node', [path.join(root, 'hatchd/bundler/bundle.mjs'), path.join(root, 'examples', example)], { stdio: ['ignore', 'ignore', 'inherit'] });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-bench-'));
  try {
    for (let n = 1; n <= max; n++) {
      const dir = path.join(tmp, id(n));
      fs.cpSync(path.join(root, 'examples', example), dir, { recursive: true });
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'app.json'), 'utf8'));
      fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ ...manifest, id: id(n), name: `Bench ${n}`, origin: 'received' }, null, 2));
      if (sh(`[ -e ${APPS}/${id(n)} ] && echo there || true`).trim()) throw new Error(`${APPS}/${id(n)} is already on the phone`);
      installed.push(id(n));
      adb('push', dir, `${APPS}/`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const installed = [];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
try {
  install(Math.max(...counts));
  const results = [];
  for (let run = 0; run < runs; run++) for (const count of counts) results.push({ run, ...(await measure(count)) });
  const of = (count) => results.filter((r) => r.count === count);
  console.error('open at once | added memory MiB | per instance MiB | first open ms | later opens ms | opened again ms');
  for (const count of counts) {
    const rs = of(count);
    const cells = [
      median(rs.map((r) => r.after.pssMib - r.before.pssMib)),
      median(rs.map((r) => r.perInstanceMib)),
      median(rs.map((r) => r.opens[0].readyMs)),
      median(rs.flatMap((r) => r.opens.slice(1).map((o) => o.readyMs))) ?? '-',
      median(rs.map((r) => r.again.readyMs ?? NaN)),
    ];
    console.error([count, ...cells].join(' | '));
  }
  console.log(JSON.stringify({ device: sh('getprop ro.product.model').trim(), app: example, results }, null, 2));
} finally {
  sh(`am force-stop ${pkg}`);
  for (const app of installed) sh(`rm -rf ${APPS}/${app}`);
}
