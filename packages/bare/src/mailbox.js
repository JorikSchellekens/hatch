// This phone's line to a mailbox: the small always-on server (packages/mailbox) that keeps what a
// group or a shared app has said until the other phones fetch it, and passes traffic on for two
// phones that cannot reach each other. It holds sealed blocks and no keys. Hatch works without it,
// as it did before there was one.
//
// One connection, made while Hatch is on the network. On it:
//   - a channel of small JSON messages (below);
//   - Hypercore replication of the cores both sides know, and of no others: a phone's other cores
//     (its personal records, groups on another server) are never named here.
//
// Phone to server
//   keep   {space, sig, n, me?, cores: [{key, length, from?}], boxes?: [{id, expires}], ended?}
//          "hold these": what this phone has of one group or share. sig proves it holds the space's
//          key, on this connection. me: this phone's own log, for `got`. from: older blocks may go.
//          ended (from who brought it first): the group moved on, or the share stopped. n: counts these
//   leave  {space, sig}            this phone is done with it
//   knock  {box, data}             someone with an invite asks to be let in
//   answer {space, sig, box, id, data}   a member's sealed reply to one
// Server to phone
//   state  {space, n: the last keep it knows, cores: {key: length}, got: {device: length}, knocks: [{box, id, data}], full?}
//   reply  {box, data}
import Protomux from 'protomux';
import c from 'compact-encoding';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';

const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
export const PROTOCOL = 'hatch-mailbox/1';
const FIRST_RETRY = 1000;
const LAST_RETRY = 60_000;
const SOON = 100;
const KNOCK_MS = 20_000;

/** The key pair that stands for a group at a mailbox: everyone in the group can make it, and it says nothing about the group's keys. */
export const spaceKeys = (encryptionKey) => crypto.keyPair(crypto.hash([b4a.from('hatch-mailbox-space'), encryptionKey]));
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
    this.spaces = new Map(); // id -> {id, keyPair, list, hear, state, timer}
    this.knocks = new Map(); // box -> {data, hear}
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
    this.again = setInterval(() => this.open && this._knockAll(), KNOCK_MS);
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

  /** `list()` resolves {me, cores, boxes} as in `keep`; `hear(state)` is told what the server has. */
  add({ id, keyPair, list, hear = () => {} }) {
    this.spaces.set(id, { id, keyPair, list, hear, state: null, timer: null, n: 1, mine: [] });
    this._keep(id);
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
    return !!state && state.n === s.n && !state.full && s.mine.every((x) => (state.cores[x.key] ?? 0) >= x.length);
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
    if (this.open) this._say(s, { t: 'leave' });
  }

  /** A core someone else keeps here (a shared app): fetched from the server too. */
  want(key) {
    const k = typeof key === 'string' ? key : hex(key);
    if (this.wanted.has(k)) return;
    this.wanted.add(k);
    const core = this.store.cores.get(hex(crypto.discoveryKey(unhex(k))));
    if (core) this._watch(core);
  }

  knock(box, data, hear) {
    this.knocks.set(box, { data, hear });
    if (this.open) this.msg.send({ t: 'knock', box, data });
  }

  _knockAll() {
    for (const [box, k] of this.knocks) this.msg.send({ t: 'knock', box, data: k.data });
  }

  unknock(box) {
    this.knocks.delete(box);
  }

  answer(id, box, knock, data) {
    const s = this.spaces.get(id);
    if (s && this.open) this._say(s, { t: 'answer', box, id: knock, data });
  }

  _say(s, m) {
    this.msg.send({ ...m, space: s.id, sig: hex(crypto.sign(this.conn.handshakeHash, s.keyPair.secretKey)) });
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
    this._say(s, { t: 'keep', n, ...l });
    await this._hold(s);
  }

  _hear(m) {
    if (m?.t === 'state') {
      const s = this.spaces.get(m.space);
      if (!s || !m.cores || typeof m.cores !== 'object') return;
      s.state = { cores: m.cores, got: m.got && typeof m.got === 'object' ? m.got : {}, knocks: Array.isArray(m.knocks) ? m.knocks.filter((k) => k && typeof k === 'object') : [], full: m.full === true, n: m.n };
      for (const k of Object.keys(m.cores)) if (/^[0-9a-f]{64}$/.test(k)) this.want(k);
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
