// The mailbox: a small always-on server for Hatch phones (SPEC 6.10). It does two things.
//   - It keeps the sealed cores of groups and shared apps, so a change arrives while its writer is
//     away. A phone asks it to with a signature by the group's or share's own mailbox key.
//   - It passes packets on for two phones that cannot reach each other (blind-relay), when at least
//     one of them keeps something here.
// It has no key to anything it keeps. The messages are described in packages/bare/src/mailbox.js.
//
// It cannot prove that a core holds Hatch data: it is sealed. What keeps it from being anyone's free
// storage is that nothing stays: every core belongs to a space, spaces and phones have small limits,
// a space nobody asks about goes, and when it is full it says so and keeps nothing new.
import DHT from 'hyperdht';
import Corestore from 'corestore';
import Protomux from 'protomux';
import BlindRelay from 'blind-relay';
import c from 'compact-encoding';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import fs from 'node:fs';
import path from 'node:path';

const PROTOCOL = 'hatch-mailbox/1';
const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
const KEY = /^[0-9a-f]{64}$/;
const SIG = /^[0-9a-f]{128}$/;
const isLen = (n) => Number.isSafeInteger(n) && n >= 0;
const MB = 1024 * 1024;
const DAY = 86_400_000;

export const LIMITS = {
  total: 20_480 * MB, // everything kept here
  core: 256 * MB, // one core
  space: 1024 * MB, // one group or share
  device: 2048 * MB, // what one phone asked to keep
  cores: 400, // cores in one space
  spaces: 300, // spaces one phone asked for
  idle: 60 * DAY, // a space no phone asked about
  closed: 30 * DAY, // a group that moved or ended: time for its other phones to hear so
  box: 30 * DAY, // an invite, at most
  boxes: 50, // invites open in one space
  knocks: 20, // people waiting at one invite
  knock: 4096, // characters in one request or reply
  perDevice: 8, // connections from one phone
  perIp: 64, // connections from one address
  relays: 16, // relayed pairs one phone has at once
  relayed: 2048 * MB, // relayed for one phone in a day
  sent: 8192 * MB, // sent from storage to one address in a day
};

export class MailboxServer {
  /** `dht`: HyperDHT options. `seed`: 32 bytes, the server's identity: phones know it by its public key. */
  constructor({ dir, seed, dht = {}, limits = {}, tick = 10_000, log = () => {} }) {
    this.dir = dir;
    this.seed = seed;
    this.dhtOpts = dht;
    this.limits = { ...LIMITS, ...limits };
    this.tick = tick;
    this.log = log;
    this.spaces = new Map(); // id -> {id, owner, at, closed, devices: {device: {at, me, has}}, boxes: {box: {expires, knocks: {id: {data, reply}}}}}
    this.cores = new Map(); // key -> {space, by, from, bytes, full}
    this.live = new Map(); // key -> {core, range}: open while a phone of its space is here
    this.conns = new Set(); // {stream, device, ip, spaces, msg, sent}
    this.pairs = new Set(); // relayed pairs {devices, streams, bytes}
    this.days = new Map(); // device or address -> {day, relayed, sent}
    this.dirty = new Set();
    this.used = new Map(); // 'total', a space or a phone -> bytes stored
    this.counts = { accepted: 0, refused: 0, relayed: 0, relayedBytes: 0, relayRefused: 0, expired: 0, full: 0, joins: 0 };
  }

  async ready() {
    fs.mkdirSync(this.dir, { recursive: true });
    this._load();
    // Not "active": it never offers a phone a core that phone did not name first.
    this.store = new Corestore(path.join(this.dir, 'store'), { active: false });
    await this.store.ready();
    this.dht = new DHT({ ephemeral: false, firewalled: false, ...this.dhtOpts });
    this.relay = new BlindRelay.Server({ createStream: (o) => this.dht.createRawStream({ ...o, framed: true }) });
    this.keyPair = crypto.keyPair(this.seed);
    this.server = this.dht.createServer({ firewall: (_, __, address) => this._crowded(address?.host) }, (s) => this._accept(s));
    await this.server.listen(this.keyPair);
    this.timer = setInterval(() => void this._tick().catch((err) => this.log('tick', err.message)), this.tick);
    await this._sweep();
    return { key: hex(this.keyPair.publicKey) };
  }

  get key() {
    return hex(this.keyPair.publicKey);
  }

  async close() {
    clearInterval(this.timer);
    clearTimeout(this.pushing);
    for (const conn of this.conns) conn.stream.destroy();
    await this.server.close();
    await this.dht.destroy();
    for (const k of [...this.live.keys()]) await this._shut(k);
    this._save();
    await this.store.close();
  }

  /** Numbers only: no keys, no addresses. */
  metrics() {
    return {
      connections: this.conns.size,
      spaces: this.spaces.size,
      cores: this.cores.size,
      stored_bytes: this._stored(),
      stored_limit_bytes: this.limits.total,
      relayed_pairs: this.pairs.size,
      relayed_bytes_total: this.counts.relayedBytes,
      relays_total: this.counts.relayed,
      relays_refused_total: this.counts.relayRefused,
      connections_total: this.counts.accepted,
      connections_refused_total: this.counts.refused,
      refused_full_total: this.counts.full,
      spaces_expired_total: this.counts.expired,
      joins_passed_total: this.counts.joins,
    };
  }

  // ---- connections ----

  _crowded(ip) {
    let n = 0;
    for (const x of this.conns) if (x.ip === ip) n++;
    if (n < this.limits.perIp) return false;
    this.counts.refused++;
    return true;
  }

  _accept(stream) {
    const device = hex(stream.remotePublicKey);
    const ip = stream.rawStream.remoteHost;
    stream.on('error', () => {});
    if ([...this.conns].filter((x) => x.device === device).length >= this.limits.perDevice) {
      this.counts.refused++;
      return stream.destroy();
    }
    this.counts.accepted++;
    const conn = { stream, device, ip, spaces: new Map(), msg: null, sent: 0 };
    this.conns.add(conn);
    const mux = Protomux.from(stream);
    this._relayFor(conn);
    const channel = mux.createChannel({ protocol: PROTOCOL });
    // A connection made only to be relayed never opens this.
    if (channel) {
      conn.msg = channel.addMessage({
        encoding: c.json,
        onmessage: (m) => this._hear(conn, m).catch((err) => this.log('message', err.message)),
      });
      channel.open();
    }
    this.store.replicate(stream);
    stream.on('close', () => {
      this.conns.delete(conn);
      for (const id of [...conn.spaces.keys()]) this._rest(id);
    });
  }

  _here(id) {
    return [...this.conns].filter((x) => x.spaces.has(id));
  }

  // ---- messages ----

  async _hear(conn, m) {
    if (m?.t === 'knock') return this._knock(conn, m);
    if (!KEY.test(m?.space ?? '') || !SIG.test(m.sig ?? '') || !crypto.verify(conn.stream.handshakeHash, unhex(m.sig), unhex(m.space))) return;
    if (m.t === 'keep') return this._keep(conn, m);
    const s = this.spaces.get(m.space);
    if (!s) return;
    if (m.t === 'answer') return this._answer(s, m);
    if (m.t === 'leave') {
      conn.spaces.delete(s.id);
      delete s.devices[conn.device];
      if (!Object.keys(s.devices).length) await this._delete(s.id);
      else this._push(s.id);
    }
    this._saveSoon();
  }

  async _keep(conn, m) {
    const now = Date.now();
    let s = this.spaces.get(m.space);
    if (!s) {
      const asked = [...this.spaces.values()].filter((x) => x.owner === conn.device).length;
      if (asked >= this.limits.spaces || this._stored() >= this.limits.total) {
        this.counts.full++;
        return conn.msg.send({ t: 'state', space: m.space, cores: {}, got: {}, knocks: [], full: true });
      }
      s = { id: m.space, owner: conn.device, at: now, closed: null, devices: {}, boxes: {} };
      this.spaces.set(s.id, s);
    }
    if (!conn.spaces.has(s.id)) conn.spaces.set(s.id, 0);
    s.at = now;
    const has = {};
    const listed = Array.isArray(m.cores) ? m.cores.slice(0, this.limits.cores) : [];
    let held = [...this.cores.values()].filter((x) => x.space === s.id).length;
    for (const x of listed) {
      if (!KEY.test(x?.key ?? '') || !isLen(x.length)) continue;
      has[x.key] = x.length;
      const e = this.cores.get(x.key);
      if (e) {
        // The first to bring a core says what may go of it.
        if (e.space === s.id && e.by === conn.device && isLen(x.from) && x.from > e.from) await this._trim(x.key, e, x.from);
        continue;
      }
      if (s.closed || held >= this.limits.cores) continue;
      held++;
      this.cores.set(x.key, { space: s.id, by: conn.device, from: isLen(x.from) ? x.from : 0, bytes: 0, full: false });
    }
    // Whoever started it says when it is over. The others still fetch what is here for a while.
    if (m.ended === true && s.owner === conn.device && !s.closed) {
      s.closed = now;
      s.boxes = {};
    }
    s.devices[conn.device] = { at: now, me: KEY.test(m.me ?? '') ? m.me : null, has };
    if (Array.isArray(m.boxes) && !s.closed) {
      const boxes = { ...s.boxes };
      for (const b of m.boxes.slice(0, this.limits.boxes)) {
        if (!KEY.test(b?.id ?? '') || !isLen(b.expires) || b.expires < now || (!boxes[b.id] && Object.keys(boxes).length >= this.limits.boxes)) continue;
        boxes[b.id] = { expires: Math.min(b.expires, now + this.limits.box), knocks: s.boxes[b.id]?.knocks ?? {} };
      }
      s.boxes = boxes;
    }
    for (const [k, e] of this.cores) {
      if (e.space !== s.id) continue;
      await this._open(k, e);
      this.live.get(k)?.core.replicate(conn.stream);
    }
    if (conn.spaces.has(s.id) && isLen(m.n)) conn.spaces.set(s.id, Math.max(m.n, conn.spaces.get(s.id))); // which of its lists this answers
    this._saveSoon();
    this._push(s.id);
  }

  _box(id) {
    for (const s of this.spaces.values()) if (s.boxes[id] && s.boxes[id].expires > Date.now()) return [s, s.boxes[id]];
    return [];
  }

  /** Someone with an invite. The request is sealed to it: only the group's phones can read who it is. */
  _knock(conn, m) {
    if (!KEY.test(m.box ?? '') || typeof m.data !== 'string' || m.data.length > this.limits.knock) return;
    const [s, box] = this._box(m.box);
    if (!s) return;
    const was = box.knocks[conn.device];
    if (was?.data === m.data) {
      if (was.reply) conn.msg.send({ t: 'reply', box: m.box, data: was.reply });
      return;
    }
    if (!was && Object.keys(box.knocks).length >= this.limits.knocks) return;
    box.knocks[conn.device] = { data: m.data, reply: null };
    this._saveSoon();
    this._push(s.id);
  }

  _answer(s, m) {
    const knock = s.boxes[m.box]?.knocks[m.id];
    if (!knock || knock.reply || typeof m.data !== 'string' || m.data.length > this.limits.knock) return;
    knock.reply = m.data;
    this.counts.joins++;
    for (const conn of this.conns) if (conn.device === m.id) conn.msg?.send({ t: 'reply', box: m.box, data: m.data });
    this._push(s.id);
  }

  /** Tells every phone of a space that is here what there is. Several changes make one message. */
  _push(id) {
    this.dirty.add(id);
    this.pushing ??= setTimeout(() => {
      this.pushing = null;
      const ids = [...this.dirty];
      this.dirty.clear();
      for (const x of ids) this._state(x);
    }, 50);
  }

  _state(id) {
    const s = this.spaces.get(id);
    if (!s) return;
    const cores = {};
    let full = false;
    for (const [k, e] of this.cores) {
      if (e.space !== id) continue;
      cores[k] = this._held(k, e);
      full ||= e.full;
    }
    const knocks = [];
    for (const [box, b] of Object.entries(s.boxes)) for (const [who, k] of Object.entries(b.knocks)) if (!k.reply) knocks.push({ box, id: who, data: k.data });
    for (const conn of this._here(id)) {
      const me = s.devices[conn.device]?.me;
      const got = {};
      for (const [d, x] of Object.entries(s.devices)) if (d !== conn.device) got[d] = (me && x.has[me]) ?? 0;
      conn.msg?.send({ t: 'state', space: id, n: conn.spaces.get(id), cores, got, knocks, ...(full ? { full } : {}) });
    }
  }

  // ---- cores ----

  /** How much of a core is here without a gap, counting what may go as here. */
  _held(k, e) {
    const core = this.live.get(k)?.core;
    if (core) e.length = e.from ? contiguousFrom(core, e.from) : core.contiguousLength;
    return e.length ?? 0;
  }

  async _open(k, e) {
    if (this.live.has(k)) return;
    const core = this.store.get({ key: unhex(k), active: true });
    const live = { core, range: null };
    this.live.set(k, live);
    await core.ready();
    core.on('append', () => this._fetch(k, e, live));
    core.on('download', (index, bytes) => {
      if (index < e.from) return void core.clear(index).catch(() => {}); // on its way when it was let go
      this._use(e, bytes);
      this._fetch(k, e, live);
      this._push(e.space);
      this._saveSoon();
    });
    this._fetch(k, e, live);
  }

  /** Fetches the rest of a core while there is room for it. */
  _fetch(k, e, live) {
    const l = this.limits;
    const used = (x) => this.used.get(x) ?? 0;
    const over = e.bytes >= l.core || used(e.space) >= l.space || used('by ' + e.by) >= l.device || used('total') >= l.total;
    if (over !== e.full) {
      e.full = over;
      if (over) this.counts.full++;
      this._push(e.space);
    }
    if (over) {
      live.range?.destroy();
      live.range = null;
    } else live.range ??= live.core.download({ start: e.from, end: -1 });
  }

  _use(e, bytes) {
    e.bytes += bytes;
    for (const k of ['total', e.space, 'by ' + e.by]) this.used.set(k, (this.used.get(k) ?? 0) + bytes);
  }

  /** Blocks before `from` are not needed any more (an older version of a shared app). */
  async _trim(k, e, from) {
    await this._open(k, e);
    const live = this.live.get(k);
    live.range?.destroy();
    live.range = null;
    for (let i = e.from; i < from; i++) {
      const block = await live.core.get(i, { wait: false }).catch(() => null);
      if (block) this._use(e, -block.length);
    }
    await live.core.clear(e.from, from).catch(() => {});
    e.from = from;
    this._fetch(k, e, live);
  }

  async _shut(k) {
    const live = this.live.get(k);
    if (!live) return;
    const e = this.cores.get(k);
    if (e) this._held(k, e);
    this.live.delete(k);
    live.range?.destroy();
    await live.core.close().catch(() => {});
  }

  /** No phone of this space is here: its cores need not be open. */
  _rest(id) {
    if (this._here(id).length) return;
    for (const [k, e] of this.cores) if (e.space === id) void this._shut(k);
    this._saveSoon();
  }

  async _delete(id) {
    this.spaces.delete(id);
    for (const conn of this.conns) conn.spaces.delete(id);
    for (const [k, e] of this.cores) {
      if (e.space !== id) continue;
      await this._shut(k);
      this._use(e, -e.bytes);
      this.cores.delete(k);
      const core = this.store.get({ key: unhex(k) });
      await core.ready().catch(() => {});
      await core.purge().catch(() => {});
    }
    this.used.delete(id);
    this._saveSoon();
  }

  async _sweep() {
    const now = Date.now();
    for (const s of [...this.spaces.values()]) {
      if (now - s.at < this.limits.idle && !(s.closed && now - s.closed > this.limits.closed)) {
        for (const [id, b] of Object.entries(s.boxes)) if (b.expires < now) delete s.boxes[id];
        continue;
      }
      this.counts.expired++;
      await this._delete(s.id);
    }
  }

  _stored() {
    return this.used.get('total') ?? 0;
  }

  // ---- relaying ----

  /** A phone this server keeps something for. */
  _known(device) {
    for (const s of this.spaces.values()) if (s.devices[device]) return true;
    return false;
  }

  _relayFor(conn) {
    const session = this.relay.accept(conn.stream, { id: conn.stream.remotePublicKey });
    session.on('error', () => {});
    session.on('pair', (isInitiator, token, stream) => {
      const t = hex(token);
      conn.links ??= new Map();
      conn.links.set(t, stream);
      stream.on('close', () => conn.links.delete(t));
      const other = [...this.conns].find((x) => x !== conn && x.links?.has(t));
      if (!other) return; // the second of the two decides
      const pair = { devices: [conn.device, other.device], streams: [stream, other.links.get(t)], bytes: 0 };
      const known = pair.devices.filter((d) => this._known(d));
      const busy = (d) => [...this.pairs].filter((p) => p.devices.includes(d)).length >= this.limits.relays || this._today(d).relayed >= this.limits.relayed;
      if (!known.length || known.some(busy)) {
        this.counts.relayRefused++;
        for (const x of pair.streams) x.destroy();
        return;
      }
      this.counts.relayed++;
      this.pairs.add(pair);
      for (const x of pair.streams) x.on('close', () => this._count(pair) || this.pairs.delete(pair));
    });
  }

  _today(who) {
    const day = Math.floor(Date.now() / DAY);
    let d = this.days.get(who);
    if (d?.day !== day) this.days.set(who, (d = { day, relayed: 0, sent: 0 }));
    return d;
  }

  _count(pair) {
    const now = Math.max(...pair.streams.map((x) => x.bytesReceived || x.bytesTransmitted || 0));
    const more = Math.max(0, now - pair.bytes);
    pair.bytes = Math.max(pair.bytes, now);
    this.counts.relayedBytes += more;
    for (const d of pair.devices) this._today(d).relayed += more;
  }

  async _tick() {
    for (const pair of this.pairs) {
      this._count(pair);
      if (pair.devices.some((d) => this._today(d).relayed >= this.limits.relayed)) for (const x of pair.streams) x.destroy();
    }
    for (const conn of this.conns) {
      const now = conn.stream.rawStream?.bytesTransmitted ?? 0;
      this._today(conn.ip).sent += Math.max(0, now - conn.sent);
      conn.sent = now;
      if (this._today(conn.ip).sent >= this.limits.sent) conn.stream.destroy();
    }
    const today = Math.floor(Date.now() / DAY);
    for (const [k, d] of this.days) if (d.day !== today) this.days.delete(k);
    if (Date.now() - (this.swept ?? 0) > 60_000 || this.tick < 1000) {
      this.swept = Date.now();
      await this._sweep();
    }
  }

  // ---- what survives a restart ----

  _load() {
    try {
      const x = JSON.parse(fs.readFileSync(path.join(this.dir, 'state.json'), 'utf-8'));
      for (const s of x.spaces) this.spaces.set(s.id, s);
      for (const [k, e] of x.cores) {
        this.cores.set(k, e);
        const { bytes } = e;
        e.bytes = 0;
        this._use(e, bytes);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err; // never start empty over a file that is there
    }
  }

  _saveSoon() {
    this.saving ??= setTimeout(() => this._save(), 1000);
  }

  _save() {
    clearTimeout(this.saving);
    this.saving = null;
    const f = path.join(this.dir, 'state.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify({ spaces: [...this.spaces.values()], cores: [...this.cores] }), { mode: 0o600 });
    fs.renameSync(f + '.tmp', f);
  }
}

/** The end of the unbroken run of blocks that starts at `from`. */
function contiguousFrom(core, from) {
  const gap = core.core.bitfield.firstUnset(from);
  return gap === -1 ? core.length : Math.min(gap, core.length);
}
