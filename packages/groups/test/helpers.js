// Test helpers: engines on a local HyperDHT testnet (no internet), in temp folders.
import createTestnet from 'hyperdht/testnet.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { GroupEngine } from '../src/engine.js';

export async function setup(n = 2, names = ['Jorik', 'Sam', 'Ana', 'Ben']) {
  const testnet = await createTestnet(3);
  const dirs = [];
  const engines = [];
  for (let i = 0; i < n; i++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-groups-'));
    dirs.push(dir);
    engines.push(await start(dir, testnet, names[i]));
  }
  const teardown = async () => {
    for (const e of engines) await e.close().catch(() => {});
    await testnet.destroy();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  };
  return { testnet, engines, dirs, teardown, start: (dir, name) => start(dir, testnet, name) };
}

export async function start(dir, testnet, name) {
  const events = [];
  const e = new GroupEngine({ dir, swarm: { bootstrap: testnet.bootstrap }, onEvent: (ev) => events.push(ev) });
  e.events = events;
  await e.ready();
  if (name) e.setMe({ name });
  return e;
}

/** Waits until fn() is truthy (polls), or fails after ms. */
export async function until(fn, ms = 15000, what = 'condition') {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Makes a group on a and brings the others in through an invite link. */
export async function groupOf(engines, { appId = 'trip-splitter', name = 'Trip to Lisbon', appName = 'Trip Splitter' } = {}) {
  const [a, ...rest] = engines;
  const g = await a.create({ appId, appName, name });
  const { link } = await a.invite(g.id);
  for (const b of rest) await b.join(link, { appId, timeout: 30000 });
  return { id: g.id, link };
}
