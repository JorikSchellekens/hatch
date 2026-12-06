// A worker can do real networking: the Torrent example's worker (examples/torrent),
// built by hatchd's bundler, with WebTorrent from Hatch's prebuilt libs, in two
// processes. One seeds a file, the other downloads it over TCP on this machine
// (no DHT, no trackers: offline) and streams it over the worker's local web server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnProcess, bareBin } from './client.js';
import { buildLibs } from '../scripts/build-libs.mjs';
import { buildWorker } from '../../../hatchd/bundler/bundle.mjs';

const runtime = process.env.HATCH_BARE_RUNTIME ?? (bareBin() ? 'bare' : 'node');
const OFFLINE = { dht: false, tracker: false, lsd: false, webSeeds: false };

async function until(fn, ms, what) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

// Workers run in Bare on the phone; the Node stand-in has no shims for WebTorrent's optional parts.
test(`torrent worker (${runtime}): seed, download between two processes, stream a range`, { skip: runtime !== 'bare' && 'needs the Bare runtime' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-torrent-'));
  const libs = path.join(dir, 'libs');
  const t0 = Date.now();
  await buildLibs(libs);
  const app = path.resolve(import.meta.dirname, '../../../examples/torrent');
  const entry = path.join(dir, 'worker.js');
  fs.writeFileSync(entry, await buildWorker(app, 'worker.js'));
  console.log(`  libs + worker built in ${Date.now() - t0} ms, worker ${fs.statSync(entry).size} bytes`);
  const spawn = (name) => {
    const d = path.join(dir, name);
    fs.mkdirSync(d);
    return spawnProcess(runtime, ['worker', '--app', 'torrent', '--entry', entry, '--dir', d, '--libs', libs]);
  };
  const a = spawn('a');
  const b = spawn('b');
  t.after(() => {
    if (process.env.DEBUG_TORRENT) console.log('A', a.events, a.messages.filter((m) => !m.torrents), a.stderr, '\nB', b.events, b.messages.filter((m) => !m.torrents), b.stderr, JSON.stringify(b.messages.at(-1)));
    a.kill();
    b.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await a.waitEvent((e) => e.type === 'ready');
  await b.waitEvent((e) => e.type === 'ready');
  const data = crypto.randomBytes(3 * 1024 * 1024);
  a.send({ msg: { options: OFFLINE } });
  b.send({ msg: { options: OFFLINE } });
  a.sendBytes({ seed: 'clip.mp4', announce: [] }, data);
  const seeding = (await until(() => a.messages.find((m) => m.seeding), 20000, 'seeding')).seeding;
  const t1 = Date.now();
  b.send({ msg: { add: seeding.magnet } });
  b.send({ msg: { peer: { infoHash: seeding.infoHash, addr: `127.0.0.1:${seeding.torrentPort}` } } });
  const stream = (await until(() => b.messages.find((m) => m.stream), 20000, 'metadata and stream url')).stream;
  console.log(`  metadata from the other process in ${Date.now() - t1} ms`);
  assert.equal(stream.file, 'clip.mp4');
  // Stream a range while it downloads.
  const res = await fetch(stream.url, { headers: { range: 'bytes=1000-1999' } });
  assert.equal(res.status, 206);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), data.subarray(1000, 2000));
  const done = await until(() => [...b.messages].reverse().find((m) => m.torrents?.[0]?.done), 30000, 'download done');
  console.log(`  3 MB done in ${Date.now() - t1} ms, peers ${done.torrents[0].peers}`);
  assert.equal(done.torrents[0].size, data.length);
  assert.ok(!a.messages.some((m) => m.error) && !b.messages.some((m) => m.error), JSON.stringify([...a.messages, ...b.messages].filter((m) => m.error)));
  b.send({ stop: true });
  a.send({ stop: true });
  assert.equal(await b.exited, 0);
});
