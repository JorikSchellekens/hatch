// The mailbox: a small always-on server for Hatch phones (SPEC 6.10). It keeps the sealed logs of
// groups and shared apps, so a change arrives while its writer is away. That is all it does: it has no
// key to anything it keeps, and passes no traffic on. The messages are in packages/bare/src/mailbox.js.
//
// It cannot prove that a log holds Hatch data: it is sealed. What keeps it from being anyone's free
// storage is that nothing stays: every log belongs to a space, spaces, phones and addresses have
// limits, a space nobody asks about goes, and when it is full it says so and keeps nothing new.
//
// Every space has a folder: a small file about it (space.json) and its own store. So nobody can stand
// in the way of another space, one that goes takes its files with it, and a file that cannot be
// written is one space's trouble.
import Corestore from 'corestore';
import Protomux from 'protomux';
import c from 'compact-encoding';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Door } from './door.js';

const PROTOCOL = 'hatch-mailbox/2';
const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
const is = (re) => (x) => typeof x === 'string' && re.test(x);
const isKey = is(/^[0-9a-f]{64}$/);
const isSig = is(/^[0-9a-f]{128}$/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isLen = (n) => Number.isSafeInteger(n) && n >= 0;
const MB = 1024 * 1024;
const DAY = 86_400_000;

/** What things take on the disk besides their bytes (measured, rounded up). */
export const COST = { space: 200 * 1024, core: 4096, block: 128 };

export const LIMITS = {
  total: 20_480 * MB, // everything kept here
  free: 512 * MB, // what the disk must have left
  core: 256 * MB, // one log
  space: 1024 * MB, // one group or share
  device: 2048 * MB, // what one phone asked to keep
  taken: 1024 * MB, // taken from one address in a day
  sent: 8192 * MB, // sent to one address in a day
  allSpaces: 5000,
  spaces: 200, // spaces one phone started
  started: 300, // spaces started from one address in a day
  open: 500, // spaces with a phone here at once
  cores: 200, // logs in one space
  devices: 100, // phones in one space
  about: 512 * 1024, // characters in what is said about one space: phones, notes, requests
  allAbout: 256 * MB, // and about all of them
  note: 8192, // characters in what a phone leaves for the others
  boxes: 50, // invites open in one space
  box: 30 * DAY, // an invite, at most
  knocks: 5, // people waiting at one invite
  knock: 2048, // characters in one request or reply
  idle: 60 * DAY, // a space no phone asked about
  closed: 30 * DAY, // a group that moved or ended: time for its other phones to hear so
  conns: 2000,
  perDevice: 4, // connections from one phone
  perIp: 64, // connections from one address
  message: 128 * 1024, // bytes in one message
  burst: 1000, // messages at once, from one connection
  rate: 50, // and a second after that
};

/** JSON of at most `max` bytes. Anything else ends the connection. */
const json = (max) => ({
  ...c.json,
  decode(state) {
    if (state.end - state.start > max) throw new Error('too long');
    return c.json.decode(state);
  },
});

export const spaceId = (key, maker) => hex(crypto.hash([b4a.from('hatch-mailbox-space-of'), unhex(key), unhex(maker)]));

export class MailboxServer {
  /** `dht`: Door options. `seed`: 32 bytes, the server's identity: phones know it by its public key. */
  constructor({ dir, seed, dht = {}, limits = {}, tick = 10_000, log = () => {} }) {
    this.dir = path.join(dir, 'spaces');
    this.seed = seed;
    this.dhtOpts = dht;
    this.limits = { ...LIMITS, ...limits };
    this.tick = tick;
    this.log = log;
    // id -> {id, key, maker, owner, made, at, closed, only, reader, devices: {device: {at, note, boxes}}, boxes: {box: {expires, knocks}},
    //        cores: {key: {by, from, bytes, length}}} and, not in the file, `live`: {store, cores: Map(key -> {core, range})}
    this.spaces = new Map();
    this.byKey = new Map(); // a space's or a reader's public key -> Set of space ids
    this.byBox = new Map(); // box -> Set of space ids
    this.conns = new Set(); // {stream, mux, device, ip, spaces: Map(id -> n), reads: Set(key), msg, taken, sent, tokens, at}
    this.days = new Map(); // address -> {day, started, taken, sent}
    this.dirty = new Set(); // spaces to tell about
    this.unsaved = new Set();
    this.used = new Map(); // 'total', 'about' or a phone -> bytes
    this.low = false; // the disk is nearly full, or does not take what is written
    this.failed = false;
    this.problems = new Map(); // where -> times, since the last line
    this.counts = { accepted: 0, refused: 0, expired: 0, full: 0, joins: 0, failed: 0 };
  }

  async ready() {
    fs.mkdirSync(this.dir, { recursive: true });
    this._load();
    this._disk();
    await this._sweep();
    this.keyPair = crypto.keyPair(this.seed);
    this.dht = new Door(this.dhtOpts);
    await this.dht.open(this.keyPair, (_, ip) => this._crowded(ip), (s) => this._accept(s));
    this.timer = setInterval(() => void this._tick().catch((err) => this.problem('tick', err)), this.tick);
    return { key: this.key };
  }

  get key() {
    return hex(this.keyPair.publicKey);
  }

  async close() {
    clearInterval(this.timer);
    clearTimeout(this.pushing);
    clearTimeout(this.saving);
    for (const conn of this.conns) conn.stream.destroy();
    await this.dht.destroy();
    for (const s of this.spaces.values()) await this._in(s, () => this._shut(s));
    this._save();
  }

  /** Numbers only: no keys, no addresses. */
  metrics() {
    let cores = 0;
    let open = 0;
    for (const s of this.spaces.values()) {
      cores += Object.keys(s.cores).length;
      if (s.live) open++;
    }
    return {
      connections: this.conns.size,
      spaces: this.spaces.size,
      spaces_open: open,
      cores,
      stored_bytes: this._used('total'),
      stored_limit_bytes: this.limits.total,
      disk_trouble: this.low || this.failed ? 1 : 0,
      connections_total: this.counts.accepted,
      connections_refused_total: this.counts.refused + (this.dht?.refused ?? 0),
      refused_full_total: this.counts.full,
      writes_failed_total: this.counts.failed,
      spaces_expired_total: this.counts.expired,
      joins_passed_total: this.counts.joins,
    };
  }

  /** At most a line a minute for each kind of trouble. */
  problem(where, err) {
    const n = this.problems.get(where);
    if (n !== undefined) return void this.problems.set(where, n + 1);
    this.problems.set(where, 0);
    this.log(where, String(err?.message ?? err).slice(0, 200));
    setTimeout(() => {
      const more = this.problems.get(where);
      this.problems.delete(where);
      if (more) this.log(where, `${more} more in a minute`);
    }, 60_000).unref();
  }

  // ---- connections ----

  _today(ip) {
    const day = Math.floor(Date.now() / DAY);
    let d = this.days.get(ip);
    if (d?.day !== day) this.days.set(ip, (d = { day, started: 0, taken: 0, sent: 0 }));
    return d;
  }

  _crowded(ip) {
    let n = 0;
    for (const x of this.conns) if (x.ip === ip) n++;
    const no = n >= this.limits.perIp || this.conns.size >= this.limits.conns || this._today(ip).sent >= this.limits.sent;
    if (no) this.counts.refused++;
    return no;
  }

  _accept(stream) {
    const device = hex(stream.remotePublicKey);
    const ip = stream.rawStream.remoteHost;
    stream.on('error', () => {});
    if (this._crowded(ip) || [...this.conns].filter((x) => x.device === device).length >= this.limits.perDevice) return stream.destroy();
    this.counts.accepted++;
    const conn = { stream, mux: Protomux.from(stream), device, ip, spaces: new Map(), reads: new Set(), sent: 0, tokens: this.limits.burst, at: Date.now() };
    this.conns.add(conn);
    const channel = conn.mux.createChannel({ protocol: PROTOCOL, onclose: () => stream.destroy() });
    conn.msg = channel.addMessage({
      encoding: json(this.limits.message),
      onmessage: (m) => {
        const now = Date.now();
        conn.tokens = Math.min(this.limits.burst, conn.tokens + ((now - conn.at) / 1000) * this.limits.rate) - 1;
        conn.at = now;
        if (conn.tokens < 0) return void stream.destroy();
        this._hear(conn, m).catch((err) => this.problem('message', err));
      },
    });
    channel.open();
    stream.on('close', () => {
      this.conns.delete(conn);
      for (const s of this.spaces.values()) if (s.live && !this._here(s).length) void this._in(s, () => this._shut(s));
    });
  }

  /** Who is here for a space: those that keep it and those that read it. */
  _here(s) {
    return [...this.conns].filter((x) => x.spaces.has(s.id) || (s.reader && x.reads.has(s.reader)) || (!s.closed && x.reads.has(s.key)));
  }

  /** What is done to a space is done one at a time. */
  _in(s, fn) {
    return (s.turn = (s.turn ?? Promise.resolve()).then(fn).catch((err) => this.problem('space', err)));
  }

  // ---- messages ----

  async _hear(conn, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'knock') return this._knock(conn, m);
    if (!isKey(m.key) || !isSig(m.sig) || !crypto.verify(conn.stream.handshakeHash, unhex(m.sig), unhex(m.key))) return;
    if (m.t === 'read') return this._read(conn, m.key);
    if (!isKey(m.maker)) return;
    const id = spaceId(m.key, m.maker);
    if (m.t === 'keep') return this._keep(conn, id, m);
    const s = this.spaces.get(id);
    if (!s?.devices[conn.device]) return;
    if (m.t === 'answer') return this._answer(s, m);
    if (m.t === 'leave')
      return this._in(s, async () => {
        conn.spaces.delete(id);
        delete s.devices[conn.device];
        if (!Object.keys(s.devices).length) return this._delete(s);
        this._boxes(s);
        this._changed(s);
        await this._shut(s);
      });
  }

  /** Once a group has moved to new keys only those its maker named may come. */
  _allowed(s, device) {
    return !s.only || s.only.includes(device);
  }

  /** Someone who may read what the holder of a key put here: a phone just let into a group, whoever has an app's link. */
  async _read(conn, key) {
    if (!conn.reads.has(key) && conn.reads.size >= this.limits.spaces) return;
    conn.reads.add(key);
    for (const id of this.byKey.get(key) ?? []) {
      const s = this.spaces.get(id);
      if (this._here(s).includes(conn)) await this._in(s, () => this._serve(s, conn));
    }
  }

  async _keep(conn, id, m) {
    const l = this.limits;
    const now = Date.now();
    const full = () => {
      this.counts.full++;
      conn.msg.send({ t: 'state', space: id, cores: {}, notes: {}, knocks: [], full: true });
    };
    let s = this.spaces.get(id);
    if (!s) {
      const day = this._today(conn.ip);
      if (this._full() || this.spaces.size >= l.allSpaces || day.started >= l.started || [...this.spaces.values()].filter((x) => x.owner === conn.device).length >= l.spaces) return full();
      day.started++;
      s = { id, key: m.key, maker: m.maker, owner: conn.device, made: now, at: now, closed: null, only: null, reader: null, devices: {}, boxes: {}, cores: {} };
      this.spaces.set(id, s);
      this._index(this.byKey, s.key, id);
      this._charge(s, COST.space);
    }
    return this._in(s, async () => {
      if (this.spaces.get(id) !== s || !this.conns.has(conn)) return;
      // Not in the group any more. What its maker left for it says so.
      if (!this._allowed(s, conn.device)) return void conn.msg.send({ t: 'state', space: id, cores: {}, notes: s.devices[s.maker]?.note ? { [s.maker]: s.devices[s.maker].note } : {}, knocks: [] });
      if (!s.devices[conn.device] && Object.keys(s.devices).length >= l.devices) return full();
      s.at = now;
      conn.spaces.set(id, isLen(m.n) ? m.n : 0);
      const maker = conn.device === s.maker;
      if (maker && m.ended && !s.closed) this._end(s, m.ended);
      if (maker && isKey(m.reader) && !s.reader) {
        s.reader = m.reader;
        this._index(this.byKey, s.reader, id);
      }
      const trims = [];
      for (const x of Array.isArray(m.cores) ? m.cores.slice(0, l.cores) : []) {
        if (!isKey(x?.key) || !isLen(x.length)) continue;
        const e = s.cores[x.key];
        const from = isLen(x.from) ? Math.min(x.from, x.length) : 0;
        if (e) {
          // The first to bring a log says what may go of it.
          if (e.by === conn.device && from > e.from) trims.push([x.key, from]);
        } else if ((!s.closed || s.only) && !this._full() && Object.keys(s.cores).length < l.cores) {
          s.cores[x.key] = { by: conn.device, from, bytes: 0, length: 0 };
          this._charge(s, COST.core, conn.device);
          if (!s.closed) await this._bring(s, x.key, conn.device);
        }
      }
      const was = s.devices[conn.device];
      const note = typeof m.note === 'string' && m.note.length <= l.note && this._room(s, m.note.length) ? m.note : (was?.note ?? null);
      const boxes = {};
      if (Array.isArray(m.boxes) && !s.closed) for (const b of m.boxes.slice(0, l.boxes)) if (isKey(b?.id) && isLen(b.expires) && b.expires > now) boxes[b.id] = Math.min(b.expires, now + l.box);
      s.devices[conn.device] = { at: now, note, boxes: this._room(s, Object.keys(boxes).length * 100) ? boxes : {} };
      this._boxes(s);
      await this._serve(s, conn);
      for (const [k, from] of trims) await this._trim(s, k, from);
      this._changed(s);
    });
  }

  /** It is over: a share that stopped (its last word can be read for a while), or a group that moved (by who is still in it). */
  _end(s, who) {
    s.closed = Date.now();
    if (!Array.isArray(who)) return;
    s.only = who.filter(isKey).slice(0, this.limits.devices);
    for (const d of Object.keys(s.devices)) if (!this._allowed(s, d)) delete s.devices[d];
    // What such a phone has open here ends with its connection.
    for (const conn of this._here({ ...s, closed: null })) if (!this._allowed(s, conn.device)) conn.stream.destroy();
  }

  /** An invite is open while a phone here says so. */
  _boxes(s) {
    const now = Date.now();
    const boxes = {};
    if (!s.closed)
      for (const d of Object.values(s.devices))
        for (const [id, expires] of Object.entries(d.boxes))
          if (expires > now && (boxes[id] || Object.keys(boxes).length < this.limits.boxes)) boxes[id] = { expires: Math.max(expires, boxes[id]?.expires ?? 0), knocks: s.boxes[id]?.knocks ?? {} };
    for (const id of Object.keys(s.boxes)) if (!boxes[id]) this._unindex(this.byBox, id, s.id);
    for (const id of Object.keys(boxes)) this._index(this.byBox, id, s.id);
    s.boxes = boxes;
  }

  /** Someone with an invite. The request is sealed to it: only the group's phones can read who it is. */
  _knock(conn, m) {
    const l = this.limits;
    if (!isKey(m.box) || typeof m.data !== 'string' || m.data.length > l.knock) return;
    for (const id of this.byBox.get(m.box) ?? []) {
      const s = this.spaces.get(id);
      const { knocks, expires } = s.boxes[m.box];
      const was = knocks[conn.device];
      if (was?.data === m.data && was.reply) conn.msg.send({ t: 'reply', box: m.box, data: was.reply });
      else if (was?.data === m.data) this._push(s);
      else if (expires > Date.now() && (was || Object.keys(knocks).length < l.knocks) && this._room(s, m.data.length + 200)) {
        knocks[conn.device] = { data: m.data, reply: null };
        this._changed(s);
      }
    }
  }

  _answer(s, m) {
    const knocks = isKey(m.box) && isKey(m.id) ? s.boxes[m.box]?.knocks : null;
    const knock = knocks && Object.hasOwn(knocks, m.id) ? knocks[m.id] : null;
    if (!knock || knock.reply || typeof m.data !== 'string' || m.data.length > this.limits.knock) return;
    knock.reply = m.data;
    this.counts.joins++;
    for (const conn of this.conns) if (conn.device === m.id) conn.msg.send({ t: 'reply', box: m.box, data: m.data });
    this._changed(s);
  }

  _changed(s) {
    this._push(s);
    this.unsaved.add(s);
    this.saving ??= setTimeout(() => this._save(), 1000);
  }

  /** Tells every phone of a space that is here what there is. Several changes make one message. */
  _push(s) {
    this.dirty.add(s);
    this.pushing ??= setTimeout(() => {
      this.pushing = null;
      const all = [...this.dirty];
      this.dirty.clear();
      for (const x of all) if (this.spaces.has(x.id)) this._state(x);
    }, 50);
  }

  _state(s) {
    const cores = {};
    let full = this._full();
    for (const [k, e] of Object.entries(s.cores)) {
      cores[k] = this._held(s, k);
      full ||= this._over(s, e);
    }
    const more = full ? { full } : {};
    const knocks = [];
    for (const [box, b] of Object.entries(s.boxes)) for (const [id, k] of Object.entries(b.knocks)) if (!k.reply) knocks.push({ box, id, data: k.data });
    for (const conn of this._here(s)) {
      if (conn.spaces.has(s.id)) {
        const notes = {};
        for (const [d, x] of Object.entries(s.devices)) if (d !== conn.device && x.note) notes[d] = x.note;
        conn.msg.send({ t: 'state', space: s.id, n: conn.spaces.get(s.id), cores, notes, knocks, ...more });
      }
      // A reader hears only which logs there are.
      for (const key of [s.key, s.reader]) if (key && conn.reads.has(key)) conn.msg.send({ t: 'state', space: key, cores });
    }
  }

  // ---- logs ----

  /**
   * A log its phone kept in a group that moves goes along to the new one: files are not copied when a
   * group moves. From here, not from the phone again; and one connection can carry a log only once.
   */
  async _bring(s, k, device) {
    for (const o of this.spaces.values()) {
      if (o.made >= s.made || o.cores[k]?.by !== device) continue; // only ever from an older one: two never wait for each other
      await this._in(o, async () => {
        if (!o.cores[k] || !(await this._open(o)) || !(await this._open(s))) return;
        const [from, to] = [o.live.cores.get(k), s.live.cores.get(k)];
        const [a, b] = [from.core.replicate(true), to.core.replicate(false)];
        for (const x of [a, b]) x.on('error', () => {});
        a.pipe(b).pipe(a);
        const start = o.cores[k].from;
        const end = from.core.contiguousLength;
        if (end > start) await Promise.race([to.core.download({ start, end }).done(), sleep(30_000)]);
        a.destroy();
        b.destroy();
        from.range?.destroy();
        await from.core.clear(0, from.core.length);
        await from.core.close();
        o.live.cores.delete(k);
        this._charge(o, -o.cores[k].bytes - COST.core, device);
        delete o.cores[k];
        this._changed(o);
        await this._shut(o);
      });
    }
  }

  /** Opens what a space has. False when too many are open. */
  async _open(s) {
    if (!s.live) {
      if ([...this.spaces.values()].filter((x) => x.live).length >= this.limits.open) {
        this.counts.full++;
        return false;
      }
      const live = { store: new Corestore(path.join(this.dir, s.id, 'store'), { active: false }), cores: new Map() };
      await live.store.ready();
      s.live = live;
    }
    for (const k of Object.keys(s.cores)) {
      if (s.live.cores.has(k)) continue;
      const core = s.live.store.get({ key: unhex(k), active: true });
      s.live.cores.set(k, { core, range: null });
      core.on('error', (err) => this.problem('log', err));
      await core.ready();
      core.on('append', () => this._fetch(s, k));
      core.on('download', (index, bytes) => {
        const e = s.cores[k];
        if (!e) return;
        if (index < e.from) return void core.clear(index).catch(() => {}); // on its way when it was let go
        this._charge(s, bytes + COST.block, e.by, e);
        for (const x of this._here(s)) if (x.device === e.by) this._today(x.ip).taken += bytes + COST.block;
        this._fetch(s, k);
        this._changed(s);
      });
      this._fetch(s, k);
    }
    return true;
  }

  /** What a space has, for the phones that are here. A phone is offered the logs of its own spaces and no others. */
  async _serve(s, conn) {
    if (!(await this._open(s))) return;
    for (const x of this._here(s)) for (const { core } of s.live.cores.values()) if (!x.stream.destroying && !core.core.replicator.attached(x.mux)) core.replicate(x.mux);
    if (this._here(s).includes(conn)) this._push(s);
    else if (!this._here(s).length) await this._shut(s);
  }

  /** How much of a log is here without a gap, counting what may go as here. */
  _held(s, k) {
    const e = s.cores[k];
    const core = s.live?.cores.get(k)?.core;
    if (core?.opened) e.length = e.from ? contiguousFrom(core, e.from) : core.contiguousLength;
    return e.length;
  }

  _used(who) {
    return this.used.get(who) ?? 0;
  }

  /** Nothing new is taken: there is no room, or the disk does not take it. */
  _full() {
    return this.low || this.failed || this._used('total') >= this.limits.total;
  }

  _over(s, e) {
    const l = this.limits;
    const from = [...this.conns].find((x) => x.device === e.by && x.spaces.has(s.id));
    return this._full() || e.bytes >= l.core || (s.bytes ?? 0) >= l.space || this._used('by ' + e.by) >= l.device || (!!from && this._today(from.ip).taken >= l.taken);
  }

  /** Fetches the rest of a log while there is room for it. */
  _fetch(s, k) {
    const x = s.live?.cores.get(k);
    if (!x || !s.cores[k]) return;
    if (this._over(s, s.cores[k])) {
      if (x.range) this.counts.full++;
      x.range?.destroy();
      x.range = null;
      this._push(s);
    } else x.range ??= x.core.download({ start: s.cores[k].from, end: -1 });
  }

  _charge(s, bytes, by = null, e = null) {
    s.bytes = (s.bytes ?? 0) + bytes;
    if (e) e.bytes += bytes;
    for (const who of ['total', ...(by ? ['by ' + by] : [])]) this.used.set(who, this._used(who) + bytes);
  }

  /** Blocks before `from` are not needed any more (an older version of a shared app). */
  async _trim(s, k, from) {
    const x = s.live?.cores.get(k);
    if (!x) return;
    const e = s.cores[k];
    from = Math.min(from, x.core.length);
    if (from <= e.from) return;
    x.range?.destroy();
    x.range = null;
    let bytes = 0;
    for (let i = e.from; i < from; i++) {
      const block = await x.core.get(i, { wait: false });
      if (block) bytes += block.length + COST.block;
    }
    await x.core.clear(e.from, from);
    e.from = from;
    this._charge(s, -bytes, e.by, e);
    this._fetch(s, k);
  }

  async _shut(s) {
    if (!s.live || (this._here(s).length && this.spaces.has(s.id) && !this.dht.destroyed)) return;
    for (const [k, x] of s.live.cores) {
      if (s.cores[k]) this._held(s, k);
      x.range?.destroy();
    }
    const { store } = s.live;
    s.live = null;
    this.unsaved.add(s);
    await store.close();
  }

  async _delete(s) {
    this.spaces.delete(s.id);
    for (const conn of this.conns) conn.spaces.delete(s.id);
    for (const key of [s.key, s.reader]) if (key) this._unindex(this.byKey, key, s.id);
    for (const id of Object.keys(s.boxes)) this._unindex(this.byBox, id, s.id);
    for (const e of Object.values(s.cores)) this._charge(s, -e.bytes - COST.core, e.by);
    this._charge(s, -COST.space);
    this.used.set('about', this._used('about') - (s.about ?? 0));
    for (const [who, n] of this.used) if (n <= 0) this.used.delete(who);
    await this._shut(s);
    fs.rmSync(path.join(this.dir, s.id), { recursive: true, force: true });
  }

  _index(map, key, id) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(id);
  }

  _unindex(map, key, id) {
    map.get(key)?.delete(id);
    if (!map.get(key)?.size) map.delete(key);
  }

  // ---- time ----

  async _sweep() {
    const now = Date.now();
    for (const s of [...this.spaces.values()]) {
      if (now - s.at >= this.limits.idle || (s.closed && now - s.closed > this.limits.closed)) {
        this.counts.expired++;
        await this._in(s, () => this.spaces.has(s.id) && this._delete(s));
      } else if (Object.values(s.boxes).some((b) => b.expires < now)) {
        this._boxes(s);
        this._changed(s);
      }
    }
  }

  async _tick() {
    for (const conn of this.conns) {
      const { bytesTransmitted: now = 0 } = conn.stream.rawStream ?? {};
      this._today(conn.ip).sent += Math.max(0, now - conn.sent);
      conn.sent = now;
      if (this._today(conn.ip).sent >= this.limits.sent) conn.stream.destroy();
    }
    const today = Math.floor(Date.now() / DAY);
    for (const [ip, d] of this.days) if (d.day !== today) this.days.delete(ip);
    const was = this._full();
    this._disk();
    if (this.unsaved.size) this._save();
    if (was && !this._full()) for (const s of this.spaces.values()) if (s.live) for (const k of s.live.cores.keys()) this._fetch(s, k);
    if (Date.now() - (this.swept ?? 0) > 60_000 || this.tick < 1000) {
      this.swept = Date.now();
      await this._sweep();
    }
  }

  _disk() {
    try {
      const { bavail, bsize } = fs.statfsSync(this.dir);
      this.low = bavail * bsize < this.limits.free;
    } catch (err) {
      this.problem('disk', err);
    }
  }

  // ---- what survives a restart ----

  /** Whether that much more may be said about a space. It counts at once; _save sets it right. */
  _room(s, more) {
    if ((s.about ?? 0) + more > this.limits.about || this._used('about') + more > this.limits.allAbout) return false;
    s.about = (s.about ?? 0) + more;
    this.used.set('about', this._used('about') + more);
    return true;
  }

  _load() {
    for (const id of fs.readdirSync(this.dir)) {
      let s;
      let text;
      try {
        text = fs.readFileSync(path.join(this.dir, id, 'space.json'), 'utf-8');
        s = JSON.parse(text);
      } catch (err) {
        // Not a space yet, or one that cannot be read: the phones bring it again.
        this.problem('load', err);
        fs.rmSync(path.join(this.dir, id), { recursive: true, force: true });
        continue;
      }
      this.spaces.set(id, s);
      for (const key of [s.key, s.reader]) if (key) this._index(this.byKey, key, id);
      for (const box of Object.keys(s.boxes)) this._index(this.byBox, box, id);
      s.bytes = 0;
      this._charge(s, COST.space);
      for (const e of Object.values(s.cores)) this._charge(s, e.bytes + COST.core, e.by);
      s.about = text.length;
      this.used.set('about', this._used('about') + s.about);
    }
  }

  /** What cannot be written is tried again (_tick); until then nothing new is taken. */
  _save() {
    clearTimeout(this.saving);
    this.saving = null;
    let failed = false;
    for (const s of this.unsaved) {
      if (this.spaces.get(s.id) !== s) {
        this.unsaved.delete(s);
        continue;
      }
      const { live, turn, about, bytes, ...keep } = s;
      const text = JSON.stringify(keep);
      this.used.set('about', this._used('about') + text.length - (about ?? 0));
      s.about = text.length;
      const f = path.join(this.dir, s.id, 'space.json');
      try {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f + '.tmp', text, { mode: 0o600 });
        fs.renameSync(f + '.tmp', f);
        this.unsaved.delete(s);
      } catch (err) {
        failed = true;
        this.counts.failed++;
        this.problem('save', err);
      }
    }
    this.failed = failed;
  }
}

/** The end of the unbroken run of blocks that starts at `from`. */
function contiguousFrom(core, from) {
  const gap = core.core.bitfield.firstUnset(from);
  return gap === -1 ? core.length : Math.min(gap, core.length);
}
