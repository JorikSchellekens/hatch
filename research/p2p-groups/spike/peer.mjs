// Phase 1 phone test: one peer per process, over the public HyperDHT.
// Runs under Bare (phone, via adb) and Node/Bare (Mac).
//
//   bare peer.mjs host [blobMB]        prints an invite line, then serves
//   bare peer.mjs join <invite>        joins, measures, then keeps pinging
//
// Every line on stdout is JSON with t = ms since start. What it measures:
//   pairMs       invite -> host confirmed (blind-pairing over the DHT)
//   connectMs    swarm join -> first replication connection
//   writableMs   joined -> this peer may write (host added it)
//   rttMs        joiner writes ping-n, host writes pong-n, joiner sees it
//   blobMBps     joiner downloads the host's blob
//   reconnect    after a network change: gap between close and next pong
import Corestore from 'corestore';
import Hyperswarm from 'hyperswarm';
import Autobase from 'autobase';
import Hyperbee from 'hyperbee';
import Hyperblobs from 'hyperblobs';
import BlindPairing from 'blind-pairing';
import crypto from 'hypercore-crypto';
import b4a from 'b4a';
import { path, argv, exit, runtime, platform, now, tmpdir } from './compat.mjs';

const t0 = now();
const log = (ev, o = {}) => console.log(JSON.stringify({ t: now() - t0, ev, ...o }));
const mode = argv[2];
const dir = tmpdir('hatch-peer-');
log('start', { runtime, platform, mode, dir });

function open(store) {
  return new Hyperbee(store.get('view'), { keyEncoding: 'utf-8', valueEncoding: 'json', extension: false });
}
async function apply(nodes, view, host) {
  for (const { value } of nodes) {
    if (!value) continue;
    if (value.op === 'addWriter') { await host.addWriter(b4a.from(value.key, 'hex'), { indexer: false }); continue; }
    if (value.op === 'put') await view.put(value.id, value.v);
  }
}

const store = new Corestore(path.join(dir, 'store'));
const swarm = new Hyperswarm();
let conns = 0;
swarm.on('connection', (conn, info) => {
  conns++;
  const raw = conn.rawStream || {};
  log('connected', { remote: `${raw.remoteHost}:${raw.remotePort}`, open: conns, client: info.client });
  conn.on('close', () => { conns--; log('closed', { open: conns }); });
  conn.on('error', () => {});
  store.replicate(conn);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function natInfo() {
  await swarm.dht.fullyBootstrapped();
  log('nat', { host: swarm.dht.host, port: swarm.dht.port, firewalled: swarm.dht.firewalled, randomized: swarm.dht.randomized });
}

if (mode === 'host') {
  const blobMB = Number(argv[3] || 8);
  const encryptionKey = crypto.randomBytes(32);
  const base = new Autobase(store.namespace('g'), null, { open, apply, valueEncoding: 'json', encryptionKey, ackInterval: 1000 });
  await base.ready();
  const blobs = new Hyperblobs(store.get({ name: 'blobs' }));
  await blobs.ready();
  const blobId = await blobs.put(crypto.randomBytes(blobMB * 1024 * 1024));
  await base.append({ op: 'put', id: 'blob', v: { key: b4a.toString(blobs.core.key, 'hex'), id: blobId, mb: blobMB } });
  natInfo();
  const pairing = new BlindPairing(swarm);
  const { invite, publicKey, discoveryKey } = BlindPairing.createInvite(base.key);
  pairing.addMember({
    discoveryKey,
    async onadd(candidate) {
      candidate.open(publicKey);
      log('candidate', { writer: b4a.toString(candidate.userData, 'hex').slice(0, 12) });
      await base.append({ op: 'addWriter', key: b4a.toString(candidate.userData, 'hex') });
      candidate.confirm({ key: base.key, encryptionKey });
    },
  });
  swarm.join(base.discoveryKey);
  log('invite', { invite: b4a.toString(invite, 'hex') });
  // Answer every ping-n with pong-n.
  const seen = new Set();
  base.on('update', async () => {
    for await (const { key } of base.view.createReadStream({ gt: 'ping-', lt: 'ping.' })) {
      if (seen.has(key)) continue;
      seen.add(key);
      await base.append({ op: 'put', id: key.replace('ping', 'pong'), v: { at: now() } });
    }
  });
} else if (mode === 'join') {
  const invite = b4a.from(argv[3], 'hex');
  natInfo();
  const pairing = new BlindPairing(swarm);
  const local = Autobase.getLocalCore(store.namespace('g'));
  await local.ready();
  const tPair = now();
  const result = await new Promise((resolve) => {
    pairing.addCandidate({ invite, userData: local.key, onadd: resolve });
  });
  await local.close();
  log('paired', { pairMs: now() - tPair });
  const base = new Autobase(store.namespace('g'), result.key, { open, apply, valueEncoding: 'json', encryptionKey: result.encryptionKey, ackInterval: 1000 });
  await base.ready();
  const tJoin = now();
  swarm.once('connection', () => log('first-connection', { connectMs: now() - tJoin }));
  swarm.join(base.discoveryKey);
  while (!base.writable) { await base.update(); await sleep(50); }
  log('writable', { writableMs: now() - tJoin });

  // Blob throughput.
  let meta = null;
  while (!(meta = await base.view.get('blob'))) await sleep(100);
  const blobs = new Hyperblobs(store.get({ key: b4a.from(meta.value.key, 'hex') }));
  await blobs.ready();
  const tb = now();
  const got = await blobs.get(meta.value.id, { timeout: 120000 });
  const sec = (now() - tb) / 1000;
  log('blob', { mb: meta.value.mb, bytes: got.length, blobMBps: Math.round((meta.value.mb / sec) * 100) / 100 });

  // Ping forever: one round trip every 3 s. A gap shows reconnect time after a network change.
  let lastPong = now();
  for (let n = 1; ; n++) {
    const t = now();
    await base.append({ op: 'put', id: `ping-${String(n).padStart(6, '0')}`, v: { at: t } });
    const want = `pong-${String(n).padStart(6, '0')}`;
    let ok = false;
    while (now() - t < 120000) {
      await base.update();
      if (await base.view.get(want)) { ok = true; break; }
      await sleep(25);
    }
    if (ok) {
      const gap = now() - lastPong;
      log('rtt', { n, rttMs: now() - t, sinceLastPongMs: gap, open: conns });
      lastPong = now();
    } else log('rtt-timeout', { n });
    await sleep(3000);
  }
} else {
  console.error('usage: peer.mjs host [blobMB] | join <invite>');
  exit(2);
}
