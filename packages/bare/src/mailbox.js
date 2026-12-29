// This phone's line to a mailbox: the small always-on server (packages/mailbox) that keeps what a
// group or a shared app has said until the other phones fetch it. It holds sealed blocks and no keys.
// Hatch works without it, as it did before there was one.
//
// One connection, made while Hatch is on the network. On it:
//   - a channel of small JSON messages (below);
//   - Hypercore replication of the logs of the groups and shared apps this phone showed it may read,
//     and of no others: its other logs (personal records, groups on another server) are never named here.
//     Every space has a room of its own for that (room.js), so what one holds has no part in another.
//
// A space is one group or one shared app at the server. It has a key, which shows that a phone may
// come, and a maker: the device that made the group or shares the app. Whoever has the key can start
// a space only under their own name, so nobody can take another's.
//
// Phone to server. sig: the signature of `key`, on this connection
//   keep   {key, maker, sig, n, cores: [{key, length, from?}], note?, boxes?: [{id, expires}], reader?, ended?}
//          "hold these": what this phone has. note: for the other phones, sealed. boxes: open invites.
//          from: older blocks may go. n: counts these. From the maker only: reader, a key with which
//          others may read; ended, it is over: [devices that may still come] (the group has moved) or true
//   leave  {key, maker, sig}       this phone is done with it
//   read   {key, sig, maker?}      what there is under a space's or a reader's key. maker: only what this device let that key read
//   knock  {box, data}             someone with an invite asks to be let in
//   answer {key, maker, sig, box, id, data}   a member's sealed reply to one
// Server to phone
//   state  {space, n: the last keep it knows, cores: {key: length}, notes: {device: note}, knocks: [{box, id, data}], full?}
//          to a reader {space: the key, id: the space, cores}, for each there is
//   reply  {box, data}
//
// What the server says it holds is its word. How far the others have read is not: that is in their
// notes, which only they can write (sealed for the group, signed by the device).
import Protomux from 'protomux';
import c from 'compact-encoding';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import { seal, open } from './seal.js';
import { Room } from './room.js';

const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
export const PROTOCOL = 'hatch-mailbox/3';
const FIRST_RETRY = 1000;
const LAST_RETRY = 60_000;
const SOON = 100;
const FIRST_KNOCK = 1000;
const LAST_KNOCK = 20_000;
// What a server may say. More is no Hatch server, or a broken one: the line closes, and is tried again now and then.
const MESSAGE = 1024 * 1024; // bytes in one message
const BURST = 2000; // messages at once
const RATE = 500; // and a second after that
const ROOMS = 10; // spaces under one key
const LOGS = 1000; // in one space
const NOTES = 500;
const KNOCKS = 250;

const isKey = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const first = (o, n) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k]) => isKey(k)).slice(0, n));

/** The key pair that stands for a group at a mailbox: everyone in the group can make it, and it says nothing about the group's keys. */
export const spaceKeys = (encryptionKey) => crypto.keyPair(crypto.hash([b4a.from('hatch-mailbox-space'), encryptionKey]));
/** The key pair with which whoever has a share link reads the app at a mailbox. */
export const readerKeys = (secret) => crypto.keyPair(crypto.hash([b4a.from('hatch-mailbox-reader'), secret]));
const spaceId = (key, maker) => hex(crypto.hash([b4a.from('hatch-mailbox-space-of'), key, unhex(maker)]));

const noteKey = (encryptionKey) => crypto.hash([b4a.from('hatch-mailbox-note'), encryptionKey]);
/** What a phone leaves for the others of its group: sealed for them, and signed, so the server can neither read nor make one. */
export function writeNote(note, encryptionKey, keyPair) {
  const text = b4a.from(JSON.stringify(note));
  return b4a.toString(seal(b4a.concat([crypto.sign(b4a.concat([noteKey(encryptionKey), text]), keyPair.secretKey), text]), noteKey(encryptionKey)), 'base64');
}
export function readNote(note, encryptionKey, device) {
  try {
    const all = open(b4a.from(note, 'base64'), noteKey(encryptionKey));
    const text = all.subarray(64);
    return crypto.verify(b4a.concat([noteKey(encryptionKey), text]), all.subarray(0, 64), unhex(device)) ? JSON.parse(b4a.toString(text)) : null;
  } catch {
    return null;
  }
}

/** Where people with one invite knock: whoever has the link or is in the group knows it. */
export const boxOf = (invitePublicKey) => hex(crypto.hash([b4a.from('hatch-mailbox-box'), invitePublicKey]));

export class Mailbox {
  /** `dht()`: the swarm's, which is only usable while Hatch is on the network. */
  constructor({ dht, key, keyPair, store, onChange = () => {} }) {
    this.dht = dht;
    this.key = key;
    this.keyPair = keyPair;
    this.store = store;
    this.onChange = onChange;
    this.spaces = new Map(); // id -> {id, keyPair, maker, list, hear, state, timer, n, mine, holding: core key -> session, kept open while the server fetches it}
    this.reads = new Map(); // public key -> {keyPair, hear, only, maker, ids: Set of the spaces found}
    this.rooms = new Map(); // space id -> {room, keys: the logs that belong in it}
    this.knocks = new Map(); // box -> {data, hear, at, wait}
    this.awake = false;
    this.conn = null;
    this.mux = null;
    this.open = false;
    this.retry = FIRST_RETRY;
    this.wary = false; // it said more than a server says
    this.timer = null;
    this.lastOpen = 0;
    this._watch = (core) => void this._offer(core).catch(() => {});
    store.watch(this._watch);
    // A phone of the group may have opened the box only after the first knock.
    this.again = setInterval(() => this.open && this._knockAll(Date.now()), FIRST_KNOCK);
    this.again.unref?.();
  }

  on() {
    this.awake = true;
    this.retry = FIRST_RETRY;
    this._dial();
  }

  off() {
    this.awake = false;
    clearTimeout(this.timer);
    this.conn?.destroy();
  }

  async close() {
    this.off();
    clearInterval(this.again);
    this.store.unwatch(this._watch);
    for (const s of this.spaces.values()) clearTimeout(s.timer);
    await this._release();
  }

  /** `list()` resolves {cores, note, boxes} as in `keep`; `hear(state)` is told what the server has. Returns the space's id. */
  add({ keyPair, maker, list, hear = () => {} }) {
    const id = spaceId(keyPair.publicKey, maker);
    this.spaces.set(id, { id, keyPair, maker, list, hear, state: null, timer: null, n: 1, mine: [], holding: new Map() });
    this._keep(id);
    return id;
  }

  /**
   * Fetches what is kept under a key: an app from its link, or the start of a group this phone was just
   * let into. `only`: this log and no other. `maker`: from this device, when that is known.
   */
  read(keyPair, { hear = () => {}, only = null, maker = null } = {}) {
    const key = hex(keyPair.publicKey);
    const r = { keyPair, hear, only: only && hex(only), maker, ids: this.reads.get(key)?.ids ?? new Set() };
    this.reads.set(key, r);
    if (this.open) this._ask(r);
  }

  _ask(r) {
    this._say(r, { t: 'read', ...(r.maker ? { maker: r.maker } : {}) });
  }

  unread(keyPair) {
    const key = hex(keyPair.publicKey);
    const r = this.reads.get(key);
    this.reads.delete(key);
    for (const id of r?.ids ?? []) this._left(id);
  }

  has(id) {
    return this.spaces.has(id);
  }

  state(id) {
    return this.open ? (this.spaces.get(id)?.state ?? null) : null;
  }

  /** The server has all this phone brought for a space. */
  settled(id) {
    const state = this.state(id);
    const s = this.spaces.get(id);
    return !!state && state.n === s.n && s.mine.every((x) => (state.cores[x.key] ?? 0) >= x.length);
  }

  /** Something changed here: the server hears what this phone has now. */
  touch(id) {
    const s = this.spaces.get(id);
    if (!s) return;
    s.n++; // what the server said so far is about less than there is now
    s.timer ??= setTimeout(() => {
      s.timer = null;
      this._keep(id);
    }, SOON);
  }

  /** Stops keeping a space here. */
  drop(id) {
    const s = this.spaces.get(id);
    if (!s) return;
    clearTimeout(s.timer);
    this.spaces.delete(id);
    if (this.open) this._say(s, { t: 'leave', maker: s.maker });
    void this._release(s);
    this._left(id);
  }

  /** These logs belong in a space: those that are open here, now or later, are given and taken there. */
  _want(id, keys) {
    if (!this.mux) return;
    if (!this.rooms.has(id)) this.rooms.set(id, { room: new Room(this.mux, id), keys: new Set() });
    const r = this.rooms.get(id);
    r.keys = new Set(keys);
    for (const k of r.keys) {
      const core = this.store.cores.get(hex(crypto.discoveryKey(unhex(k))));
      if (core) void this._offer(core, r).catch(() => {});
    }
  }

  /** What the server names in a space, and not a log this phone keeps in another. */
  _named(id, cores) {
    const others = [...this.spaces.values()].filter((s) => s.id !== id).flatMap((s) => s.mine.map((x) => x.key));
    return Object.keys(cores).filter((k) => !others.includes(k));
  }

  _left(id) {
    if (this.spaces.has(id) || [...this.reads.values()].some((r) => r.ids.has(id))) return;
    this.rooms.get(id)?.room.close();
    this.rooms.delete(id);
  }

  knock(box, data, hear) {
    const k = { data, hear, at: 0, wait: FIRST_KNOCK };
    this.knocks.set(box, k);
    if (this.open) this._knock(box, k);
  }

  _knock(box, k) {
    k.at = Date.now();
    this.msg.send({ t: 'knock', box, data: k.data });
  }

  /** Those that waited long enough since the last time, or all. */
  _knockAll(now = Infinity) {
    for (const [box, k] of this.knocks) {
      if (now - k.at < k.wait) continue;
      k.wait = Math.min(k.wait * 2, LAST_KNOCK);
      this._knock(box, k);
    }
  }

  unknock(box) {
    this.knocks.delete(box);
  }

  answer(id, box, knock, data) {
    const s = this.spaces.get(id);
    if (s && this.open) this._say(s, { t: 'answer', maker: s.maker, box, id: knock, data });
  }

  _say(s, m) {
    this.msg.send({ ...m, key: hex(s.keyPair.publicKey), sig: hex(crypto.sign(this.conn.handshakeHash, s.keyPair.secretKey)) });
  }

  _dial() {
    clearTimeout(this.timer);
    if (!this.awake || this.conn) return;
    const conn = (this.conn = this.dht().connect(this.key, { keyPair: this.keyPair }));
    conn.on('error', () => {});
    conn.on('close', () => {
      this.conn = this.mux = null;
      for (const { room } of this.rooms.values()) room.close();
      this.rooms.clear();
      for (const r of this.reads.values()) r.ids.clear();
      if (this.open) this.onChange();
      this.open = false;
      void this._release();
      if (!this.awake) return;
      if (this.wary) this.retry = LAST_RETRY;
      this.timer = setTimeout(() => this._dial(), this.retry);
      this.retry = Math.min(this.retry * 2, LAST_RETRY);
    });
    this.mux = Protomux.from(conn);
    const channel = this.mux.createChannel({
      protocol: PROTOCOL,
      onopen: () => {
        this.open = true;
        this.lastOpen = Date.now();
        this.retry = FIRST_RETRY;
        for (const s of this.spaces.values()) {
          s.state = null;
          this._keep(s.id);
        }
        for (const r of this.reads.values()) this._ask(r);
        this._knockAll();
        this.onChange();
      },
      onclose: () => conn.destroy(),
    });
    const enough = () => {
      this.wary = true;
      conn.destroy();
      return null;
    };
    let tokens = BURST;
    let at = Date.now();
    this.msg = channel.addMessage({
      encoding: { ...c.json, decode: (state) => (state.end - state.start > MESSAGE ? enough() : c.json.decode(state)) },
      onmessage: (m) => {
        const now = Date.now();
        tokens = Math.min(BURST, tokens + ((now - at) / 1000) * RATE) - 1;
        at = now;
        if (tokens < 0) enough();
        else if (this.open) this._hear(m);
      },
    });
    channel.open();
  }

  async _keep(id) {
    const s = this.spaces.get(id);
    if (!s || !this.open) return;
    const conn = this.conn;
    const n = s.n;
    const l = await s.list().catch(() => null);
    if (!l || !this.open || this.conn !== conn || this.spaces.get(id) !== s) return;
    s.mine = l.cores;
    this._want(id, [...l.cores.map((x) => x.key), ...this._named(id, s.state?.cores ?? {})]);
    this._say(s, { t: 'keep', maker: s.maker, n, ...l });
    await this._hold(s);
  }

  _hear(m) {
    if (m?.t === 'state') {
      const s = this.spaces.get(m.space);
      const r = this.reads.get(m.space);
      if (!(s ?? r) || !m.cores || typeof m.cores !== 'object') return;
      const cores = first(m.cores, LOGS);
      if (!s) {
        if (!isKey(m.id) || (!r.ids.has(m.id) && r.ids.size >= ROOMS)) return;
        r.ids.add(m.id);
        if (!this.spaces.has(m.id)) this._want(m.id, r.only ? [r.only] : this._named(m.id, cores));
        return this._tell(r, { cores, notes: {}, knocks: [] });
      }
      s.state = { cores, notes: first(m.notes, NOTES), knocks: Array.isArray(m.knocks) ? m.knocks.filter((k) => k && typeof k === 'object').slice(0, KNOCKS) : [], full: m.full === true, n: m.n };
      this._want(s.id, [...s.mine.map((x) => x.key), ...this._named(s.id, cores)]);
      void this._hold(s).catch(() => {});
      this._tell(s, s.state);
      this.onChange();
    } else if (m?.t === 'reply' && typeof m.data === 'string') this.knocks.get(m.box)?.hear(m.data);
  }

  /** One at a time, and of what came in the meantime only the last: however fast a server talks, this phone does not fall behind. */
  _tell(to, state) {
    to.next = state;
    to.telling ??= (async () => {
      while (to.next) {
        const now = to.next;
        to.next = null;
        await to.hear(now);
      }
    })().finally(() => (to.telling = null));
  }

  /** What the server still misses must be open here to be fetched; what it has need not be. */
  async _hold(s) {
    for (const x of s.mine) {
      const done = (s.state?.cores[x.key] ?? 0) >= x.length;
      const held = s.holding.get(x.key);
      if (done && held) {
        s.holding.delete(x.key);
        await held.close().catch(() => {});
      } else if (!done && !held) {
        const core = this.store.get({ key: unhex(x.key) });
        s.holding.set(x.key, core);
        await core.ready().catch(() => {});
      }
    }
  }

  /** Of one space, or all. */
  async _release(only = null) {
    const all = (only ? [only] : [...this.spaces.values()]).flatMap((s) => {
      const held = [...s.holding.values()];
      s.holding.clear();
      return held;
    });
    for (const core of all) await core.close().catch(() => {});
  }

  /** A core that is open here, for one room or every one it belongs in. */
  async _offer(core, only = null) {
    await core.ready();
    if (core.key) for (const r of only ? [only] : [...this.rooms.values()]) if (r.keys.has(hex(core.key))) r.room.add(core.replicator);
  }
}
