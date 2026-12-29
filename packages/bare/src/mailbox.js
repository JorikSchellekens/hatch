// This phone's line to a mailbox: the small always-on server (packages/mailbox) that keeps what a
// group or a shared app has said until the other phones fetch it. It holds sealed blocks and no keys.
// Hatch works without it, as it did before there was one.
//
// One connection, made while Hatch is on the network. On it:
//   - a channel of small JSON messages (below);
//   - Hypercore replication of the logs of the groups and shared apps this phone showed it may read,
//     and of no others: its other logs (personal records, groups on another server) are never named here.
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
//   read   {key, sig}              what there is under a space's or a reader's key
//   knock  {box, data}             someone with an invite asks to be let in
//   answer {key, maker, sig, box, id, data}   a member's sealed reply to one
// Server to phone
//   state  {space, n: the last keep it knows, cores: {key: length}, notes: {device: note}, knocks: [{box, id, data}], full?}
//          to a reader {space: the key, cores}
//   reply  {box, data}
//
// What the server says it holds is its word. How far the others have read is not: that is in their
// notes, which only they can write (sealed for the group, signed by the device).
import Protomux from 'protomux';
import c from 'compact-encoding';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import { seal, open } from './seal.js';

const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
export const PROTOCOL = 'hatch-mailbox/2';
const FIRST_RETRY = 1000;
const LAST_RETRY = 60_000;
const SOON = 100;
const FIRST_KNOCK = 1000;
const LAST_KNOCK = 20_000;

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
    this.spaces = new Map(); // id -> {id, keyPair, maker, list, hear, state, timer}
    this.reads = new Map(); // public key -> {keyPair, hear}
    this.knocks = new Map(); // box -> {data, hear, at, wait}
    this.wanted = new Set(); // core keys that may be replicated with the server
    this.holding = new Map(); // core key -> session, kept open while the server fetches it
    this.awake = false;
    this.conn = null;
    this.mux = null;
    this.open = false;
    this.retry = FIRST_RETRY;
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
    this.spaces.set(id, { id, keyPair, maker, list, hear, state: null, timer: null, n: 1, mine: [] });
    this._keep(id);
    return id;
  }

  /** Fetches what is kept under a key: an app from its link, or the start of a group this phone was just let into. */
  read(keyPair, hear = () => {}) {
    const r = { keyPair, hear };
    this.reads.set(hex(keyPair.publicKey), r);
    if (this.open) this._say(r, { t: 'read' });
  }

  unread(keyPair) {
    this.reads.delete(hex(keyPair.publicKey));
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
  }

  /** A core that is there: fetched from the server too. */
  want(key) {
    const k = typeof key === 'string' ? key : hex(key);
    if (this.wanted.has(k)) return;
    this.wanted.add(k);
    const core = this.store.cores.get(hex(crypto.discoveryKey(unhex(k))));
    if (core) this._watch(core);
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
      if (this.open) this.onChange();
      this.open = false;
      void this._release();
      if (!this.awake) return;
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
        for (const r of this.reads.values()) this._say(r, { t: 'read' });
        this._knockAll();
        this.onChange();
      },
      onclose: () => conn.destroy(),
    });
    this.msg = channel.addMessage({ encoding: c.json, onmessage: (m) => this._hear(m) });
    channel.open();
    for (const core of this.store.cores) this._watch(core);
  }

  async _keep(id) {
    const s = this.spaces.get(id);
    if (!s || !this.open) return;
    const conn = this.conn;
    const n = s.n;
    const l = await s.list().catch(() => null);
    if (!l || !this.open || this.conn !== conn || this.spaces.get(id) !== s) return;
    s.mine = l.cores;
    for (const x of l.cores) this.want(x.key);
    this._say(s, { t: 'keep', maker: s.maker, n, ...l });
    await this._hold(s);
  }

  _hear(m) {
    if (m?.t === 'state') {
      const s = this.spaces.get(m.space);
      const r = this.reads.get(m.space);
      if (!(s ?? r) || !m.cores || typeof m.cores !== 'object') return;
      for (const k of Object.keys(m.cores)) if (/^[0-9a-f]{64}$/.test(k)) this.want(k);
      if (!s) return void r.hear({ cores: m.cores, notes: {}, knocks: [] });
      s.state = { cores: m.cores, notes: m.notes && typeof m.notes === 'object' ? m.notes : {}, knocks: Array.isArray(m.knocks) ? m.knocks.filter((k) => k && typeof k === 'object') : [], full: m.full === true, n: m.n };
      void this._hold(s).catch(() => {});
      s.hear(s.state);
      this.onChange();
    } else if (m?.t === 'reply' && typeof m.data === 'string') this.knocks.get(m.box)?.hear(m.data);
  }

  /** What the server still misses must be open here to be fetched; what it has need not be. */
  async _hold(s) {
    for (const x of s.mine) {
      const done = (s.state?.cores[x.key] ?? 0) >= x.length;
      const held = this.holding.get(x.key);
      if (done && held) {
        this.holding.delete(x.key);
        await held.close().catch(() => {});
      } else if (!done && !held) {
        const core = this.store.get({ key: unhex(x.key) });
        this.holding.set(x.key, core);
        await core.ready().catch(() => {});
      }
    }
  }

  async _release() {
    const all = [...this.holding.values()];
    this.holding.clear();
    for (const core of all) await core.close().catch(() => {});
  }

  async _offer(core) {
    await core.ready();
    if (this.mux && core.key && this.wanted.has(hex(core.key)) && !core.replicator.attached(this.mux)) core.replicator.attachTo(this.mux);
  }
}
