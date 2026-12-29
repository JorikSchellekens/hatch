// The mailbox: a small always-on server for Hatch phones (SPEC 6.10). It keeps the sealed logs of
// groups and shared apps, so a change arrives while its writer is away. That is all it does: it has no
// key to anything it keeps, and passes no traffic on. The messages are in packages/bare/src/mailbox.js.
//
// It cannot prove that a log holds Hatch data: it is sealed. What keeps it from being anyone's free
// storage is that nothing stays: every log belongs to a space, spaces, phones and addresses have
// limits, a space nobody asks about goes, and when it is full it says so and keeps nothing new.
//
// Every space is an island. What it holds is kept under the space and the log, never under the log
// alone: the same log in two spaces is stored twice and replicated in two rooms (room.js), nothing moves
// from one space to another, and whoever asks is answered from the spaces they showed the key of. A space
// has a folder of its own: a small file about it (space.json) and its own store. So one space can only be
// felt in another through the limits that count for everybody.
import Corestore from 'corestore';
import Protomux from 'protomux';
import c from 'compact-encoding';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Door } from './door.js';
import { Room } from './room.js';

const PROTOCOL = 'hatch-mailbox/3';
const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
const is = (re) => (x) => typeof x === 'string' && re.test(x);
const isKey = is(/^[0-9a-f]{64}$/);
const isSig = is(/^[0-9a-f]{128}$/);
const isLen = (n) => Number.isSafeInteger(n) && n >= 0;
const MB = 1024 * 1024;
const DAY = 86_400_000;

/**
 * What things take on the disk besides their bytes (measured, rounded up). `fresh`: a block just written,
 * which is also in the store's journal. The files are weighed too (_weigh): that is what counts in the end.
 */
export const COST = { space: 200 * 1024, core: 4096, block: 128, fresh: 2048 };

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
  listed: 5000, // logs added from one address in a day
  logs: 5000, // logs open at once
  links: 20_000, // logs offered on a connection, over all connections
  perIpLinks: 1500, // and over those from one address
  rooms: 10, // spaces under one key that somebody who only has that key is shown, and one invite is passed to: the oldest
  devices: 100, // phones in one space
  about: 512 * 1024, // characters in what is said about one space: phones, notes, requests
  allAbout: 256 * MB, // and about all of them
  note: 8192, // characters in what a phone leaves for the others
  boxes: 50, // invites open in one space
  box: 30 * DAY, // an invite, at most
  knocks: 5, // people waiting at one invite
  replies: 20, // answers kept for people who may ask again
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

/** Blocks asked of one connection for one log at a time: what can still arrive when a limit is reached. */
const INFLIGHT = [16, 64];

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
    this.root = dir;
    this.dir = path.join(dir, 'spaces');
    this.seed = seed;
    this.dhtOpts = dht;
    this.limits = { ...LIMITS, ...limits };
    this.tick = tick;
    this.log = log;
    // id -> {id, key, maker, owner, made, at, closed, only, reader, devices: {device: {at, note, boxes}}, boxes: {box: {expires, knocks}},
    //        cores: {key: {by, from, bytes, length}}} and, not in the file (KEPT), `live`: {store, cores: Map(key -> {core, range})},
    //        `bytes` counted, `extra` more on the disk than that, `about` characters in the file, `news` to write before it is told
    this.spaces = new Map();
    this.byKey = new Map(); // a space's or a reader's public key -> Set of space ids, oldest first
    this.byBox = new Map(); // box -> Set of space ids, oldest first
    this.conns = new Set(); // {stream, mux, device, ip, spaces: Map(id -> n), reads: Map(key -> maker or null), rooms: Map(id -> Room), msg, sent, tokens, at}
    this.days = new Map(); // address (_who) -> {started, listed, taken, sent}
    this.day = 0;
    this.going = new Map(); // id -> promise: a space of which the files are being removed
    this.logs = 0; // open
    this.dirty = new Set(); // spaces to tell about
    this.unsaved = new Set();
    this.used = new Map(); // 'total', 'about' or a phone -> bytes
    this.low = false; // the disk is nearly full, or does not take what is written
    this.failing = new Set(); // spaces of which the file could not be written
    this.broken = 0; // bytes in what was set aside (_load)
    this.problems = new Map(); // where -> times, since the last line
    this.counts = { accepted: 0, refused: 0, expired: 0, full: 0, joins: 0, failed: 0 };
  }

  async ready() {
    fs.mkdirSync(this.dir, { recursive: true });
    this._load();
    this._loadDays();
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
    for (const conn of this.conns) conn.stream.destroy();
    await this.dht.destroy();
    for (const s of this.spaces.values()) await this._in(s, () => this._shut(s));
    for (const s of this.unsaved) await this._save(s);
    for (const going of [...this.going.values()]) await going;
    this._saveDays();
  }

  /** The disk does not take what is written. */
  get failed() {
    return this.failing.size > 0;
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
      cores_open: this.logs,
      links: this._links(),
      stored_bytes: this._used('total'),
      stored_limit_bytes: this.limits.total,
      disk_trouble: this.low || this.failed ? 1 : 0,
      connections_total: this.counts.accepted,
      connections_refused_total: this.counts.refused + (this.dht?.refused ?? 0),
      refused_full_total: this.counts.full,
      writes_failed_total: this.counts.failed,
      broken_bytes: this.broken,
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

  /** An address as it is kept for a day: only this server can tell which one it is, and tomorrow it is another. */
  _who(ip) {
    return hex(crypto.hash([b4a.from('hatch-mailbox-address'), this.seed, b4a.from(`${this.day} ${ip}`)])).slice(0, 24);
  }

  _today(ip) {
    const day = Math.floor(Date.now() / DAY);
    if (day !== this.day) {
      this.day = day;
      this.days.clear();
    }
    const who = this._who(ip);
    if (!this.days.has(who)) this.days.set(who, { started: 0, listed: 0, taken: 0, sent: 0 });
    return this.days.get(who);
  }

  _crowded(ip) {
    let n = 0;
    for (const x of this.conns) if (x.ip === ip) n++;
    const no = n >= this.limits.perIp || this.conns.size >= this.limits.conns || this._today(ip).sent >= this.limits.sent;
    if (no) this.counts.refused++;
    return no;
  }

  _address(stream) {
    return stream.rawStream.remoteHost;
  }

  _accept(stream) {
    const device = hex(stream.remotePublicKey);
    const ip = this._address(stream);
    stream.on('error', () => {});
    if (this._crowded(ip) || [...this.conns].filter((x) => x.device === device).length >= this.limits.perDevice) return stream.destroy();
    this.counts.accepted++;
    const conn = { stream, mux: Protomux.from(stream), device, ip, spaces: new Map(), reads: new Map(), rooms: new Map(), sent: 0, tokens: this.limits.burst, at: Date.now() };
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
      for (const id of new Set([...conn.rooms.keys(), ...conn.spaces.keys()])) {
        this._leave(conn, id);
        const s = this.spaces.get(id);
        if (s) void this._in(s, () => this._shut(s)); // unless somebody else is here
      }
    });
  }

  /** The oldest spaces under a key or box. Others may have started one there too: those are in nobody's way. */
  _under(map, key) {
    return [...(map.get(key) ?? [])].slice(0, this.limits.rooms);
  }

  /** The spaces somebody with only this key is shown. Whoever knows the maker sees the one that device itself lets the key read. */
  _shown(key, maker) {
    if (!maker) return this._under(this.byKey, key);
    return [...(this.byKey.get(key) ?? [])].filter((id) => this.spaces.get(id).maker === maker && this.spaces.get(id).reader === key).slice(0, this.limits.rooms);
  }

  /** Whether a connection is in a space: to keep it, or to read it. */
  _inside(conn, s) {
    if (conn.spaces.has(s.id)) return true;
    const reads = (key) => conn.reads.has(key) && this._shown(key, conn.reads.get(key)).includes(s.id);
    return (!!s.reader && reads(s.reader)) || (!s.closed && reads(s.key));
  }

  _here(s) {
    return [...this.conns].filter((x) => this._inside(x, s));
  }

  /** Ends what a connection has of one space, and nothing else it has. */
  _leave(conn, id) {
    conn.rooms.get(id)?.close();
    conn.rooms.delete(id);
    conn.spaces.delete(id);
  }

  /** Logs offered on connections: on all, or on those from one address. */
  _links(ip = null) {
    let n = 0;
    for (const x of this.conns) if (ip === null || x.ip === ip) for (const room of x.rooms.values()) n += room.logs.size;
    return n;
  }

  /** Whether `n` more logs can be offered to a connection. */
  _fits(conn, n) {
    return n <= 0 || (this._links() + n <= this.limits.links && this._links(conn.ip) + n <= this.limits.perIpLinks);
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
    if (m.t === 'read') return this._read(conn, m.key, isKey(m.maker) ? m.maker : null);
    if (!isKey(m.maker)) return;
    const id = spaceId(m.key, m.maker);
    if (m.t === 'keep') return this._keep(conn, id, m);
    const s = this.spaces.get(id);
    if (!s?.devices[conn.device]) return;
    if (m.t === 'answer') return this._answer(s, m);
    if (m.t === 'leave')
      return this._in(s, async () => {
        this._leave(conn, id);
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
  async _read(conn, key, maker) {
    if (!conn.reads.has(key) && conn.reads.size >= this.limits.spaces) return;
    conn.reads.set(key, maker);
    for (const id of this._shown(key, maker)) {
      const s = this.spaces.get(id);
      await this._in(s, () => (this.spaces.get(id) === s && this._inside(conn, s) ? this._serve(s, conn) : null));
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
      s = { id, key: m.key, maker: m.maker, owner: conn.device, made: now, at: now, closed: null, only: null, reader: null, devices: {}, boxes: {}, cores: {}, turn: this.going.get(id) };
      this.spaces.set(id, s);
      this._index(this.byKey, s.key, id);
      this._charge(s, COST.space);
    }
    return this._in(s, async () => {
      if (this.spaces.get(id) !== s || !this.conns.has(conn)) return;
      if (!this._allowed(s, conn.device)) return this._tellOut(s, conn);
      const maker = conn.device === s.maker;
      if (!s.devices[conn.device] && Object.keys(s.devices).length >= l.devices && !maker) return full();
      s.at = now;
      conn.spaces.set(id, isLen(m.n) ? m.n : 0);
      const out = maker && m.ended && !s.closed ? this._end(s, m.ended) : [];
      if (maker && isKey(m.reader) && !s.reader) {
        s.reader = m.reader;
        this._index(this.byKey, s.reader, id);
      }
      const trims = [];
      const day = this._today(conn.ip);
      let more = Object.keys(s.cores).length - (conn.rooms.get(id)?.logs.size ?? 0);
      for (const x of Array.isArray(m.cores) ? m.cores.slice(0, l.cores) : []) {
        if (!isKey(x?.key) || !isLen(x.length)) continue;
        // Only the maker of a space says what may go of a log (an older version of a shared app).
        const from = maker && isLen(x.from) ? Math.min(x.from, x.length) : 0;
        const e = s.cores[x.key];
        if (e) {
          if (from > e.from) trims.push([x.key, from]);
        } else if ((!s.closed || s.only) && !this._full() && Object.keys(s.cores).length < l.cores && day.listed < l.listed && this.logs < l.logs && this._fits(conn, more + 1)) {
          s.cores[x.key] = { by: conn.device, from, bytes: 0, length: 0 };
          this._charge(s, COST.core, conn.device);
          day.listed++;
          more++;
        } else if (!s.closed || s.only) this.counts.full++;
      }
      const was = s.devices[conn.device];
      const note = typeof m.note === 'string' && m.note.length <= l.note && this._room(s, m.note.length) ? m.note : (was?.note ?? null);
      const boxes = {};
      if (Array.isArray(m.boxes) && !s.closed) for (const b of m.boxes.slice(0, l.boxes)) if (isKey(b?.id) && isLen(b.expires) && b.expires > now) boxes[b.id] = Math.min(b.expires, now + l.box);
      s.devices[conn.device] = { at: now, note, boxes: this._room(s, Object.keys(boxes).length * 100) ? boxes : {} };
      this._boxes(s);
      for (const x of out) this._tellOut(s, x);
      await this._serve(s, conn);
      for (const [k, from] of trims) await this._trim(s, k, from);
      this._changed(s);
    });
  }

  /** It is over: a share that stopped (its last word can be read for a while), or a group that moved (by who is still in it). Returns who is out. */
  _end(s, who) {
    const were = this._here(s);
    s.closed = Date.now();
    if (Array.isArray(who)) {
      s.only = who.filter(isKey).slice(0, this.limits.devices);
      for (const d of Object.keys(s.devices)) if (!this._allowed(s, d)) delete s.devices[d];
      for (const conn of were) if (!this._allowed(s, conn.device)) conn.spaces.delete(s.id);
    }
    const out = were.filter((conn) => !this._inside(conn, s));
    for (const conn of out) this._leave(conn, s.id);
    return out.filter((conn) => !this._allowed(s, conn.device));
  }

  /** Not in the group any more. What its maker left for it says so. */
  _tellOut(s, conn) {
    const note = s.devices[s.maker]?.note;
    conn.msg.send({ t: 'state', space: s.id, cores: {}, notes: note ? { [s.maker]: note } : {}, knocks: [] });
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
    for (const id of Object.keys(boxes)) if (!s.boxes[id]) this._index(this.byBox, id, s.id);
    s.boxes = boxes;
  }

  /** Someone with an invite. The request is sealed to it: only the group's phones can read who it is. */
  _knock(conn, m) {
    const l = this.limits;
    if (!isKey(m.box) || typeof m.data !== 'string' || m.data.length > l.knock) return;
    for (const id of this._under(this.byBox, m.box)) {
      const s = this.spaces.get(id);
      const { knocks, expires } = s.boxes[m.box];
      const was = knocks[conn.device];
      if (was?.data === m.data && was.reply) conn.msg.send({ t: 'reply', box: m.box, data: was.reply });
      else if (was?.data === m.data) this._push(s);
      else if (expires > Date.now() && (was || Object.values(knocks).filter((k) => !k.reply).length < l.knocks) && this._room(s, m.data.length + 200)) {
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
    // Kept for whoever did not hear it, the latest ones.
    delete knocks[m.id];
    knocks[m.id] = knock;
    for (const id of Object.keys(knocks).filter((x) => knocks[x].reply).slice(0, -this.limits.replies)) delete knocks[id];
    this.counts.joins++;
    for (const conn of this.conns) if (conn.device === m.id) conn.msg.send({ t: 'reply', box: m.box, data: m.data });
    this._changed(s);
  }

  /** Something about a space changed: written first, then told. What a phone hears is still so after a crash. */
  _changed(s) {
    s.news = true;
    this._push(s);
  }

  /** Tells every phone of a space that is here what there is. Several changes make one message. */
  _push(s) {
    this.dirty.add(s);
    this.pushing ??= setTimeout(() => {
      this.pushing = null;
      const all = [...this.dirty];
      this.dirty.clear();
      for (const x of all) void this._tell(x);
    }, 100);
  }

  _tell(s) {
    return this._in(s, async () => {
      await (s.news ? this._save(s) : s.writing);
      if (this.spaces.get(s.id) === s) this._state(s);
    });
  }

  _state(s) {
    const cores = {};
    let full = this._full();
    for (const [k, e] of Object.entries(s.cores)) {
      cores[k] = this._held(s, k);
      full ||= this._over(s, e);
    }
    const knocks = [];
    for (const [box, b] of Object.entries(s.boxes)) for (const [id, k] of Object.entries(b.knocks)) if (!k.reply) knocks.push({ box, id, data: k.data });
    for (const conn of this._here(s)) {
      if (conn.spaces.has(s.id)) {
        const notes = {};
        for (const [d, x] of Object.entries(s.devices)) if (d !== conn.device && x.note) notes[d] = x.note;
        const short = full || !conn.rooms.has(s.id) || this._tired(conn);
        conn.msg.send({ t: 'state', space: s.id, n: conn.spaces.get(s.id), cores, notes, knocks, ...(short ? { full: true } : {}) });
      }
      // A reader hears only which logs there are, and in which space.
      for (const key of new Set([s.key, s.reader])) if (key && conn.reads.has(key) && conn.rooms.has(s.id)) conn.msg.send({ t: 'state', space: key, id: s.id, cores });
    }
  }

  // ---- logs ----

  /** Opens what a space has. False when too much is open. */
  async _open(s) {
    if (this.logs + Object.keys(s.cores).length - (s.live?.cores.size ?? 0) > this.limits.logs) {
      this.counts.full++;
      return false;
    }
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
      this.logs++;
      core.on('error', (err) => this.problem('log', err));
      await core.ready();
      core.core.replicator.setInflightRange(...INFLIGHT);
      core.on('append', () => this._fetch(s, k));
      core.on('peer-add', (peer) => this._pace(peer));
      core.on('download', (index, bytes, peer) => {
        const e = s.cores[k];
        if (!e) return;
        // Whoever sent it is who it is taken from, whoever asked to keep it.
        const conn = peer?.protomux.conn;
        if (conn) {
          this._today(conn.ip).taken += bytes + COST.fresh;
          if (this._tired(conn)) this._paceAll();
        }
        if (index < e.from) return void core.clear(index).catch(() => {}); // on its way when it was let go
        this._charge(s, bytes + COST.block, e.by, e);
        this._extra(s, (s.extra ?? 0) + COST.fresh);
        this.unsaved.add(s);
        this._fetch(s, k);
        this._push(s);
      });
      this._fetch(s, k);
    }
    return true;
  }

  /** What a space has, for the phones that are here. Each is offered the logs of its own spaces, each space in a room of its own. */
  async _serve(s, conn) {
    const size = Object.keys(s.cores).length;
    if (this._fits(conn, size - (conn.rooms.get(s.id)?.logs.size ?? 0)) && (await this._open(s)))
      for (const x of this._here(s)) {
        let room = x.rooms.get(s.id);
        if (x.stream.destroying || !this._fits(x, size - (room?.logs.size ?? 0))) continue;
        if (!room) {
          room = Object.assign(new Room(x.mux, s.id), { conn: x });
          x.rooms.set(s.id, room);
        }
        for (const { core } of s.live.cores.values()) room.add(core.core.replicator);
      }
    else this.counts.full++;
    if (this._here(s).includes(conn)) this._push(s);
    else if (!this._here(s).length) await this._shut(s);
  }

  /** As much was taken from an address today as may be. */
  _tired(conn) {
    return this._today(conn.ip).taken >= this.limits.taken;
  }

  /** Asks nothing more of a connection from such an address, and goes on when it may again. */
  _pace(peer) {
    peer.inflightRange = this._tired(peer.protomux.conn) ? [0, 0] : INFLIGHT;
  }

  _paceAll() {
    for (const conn of this.conns)
      for (const room of conn.rooms.values())
        for (const r of room.logs) {
          for (const peer of r.peers) if (peer.protomux === room) this._pace(peer);
          r.queueUpdateAll();
        }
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
    return this._full() || e.bytes >= l.core || (s.bytes ?? 0) >= l.space || this._used('by ' + e.by) >= l.device;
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

  /** What the files of a space take besides what is counted. It counts for the whole server, not against the space. */
  _extra(s, bytes) {
    this.used.set('total', this._used('total') + bytes - (s.extra ?? 0));
    s.extra = bytes;
  }

  _weigh(s) {
    try {
      this._extra(s, Math.max(0, weight(path.join(this.dir, s.id)) - s.bytes));
    } catch (err) {
      if (err.code !== 'ENOENT') this.problem('disk', err); // a file that went while it was looked at: next time
    }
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
    s.trimmed = true;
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
    const { store, cores } = s.live;
    s.live = null;
    this.logs -= cores.size;
    this.unsaved.add(s);
    // The journal is not needed any more then, and it can be many times what it is about.
    if (this.spaces.has(s.id)) {
      const { db } = store.storage;
      await db.flush().then(() => s.trimmed && db.compact({ reclaim: true })).catch((err) => this.problem('storage', err));
      s.trimmed = false;
    }
    await store.close();
    if (this.spaces.has(s.id)) this._weigh(s);
  }

  async _delete(s) {
    this.spaces.delete(s.id);
    this.unsaved.delete(s);
    this.failing.delete(s);
    for (const key of new Set([s.key, s.reader])) if (key) this._unindex(this.byKey, key, s.id);
    for (const id of Object.keys(s.boxes)) this._unindex(this.byBox, id, s.id);
    for (const conn of this.conns) this._leave(conn, s.id);
    const gone = (async () => {
      await s.writing;
      await this._shut(s);
      // First what says that it is a space: if this stops half way, the rest is no space at the next start.
      const dir = path.join(this.dir, s.id);
      await fsp.rm(path.join(dir, 'space.json'), { force: true });
      await fsp.rm(dir, { recursive: true, force: true });
    })().catch((err) => this.problem('delete', err));
    this.going.set(s.id, gone);
    await gone;
    if (this.going.get(s.id) === gone) this.going.delete(s.id);
    for (const e of Object.values(s.cores)) this._charge(s, -e.bytes - COST.core, e.by);
    this._charge(s, -COST.space);
    this._extra(s, 0);
    this.used.set('about', this._used('about') - (s.about ?? 0));
    for (const [who, n] of this.used) if (n <= 0) this.used.delete(who);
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
      if (now > conn.sent) this._today(conn.ip).sent += now - conn.sent;
      conn.sent = now;
      if (this._today(conn.ip).sent >= this.limits.sent) conn.stream.destroy();
    }
    this._today('');
    this._paceAll();
    this._saveDays();
    const was = this._full();
    this._disk();
    for (const s of this.spaces.values()) if (s.live) this._weigh(s);
    for (const s of [...this.unsaved, ...this.failing]) await this._save(s);
    for (const s of this.spaces.values()) {
      if (was && !this._full() && s.live) for (const k of s.live.cores.keys()) this._fetch(s, k);
      // Somebody for whom there was no place.
      const waits = this._here(s).find((x) => !x.rooms.has(s.id));
      if (waits) await this._in(s, () => this._serve(s, waits));
    }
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
    const found = [];
    for (const id of fs.readdirSync(this.dir)) {
      const dir = path.join(this.dir, id);
      try {
        const text = fs.readFileSync(path.join(dir, 'space.json'), 'utf-8');
        found.push([kept(JSON.parse(text), id), text]);
      } catch (err) {
        // Not a space yet, or not any more: nobody was told that it is here.
        if (err.code === 'ENOENT') fs.rmSync(dir, { recursive: true, force: true });
        else this._setAside(id, err);
      }
    }
    try {
      this.broken = weight(path.join(this.root, 'broken'));
    } catch {}
    this.used.set('total', this.broken);
    found.sort(([a], [b]) => a.made - b.made); // the oldest first under every key
    for (const [s, text] of found) {
      this.spaces.set(s.id, s);
      for (const key of new Set([s.key, s.reader])) if (key) this._index(this.byKey, key, s.id);
      for (const box of Object.keys(s.boxes)) this._index(this.byBox, box, s.id);
      s.bytes = 0;
      s.extra = 0;
      this._charge(s, COST.space);
      for (const e of Object.values(s.cores)) this._charge(s, e.bytes + COST.core, e.by);
      this._weigh(s);
      s.about = text.length;
      this.used.set('about', this._used('about') + s.about);
    }
  }

  /** What cannot be read is kept for a person to look at. The phones bring the space again, to a new folder. */
  _setAside(id, err) {
    this.problem('load', err);
    try {
      fs.mkdirSync(path.join(this.root, 'broken'), { recursive: true });
      fs.renameSync(path.join(this.dir, id), path.join(this.root, 'broken', `${Date.now()}-${id}`));
    } catch (e) {
      this.problem('load', e);
    }
  }

  /** Writes what is known about a space, so that it is there after a power cut: the old file or the new one, whole. */
  _save(s) {
    return (s.writing = (s.writing ?? Promise.resolve()).then(async () => {
      if (this.spaces.get(s.id) !== s) return;
      await this.going.get(s.id);
      s.news = false;
      this.unsaved.delete(s);
      const text = JSON.stringify(Object.fromEntries(KEPT.map((k) => [k, s[k]])));
      this.used.set('about', this._used('about') + text.length - (s.about ?? 0));
      s.about = text.length;
      const dir = path.join(this.dir, s.id);
      const f = path.join(dir, 'space.json');
      try {
        await fsp.mkdir(dir, { recursive: true });
        await synced(f + '.tmp', 'w', (h) => h.writeFile(text));
        await fsp.rename(f + '.tmp', f);
        await synced(dir, 'r');
        this.failing.delete(s);
      } catch (err) {
        if (this.spaces.get(s.id) === s) this.failing.add(s); // tried again (_tick); until then nothing new is taken
        this.counts.failed++;
        this.problem('save', err);
      }
    }));
  }

  /** What each address did today, so that a restart does not start the day again. */
  _saveDays() {
    const text = JSON.stringify({ day: this.day, days: Object.fromEntries(this.days) });
    if (text === this.daysSaved) return;
    const f = path.join(this.root, 'today.json');
    try {
      fs.writeFileSync(f + '.tmp', text, { mode: 0o600 });
      fs.renameSync(f + '.tmp', f);
      this.daysSaved = text;
    } catch (err) {
      this.problem('save', err);
    }
  }

  _loadDays() {
    this._today('');
    try {
      const { day, days } = JSON.parse(fs.readFileSync(path.join(this.root, 'today.json'), 'utf-8'));
      if (day === this.day) for (const [who, d] of Object.entries(days)) if (['started', 'listed', 'taken', 'sent'].every((k) => isLen(d[k]))) this.days.set(who, d);
    } catch (err) {
      if (err.code !== 'ENOENT') this.problem('load', err);
    }
  }
}

/** What of a space is in its file. */
const KEPT = ['id', 'key', 'maker', 'owner', 'made', 'at', 'closed', 'only', 'reader', 'devices', 'boxes', 'cores'];

/** A space from its file, or an error when that is not what it is. */
function kept(s, id) {
  const all = (o, ok) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.entries(o).every(([k, v]) => isKey(k) && !!v && typeof v === 'object' && ok(v));
  const ok =
    isKey(s?.key) && isKey(s.maker) && isKey(s.owner) && s.id === id && spaceId(s.key, s.maker) === id && isLen(s.made) && isLen(s.at) &&
    (s.closed === null || isLen(s.closed)) && (s.reader === null || isKey(s.reader)) && (s.only === null || (Array.isArray(s.only) && s.only.every(isKey))) &&
    all(s.devices, (d) => (d.note === null || typeof d.note === 'string') && !!d.boxes && typeof d.boxes === 'object') &&
    all(s.boxes, (b) => isLen(b.expires) && all(b.knocks, (k) => typeof k.data === 'string')) &&
    all(s.cores, (e) => isKey(e.by) && [e.from, e.bytes, e.length].every(isLen));
  if (!ok) throw new Error('not a space');
  return Object.fromEntries(KEPT.map((k) => [k, s[k]]));
}

async function synced(file, flags, fn = () => {}) {
  const h = await fsp.open(file, flags, 0o600);
  try {
    await fn(h);
    await h.sync();
  } finally {
    await h.close();
  }
}

/** What the files in a folder take on the disk. */
const weight = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).reduce((n, f) => (f.isFile() ? n + fs.statSync(path.join(f.parentPath, f.name)).blocks * 512 : n), 0);

/** The end of the unbroken run of blocks that starts at `from`. */
function contiguousFrom(core, from) {
  const gap = core.core.bitfield.firstUnset(from);
  return gap === -1 ? core.length : Math.min(gap, core.length);
}
