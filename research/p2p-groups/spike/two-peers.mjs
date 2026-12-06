// Spike: two Hatch-like peers in one process, over the public HyperDHT.
// Measures: store ready, swarm join -> first connection, writer add round trip,
// one record write -> seen on the other peer, blob throughput.
// usage: bun two-peers.mjs [blobMB]   (also runs under node)
import Corestore from 'corestore';
import Hyperswarm from 'hyperswarm';
import Autobase from 'autobase';
import Hyperbee from 'hyperbee';
import Hyperblobs from 'hyperblobs';
import crypto from 'hypercore-crypto';
import b4a from 'b4a';
import { fs, path, argv, exit, runtime, platform, now, tmpdir } from './compat.mjs';

const blobMB = Number(argv[2] || 8);
const t0 = now();
const ms = () => now() - t0;
const out = { runtime, platform };
const tmp = tmpdir('hatch-p2p-');

function open(store) {
  return new Hyperbee(store.get('view'), { keyEncoding: 'utf-8', valueEncoding: 'json', extension: false });
}
async function apply(nodes, view, host) {
  for (const { value } of nodes) {
    if (!value) continue;
    if (value.op === 'addWriter') { await host.addWriter(b4a.from(value.key, 'hex'), { indexer: true }); continue; }
    if (value.op === 'put') await view.put(value.id, value.v);
    if (value.op === 'del') await view.del(value.id);
  }
}

async function peer(name, bootstrap, encryptionKey) {
  const store = new Corestore(path.join(tmp, name));
  const base = new Autobase(store, bootstrap, { open, apply, valueEncoding: 'json', encryptionKey, ackInterval: 1000 });
  await base.ready();
  const swarm = new Hyperswarm();
  swarm.on('connection', (conn) => store.replicate(conn));
  return { name, store, base, swarm };
}

const encryptionKey = crypto.randomBytes(32);
const a = await peer('a', null, encryptionKey);
out.readyMs = ms();
const b = await peer('b', a.base.key, encryptionKey);

const firstConn = (p) => new Promise((r) => p.swarm.once('connection', () => r(ms())));
const ca = firstConn(a), cb = firstConn(b);
const tJoin = ms();
a.swarm.join(a.base.discoveryKey);
b.swarm.join(b.base.discoveryKey);
out.connectMs = Math.max(await ca, await cb) - tJoin;

// B asks to join; A adds B as a writer (in Hatch the invite does this).
const tw = ms();
await a.base.append({ op: 'addWriter', key: b4a.toString(b.base.local.key, 'hex') });
while (!b.base.writable) await new Promise((r) => setTimeout(r, 20));
out.addWriterMs = ms() - tw;

// One record from B, seen on A.
const tr = ms();
await b.base.append({ op: 'put', id: 'r1', v: { what: 'Dinner', amount: 42 } });
for (;;) {
  await a.base.update();
  const n = await a.base.view.get('r1');
  if (n) break;
  await new Promise((r) => setTimeout(r, 10));
}
out.recordBtoAMs = ms() - tr;

// Blob throughput: A writes blobMB into a Hyperblobs core, B downloads it.
const blobsA = new Hyperblobs(a.store.get({ name: 'blobs' }));
await blobsA.ready();
const data = crypto.randomBytes(blobMB * 1024 * 1024);
const id = await blobsA.put(data);
const blobsB = new Hyperblobs(b.store.get({ key: blobsA.core.key }));
await blobsB.ready();
const tb = now();
const got = await blobsB.get(id, { timeout: 60000 });
const sec = (now() - tb) / 1000;
out.blobMB = blobMB;
out.blobOk = b4a.equals(got, data);
out.blobMBps = Math.round((blobMB / sec) * 10) / 10;
out.peerAddrs = [...a.swarm.connections].map((c) => c.rawStream?.remoteHost + ':' + c.rawStream?.remotePort);
out.totalMs = ms();
console.log(JSON.stringify(out));
await Promise.all([a, b].map(async (p) => { await p.swarm.destroy(); await p.base.close(); await p.store.close(); }));
fs.rmSync(tmp, { recursive: true, force: true });
exit(0);
