// Test helpers: engines on a local HyperDHT testnet (no internet), in temp folders.
import createTestnet from 'hyperdht/testnet.js';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Engine } from '../src/engine.js';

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
  return { testnet, engines, dirs, teardown, start: (dir, name, opts) => start(dir, testnet, name, opts) };
}

export async function start(dir, testnet, name, opts = {}) {
  const events = [];
  const e = new Engine({ dir, swarm: { bootstrap: testnet.bootstrap }, onEvent: (ev) => events.push(ev), ...opts });
  e.events = events;
  e.t = short(e);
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

/**
 * Short positional calls for tests: t.put(scope, c, id, v, at), t.query(scope, c)
 * (every record, id order), t.patch, t.del, t.get, t.filePut(scope, file),
 * t.fileGet(scope, ref). Personal scope calls take ns 'test'.
 */
export function short(e, ns = 'test') {
  return {
    put: (scope, c, id, v, at) => e.put({ scope, ns, c, id, v, at }),
    patch: (scope, c, id, v) => e.update({ scope, ns, c, id, v }),
    del: (scope, c, id) => e.del({ scope, ns, c, id }),
    get: (scope, c, id) => e.get({ scope, ns, c, id }),
    query: async (scope, c) => {
      const out = [];
      let after = null;
      do {
        const p = await e.records({ scope, ns, c, order: 'id', limit: 500, after });
        out.push(...p.items);
        after = p.next;
      } while (after);
      return out;
    },
    filePut: (scope, f) => e.filePut({ scope, ns, ...f }),
    fileGet: (scope, ref) => e.fileGet({ ref, ns }),
  };
}
