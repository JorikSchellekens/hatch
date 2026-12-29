// A server on a test network, and clients that say exactly what a test wants.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'hypercore-crypto';
import b4a from 'b4a';
import c from 'compact-encoding';
import Corestore from 'corestore';
import DHT from 'hyperdht';
import Protomux from 'protomux';
import createTestnet from 'hyperdht/testnet.js';
import { MailboxServer, spaceId } from '../src/server.js';

export { spaceId };

export const hex = (b) => b4a.toString(b, 'hex');
export const until = async (fn, what, ms = 10000) => {
  const t0 = Date.now();
  while (!(await fn())) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A test network with a server. */
export async function world(t, limits = {}) {
  const testnet = await createTestnet(3);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-server-'));
  const seed = crypto.randomBytes(32);
  const ends = [];
  const maker = new Map(); // a space's key -> who started it
  const w = {
    testnet,
    root,
    logs: [],
    id: (space) => spaceId(hex(space.publicKey), maker.get(space)),
    space: (space) => w.server.spaces.get(w.id(space)),
    async serve(more = {}) {
      w.server = new MailboxServer({ dir: path.join(root, 'server'), seed, dht: { bootstrap: testnet.bootstrap, port: 0, host: '127.0.0.1', local: true }, limits: { ...limits, ...more }, tick: 100, log: (...a) => w.logs.push(a) });
      await w.server.ready();
    },
    /** A bare client that says exactly what a test wants. */
    async client({ keyPair = crypto.keyPair() } = {}) {
      const dht = new DHT({ bootstrap: testnet.bootstrap });
      dht.defaultKeyPair = keyPair;
      const store = new Corestore(path.join(root, hex(crypto.randomBytes(4))));
      const conn = dht.connect(w.server.keyPair.publicKey, { keyPair });
      conn.on('error', () => {});
      const heard = [];
      const mux = Protomux.from(conn);
      const channel = mux.createChannel({ protocol: 'hatch-mailbox/2' });
      const msg = channel.addMessage({ encoding: c.json, onmessage: (m) => heard.push(m) });
      channel.open();
      await conn.opened;
      ends.push(async () => (conn.destroy(), await store.close(), await dht.destroy()));
      const device = hex(keyPair.publicKey);
      const say = (space, m) => {
        if (!maker.has(space)) maker.set(space, device);
        msg.send({ maker: maker.get(space), ...m, key: hex(space.publicKey), sig: hex(crypto.sign(conn.handshakeHash, space.secretKey)) });
      };
      const last = (id) => heard.findLast((m) => m.t === 'state' && m.space === id);
      return {
        dht, conn, mux, store, heard, say, msg, keyPair, device,
        last: (space) => last(w.id(space)),
        found: (key) => last(hex(key.publicKey)), // as a reader
        async core(bytes) {
          const core = store.get({ name: hex(crypto.randomBytes(4)) });
          await core.ready();
          for (let n = 0; n < bytes; n += 1000) await core.append(b4a.alloc(1000, n & 255));
          core.replicate(conn);
          return { core, key: hex(core.key), length: core.length };
        },
      };
    },
  };
  await w.serve();
  t.after(async () => {
    for (const end of ends) await end().catch(() => {});
    await w.server.close().catch(() => {});
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return w;
}
export const of = ({ key, length, from }) => ({ key, length, ...(from === undefined ? {} : { from }) });
