// Honest phones and hostile ones do random things to one server, which is stopped or killed at any
// moment. Whatever happens:
//   - what the server said it keeps for a group or an app, whoever may have it gets back, exactly, from
//     the server alone; and nothing honest phones bring is refused
//   - somebody who is not in a space, or not any more, reads nothing of it that they did not have
//   - no honest phone is cut off
//   - logs open, disk and memory stay under their limits
// It prints its seed: `SEED=... STEPS=... node --test test/random.test.js` does the same again (as far as
// timing allows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import b4a from 'b4a';
import c from 'compact-encoding';
import Corestore from 'corestore';
import crypto from 'hypercore-crypto';
import DHT from 'hyperdht';
import createTestnet from 'hyperdht/testnet.js';
import Protomux from 'protomux';
import { Room } from '../src/room.js';
import { spaceId, hex, sleep, until } from './world.js';

const MB = 1024 * 1024;
const LIMITS = { total: 40 * MB, taken: 4 * MB, started: 40, listed: 400, logs: 1000, links: 2000, perIpLinks: 300, conns: 200, perIp: 20, cores: 60, burst: 300, rate: 50, idle: 3_600_000 };
const SEED = Number(process.env.SEED ?? Math.floor(Math.random() * 1e9));
const STEPS = Number(process.env.STEPS ?? 60);

/** The same numbers for the same seed (mulberry32). */
const numbers = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const weight = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).reduce((n, f) => n + (f.isFile() ? (fs.statSync(path.join(f.parentPath, f.name), { throwIfNoEntry: false })?.blocks ?? 0) * 512 : 0), 0);

test('random: honest and hostile phones, restarts and crashes', async (t) => {
  console.log(`seed ${SEED}, ${STEPS} steps`);
  const random = numbers(SEED);
  const int = (n) => Math.floor(random() * n);
  const pick = (list) => list[int(list.length)];
  const key = () => hex(b4a.from(Array.from({ length: 32 }, () => int(256))));
  const pair = () => crypto.keyPair(b4a.from(key(), 'hex'));

  const testnet = await createTestnet(3);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-random-'));
  const strangers = [pair(), pair(), pair()]; // [0] was in a group, [1] has an app's link, [2] knows the keys of logs
  const [removed, holder] = strangers;
  const dhts = new Map();
  const lines = new Set();
  let server = null;
  let port = 0;
  let serverKey = null;
  let n = 0;

  const serve = async () => {
    const opts = { dir: path.join(root, 'server'), seed: '07'.repeat(32), tick: 200, limits: LIMITS, dht: { bootstrap: testnet.bootstrap, host: '127.0.0.1', local: true, port } };
    server = fork(fileURLToPath(new URL('./child.js', import.meta.url)), [JSON.stringify({ opts, strangers: strangers.map((x) => hex(x.publicKey)) })], { execArgv: ['--max-old-space-size=256'] });
    const m = await new Promise((resolve, reject) => {
      server.once('message', resolve);
      server.once('exit', (code) => reject(new Error(`the server does not start: ${code}`)));
    });
    server.removeAllListeners('exit');
    ({ port, key: serverKey } = m);
  };
  const ask = () => new Promise((resolve, reject) => {
    const child = server;
    const gone = () => reject(new Error('the server is gone'));
    child.once('exit', gone);
    child.once('message', (m) => (child.off('exit', gone), resolve(m)));
    child.send('?');
  });
  const stop = async (kill) => {
    const gone = new Promise((r) => server.once('exit', r));
    if (kill) server.kill('SIGKILL');
    else server.send('close');
    await gone;
  };

  /** One line to the server, as whichever device. */
  const connect = async (keyPair, store) => {
    const id = hex(keyPair.publicKey);
    if (!dhts.has(id)) dhts.set(id, new DHT({ bootstrap: testnet.bootstrap }));
    const x = { device: id, heard: new Map(), rooms: new Map(), closed: false, mine: false };
    for (let i = 0; ; i++) {
      x.conn = dhts.get(id).connect(b4a.from(serverKey, 'hex'), { keyPair });
      x.conn.on('error', () => {});
      if (await x.conn.opened) break;
      assert.ok(i < 20, 'no line to the server');
      await sleep(200);
    }
    x.conn.on('close', () => (x.closed = true));
    x.mux = Protomux.from(x.conn);
    const channel = x.mux.createChannel({ protocol: 'hatch-mailbox/3' });
    x.msg = channel.addMessage({ encoding: c.json, onmessage: (m) => m.t === 'state' && x.heard.set(m.id ?? m.space, m) });
    channel.open();
    x.say = (space, m) => x.msg.send({ ...m, key: hex(space.publicKey), sig: hex(crypto.sign(x.conn.handshakeHash, space.secretKey)) });
    x.room = (sid) => (x.rooms.has(sid) || x.rooms.set(sid, new Room(x.mux, sid)), x.rooms.get(sid));
    x.store = store ?? new Corestore(path.join(root, `store-${n++}`));
    x.end = async () => {
      if (x.ended) return;
      x.ended = x.mine = true;
      x.conn.destroy();
      if (!store) await x.store.close();
    };
    return x;
  };

  // ---- honest ----

  const phones = [pair(), pair()].map((keyPair) => ({ keyPair, device: hex(keyPair.publicKey), store: new Corestore(path.join(root, `store-${n++}`)), line: null }));
  /** What each space has: logs {phone, core, blocks, kept: how many the server said it has, before: how many the removed one may know}. */
  const spaces = [0, 1, 2].map((i) => {
    const s = { keyPair: pair(), maker: phones[i % 2].device, by: i === 0 ? [...phones] : [phones[i % 2]], logs: [], reader: i === 1 ? pair() : null, ended: false };
    s.id = spaceId(hex(s.keyPair.publicKey), s.maker);
    return s;
  });
  const [group, app] = spaces;
  /** Has the app from its link, and stays on the line. */
  const follower = { keyPair: pair(), store: new Corestore(path.join(root, `store-${n++}`)), line: null };
  phones.push(follower);

  const online = async (p) => {
    if (p.line && !p.line.closed && !p.line.mine) return p.line;
    assert.ok(!p.line || p.line.mine, 'an honest phone was cut off');
    p.line = await connect(p.keyPair, p.store);
    for (const s of spaces) if (s.by.includes(p)) keep(p, s);
    if (p === follower) p.line.say(app.reader, { t: 'read' });
    return p.line;
  };
  const keep = (p, s) => {
    const logs = s.logs.filter((l) => l.phone === p);
    for (const l of logs) p.line.room(s.id).add(l.core.core.replicator);
    p.line.say(s.keyPair, { t: 'keep', maker: s.maker, cores: logs.map((l) => ({ key: l.key, length: l.core.length })), ...(s.reader ? { reader: hex(s.reader.publicKey) } : {}), ...(s.ended && p.device === s.maker ? { ended: s.by.map((x) => x.device) } : {}) });
  };
  const hears = () => {
    for (const s of spaces)
      for (const p of s.by) {
        const state = p.line?.heard.get(s.id);
        if (!state) continue;
        assert.ok(!state.full, 'an honest phone is refused');
        for (const l of s.logs) l.kept = Math.max(l.kept, state.cores[l.key] ?? 0);
      }
  };
  const write = async () => {
    const s = pick(spaces);
    const p = pick(s.by);
    let l = s.logs.filter((x) => x.phone === p)[int(4)];
    if (!l) {
      const core = p.store.get({ name: key() });
      await core.ready();
      s.logs.push((l = { phone: p, core, key: hex(core.key), blocks: [], kept: 0, before: s.ended ? 0 : Infinity }));
    }
    const more = Array.from({ length: 1 + int(5) }, () => b4a.alloc(1 + int(pick([20, 2000, 30_000])), int(256)));
    l.blocks.push(...more);
    await l.core.append(more);
    if (random() < 0.5) await attacks.first();
    if (random() < 0.8) {
      await online(p);
      keep(p, s);
    }
  };
  const rest = async (p) => {
    await p.line?.end();
  };

  // ---- hostile ----

  const theirs = new Map(); // id -> {keyPair, maker}: spaces they started
  const lineOf = new Map();
  const stranger = async (who = pick(strangers)) => {
    if (!lineOf.get(who) || lineOf.get(who).closed || lineOf.get(who).mine) {
      const old = lineOf.get(who);
      await old?.end();
      lineOf.set(who, await connect(who));
    }
    return lineOf.get(who);
  };
  const known = () => spaces.flatMap((s) => s.logs.map((l) => l.key));
  const start = async (x, keyPair, more = {}) => {
    const maker = more.maker ?? x.device;
    theirs.set(spaceId(hex(keyPair.publicKey), maker), { keyPair, maker });
    x.say(keyPair, { t: 'keep', maker, cores: [], ...more });
  };
  const some = (all) => all.filter(() => random() < 0.7).map((k) => ({ key: k, length: int(10), ...(random() < 0.3 ? { from: int(10) } : {}) }));
  const attacks = {
    junk: async () => {
      const x = await stranger();
      for (let i = 0; i < 6; i++) await start(x, pair(), { cores: Array.from({ length: 60 }, () => ({ key: key(), length: 1 })) });
    },
    names: async () => start(await stranger(pick([removed, ...strangers])), pair(), { cores: some(known()) }),
    copies: async () => {
      const x = await stranger(holder);
      await start(x, app.reader, { cores: some(app.logs.map((l) => l.key)), maker: pick([x.device, app.maker, key()]) });
    },
    readerOfTheirs: async () => start(await stranger(holder), pair(), { cores: some(known()), reader: hex(app.reader.publicKey) }),
    ends: async () => {
      const x = await stranger();
      for (const s of theirs.values()) if (random() < 0.5) x.say(s.keyPair, { t: 'keep', maker: s.maker, cores: some(known()), ended: pick([true, [x.device], []]) });
    },
    leaves: async () => {
      const x = await stranger();
      for (const s of theirs.values()) if (random() < 0.3) x.say(s.keyPair, { t: 'leave', maker: s.maker });
    },
    // While still in the group: names logs of the others before they do themselves.
    first: async () => {
      const cores = group.logs.filter((l) => !l.kept).map((l) => ({ key: l.key, length: 1, from: 1 }));
      if (group.ended || !cores.length) return;
      const x = await stranger(removed);
      x.say(group.keyPair, { t: 'keep', maker: group.maker, cores });
      await until(() => cores.every((l) => l.key in (x.heard.get(group.id)?.cores ?? {})), 'named', 2000).catch(() => {});
    },
    // The one who was in the group has its key.
    comesBack: async () => {
      if (!group.ended) return;
      const x = await stranger(removed);
      const t = pick(['keep', 'leave', 'read', 'answer']);
      x.say(group.keyPair, { t, ...(t === 'read' ? {} : { maker: group.maker }), cores: some(known()), ended: true, note: 'x', box: key(), id: key(), data: 'aa' });
    },
    nonsense: async () => {
      const x = await stranger();
      for (let i = 0; i < 50; i++) x.msg.send(pick([null, 1, { t: 'keep' }, { t: 'knock', box: key(), data: 'aa' }, { t: 'read', key: key(), sig: 'x' }]));
      if (random() < 0.2) for (let i = 0; i < 2000 && !x.closed; i++) x.msg.send({ t: 'knock', box: key(), data: 'a'.repeat(1000) });
    },
    fills: async () => {
      const x = await stranger();
      const keyPair = pair();
      const core = x.store.get({ name: key() });
      await core.ready();
      await core.append(Array.from({ length: 200 }, () => b4a.alloc(int(3000))));
      await start(x, keyPair, { cores: [{ key: hex(core.key), length: 200 }] });
      x.room(spaceId(hex(keyPair.publicKey), x.device)).add(core.core.replicator);
    },
    goes: async () => (await stranger()).end(),
  };

  // ---- what must be so ----

  /** Everybody honest is away; somebody with nothing yet comes and gets it all. */
  const got = async (s, l, x) => {
    const core = x.store.get({ key: b4a.from(l.key, 'hex') });
    await core.ready();
    x.room(s.id).add(core.core.replicator);
    const { kept } = l;
    for (let i = 0; i < kept; i++) {
      const block = await core.get(i, { timeout: 15_000 }).catch(() => null);
      assert.ok(block && b4a.equals(block, l.blocks[i]), `block ${i} of the ${kept} that were kept`);
    }
  };
  const check = async () => {
    hears();
    for (const p of phones) await rest(p);
    for (const s of spaces) {
      const logs = s.logs.filter((l) => l.kept);
      if (!logs.length) continue;
      const p = pick(s.by);
      const x = await connect(p.keyPair, new Corestore(path.join(root, `store-${n++}`)));
      x.say(s.keyPair, { t: 'keep', maker: s.maker, cores: [] });
      await until(() => x.heard.get(s.id), 'what there is');
      for (const l of logs) assert.ok(x.heard.get(s.id).cores[l.key] >= l.kept, `the server said ${l.kept}, and now ${x.heard.get(s.id).cores[l.key]}, ${s === group ? 'group' : s === app ? 'app' : 'other'}, ended ${s.ended}`);
      for (const l of logs) await got(s, l, x);
      await x.end();
      await x.store.close();
      if (!s.reader) continue;
      const y = await connect(pair());
      y.say(s.reader, { t: 'read', maker: s.maker });
      await until(() => y.heard.get(s.id), 'the app for whoever has its link');
      for (const l of logs) await got(s, l, y);
      await y.end();
    }
  };
  /** The strangers try to read every log, in every space they know of. */
  const reads = async () => {
    for (const who of strangers) {
      const x = await stranger(who);
      if (who === removed && group.ended) for (const t of ['read', 'keep']) x.say(group.keyPair, { t, ...(t === 'keep' ? { maker: group.maker } : {}), cores: [] });
      if (who === holder) x.say(app.reader, { t: 'read' });
      const ids = [...spaces.map((s) => s.id), ...theirs.keys()].slice(-12);
      const all = [];
      for (const s of spaces)
        for (const l of s.logs) {
          if ((s === app && who === holder) || (s === group && !group.ended) || !l.blocks.length) continue;
          const from = s === group && who === removed && Number.isFinite(l.before) ? l.before : 0;
          if (from >= l.blocks.length) continue;
          const core = x.store.get({ key: b4a.from(l.key, 'hex') });
          await core.ready();
          for (const id of new Set([s.id, ...ids])) x.room(id).add(core.core.replicator);
          all.push(core.get(from, { timeout: 700 }).then(() => assert.fail(`a stranger reads block ${from}`), (err) => assert.equal(err.code, 'REQUEST_TIMEOUT')));
        }
      await Promise.all(all);
    }
  };
  const small = async () => {
    const { metrics: m, rss, lines: said } = await ask();
    for (const l of said) lines.add(l);
    const disk = weight(path.join(root, 'server'));
    assert.ok(m.cores_open <= LIMITS.logs && m.links <= LIMITS.links && m.cores <= LIMITS.listed + 200, JSON.stringify(m));
    assert.ok(disk <= LIMITS.total && m.stored_bytes <= LIMITS.total, `${disk} on the disk, ${m.stored_bytes} counted`);
    assert.ok(rss < 400 * MB, `${rss / MB} MB`);
    return { m, disk, rss };
  };

  t.after(async () => {
    for (const p of phones) await p.line?.end().catch(() => {});
    for (const x of lineOf.values()) await x.end().catch(() => {});
    if (server?.exitCode === null) await stop(false);
    for (const p of phones) await p.store.close();
    for (const d of dhts.values()) await d.destroy();
    await testnet.destroy();
    fs.rmSync(root, { recursive: true, force: true });
  });

  await serve();
  const did = [];
  try {
    for (let i = 0; i < STEPS; i++) {
      const r = random();
      if (r < 0.4 || (r > 0.45 && r < 0.52 && i < STEPS / 3)) did.push('write'), await write();
      else if (r < 0.45) did.push('rest'), await rest(pick(phones));
      else if (r < 0.52 || (i > STEPS / 2 && !group.ended)) {
        did.push('move');
        // The group goes on without the one who had its key.
        group.ended = true;
        for (const l of group.logs) l.before = Math.min(l.before, l.blocks.length);
        await online(phones[0]);
        keep(phones[0], group);
        await until(() => phones[0].line.heard.get(group.id), 'heard');
      } else if (r < 0.6) {
        const kill = random() < 0.6;
        did.push(kill ? 'kill' : 'restart');
        hears();
        const all = [...phones.map((p) => p.line), ...lineOf.values()].filter(Boolean);
        for (const x of all) x.mine = true;
        await stop(kill);
        for (const x of all) await x.end(); // a dead line is noticed late
        await serve();
      } else {
        const what = pick([...Object.keys(attacks), 'names', 'names']);
        did.push(what);
        await attacks[what]();
      }
      if (random() < 0.5) await sleep(int(300));
      await online(follower);
      hears();
      if (i % 20 === 19) {
        did.push('check');
        await sleep(300);
        await small();
        await reads();
        await check();
      }
    }
    // In the end everything honest phones ever wrote is there.
    for (const p of phones) await online(p);
    for (const s of spaces) for (const p of s.by) keep(p, s);
    await until(() => (hears(), spaces.every((s) => s.logs.every((l) => l.kept === l.blocks.length))), 'everything kept', 20_000);
    await check();
    const { m, disk, rss } = await small();
    console.log(`${did.length} things done; ${spaces.flatMap((s) => s.logs).reduce((a, l) => a + l.kept, 0)} blocks kept, ${m.spaces} spaces, ${m.cores} logs, ${Math.round(disk / MB)} MB on the disk, ${Math.round(rss / MB)} MB of memory; ${[...lines].join(' | ')}`);
  } catch (err) {
    err.message += `\nSEED=${SEED} STEPS=${STEPS}: ${did.join(' ')}`;
    throw err;
  }
});
