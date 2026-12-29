// The data engine: every scope on this phone (the owner's personal scope and
// every group), one swarm, one store. It is the only process that opens the
// store (RocksDB locks it to one process); apps, rules and Hatch reach data
// through it (SPEC 6.6). Runs in Hatch's Bare process on the phone; tests run it
// in Node.
//
// Identity: one Ed25519 key pair per device, derived from the store's primary
// key. It is the swarm key pair too, so a connection's remote key tells which
// device is online. Scopes live in <dir>/store (RocksDB) and <dir>/scopes.json
// (scope keys and encryption keys: Hatch's private storage, never /sdcard).
import Corestore from 'corestore';
import Hyperswarm from 'hyperswarm';
import BlindPairing from 'blind-pairing';
import { CandidateRequest, MemberRequest } from 'blind-pairing-core';
import Autobase from 'autobase';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import sodium from 'sodium-native';
import fs from 'fs';
import path from 'path';
import { Scope, NS_RE, C_RE, ID_RE, KEY_RE, ROLES, MAX_VALUE, fits, recordSize, prove, proven, isRejoin, inviteKey } from './scope.js';
import { makeLink, parseLink, parseAppLink, parseGroupLink, makeDeviceCode, parseDeviceCode } from './link.js';
import { Shares } from './shares.js';
import { Net } from './net.js';
import { Mailbox, spaceKeys, readerKeys, boxOf, writeNote, readNote } from './mailbox.js';
import { checkAddresses, dropQuiet } from './direct.js';
import { syncOf, report } from './sync.js';
import { exportData, importData, Waiting } from './carry.js';
import { legacyGroups, importLegacy, readImported, importLines, MARK_V } from './legacy.js';

const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
const INVITE_DAYS = 7;
const MAX_INVITE_DAYS = 30;
const DEVICE_MINUTES = 10;
const MAX_FILE = 64 * 1024 * 1024;
const KEEP_LOGS = 3;
const BATCH = 200;
/** Invites one group can have open at once; the newest count. */
const MAX_INVITES = 50;
/** A group that moved to new keys stays open on the phone that moved it this long, for members who come late. */
const MOVED_KEEP = 30 * 86400000;
/** Someone may still be let in with a link they opened this long ago. */
const JOIN_KEEP = MAX_INVITE_DAYS * 86400000;
/** Before the network goes off: at most this long for what was just written to reach the mailbox. */
const FLUSH_MS = 3000;
/** How often what has not worked yet is tried again (_look). */
const LOOK_MS = 10_000;
/** Enough of a key to tell the people of one group apart. */
const short = (key) => key.slice(0, 16);

/** A request to be let in, for which something that cannot be read is no answer. */
const careful = (request) => {
  const answered = request.handleResponse.bind(request);
  request.handleResponse = (data) => {
    try {
      return answered(data);
    } catch {
      return null;
    }
  };
  request.on('rejected', () => {});
  return request;
};

export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Text another phone sent, for showing. */
const shown = (x, n = 80) => (typeof x === 'string' ? x.slice(0, n) : null);

/** A file reference as records keep it. */
export const isFileRef = (x) => !!x && typeof x === 'object' && x.hatchFile === 1 && typeof x.core === 'string' && !!x.blob;

/**
 * RocksDB adds one LOG.old.* info log (about 55 KB) per open and the binding
 * cannot cap them (measured, bench/autobase RESULTS.md). Keep the newest few.
 */
export function cleanLogs(dir, keep = KEEP_LOGS) {
  const found = [];
  const walk = (d, depth) => {
    let names = [];
    try {
      names = fs.readdirSync(d);
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n);
      if (n.startsWith('LOG.old.')) found.push(p);
      else if (depth < 2) {
        try {
          if (fs.statSync(p).isDirectory()) walk(p, depth + 1);
        } catch {}
      }
    }
  };
  walk(dir, 0);
  const byDir = new Map();
  for (const p of found) {
    const d = path.dirname(p);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(p);
  }
  let removed = 0;
  for (const list of byDir.values()) {
    list.sort(); // LOG.old.<microseconds>: name order is age order
    for (const p of list.slice(0, Math.max(0, list.length - keep))) {
      try {
        fs.rmSync(p);
        removed++;
      } catch {}
    }
  }
  return removed;
}

export class Engine {
  /**
   * @param {object} o
   * @param {string} o.dir            private folder for this engine
   * @param {string} [o.legacyRoot]   Hatch's private files/hatch, where apps' data from before the one data layer is (legacy.js); main.js passes it, tests pass a fixture
   * @param {object} [o.swarm]        Hyperswarm options (tests pass a testnet bootstrap)
   * @param {string} [o.linkBase]     invite link origin
   * @param {string|null} [o.server]  the mailbox (mailbox.js) this Hatch comes with: its public key (hex). The person may choose another or none (setServer)
   * @param {(e:object)=>void} [o.onEvent]
   * @param {boolean} [o.asleep]      started while Hatch is not in front: no network until something needs it (net.js)
   */
  constructor({ dir, legacyRoot = null, swarm = {}, linkBase = 'https://hatch.mempoolsurfer.com', server = null, onEvent = () => {}, followEvery = 60000, asleep = false, lease }) {
    this.followEvery = followEvery;
    this.dir = dir;
    this.legacyRoot = legacyRoot;
    this.swarmOpts = swarm;
    this.linkBase = linkBase;
    this.hatchServer = fits(KEY_RE, server) ? server : null;
    this.mailboxes = new Map(); // server key -> Mailbox
    this.joining = new Map(); // invite -> {rec, seek, done}: groups this phone asked to join
    this.looks = 0;
    this.seeking = new Set(); // {mailbox, at, stop, again}: what this phone is asking to be let into right now (_seek)
    this.lastError = null;
    this.onEvent = onEvent;
    this.scopes = new Map(); // id -> entry {scope, rec, online, version, lastSync}
    this.index = []; // persisted scope records
    this.me = { name: '' };
    this.closing = false;
    this.net = new Net({ on: () => this._online(), off: () => this._offline(), front: !asleep, lease });
    this.opening = new Map(); // group key -> promise, until it is open (or could not be opened)
    /** Every group and share link is open, or was reported as one that cannot be. Never rejects. */
    this.opened = new Promise((resolve) => (this._allOpen = resolve));
  }

  /** Everything open. */
  async ready() {
    const r = await this.start();
    await this.opened;
    return r;
  }

  /**
   * The owner's own data answers when this resolves. The groups and share links open
   * after it, one by one; calls that need one wait for it (route.js, until).
   */
  async start() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.logsRemoved = cleanLogs(path.join(this.dir, 'store'));
    this.store = new Corestore(path.join(this.dir, 'store'));
    await this.store.ready();
    this.keyPair = await this.store.createKeyPair('hatch-device');
    this.device = hex(this.keyPair.publicKey);
    this.swarm = new Hyperswarm({ keyPair: this.keyPair, ...this.swarmOpts });
    // The mailbox knows this phone by this key: a group that moved lets in only its members'.
    this.swarm.dht.defaultKeyPair = this.keyPair;
    checkAddresses(this.swarm.dht);
    this.swarm.on('connection', (conn) => {
      const remote = hex(conn.remotePublicKey);
      conn.on('error', (err) => (this.lastError = { code: String(err?.code ?? 'ERROR').slice(0, 40), at: Date.now() }));
      conn.on('close', () => this._presence(remote));
      dropQuiet(conn);
      this.store.replicate(conn);
      this._presence(remote);
    });
    this.pairing = new BlindPairing(this.swarm, { poll: 15000 });
    if (!this.net.front) await this._offline();
    try {
      this.index = JSON.parse(fs.readFileSync(path.join(this.dir, 'scopes.json'), 'utf-8'));
    } catch {
      this.index = [];
    }
    try {
      this.me = JSON.parse(fs.readFileSync(path.join(this.dir, 'me.json'), 'utf-8'));
    } catch {}
    // Groups from before the one data layer keep their keys and members (legacy.js).
    const imported = readImported(this.dir);
    if (!imported) {
      const known = new Set(this.index.map((r) => r.key));
      const old = legacyGroups(this.dir).filter((r) => !known.has(r.key));
      if (old.length) {
        this.index.push(...old);
        this._save();
      }
    }
    this._readServer();
    const here = this.index.filter((r) => !r.left || (r.movedTo && Date.now() - (r.movedAt ?? 0) < MOVED_KEEP));
    for (const rec of here) if (rec.kind === 'personal') await this._open(rec);
    const personal = this._personalEntry();
    if (!personal) await this._newPersonal();
    else if (personal.rec.removed) await this._newPersonal(personal);
    this.shares = new Shares({ store: this.store, swarm: this.swarm, dir: this.dir, linkBase: this.linkBase, me: () => this.me.name, sign: (bytes) => this._sign(bytes), onEvent: (ev) => this.onEvent(ev), followEvery: this.followEvery, mail: this._shareMail() });
    this.shares.suspended = !this.net.awake;
    const groups = this._openGroups(here.filter((r) => r.kind !== 'personal'));
    // The import below writes into the groups too.
    if (this.legacyRoot && !(imported?.v >= MARK_V)) await groups;
    // No marker: the full import. A v1 marker: the top-up (re-homed hatch.data
    // collections only). A failed run marks nothing, so the next start tries again.
    if (!imported && this.legacyRoot) this.imported = await importLegacy(this, this.legacyRoot);
    else if (imported && !(imported.v >= MARK_V) && this.legacyRoot) this.imported = (await importLegacy(this, this.legacyRoot, imported)) ?? imported;
    else {
      this.imported = imported;
      if (imported) this.onEvent({ type: 'import', mode: 'done', lines: importLines(imported, 'done before') });
    }
    this.waiting = new Waiting(this);
    void this.opened.then(() => this.waiting.start());
    groups
      .then(() => this.closing || this.shares.ready())
      .catch((err) => this._failed('shares', err))
      .then(this._allOpen)
      .then(() => this._afterOpen())
      .catch((err) => this._failed('open', err));
    this.looking = setInterval(() => this._look().catch((err) => this._failed('look', err)), LOOK_MS);
    this.looking.unref?.();
    return { device: this.device };
  }

  /** One that cannot be opened is reported and left out; the others still open. */
  async _openGroups(recs) {
    const done = new Map();
    for (const rec of recs) this.opening.set(rec.key, new Promise((resolve) => done.set(rec.key, resolve)));
    for (const rec of recs) {
      if (!this.closing && (!rec.left || rec.movedTo)) {
        try {
          const e = await this._open(rec);
          await this._recomputeOnline(e); // someone may have connected before it was open
        } catch (err) {
          this._failed('open', err);
        }
      }
      this.opening.delete(rec.key);
      done.get(rec.key)();
    }
  }

  /** Members who were away when a group moved, and links this phone opened that nobody has answered yet. */
  async _afterOpen() {
    for (const e of [...this.scopes.values()]) if (e.rec.left && e.rec.movedTo) await this._serveRekeys(e);
    let recs = [];
    try {
      recs = JSON.parse(fs.readFileSync(path.join(this.dir, 'joins.json'), 'utf-8'));
    } catch {}
    for (const rec of recs) if (!this.closing && Date.now() - rec.at < JOIN_KEEP) await this._ask(rec).catch((err) => this._failed('join', err));
  }

  /** Waits until this group is open; without an id, until everything is. */
  async until(id) {
    await (id == null ? this.opened : this.opening.get(id));
  }

  _save() {
    const f = path.join(this.dir, 'scopes.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(this.index));
    fs.renameSync(f + '.tmp', f);
  }

  setMe({ name }) {
    this.me = { name: String(name ?? '').slice(0, 40) };
    fs.writeFileSync(path.join(this.dir, 'me.json'), JSON.stringify(this.me));
    return this.me;
  }

  /** The current personal scope: the newest one that was not left or moved away from. */
  _personalEntry() {
    let best = null;
    for (const e of this.scopes.values()) {
      if (e.rec.kind !== 'personal' || e.rec.left || e.rec.movedTo) continue;
      if (!best || e.rec.at > best.rec.at) best = e;
    }
    return best;
  }

  /** A background step failed: reported as an event, never thrown (nothing waits on it). Quiet while closing. */
  _failed(where, err) {
    if (this.closing) return;
    this.onEvent({ type: 'error', where, message: String(err?.message ?? err) });
  }

  _label(e) {
    return e.rec.kind === 'personal' ? 'personal' : e.scope.id;
  }

  _entry(id) {
    const e = id === 'personal' ? this._personalEntry() : this.scopes.get(id);
    if (!e) throw new EngineError('NO_GROUP', id === 'personal' ? 'Your data is not ready yet' : 'No such group on this phone');
    return e;
  }

  _group(id) {
    const e = this._entry(id);
    if (e.rec.kind !== 'group') throw new EngineError('NO_GROUP', 'No such group on this phone');
    return e;
  }

  async _open(rec) {
    const scope = this._scopeOf(rec);
    // This scope cannot go on. The others do; without a listener it would end the process.
    scope.base.on('error', (err) => this._failed('scope', err));
    await scope.ready();
    const e = { scope, rec, lastSync: rec.lastSync ?? 0, version: 0, online: new Set() };
    if (rec.legacy && !rec.removed && scope.writable && !(await scope.get('upgraded'))) {
      await scope.append({ t: 'upgrade', scope: scope.id, at: Date.now() });
      await scope.update();
    }
    if (rec.kind === 'group' && !rec.removed && scope.writable) {
      const meta = await scope.get('meta');
      // Made before roles: from here on they count. Everyone in it can use it, as they could.
      if (meta?.creator === this.device && meta.rules !== 1) {
        await scope.append({ t: 'rules', at: Date.now() });
        await scope.update();
      }
    }
    this.scopes.set(scope.id, e);
    scope.base.on('update', () => this._changed(e).catch((err) => this._failed('update', err)));
    this.swarm.join(scope.discoveryKey);
    // Another phone says it has this phone's changes.
    if (rec.kind === 'group') scope.base.local.on('remote-contiguous-length', () => this._statusSoon(e));
    await this._mail(e);
    await this._watchInvites(e);
    this._maybeMoved(e).catch((err) => this._failed('moved', err));
    return e;
  }

  /** Groups from before the one data layer live in the old namespace ("g-"). */
  _scopeOf(rec) {
    return new Scope({ store: this.store.namespace((rec.legacy ? 'g-' : 's-') + rec.ns), key: rec.key ? unhex(rec.key) : null, encryptionKey: unhex(rec.encryptionKey), legacy: !!rec.legacy });
  }

  async _create(kind, { appId = null, appName = null, name = '' } = {}) {
    const rec = { ns: hex(crypto.randomBytes(8)), key: null, encryptionKey: hex(crypto.randomBytes(32)), kind, appId, at: Date.now() };
    const e = await this._open(rec);
    rec.key = e.scope.id;
    this.index.push(rec);
    this._save();
    await e.scope.append({ t: 'meta', kind, name: String(name || appName || (kind === 'personal' ? '' : 'Group')), appId, appName, creator: this.device, memberName: this.me.name, at: Date.now(), rules: 1 });
    await e.scope.update();
    return e;
  }

  /** A fresh personal scope; with `from`, the records (and files) of an old one are copied in. */
  async _newPersonal(from = null) {
    const e = await this._create('personal');
    if (from) {
      await this._copyRecords(from, e, { rewriteFiles: true });
      from.rec.left = true;
      this._save();
    }
    return e;
  }

  // ---- presence and sync state ----

  async _presence(remote) {
    for (const e of this.scopes.values()) {
      const m = await e.scope.get('m/' + remote).catch(() => null);
      if (!m || m.removed) continue;
      const online = [...this.swarm.connections].some((c) => hex(c.remotePublicKey) === remote);
      const had = e.online.has(remote);
      if (online) e.online.add(remote);
      else e.online.delete(remote);
      if (online !== had) {
        if (online) this._syncSoon(e);
        this._emit(e, { type: 'members' });
      }
    }
  }

  _emit(e, ev) {
    const out = { ...ev, scope: this._label(e) };
    if (e.rec.kind === 'group') out.group = e.scope.id;
    this.onEvent(out);
  }

  async _recomputeOnline(e) {
    const connected = new Set([...this.swarm.connections].map((c) => hex(c.remotePublicKey)));
    const next = new Set();
    for (const m of await e.scope.members()) if (!m.removed && connected.has(m.device)) next.add(m.device);
    e.online = next;
  }

  _syncSoon(e) {
    clearTimeout(e.syncTimer);
    e.syncTimer = setTimeout(async () => {
      try {
        await e.scope.update();
        e.lastSync = Date.now();
        e.rec.lastSync = e.lastSync;
        this._save();
        this._emit(e, { type: 'status' });
      } catch {}
    }, 250);
  }

  /**
   * Who may do what counts from the maker's `rules` op on (scope.js). A Hatch from before roles passed
   * over that op, and the view it built stays as it was when the app is updated. So while a group
   * shows no rules, take the view its maker signed instead of ours: when something happens in it, at
   * most every ten seconds. Offline nothing changes.
   */
  async _catchRules(e) {
    const settled = async () => (e.ruled = e.rec.kind !== 'group' || !!e.rec.removed || (await e.scope.get('meta'))?.rules === 1);
    if ((await settled()) || Date.now() < (e.rulesAfter ?? 0)) return;
    const meta = await e.scope.get('meta');
    if (!meta) return; // just let in: its start has yet to arrive
    e.rulesAfter = Date.now() + 10000;
    if (meta.creator === this.device) return;
    await e.scope.takeSigned();
    await settled();
  }

  async _changed(e) {
    if (!e.ruled) this._catchRules(e).catch((err) => this._failed('rules', err));
    if (this.closing) return;
    if (e.mailbox && !e.space) await this._mail(e); // its start has arrived
    e.mailbox?.touch(e.space);
    const view = e.scope.view;
    const from = e.version;
    e.version = view.version;
    const collections = new Set(); // "<ns>/<c>"
    let all = false;
    let members = false;
    let app = false;
    let invites = false;
    try {
      if (from > 0 && from <= view.version) {
        let n = 0;
        for await (const d of view.createDiffStream(from)) {
          const key = (d.left || d.right).key;
          if (key.startsWith('r/')) {
            const [, ns, c] = key.split('/');
            collections.add(ns + '/' + c);
            if (++n > 2000) {
              all = true;
              break;
            }
          } else if (key.startsWith('m/')) members = true;
          else if (key === 'app') app = true;
          else if (key.startsWith('i/')) invites = true;
          else if (key === 'moved' || key === 'meta' || key.startsWith('k/')) members = true;
        }
      } else {
        members = app = invites = all = true;
      }
    } catch {
      members = app = invites = all = true;
    }
    if (e.online.size) {
      e.lastSync = Date.now();
      e.rec.lastSync = e.lastSync;
    }
    // One step that fails (what a member wrote can be anything) does not stop the rest.
    const step = (where, fn) => fn().catch((err) => this._failed(where, err));
    if (invites || members) await step('invites', () => this._watchInvites(e));
    if (members) {
      await step('members', () => this._recomputeOnline(e));
      await step('moved', () => this._maybeMoved(e));
      await step('rekeys', () => this._serveRekeys(e));
      const me = await e.scope.get('m/' + this.device);
      if (me?.removed) await this._removed(e);
    }
    if (all) this._emit(e, { type: 'change', ns: null, collection: null });
    else {
      for (const k of collections) {
        const [ns, c] = k.split('/');
        this._emit(e, { type: 'change', ns, collection: c });
      }
    }
    if (members) this._emit(e, { type: 'members' });
    if (app) this._emit(e, { type: 'app' });
    this._emit(e, { type: 'status' });
  }

  /**
   * This device is out of a scope (removed, or left out of a move). A device
   * taken out of the owner's devices keeps a copy of what it had, in a
   * personal scope of its own.
   */
  async _removed(e) {
    if (e.rec.removed) return;
    const wasPersonal = e.rec.kind === 'personal' && this._personalEntry() === e;
    e.rec.removed = true;
    this._unmail(e);
    this._save();
    if (!wasPersonal) return;
    await this._newPersonal(e);
    this.onEvent({ type: 'change', scope: 'personal', ns: null, collection: null });
    this.onEvent({ type: 'members', scope: 'personal' });
  }

  // ---- records (SPEC 6.6) ----

  _writable(id) {
    const e = this._entry(id);
    if (e.rec.removed) throw new EngineError('REMOVED', e.rec.kind === 'personal' ? 'This phone was taken out of your devices' : 'You are no longer in this group');
    if (!e.scope.writable) throw new EngineError('NOT_YET', 'Still joining this group');
    return e;
  }

  /** As _writable, for changing what is in it: someone who can only look is told so here, and every other phone drops it (scope.js). */
  async _changeable(id) {
    const e = this._writable(id);
    if (e.rec.kind === 'group' && (await e.scope.get('m/' + this.device))?.role === 'look') throw new EngineError('READ_ONLY', 'You can only look at this');
    return e;
  }

  /** Namespace a call writes and reads in: the app in the personal scope, "_" in a group. */
  _ns(e, ns) {
    if (e.rec.kind === 'group') return '_';
    if (!NS_RE.test(ns ?? '') || ns === '_') throw new EngineError('BAD_ARGS', `Bad app id: ${ns}`);
    return ns;
  }

  _check(c, id) {
    if (!C_RE.test(c ?? '')) throw new EngineError('BAD_ARGS', `Bad collection name: ${c}`);
    if (id !== undefined && !ID_RE.test(id ?? '')) throw new EngineError('BAD_ARGS', `Bad record id: ${id}`);
  }

  _value(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new EngineError('BAD_ARGS', 'A record is an object');
    if (recordSize(v) === Infinity || JSON.stringify(v).length > MAX_VALUE) throw new EngineError('TOO_BIG', 'Records are at most 64 KB; put big things in files');
  }

  /** Appends and waits until the view shows it, so a read right after sees the write. */
  async _write(e, op) {
    await e.scope.append(op);
    await e.scope.update();
  }

  /** The record as it will be after `v` is merged in must stay one a phone can read. */
  _merged(old, v) {
    const out = { ...old, ...v };
    if (recordSize(out) === Infinity) throw new EngineError('TOO_BIG', 'This record is getting too big; put big things in files');
    return out;
  }

  /** Sets a whole record. Resolves the record as stored. */
  async put({ scope = 'personal', ns, c, id, v, at }) {
    this._check(c, id);
    this._value(v);
    const e = await this._changeable(scope);
    const n = this._ns(e, ns);
    await this._write(e, { t: 'put', ns: n, c, id, v, at: typeof at === 'number' ? at : Date.now() });
    return e.scope.getRecord(n, c, id);
  }

  /** Changes some fields (null deletes one). Resolves the record, or null if it is gone. */
  async update({ scope = 'personal', ns, c, id, v, at }) {
    this._check(c, id);
    this._value(v);
    const e = await this._changeable(scope);
    const n = this._ns(e, ns);
    const old = await e.scope.getRecord(n, c, id);
    if (!old) return null;
    this._merged(old, v);
    await this._write(e, { t: 'update', ns: n, c, id, v, ...(typeof at === 'number' ? { at } : {}) });
    return e.scope.getRecord(n, c, id);
  }

  async del({ scope = 'personal', ns, c, id }) {
    this._check(c, id);
    const e = await this._changeable(scope);
    const n = this._ns(e, ns);
    if (!(await e.scope.has(n, c, id))) return false;
    await this._write(e, { t: 'del', ns: n, c, id });
    return true;
  }

  /** Several writes in one append: one round trip. */
  async write({ scope = 'personal', ns, ops }) {
    if (!Array.isArray(ops) || ops.length === 0 || ops.length > 500) throw new EngineError('BAD_ARGS', 'ops is a list of 1 to 500 writes');
    const e = await this._changeable(scope);
    const n = this._ns(e, ns);
    const out = [];
    const after = new Map(); // what each changed record will hold, for its size
    for (const o of ops) {
      if (!['put', 'update', 'del'].includes(o?.t)) throw new EngineError('BAD_ARGS', 'Each write is put, update or del');
      this._check(o.c, o.id);
      if (o.t !== 'del') this._value(o.v);
      const k = `${o.c}/${o.id}`;
      if (o.t === 'update') after.set(k, this._merged(after.has(k) ? after.get(k) : await e.scope.getRecord(n, o.c, o.id), o.v));
      else after.set(k, o.t === 'put' ? o.v : null);
      out.push({ t: o.t, ns: n, c: o.c, id: o.id, ...(o.t === 'del' ? {} : { v: o.v }), ...(typeof o.at === 'number' ? { at: o.at } : o.t === 'put' ? { at: Date.now() } : {}) });
    }
    await e.scope.append(out);
    await e.scope.update();
    return out.length;
  }

  /**
   * An app was tried and not kept: its records here go. False when it has a group, then nothing goes.
   * On more than one device they stay: an app on another one may keep its records under the same id.
   */
  async forget(ns) {
    if (!fits(NS_RE, ns) || ns === '_') throw new EngineError('BAD_ARGS', 'Not an app');
    if ((await this.list({ appId: ns })).length) return false;
    const e = this._writable('personal');
    if (await this.hasOthers('personal')) return true;
    let ops = [];
    const flush = async () => ops.length && (await e.scope.append(ops), (ops = []));
    const blobs = await e.scope.blobsFor(ns);
    for await (const { key } of e.scope.each(`r/${ns}/`)) {
      const [, , c, id] = key.split('/');
      if (ops.push({ t: 'del', ns, c, id }) >= BATCH) await flush();
    }
    await flush();
    await e.scope.update();
    if (blobs.core.length) await blobs.core.clear(0, blobs.core.length);
    fs.rmSync(path.join(this.dir, 'files', e.scope.id.slice(0, 16), ns), { recursive: true, force: true });
    return true;
  }

  async get({ scope = 'personal', ns, c, id }) {
    this._check(c, id);
    const e = this._entry(scope);
    return e.scope.getRecord(this._ns(e, ns), c, id);
  }

  /** One page: {items, next}. order "newest" | "oldest" (by at) | "id"; limit at most 500. */
  async records({ scope = 'personal', ns, c, order, limit, after, prefix }) {
    this._check(c);
    if (prefix != null && !/^[A-Za-z0-9_-]{0,64}$/.test(prefix)) throw new EngineError('BAD_ARGS', 'prefix is the start of an id');
    const e = this._entry(scope);
    return e.scope.page(this._ns(e, ns), c, { order, limit, after, prefix: prefix ?? '' });
  }

  /** {count, sum, capped}: stored totals, or a time window ({since, until} ms, optional where). */
  async totals({ scope = 'personal', ns, c, since, until, where }) {
    this._check(c);
    const e = this._entry(scope);
    const w = where && typeof where === 'object' && !Array.isArray(where) && Object.keys(where).length ? where : null;
    return e.scope.totals(this._ns(e, ns), c, { since: since ?? null, until: until ?? null, where: w });
  }

  /** Collections in the personal scope, per app, with field types and counts (never values). */
  async catalog({ ns } = {}) {
    const old = new Map((this.imported?.collections ?? []).map((x) => [x.ns + '/' + x.c, x.old]));
    const all = (await this._entry('personal').scope.catalog()).map((x) => (old.has(x.ns + '/' + x.c) ? { ...x, old: old.get(x.ns + '/' + x.c) } : x));
    return ns ? all.filter((x) => x.ns === ns) : all;
  }

  /** What the one-time import from before the one data layer brought over (Hatch only). */
  importReport() {
    return this.imported ?? null;
  }

  // ---- files ----

  /** Adds a file from a path or base64. Returns a reference to keep in a record. */
  async filePut({ scope = 'personal', ns, path: from, base64, name = 'file', type = 'application/octet-stream' }) {
    const e = await this._changeable(scope);
    const n = this._ns(e, ns);
    const bytes = from ? fs.readFileSync(from) : b4a.from(base64 ?? '', 'base64');
    if (bytes.length > MAX_FILE) throw new EngineError('TOO_BIG', 'Files are at most 64 MB');
    const blobs = await e.scope.blobsFor(n);
    const blob = await blobs.put(bytes);
    return { hatchFile: 1, scope: e.scope.id, core: hex(blobs.core.key), blob, size: bytes.length, name: String(name).slice(0, 120), type: String(type).slice(0, 80) };
  }

  /**
   * Downloads a file (from whoever has it) into the cache; resolves its local
   * path. The reference names the scope it was added in; a scope this phone has
   * left or moved away from still opens its old files. The namespace decides
   * the key, so another app's file reference opens nothing.
   */
  async fileGet({ ref, ns, timeout = 60000 }) {
    if (!isFileRef(ref) || typeof ref.scope !== 'string') throw new EngineError('BAD_ARGS', 'Not a file reference');
    let e = this.scopes.get(ref.scope);
    let transient = false;
    if (!e) {
      const rec = this.index.find((r) => r.key === ref.scope);
      if (!rec) throw new EngineError('NO_GROUP', 'That file is from a group this phone is not in');
      const scope = this._scopeOf(rec);
      await scope.ready();
      e = { scope, rec };
      transient = true;
    }
    const n = this._ns(e, ns);
    const dir = path.join(this.dir, 'files', ref.scope.slice(0, 16), n);
    const name = `${ref.core.slice(0, 16)}-${ref.blob.blockOffset}-${ref.blob.blockLength}`;
    const out = path.join(dir, name);
    try {
      if (fs.existsSync(out)) return { path: out, size: fs.statSync(out).size };
      const blobs = await e.scope.remoteBlobs(n, ref.core);
      const bytes = await blobs.get(ref.blob, { timeout });
      if (!bytes) throw new EngineError('UNAVAILABLE', 'Nobody who has this file is online');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(out + '.tmp', bytes);
      fs.renameSync(out + '.tmp', out);
      return { path: out, size: bytes.length };
    } finally {
      if (transient) await e.scope.close().catch(() => {});
    }
  }

  // ---- groups (SPEC 6.6) ----

  /** Makes a group for an app ("Trip to Lisbon" for the trip splitter). */
  async create({ appId, appName = null, name }) {
    if (typeof appId !== 'string' || !NS_RE.test(appId) || appId === '_') throw new EngineError('BAD_ARGS', 'appId is required');
    const e = await this._create('group', { appId, appName, name });
    return this.info(e.scope.id);
  }

  /** Groups on this phone, optionally only those of one app. */
  async list({ appId } = {}) {
    const out = [];
    for (const e of this.scopes.values()) {
      if (e.rec.kind !== 'group' || e.rec.left) continue;
      const info = await this.info(e.scope.id);
      if (appId && info.appId !== appId) continue;
      out.push(info);
    }
    return out;
  }

  async info(id) {
    const e = this._group(id);
    const meta = (await e.scope.get('meta')) ?? {};
    const members = await this._members(e);
    const moved = await e.scope.get('moved');
    const role = members.find((m) => m.me)?.role ?? 'look';
    return {
      id: e.scope.id,
      appId: e.rec.appId ?? shown(meta.appId, 64),
      name: meta.name ?? '',
      appName: shown(meta.appName),
      me: this.device,
      creator: meta.creator ?? null,
      role,
      canChange: role !== 'look' && e.scope.writable && !e.rec.removed,
      members,
      online: members.filter((m) => m.online).length,
      lastSync: e.lastSync || null,
      writable: e.scope.writable,
      removed: !!e.rec.removed,
      /** An app on this phone was tied to it (bind). */
      bound: !!e.rec.appId,
      moving: !!moved && !e.rec.removed,
      sync: await syncOf(this, e, members),
    };
  }

  async _members(e) {
    return (await e.scope.members())
      .filter((m) => !m.removed)
      .map((m) => ({ id: m.device, name: m.name || 'Someone', me: m.device === this.device, online: m.device === this.device || e.online.has(m.device), creator: !!m.creator, role: m.creator ? 'maker' : (m.role ?? 'use'), invitedBy: m.invitedBy ?? null, since: m.at || null }));
  }

  /** Ties a group to the app on this phone that uses it (a received app may get a new id). */
  bind(id, appId) {
    const e = this._group(id);
    e.rec.appId = appId;
    this._save();
    return true;
  }

  async rename(id, name) {
    await this._writable(this._group(id).scope.id).scope.append({ t: 'rename', name: String(name) });
    return true;
  }

  // ---- the app travels in the group, as its share link ----

  /**
   * The creator points the group at the app's share link (shares.js): members
   * fetch and follow it like anyone who got the link (SPEC 6.5, 6.10).
   */
  async setApp(id, { link, version, name }) {
    const e = this._writable(this._group(id).scope.id);
    const meta = await e.scope.get('meta');
    if (meta?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group sends app updates');
    if (e.rec.left) throw new EngineError('MOVED', 'This group moved to new keys');
    parseAppLink(link);
    const cur = await e.scope.get('app');
    if (cur?.link === link && cur?.version === String(version)) return cur;
    await e.scope.append({ t: 'app', link, version: String(version), name, at: Date.now() });
    await e.scope.update();
    return e.scope.get('app');
  }

  async appInfo(id) {
    const app = await this._group(id).scope.get('app');
    return app && { ...app, version: shown(app.version, 200), name: shown(app.name) };
  }

  // ---- share links: one app, fetched from the sender's phone (SPEC 6.5) ----

  /**
   * Makes or reuses the link for an app and serves this package from now on.
   * `pkg.scope` (a group this phone made): the group's own share of the app.
   */
  async shareApp(appId, pkg = {}) {
    if (pkg.scope != null) {
      const e = this._writable(this._group(pkg.scope).scope.id);
      // A group that moved to new keys never gets its app again: the removed phone would follow it.
      if (e.rec.left) throw new EngineError('MOVED', 'This group moved to new keys');
      if ((await e.scope.get('meta'))?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group sends app updates');
    }
    return this.shares.share(appId, pkg);
  }

  shareList(opts) {
    return this.shares.list(opts ?? {});
  }

  shareStop(appId, opts) {
    return this.shares.stop(appId, opts ?? {});
  }

  /** This phone signs a link it makes (link.js). */
  _sign(bytes) {
    return { by: this.keyPair.publicKey, sig: crypto.sign(bytes, this.keyPair.secretKey) };
  }

  /**
   * What a link says, before anything is fetched or joined: {kind, id, name, icon, color, group, role,
   * from, known, here}. `here`: the group, when this phone is in it already. `known`: the phone that signed it is someone in a group here, and `from` is the
   * name they have there. Otherwise `from` is only what the link says.
   */
  async linkPeek(link) {
    const { kind, id, name, icon, color, group = null, role = null, from, by } = parseLink(link);
    let who = null;
    if (by)
      for (const e of this.scopes.values()) {
        if (e.rec.removed || e.rec.kind !== 'group') continue;
        const m = await e.scope.get('m/' + by).catch(() => null);
        if (m && !m.removed && m.name) who = m.name;
      }
    const here = kind === 'group' ? this._scopeOfInvite(parseGroupLink(link).invite) : null;
    return { kind, id, name, icon, color, group, role, from: who ?? from, known: !!who, mine: by === this.device, here: here && { group: here.scope.id, appId: here.rec.appId } };
  }

  /** Fetches a shared app from the sender's phone; resolves the zip's path for Hatch's import checks. */
  shareFetch(link, opts) {
    return this.shares.fetch(link, opts ?? {});
  }

  /** Receiver: keep following the share for an installed app; "shareUpdate" events follow. */
  shareFollow(link, opts) {
    return this.shares.follow(link, opts ?? {});
  }

  shareFollowGet(appId, opts) {
    return this.shares.followGet(appId, opts ?? {});
  }

  shareFollowSet(appId, version) {
    return this.shares.followSet(appId, version);
  }

  shareFollowList() {
    return this.shares.followList();
  }

  shareUnfollow(appId) {
    return this.shares.unfollow(appId);
  }

  // ---- invites (blind pairing): groups and the owner's own devices ----

  async _invite(e, ms, role) {
    const { id, invite, publicKey, discoveryKey } = BlindPairing.createInvite(e.scope.key);
    const iid = hex(id).slice(0, 16);
    const expires = Date.now() + ms;
    await e.scope.append({ t: 'invite', id: iid, publicKey: hex(publicKey), discoveryKey: hex(discoveryKey), expires, at: Date.now(), ...(role ? { role } : {}) });
    await e.scope.update();
    e.newAt = Date.now();
    await this._watchInvites(e);
    e.mailbox?.touch(e.space);
    return { iid, invite: hex(invite), expires };
  }

  /** A link to join the group with, as someone who can use it or only look. Anyone who can use it and is online lets people in. */
  async invite(id, { days = INVITE_DAYS, role = 'use', icon = null, color = null } = {}) {
    if (!ROLES.includes(role)) throw new EngineError('BAD_ARGS', 'role is use or look');
    const e = await this._changeable(this._group(id).scope.id);
    const meta = (await e.scope.get('meta')) ?? {};
    if (role !== 'use' && meta.rules !== 1) throw new EngineError('OLD_GROUP', 'Whoever made this group needs the newest Hatch first');
    const ms = Math.min(Math.max(Number(days) || INVITE_DAYS, 0), MAX_INVITE_DAYS) * 86400000;
    const { iid, invite, expires } = await this._invite(e, ms, role);
    const about = { id: iid, invite: unhex(invite), server: this._serverOf(e.rec), group: meta.name, role, name: meta.appName ?? (await e.scope.get('app'))?.name };
    // `code`: no more than a QR code needs, so a phone reads it easily. Whoever shows it is standing there.
    return { link: makeLink(this.linkBase, { ...about, from: this.me.name, color, icon, sign: (bytes) => this._sign(bytes) }), code: makeLink(this.linkBase, about), id: iid, expires, role };
  }

  /** Links to this group that still work. */
  async invites(id) {
    return (await this._openInvites(this._group(id))).filter(({ value }) => !isRejoin(value)).map(({ key, value: v }) => ({ id: key, role: v.role ?? 'use', expires: v.expires, at: v.at, by: v.by, mine: v.by === this.device }));
  }

  /** A link stops working: its maker's, or anyone's for whoever made the group. */
  async uninvite(id, invite) {
    const e = await this._changeable(this._group(id).scope.id);
    if (!fits(ID_RE, invite)) throw new EngineError('BAD_ARGS', 'Not an invite');
    await e.scope.append({ t: 'uninvite', id: invite });
    await e.scope.update();
    return !(await e.scope.get('i/' + invite));
  }

  /** What someone can do from now on (whoever made the group only). "look" also stops every open link. */
  async setRole(id, device, role) {
    const e = this._writable(this._group(id).scope.id);
    if (!ROLES.includes(role) || !fits(KEY_RE, device)) throw new EngineError('BAD_ARGS', 'role is use or look');
    if ((await e.scope.get('meta'))?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group can change what people do');
    await e.scope.append({ t: 'role', device, role, at: Date.now() });
    await e.scope.update();
    return this.info(id);
  }

  /** The invites that still work, newest expiry first: those for sending, then those for members' next phones. What another phone wrote can be anything. */
  async _openInvites(e) {
    const now = Date.now();
    const open = (await e.scope.list('i/'))
      .filter(({ value: v }) => fits(KEY_RE, inviteKey(v)) && typeof v.expires === 'number' && v.expires >= now)
      .sort((a, b) => b.value.expires - a.value.expires);
    return [false, true].flatMap((next) => open.filter(({ value }) => isRejoin(value) === next).slice(0, MAX_INVITES));
  }

  /** Lets in whoever comes with one of this scope's links, while it has any. */
  async _watchInvites(e) {
    if (e.rec.removed || e.rec.left || e.admitting) return;
    if (!(await this._openInvites(e).catch(() => [])).length || e.admitting) return;
    e.admitting = this.pairing.addMember({
      discoveryKey: e.scope.discoveryKey,
      onadd: (candidate) => this._admit(e, candidate).catch((err) => this.onEvent({ type: 'error', where: 'pairing', message: String(err?.message ?? err) })),
    });
  }

  async _admit(e, candidate) {
    if (!e.scope.writable || e.rec.removed || e.rec.left) return;
    if ((await e.scope.get('m/' + this.device))?.role === 'look') return;
    const opens = (key) => {
      try {
        return candidate.open(unhex(key));
      } catch {
        return false; // another link's
      }
    };
    const invite = (await this._openInvites(e)).find(({ value: v }) => opens(inviteKey(v)));
    if (!invite && !(e.used && opens(e.used.key))) return;
    const group = e.rec.kind === 'group';
    const u = JSON.parse(b4a.toString(candidate.userData));
    if (!fits(KEY_RE, u?.d) || !fits(KEY_RE, u.w)) return;
    const answer = () => candidate.confirm({ key: e.scope.key, encryptionKey: e.scope.encryptionKey });
    // A device code works once, for one device. That one may ask again: the answer can get lost.
    if (!invite) {
      const m = u.d === e.used.d && u.w === e.used.w && (await e.scope.get('m/' + u.d));
      if (m && !m.removed) answer();
      return;
    }
    if (group && !proven(u.d, u.w, u.p)) return; // says it is a phone it is not
    const old = await e.scope.get('m/' + u.d);
    if (old?.removed) return;
    const name = shown(u.n, 40) ?? '';
    if (!old || !group) await e.scope.append({ t: 'member', device: u.d, writer: u.w, name, at: Date.now(), invite: invite.key, proof: u.p });
    await e.scope.update();
    // The rules said no (we may not let people in, or the link was just stopped): no keys either.
    if (!(await e.scope.get('m/' + u.d))) return;
    if (!group) {
      e.used = { key: inviteKey(invite.value), d: u.d, w: u.w };
      await e.scope.append({ t: 'uninvite', id: invite.key });
    }
    answer();
    if (!group) this.onEvent({ type: 'devicePaired', scope: 'personal', name });
    else if (!old) this._emit(e, { type: 'joined', name });
  }

  /** The group an invite is to, when this phone is in it (an invite names its group's discovery key). */
  _scopeOfInvite(invite) {
    let dk;
    try {
      dk = BlindPairing.decodeInvite(unhex(invite)).discoveryKey;
    } catch {
      throw new EngineError('BAD_LINK', 'That link is damaged');
    }
    let e = [...this.scopes.values()].find((x) => b4a.equals(x.scope.discoveryKey, dk));
    while (e?.rec.movedTo && this.scopes.has(e.rec.movedTo)) e = this.scopes.get(e.rec.movedTo);
    return e && !e.rec.removed ? e : null;
  }

  /** What this phone says with an invite: who it is, and the log it will write to. */
  async _request(invite, ns = hex(crypto.hash(unhex(invite))).slice(0, 16)) {
    // The same link again (it timed out half way) is the same writer again: we may be in already.
    const local = Autobase.getLocalCore(this.store.namespace('s-' + ns));
    await local.ready();
    const writer = hex(local.key);
    await local.close();
    if (this.closing) throw new EngineError('CLOSED', 'Hatch is stopping');
    return { ns, userData: b4a.from(JSON.stringify({ d: this.device, w: writer, n: this.me.name, p: prove(writer, this.keyPair.secretKey) })) };
  }

  /**
   * Asks to be let in, until `stop()`: of any phone of the scope that is online, and with a server at the
   * mailbox. That passes the same sealed request on, and any member's phone answers it by the same rules (_admit).
   */
  _seek(invite, userData, server, onkeys) {
    const ask = careful(new CandidateRequest(unhex(invite), userData));
    const box = boxOf(ask.keyPair.publicKey);
    const seek = { mailbox: server ? this._mailbox(server) : null, cand: null, at: 0, stop: null, again: null };
    const keys = (r) => {
      if (!this.seeking.has(seek) || this.closing) return;
      seek.stop();
      onkeys({ key: hex(r.key), encryptionKey: hex(r.encryptionKey) });
    };
    const start = () => {
      seek.at = Date.now();
      seek.cand = this.pairing.addCandidate({ invite: unhex(invite), userData, onadd: keys });
      careful(seek.cand.request);
    };
    seek.stop = () => {
      if (!this.seeking.delete(seek)) return;
      seek.cand.close().catch(() => {});
      seek.mailbox?.unknock(box);
    };
    // One attempt can end in nothing on a bad network: an announcement or a request that got lost, a
    // phone that was given up on. So the next one starts from nothing: found again, asked again.
    seek.again = () => {
      seek.cand.close().catch(() => {});
      start();
    };
    this.seeking.add(seek);
    start();
    seek.mailbox?.knock(box, hex(ask.encode()), (data) => {
      const r = /^([0-9a-f]{2})+$/.test(data) && ask.handleResponse(unhex(data));
      if (r) keys(r);
    });
    return seek;
  }

  /** Asks for at most `timeout`: resolves the scope's keys and the namespace prepared for it. */
  async _pair(invite, timeout, { ns: own, server = null } = {}) {
    const { ns, userData } = await this._request(invite, own);
    return new Promise((resolve, reject) => {
      const seek = this._seek(invite, userData, server, (keys) => (clearTimeout(timer), resolve({ ns, ...keys })));
      const timer = setTimeout(() => {
        seek.stop();
        reject(new EngineError('NOBODY_ONLINE', 'Nobody from the group is online right now'));
      }, timeout);
    });
  }

  async _openJoined(rec, timeout) {
    this.index.push(rec);
    this._save();
    const e = await this._open(rec);
    const t0 = (e.newAt = Date.now());
    while (!this.closing && (!e.scope.writable || !(await e.scope.get('meta'))) && Date.now() - t0 < timeout) {
      await e.scope.update();
      if (!e.scope.writable) await sleep(100);
    }
    return e;
  }

  /**
   * Joins a group from a link. Resolves when a member's phone has let this one in. Rejects after
   * `timeout` with NOBODY_ONLINE, and goes on asking whenever it is on the network, also after a
   * restart, until the link is too old: a `joinDone` event says when it worked.
   */
  async join(link, { appId, timeout = 120000 } = {}) {
    const p = parseGroupLink(link);
    const here = this._scopeOfInvite(p.invite);
    if (here) return this.info(here.scope.id);
    const j = this.joining.get(p.invite) ?? (await this._ask({ link, appId: appId ?? null, at: Date.now() }));
    let timer;
    const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new EngineError('NOBODY_ONLINE', 'Nobody from the group is online right now')), timeout)));
    try {
      return await Promise.race([j.done, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Starts asking for a link. */
  async _ask(rec) {
    const p = parseGroupLink(rec.link);
    const j = { rec, seek: null };
    j.done = new Promise((resolve, reject) => Object.assign(j, { resolve, reject }));
    j.done.catch(() => {});
    this.joining.set(p.invite, j);
    this._saveJoins();
    const { ns, userData } = await this._request(p.invite);
    j.seek = this._seek(p.invite, userData, this._serverOf(p), (keys) => this._let(j, ns, keys, p).then(j.resolve, j.reject));
    return j;
  }

  /** A member let this phone in. */
  async _let(j, ns, keys, p) {
    const rec = { ns, ...keys, kind: 'group', appId: j.rec.appId, at: Date.now(), joined: true };
    if (this._serverOf(p)) rec.server = this._serverOf(p);
    try {
      const e = await this._openJoined(rec, 60000);
      const meta = await e.scope.get('meta');
      if (meta && meta.kind !== 'group') {
        await this._drop(e);
        throw new EngineError('BAD_LINK', 'That is not a group invite');
      }
      const info = await this.info(keys.key);
      this.onEvent({ type: 'joinDone', group: info.id, link: j.rec.link, name: info.name });
      return info;
    } finally {
      this.joining.delete(p.invite);
      this._saveJoins();
    }
  }

  _saveJoins() {
    const f = path.join(this.dir, 'joins.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify([...this.joining.values()].map((j) => j.rec)));
    fs.renameSync(f + '.tmp', f);
  }

  /** Links this phone opened and is still waiting to be let in with. */
  joins() {
    return [...this.joining.values()].map(({ rec }) => {
      const { id, name, group } = parseGroupLink(rec.link);
      return { id, name, group, link: rec.link, at: rec.at };
    });
  }

  forgetJoin(link) {
    const { invite } = parseGroupLink(link);
    const j = this.joining.get(invite);
    if (!j) return false;
    j.seek?.stop();
    this.joining.delete(invite);
    this._saveJoins();
    j.reject(new EngineError('NOBODY_ONLINE', 'Stopped waiting'));
    return true;
  }

  // ---- the owner's own devices: one personal scope (SPEC 6.6) ----

  /** This phone and the owner's other devices. */
  async devices() {
    const e = this._entry('personal');
    return { id: e.scope.id, me: this.device, devices: await this._members(e) };
  }

  /** A one-time code (valid 10 minutes) that lets the owner's other device join this personal scope. */
  async deviceInvite({ minutes = DEVICE_MINUTES } = {}) {
    const e = this._writable('personal');
    const { iid, invite, expires } = await this._invite(e, minutes * 60000);
    return { code: makeDeviceCode({ id: iid, invite, from: this.me.name }), expires };
  }

  /**
   * This phone becomes another of the owner's devices: it joins their personal
   * scope from a code made on that device, copies in its own records (and
   * files), and from then on all personal data syncs between them.
   */
  async joinDevice(code, { timeout = 120000 } = {}) {
    const p = parseDeviceCode(code);
    const old = this._entry('personal');
    const r = await this._pair(p.invite, timeout);
    if (r.key === old.scope.id) return this.devices();
    const e = await this._openJoined({ ns: r.ns, key: r.key, encryptionKey: r.encryptionKey, kind: 'personal', appId: null, at: Date.now(), joined: true }, timeout);
    const meta = await e.scope.get('meta');
    if (!meta || meta.kind !== 'personal' || !e.scope.writable) {
      await this._drop(e);
      throw new EngineError('BAD_CODE', 'That code is not from one of your devices');
    }
    const copied = await this._copyRecords(old, e, { rewriteFiles: true, onlyNew: !!old.rec.restored });
    old.rec.left = true;
    this._save();
    await old.scope.close().catch(() => {});
    this.scopes.delete(old.scope.id);
    this.swarm.leave(old.scope.discoveryKey);
    this.onEvent({ type: 'change', scope: 'personal', ns: null, collection: null });
    this.onEvent({ type: 'members', scope: 'personal' });
    return { ...(await this.devices()), copied };
  }

  /** Takes a device out of the owner's devices: the rest move to new keys it does not get. */
  async removeDevice(device) {
    const e = this._writable('personal');
    if (device === this.device) throw new EngineError('BAD_ARGS', 'Use another device to take this one out');
    await e.scope.append({ t: 'remove', device, at: Date.now() });
    await e.scope.update();
    await this._move(e);
    return this.devices();
  }

  async _drop(e) {
    this._unmail(e);
    this.swarm.leave(e.scope.discoveryKey);
    e.rec.left = true;
    this._save();
    await e.scope.close().catch(() => {});
    this.scopes.delete(e.scope.id);
  }

  /**
   * Copies every record of one scope into another, BATCH per append. With
   * rewriteFiles, files referenced by the records are copied too (the new
   * scope has other keys), and the references rewritten. With onlyNew, records the
   * other scope has stay as they are there (this phone's came from a backup).
   */
  async _copyRecords(from, to, { rewriteFiles = false, onlyNew = false } = {}) {
    let ops = [];
    let n = 0;
    const flush = async () => {
      if (!ops.length) return;
      await to.scope.append(ops);
      ops = [];
    };
    for await (const { key, value } of from.scope.each('r/')) {
      const [, ns, c, id] = key.split('/');
      const tns = to.rec.kind === 'group' ? '_' : ns;
      let v = value.v;
      if (recordSize(v) === Infinity) continue; // nobody could read it
      if (onlyNew && (await to.scope.has(tns, c, id))) continue;
      if (rewriteFiles) v = await this._copyFiles(from, to, ns, tns, v);
      ops.push({ t: 'put', ns: tns, c, id, v, at: value.at });
      n++;
      if (ops.length >= BATCH) await flush();
    }
    await flush();
    await to.scope.update();
    return n;
  }

  async _copyFiles(from, to, ns, tns, v) {
    const out = { ...v };
    for (const [k, x] of Object.entries(v)) {
      if (isFileRef(x) && x.scope === from.scope.id) out[k] = await this._copyFile(from, to, ns, tns, x);
      else if (Array.isArray(x) && x.some(isFileRef)) {
        out[k] = [];
        for (const y of x) out[k].push(isFileRef(y) && y.scope === from.scope.id ? await this._copyFile(from, to, ns, tns, y) : y);
      }
    }
    return out;
  }

  async _copyFile(from, to, ns, tns, ref) {
    try {
      const src = await from.scope.remoteBlobs(ns, ref.core);
      const bytes = await src.get(ref.blob, { timeout: 2000 });
      if (!bytes) return ref;
      const dst = await to.scope.blobsFor(tns);
      const blob = await dst.put(bytes);
      return { ...ref, scope: to.scope.id, core: hex(dst.core.key), blob };
    } catch {
      return ref;
    }
  }

  // ---- leaving, removing, moving to a new key ----

  async leave(id) {
    const e = this._group(id);
    if (e.scope.writable && !e.rec.removed) {
      await e.scope.append({ t: 'leave', at: Date.now() }).catch(() => {});
      await this._flush(e);
    }
    await this._drop(e);
    return true;
  }

  /**
   * Removes a member (creator only), then moves the group to a new key so they
   * see nothing new. They keep what they already had: nobody can take that back.
   */
  async remove(id, device) {
    const e = this._writable(this._group(id).scope.id);
    const meta = await e.scope.get('meta');
    if (meta?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group can remove people');
    await e.scope.append({ t: 'remove', device, at: Date.now() });
    await e.scope.update();
    return this._move(e);
  }

  async _move(old) {
    const meta = await old.scope.get('meta');
    const members = (await old.scope.members()).filter((m) => !m.removed);
    const kind = old.rec.kind;
    const rec = { ns: hex(crypto.randomBytes(8)), key: null, encryptionKey: hex(crypto.randomBytes(32)), kind, appId: old.rec.appId, at: Date.now() };
    const e = await this._open(rec);
    rec.key = e.scope.id;
    await e.scope.append({ t: 'meta', kind, name: meta.name, appId: meta.appId, appName: meta.appName, creator: this.device, memberName: this.me.name, at: Date.now(), rules: 1 });
    // Copy the current state: records (files stay where they are: every
    // remaining member can still open the old scope's files).
    await this._copyRecords(old, e);
    // The app's group share moves to a new core and secret; the old one stops, so the
    // removed phone keeps its copy and gets no more updates. Direct links are untouched.
    const app = kind === 'group' ? await old.scope.get('app') : null;
    if (app?.link && old.rec.appId) {
      const next = await this.shares.rotate(old.rec.appId, old.scope.id, e.scope.id).catch(() => null);
      if (next) await this.setApp(e.scope.id, { link: next.link, version: next.version, name: app.name });
    }
    if (kind === 'group') await this._bringFiles(old, rec);
    // Hand the new keys to each remaining member, sealed to their device key.
    const sealed = {};
    const secret = b4a.from(JSON.stringify({ key: e.scope.id, encryptionKey: rec.encryptionKey }));
    for (const m of members) {
      if (m.device === this.device) continue;
      try {
        sealed[m.device] = hex(seal(secret, unhex(m.device)));
      } catch {} // not a device's key: there is nobody to hand it to
    }
    await old.scope.append({ t: 'moved', key: hex(crypto.hash(e.scope.key)), sealed, at: Date.now() });
    old.rec.left = true;
    old.rec.movedTo = e.scope.id;
    old.rec.movedAt = Date.now();
    this.index.push(rec);
    this._save();
    old.successor = e;
    e.predecessor = old;
    old.mailbox?.touch(old.space); // it is over there too, once the others had time to hear so
    await this._serveRekeys(old);
    this._emit(old, { type: 'moved', to: e.scope.id });
    if (kind === 'personal') this.onEvent({ type: 'change', scope: 'personal', ns: null, collection: null });
    return kind === 'group' ? this.info(e.scope.id) : null;
  }

  /** A member sees "moved": opens the new scope and asks to be let in. */
  async _maybeMoved(e) {
    if (e.rec.removed || e.rec.movedTo) return;
    const moved = await e.scope.get('moved').catch(() => null);
    if (!moved) return;
    const sealed = moved.sealed?.[this.device];
    if (!sealed) {
      await this._removed(e);
      return;
    }
    if (typeof sealed !== 'string') return;
    const secret = unseal(unhex(sealed), this.keyPair);
    if (!secret) return;
    const { key, encryptionKey } = JSON.parse(b4a.toString(secret));
    if (!fits(KEY_RE, key) || !fits(KEY_RE, encryptionKey)) return;
    const rec = { ns: hex(crypto.randomBytes(8)), key, encryptionKey, kind: e.rec.kind, appId: e.rec.appId, at: Date.now(), joined: true };
    if (rec.kind === 'group') await this._bringFiles(e, rec);
    await this.opened; // the new one may be here already
    if (this.closing || this.scopes.has(key)) return;
    this.index.push(rec);
    const next = await this._open(rec);
    e.rec.movedTo = key; // only now: the personal scope is never missing in between
    this._save();
    const writer = hex(next.scope.writerKey);
    await e.scope.append({ t: 'rekey', device: this.device, writer, base: key, proof: prove(writer, this.keyPair.secretKey) }).catch(() => {});
    this._emit(e, { type: 'moved', to: key });
  }

  /** The device that moved the scope lets members of the old one into the new one. */
  async _serveRekeys(old) {
    const next = old.successor ?? (old.rec.movedTo ? this.scopes.get(old.rec.movedTo) : null);
    if (!next || !next.scope.writable) return;
    for (const { key: device, value } of await old.scope.list('k/')) {
      const m = await old.scope.get('m/' + device);
      if (!m || m.removed) continue;
      if (await next.scope.get('m/' + device)) continue;
      if (!fits(KEY_RE, value.writer)) continue;
      await next.scope.append({ t: 'member', device, writer: value.writer, name: m.name, at: m.at || Date.now(), role: m.role ?? 'use', invitedBy: m.invitedBy, proof: value.proof });
    }
  }

  // ---- backup and restore (carry.js, SPEC 13) ----

  exportData(o) {
    return exportData(this, o);
  }

  importData(dir) {
    return importData(this, dir);
  }

  /** Groups from a backup that nobody has let this phone into yet. */
  waitingGroups() {
    return this.waiting.shown();
  }

  startGroupAgain(id) {
    return this.waiting.startAgain(id);
  }

  /** Hatch left the front a while ago: no network but for what needs it (net.js). */
  async suspend() {
    if (this.net.awake) await this._flush();
    return this.net.setFront(false);
  }

  resume() {
    return this.net.setFront(true);
  }

  /** The phone moved to another network (Wi-Fi to mobile data): connections made on the old one are dead. */
  async network() {
    await this.net.again();
    return true;
  }

  /** Whether anyone else is in this scope (a friend, or another of the owner's devices). */
  async hasOthers(id) {
    const members = await this._entry(id).scope.members();
    return members.some((m) => !m.removed && m.device !== this.device);
  }

  /**
   * The catch-up job: online until this phone and the mailbox have the same, at most `ms`; the whole
   * time when someone can only be met directly. Not at all when there is nobody to hear from.
   * Resolves whether it was.
   */
  async catchUp(ms) {
    await this.opened;
    let any = this.shares.list().length + this.shares.followList().length + this.joining.size + this.waiting.list.length > 0;
    for (const e of this.scopes.values()) any ||= !e.rec.removed && (e.scope.id === this._personalEntry()?.scope.id || e.rec.kind === 'group') && (await this._anyone(e).catch(() => true));
    const until = Date.now() + Math.min(Number(ms) || 0, 120_000);
    if (any)
      await this.net.hold(async () => {
        while (Date.now() < until && !(await this._caughtUp().catch(() => false))) await sleep(200);
      }, 0);
    return any;
  }

  async _offline() {
    if (this.shares) this.shares.suspended = true;
    // Written, or a link opened, and the mailbox does not know: Hatch tries again when there is a network.
    const open = this.mailboxes.size > 0 && ([...this.scopes.values()].some((e) => e.mailbox && !this._held(e)) || [...this.shares.open.values()].some((core) => core.mail && !core.mail.settled(core.mailId)) || [...this.seeking].some((x) => x.mailbox && !x.mailbox.lastOpen));
    if (open && !this.closing) this.onEvent({ type: 'unsent' });
    for (const m of this.mailboxes.values()) m.off();
    this.pairing.suspend?.();
    await this.swarm.suspend();
    for (const e of this.scopes.values()) {
      e.online.clear();
      this._emit(e, { type: 'members' });
    }
  }

  async _online() {
    if (this.shares) this.shares.suspended = false;
    await this.swarm.resume();
    this.pairing.resume?.();
    for (const m of this.mailboxes.values()) m.on();
  }

  /**
   * What did not work the first time is tried again, much sooner than the swarm does by itself (about
   * ten minutes): a join nobody answered, and a group with a new link or that this phone was just let
   * into, every time; a group where nobody is here every third time.
   */
  async _look() {
    const all = ++this.looks % 3 === 0;
    if (this.net.awake) for (const x of [...this.seeking]) if (Date.now() - x.at >= LOOK_MS - 1000) x.again();
    if (!this.net.front) return;
    for (const e of [...this.scopes.values()]) {
      if (this.closing || e.rec.removed) continue;
      const state = e.mailbox?.state(e.space);
      if (state?.knocks.length) {
        e.answered?.clear(); // the answer may not have arrived
        await this._heard(e, state);
      }
      if (e.online.size) continue;
      const fresh = Date.now() - (e.newAt ?? 0) < 600_000 || !(await e.scope.get('meta'));
      if (!fresh && !all) continue;
      if (!fresh && !e.admitting && (e.mailbox?.open || !(await this.hasOthers(e.scope.id)))) continue;
      await this.swarm.status(e.scope.discoveryKey)?.refresh();
    }
  }

  // ---- the mailbox (mailbox.js): groups and shared apps, never the owner's own records ----

  _readServer() {
    let own = {};
    try {
      own = JSON.parse(fs.readFileSync(path.join(this.dir, 'server.json'), 'utf-8'));
    } catch {}
    this.serverUse = own.use === 'off' || (own.use === 'own' && fits(KEY_RE, own.key)) ? own.use : 'hatch';
    this.server = this.serverUse === 'off' ? null : this.serverUse === 'own' ? own.key : this.hatchServer;
    this.noServer = this.serverUse === 'off';
  }

  /** {use: 'hatch' | 'own' | 'off', key, hatch: whether this Hatch comes with one, connected}. */
  getServer() {
    return { use: this.serverUse, key: this.serverUse === 'own' ? this.server : null, hatch: !!this.hatchServer, connected: [...this.mailboxes.values()].some((m) => m.open) };
  }

  /**
   * The person chose: Hatch's server, their own, or none. New groups and links use it from now on.
   * What is on a server already stays there, so the others in a group are not left behind; with
   * none, everything this phone brought is taken off.
   */
  async setServer({ use, key = null } = {}) {
    if (!['hatch', 'own', 'off'].includes(use) || (use === 'own' && !fits(KEY_RE, key))) throw new EngineError('BAD_ARGS', 'That is not a server address');
    const f = path.join(this.dir, 'server.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(use === 'own' ? { use, key } : { use }));
    fs.renameSync(f + '.tmp', f);
    this._readServer();
    if (this.noServer) {
      for (const m of this.mailboxes.values()) for (const id of [...m.spaces.keys()]) m.drop(id);
      await sleep(this.net.awake ? 300 : 0); // said before the line closes
      for (const m of this.mailboxes.values()) await m.close();
      this.mailboxes.clear();
      for (const e of this.scopes.values()) e.mailbox = e.space = null;
      for (const core of this.shares.open.values()) core.mail = core.mailId = null;
    }
    for (const e of this.scopes.values()) if (!e.mailbox) await this._mail(e);
    await this.shares.mailAll();
    this._mailChanged();
    return this.getServer();
  }

  /** Which mailbox a group or link uses: the one its link named or it started with, or this phone's. */
  _serverOf(x) {
    return this.noServer ? null : (x.server ?? this.server);
  }

  _mailbox(key) {
    let m = this.mailboxes.get(key);
    if (!m) {
      m = new Mailbox({ dht: () => this.swarm.dht, key: unhex(key), keyPair: this.keyPair, store: this.store, onChange: () => this._mailChanged(m) });
      this.mailboxes.set(key, m);
      if (this.net.awake) m.on();
    }
    return m;
  }

  _mailChanged() {
    for (const e of this.scopes.values()) if (e.mailbox) this._statusSoon(e);
  }

  async _mail(e) {
    const server = this._serverOf(e.rec);
    if (!server || e.rec.kind !== 'group' || e.rec.removed) return;
    if (!e.rec.server) {
      e.rec.server = server;
      if (this.index.includes(e.rec)) this._save();
    }
    const keyPair = spaceKeys(e.scope.encryptionKey);
    const hear = (state) => void this._heard(e, state).catch((err) => this._failed('mailbox', err));
    const maker = (await e.scope.get('meta'))?.creator;
    if (e.space || e.gone || this._serverOf(e.rec) !== server) return; // another call was first, it is over here, or the person chose again
    e.mailbox = this._mailbox(server);
    if (!fits(KEY_RE, maker)) return e.mailbox.read(keyPair, hear); // just let in: its start has yet to arrive
    e.mailbox.unread(keyPair);
    e.maker = maker;
    e.space = e.mailbox.add({ keyPair, maker, list: () => this._keeps(e), hear });
  }

  _unmail(e) {
    if (e.space) e.mailbox?.drop(e.space);
    else e.mailbox?.unread(spaceKeys(e.scope.encryptionKey));
    e.mailbox = e.space = null;
    e.gone = true;
  }

  /** The files this phone put into a group stay in the log they are in when the group moves: the new one brings it along. */
  async _bringFiles(old, rec) {
    const { core } = await old.scope.blobsFor('_');
    rec.files = [...(old.rec.files ?? []), ...(core.length ? [{ key: hex(core.key), length: core.length }] : [])];
  }

  /** What this phone has of a group, for the mailbox: logs, its own files, and how far it has read the others. */
  async _keeps(e) {
    const me = hex(e.scope.writerKey);
    const read = {};
    const cores = [{ key: me, length: e.scope.base.local.length }];
    for (const { key } of await e.scope.list('w/')) if (key !== me && fits(KEY_RE, key)) cores.push({ key, length: (read[short(key)] = await e.scope.read(key)) });
    const files = await e.scope.blobsFor('_');
    // Once the group has moved they are the new one's (_bringFiles).
    if (files.core.length && !e.rec.movedTo) cores.push({ key: hex(files.core.key), length: files.core.length });
    if (!e.rec.movedTo) cores.push(...(e.rec.files ?? []));
    const look = (await e.scope.get('m/' + this.device))?.role === 'look';
    // The maker has moved the group: who is still in it. A phone that is not hears so from the note.
    const ended = e.rec.left && e.maker === this.device && (await e.scope.members()).filter((m) => !m.removed).map((m) => m.device);
    const note = { read, ...(ended ? { ended: ended.map(short) } : {}) };
    const said = JSON.stringify(note);
    if (e.note?.said !== said) e.note = { said, sealed: writeNote(note, e.scope.encryptionKey, this.keyPair) };
    const boxes = look || e.rec.left ? [] : (await this._openInvites(e)).map(({ value: v }) => ({ id: boxOf(unhex(inviteKey(v))), expires: v.expires }));
    return { cores: cores.filter((x) => x.length > 0 || x.key === me), note: e.note.sealed, boxes, ...(ended ? { ended } : {}) };
  }

  /** The mailbox says what it has: news from the others, how far each has read this phone, and who asks to be let in. */
  async _heard(e, state) {
    const news = [];
    for (const [key, length] of Object.entries(state.cores)) {
      if (!fits(KEY_RE, key) || !Number.isSafeInteger(length)) continue;
      if ((await e.scope.get('w/' + key)) && length > (await e.scope.read(key))) news.push({ key: unhex(key), length });
    }
    if (news.length) e.scope.base.hintWakeup(news);
    e.rec.got = { ...e.rec.got };
    e.rec.mailed = { ...e.rec.mailed }; // the members whose phones use this mailbox too
    for (const [device, sealed] of Object.entries(state.notes)) {
      const note = fits(KEY_RE, device) && readNote(sealed, e.scope.encryptionKey, device);
      if (!note) continue;
      if (device === e.maker && Array.isArray(note.ended) && !note.ended.includes(short(this.device))) return this._removed(e);
      const n = note.read?.[short(hex(e.scope.writerKey))];
      if (Number.isSafeInteger(n)) e.rec.got[device] = Math.max(e.rec.got[device] ?? 0, n);
      e.rec.mailed[device] = true;
    }
    e.answered ??= new Set();
    for (const k of state.knocks) {
      const id = `${k.box}/${k.id}/${hex(crypto.hash(b4a.from(String(k.data))))}`;
      if (e.answered.has(id) || !/^([0-9a-f]{2})+$/.test(k.data)) continue;
      let candidate;
      try {
        candidate = MemberRequest.from(unhex(k.data));
        await this._admit(e, candidate);
      } catch (err) {
        this._failed('knock', err); // one that cannot be read or answered does not hold up the others
        continue;
      }
      if (!candidate.response) continue; // not ours to answer, or not yet
      e.answered.add(id);
      e.rec.mailed[k.id] = true;
      e.mailbox.answer(e.space, k.box, k.id, hex(candidate.response));
    }
    e.heard = state;
    this._statusSoon(e);
  }

  /** At most a few times a second, however much is said. */
  _statusSoon(e) {
    e.statusTimer ??= setTimeout(() => {
      e.statusTimer = null;
      if (this.closing) return;
      if (e.scope.said) e.rec.said = e.scope.said;
      this._save();
      this._emit(e, { type: 'status' });
    }, 250);
  }

  /** A shared app at the mailbox: only this phone can put versions there; whoever has the link can fetch them. */
  _shareMail() {
    return {
      keep: async (core, rec) => {
        const server = rec() && this._serverOf(rec());
        if (!server) return;
        rec().server = server;
        if (rec().secret) rec().reader = hex(readerKeys(unhex(rec().secret)).publicKey);
        const keyPair = await this.store.createKeyPair('hatch-mailbox/' + hex(core.key));
        const m = this._mailbox(server);
        if (core.mail === m && m.has(core.mailId)) return m.touch(core.mailId);
        const list = async () => ({ cores: core.length ? [{ key: hex(core.key), length: core.length, from: rec()?.start ?? 0 }] : [], reader: rec()?.reader, ...(rec()?.stopped ? { ended: true } : {}) });
        Object.assign(core, { mail: m, mailId: m.add({ keyPair, maker: this.device, list }) });
      },
      stop: (core) => core.mail?.drop(core.mailId),
      read: (key, server, secret) => {
        const s = this._serverOf({ server });
        if (!s || !secret) return;
        this._mailbox(s).want(key);
        this._mailbox(s).read(readerKeys(unhex(secret)));
      },
      unread: (server, secret) => this.mailboxes.get(this._serverOf({ server }))?.unread(readerKeys(unhex(secret))),
    };
  }

  /** All of a group this phone wrote is at the mailbox. */
  _held(e) {
    const own = e.mailbox?.spaces.get(e.space)?.mine.find((x) => x.key === hex(e.scope.writerKey));
    return !!own && own.length >= e.scope.base.local.length && e.mailbox.settled(e.space);
  }

  /** Waits a moment for what was just written to be at the mailbox: one group's, or everything. */
  async _flush(only = null) {
    const end = Date.now() + FLUSH_MS;
    const rest = () => (only ? [only] : [...this.scopes.values()]).some((e) => e.mailbox?.conn && !this._held(e)) || (!only && [...this.shares.open.values()].some((core) => core.mail?.conn && !core.mail.settled(core.mailId)));
    while (rest() && Date.now() < end) await sleep(50);
  }

  /** After a write in the background: resolves when nothing is left to stay online for. */
  async delivered(scope) {
    const e = this.scopes.get(scope);
    while (!this.closing && !(e && this._held(e))) await sleep(200);
  }

  /** Whether there is anyone to hear from: members, or someone with a link that the mailbox passes on. */
  async _anyone(e) {
    return (await this.hasOthers(e.scope.id)) || (!!e.mailbox && (await this._openInvites(e)).length > 0);
  }

  /** This phone and the mailbox have the same, and nobody is left who can only be met directly. */
  async _caughtUp() {
    const personal = this._personalEntry()?.scope.id;
    for (const e of this.scopes.values()) {
      if (e.rec.removed || (e.rec.kind === 'personal' && e.scope.id !== personal)) continue;
      if (!(await this._anyone(e))) continue;
      const state = e.mailbox?.state(e.space);
      if (!state || e.heard !== state || !this._held(e)) return false;
      for (const m of await e.scope.members()) if (!m.removed && m.device !== this.device && !e.rec.mailed?.[m.device]) return false;
      for (const [key, length] of Object.entries(state.cores)) if ((await e.scope.get('w/' + key)) && (await e.scope.read(key)) < length) return false;
    }
    for (const core of this.shares.open.values()) if (!core.mail?.settled(core.mailId)) return false;
    if (!this.shares.settled([...this.mailboxes.values()].filter((m) => m.open).map((m) => hex(m.key)))) return false;
    // One that is not asking yet, or was let in and is fetching the start of its group.
    if (this.joining.size + this.waiting.list.length > this.seeking.size) return false;
    for (const x of this.seeking) if (!x.mailbox?.open || Date.now() - x.mailbox.lastOpen < 3000) return false;
    return true;
  }

  /** How this phone is connected, for a bug report: no names, keys or addresses. */
  report() {
    return report(this);
  }

  /** Closes once; later calls wait for the same close (tests and the app may call it twice). */
  close() {
    this._closed ??= this._close();
    return this._closed;
  }

  async _close() {
    this.closing = true;
    clearInterval(this.looking);
    for (const x of [...this.seeking]) x.stop();
    if (this.shares) await this.opened; // a group that is half open cannot be closed
    await this.net.close();
    for (const m of this.mailboxes.values()) await m.close();
    await this.pairing.close().catch(() => {});
    await this.swarm.destroy();
    await this.shares?.close();
    for (const e of this.scopes.values()) await e.scope.close().catch(() => {});
    await this.store.close();
  }
}

function seal(msg, edPublicKey) {
  const pk = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES);
  sodium.crypto_sign_ed25519_pk_to_curve25519(pk, edPublicKey);
  const out = b4a.alloc(msg.length + sodium.crypto_box_SEALBYTES);
  sodium.crypto_box_seal(out, msg, pk);
  return out;
}

function unseal(box, keyPair) {
  if (box.length <= sodium.crypto_box_SEALBYTES) return null;
  const pk = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES);
  const sk = b4a.alloc(sodium.crypto_box_SECRETKEYBYTES);
  sodium.crypto_sign_ed25519_pk_to_curve25519(pk, keyPair.publicKey);
  sodium.crypto_sign_ed25519_sk_to_curve25519(sk, keyPair.secretKey);
  const out = b4a.alloc(box.length - sodium.crypto_box_SEALBYTES);
  return sodium.crypto_box_seal_open(out, box, pk, sk) ? out : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
