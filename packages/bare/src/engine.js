// The groups engine: every group on this phone, one swarm, one store.
// Runs in Hatch's Bare process (worker.js) on the phone; tests run it in Node.
//
// Identity: one Ed25519 key pair per device, derived from the store's primary
// key. It is the swarm key pair too, so a connection's remote key tells which
// member is online. Groups live in <dir>/store (RocksDB) and <dir>/groups.json
// (group keys and encryption keys: Hatch's private storage, never /sdcard).
import Corestore from 'corestore';
import Hyperswarm from 'hyperswarm';
import BlindPairing from 'blind-pairing';
import Autobase from 'autobase';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import sodium from 'sodium-native';
import fs from 'fs';
import path from 'path';
import { Group, NAME_RE, ID_RE } from './group.js';
import { makeLink, parseLink, parseShareLink } from './link.js';
import { Shares } from './shares.js';

const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
const INVITE_DAYS = 7;
const MAX_FILE = 64 * 1024 * 1024;

export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class GroupEngine {
  /**
   * @param {object} o
   * @param {string} o.dir            private folder for this engine
   * @param {object} [o.swarm]        Hyperswarm options (tests pass a testnet bootstrap)
   * @param {string} [o.linkBase]     invite link origin
   * @param {{key:string}[]} [o.blindPeers] always-on mirrors (none yet; SPEC 6.10)
   * @param {(e:object)=>void} [o.onEvent]
   */
  constructor({ dir, swarm = {}, linkBase = 'https://hatch.mempoolsurfer.com', blindPeers = [], onEvent = () => {}, followEvery = 60000 }) {
    this.followEvery = followEvery;
    this.dir = dir;
    this.swarmOpts = swarm;
    this.linkBase = linkBase;
    this.blindPeers = blindPeers;
    this.onEvent = onEvent;
    this.groups = new Map(); // id -> { group, rec, members:Map, lastSync, version }
    this.index = []; // persisted records
    this.me = { name: '' };
    this.pending = new Map(); // join id -> candidate
    this.members = new Map(); // invite discoveryKey hex -> pairing member
    this.closing = false;
  }

  async ready() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.store = new Corestore(path.join(this.dir, 'store'));
    await this.store.ready();
    this.keyPair = await this.store.createKeyPair('hatch-device');
    this.device = hex(this.keyPair.publicKey);
    this.swarm = new Hyperswarm({ keyPair: this.keyPair, ...this.swarmOpts });
    this.swarm.on('connection', (conn) => {
      const remote = hex(conn.remotePublicKey);
      conn.on('error', () => {});
      conn.on('close', () => this._presence(remote));
      this.store.replicate(conn);
      this._presence(remote);
    });
    this.pairing = new BlindPairing(this.swarm, { poll: 15000 });
    try {
      this.index = JSON.parse(fs.readFileSync(path.join(this.dir, 'groups.json'), 'utf-8'));
    } catch {
      this.index = [];
    }
    try {
      this.me = JSON.parse(fs.readFileSync(path.join(this.dir, 'me.json'), 'utf-8'));
    } catch {}
    for (const rec of this.index) if (!rec.left) await this._open(rec);
    this.shares = new Shares({ store: this.store, swarm: this.swarm, dir: this.dir, linkBase: this.linkBase, me: () => this.me.name, onEvent: (ev) => this.onEvent(ev), followEvery: this.followEvery });
    await this.shares.ready();
    return { device: this.device };
  }

  _save() {
    const f = path.join(this.dir, 'groups.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(this.index));
    fs.renameSync(f + '.tmp', f);
  }

  setMe({ name }) {
    this.me = { name: String(name ?? '').slice(0, 40) };
    fs.writeFileSync(path.join(this.dir, 'me.json'), JSON.stringify(this.me));
    return this.me;
  }

  _entry(id) {
    const e = this.groups.get(id);
    if (!e) throw new EngineError('NO_GROUP', 'No such group on this phone');
    return e;
  }

  async _open(rec) {
    const group = new Group({ store: this.store.namespace('g-' + rec.ns), key: rec.key ? unhex(rec.key) : null, encryptionKey: unhex(rec.encryptionKey) });
    await group.ready();
    const e = { group, rec, lastSync: rec.lastSync ?? 0, version: 0, online: new Set() };
    this.groups.set(group.id, e);
    group.base.on('update', () => this._changed(e));
    this.swarm.join(group.discoveryKey);
    await this._watchInvites(e);
    this._maybeMoved(e);
    return e;
  }

  // ---- presence and sync state ----

  async _presence(remote) {
    for (const e of this.groups.values()) {
      const m = await e.group.get('m/' + remote).catch(() => null);
      if (!m || m.removed) continue;
      const online = [...this.swarm.connections].some((c) => hex(c.remotePublicKey) === remote);
      const had = e.online.has(remote);
      if (online) e.online.add(remote);
      else e.online.delete(remote);
      if (online !== had) {
        if (online) this._syncSoon(e);
        this.onEvent({ type: 'members', group: e.group.id });
      }
    }
  }

  async _recomputeOnline(e) {
    const connected = new Set([...this.swarm.connections].map((c) => hex(c.remotePublicKey)));
    const next = new Set();
    for (const m of await e.group.members()) if (!m.removed && connected.has(m.device)) next.add(m.device);
    e.online = next;
  }

  _syncSoon(e) {
    clearTimeout(e.syncTimer);
    e.syncTimer = setTimeout(async () => {
      try {
        await e.group.update();
        e.lastSync = Date.now();
        e.rec.lastSync = e.lastSync;
        this._save();
        this.onEvent({ type: 'status', group: e.group.id });
      } catch {}
    }, 250);
  }

  async _changed(e) {
    if (this.closing) return;
    const view = e.group.view;
    const from = e.version;
    e.version = view.version;
    const collections = new Set();
    let members = false;
    let app = false;
    let invites = false;
    try {
      if (from > 0 && from <= view.version) {
        for await (const d of view.createDiffStream(from)) {
          const key = (d.left || d.right).key;
          if (key.startsWith('c/')) collections.add(key.split('/')[1]);
          else if (key.startsWith('m/')) members = true;
          else if (key === 'app') app = true;
          else if (key.startsWith('i/')) invites = true;
          else if (key === 'moved' || key === 'meta' || key.startsWith('k/')) members = true;
        }
      } else {
        members = app = invites = true;
        for (const { key } of await e.group.list('c/')) collections.add(key.split('/')[0]);
      }
    } catch {
      members = app = invites = true;
    }
    if (e.online.size) {
      e.lastSync = Date.now();
      e.rec.lastSync = e.lastSync;
    }
    if (invites) await this._watchInvites(e);
    if (members) {
      await this._recomputeOnline(e);
      await this._maybeMoved(e);
      await this._serveRekeys(e);
      const me = await e.group.get('m/' + this.device);
      if (me?.removed && !e.rec.removed) {
        e.rec.removed = true;
        this._save();
      }
    }
    for (const c of collections) this.onEvent({ type: 'change', group: e.group.id, collection: c });
    if (members) this.onEvent({ type: 'members', group: e.group.id });
    if (app) this.onEvent({ type: 'app', group: e.group.id });
    this.onEvent({ type: 'status', group: e.group.id });
  }

  // ---- groups ----

  /** Makes a group for an app ("Trip to Lisbon" for the trip splitter). */
  async create({ appId, appName = null, name }) {
    if (typeof appId !== 'string' || !appId) throw new EngineError('BAD_ARGS', 'appId is required');
    const rec = { ns: hex(crypto.randomBytes(8)), key: null, encryptionKey: hex(crypto.randomBytes(32)), appId, at: Date.now() };
    const e = await this._open(rec);
    rec.key = e.group.id;
    this.index.push(rec);
    this._save();
    await e.group.append({ t: 'meta', name: String(name || appName || 'Group'), appId, appName, creator: this.device, memberName: this.me.name, at: Date.now() });
    await e.group.update();
    return this.info(e.group.id);
  }

  /** Groups on this phone, optionally only those of one app. */
  async list({ appId } = {}) {
    const out = [];
    for (const e of this.groups.values()) {
      if (appId && (await this.info(e.group.id)).appId !== appId) continue;
      out.push(await this.info(e.group.id));
    }
    return out;
  }

  async info(id) {
    const e = this._entry(id);
    const meta = (await e.group.get('meta')) ?? {};
    const all = await e.group.members();
    const members = all
      .filter((m) => !m.removed)
      .map((m) => ({ id: m.device, name: m.name || 'Someone', me: m.device === this.device, online: m.device === this.device || e.online.has(m.device), creator: !!m.creator }));
    const moved = await e.group.get('moved');
    return {
      id: e.group.id,
      appId: e.rec.appId ?? meta.appId ?? null,
      name: meta.name ?? '',
      appName: meta.appName ?? null,
      me: this.device,
      creator: meta.creator ?? null,
      members,
      online: members.filter((m) => m.online).length,
      lastSync: e.lastSync || null,
      writable: e.group.writable,
      removed: !!e.rec.removed,
      moving: !!moved && !e.rec.removed,
    };
  }

  /** Ties a group to the app on this phone that uses it (a received app may get a new id). */
  bind(id, appId) {
    const e = this._entry(id);
    e.rec.appId = appId;
    this._save();
    return true;
  }

  async rename(id, name) {
    await this._writable(id).group.append({ t: 'rename', name: String(name) });
    return true;
  }

  _writable(id) {
    const e = this._entry(id);
    if (e.rec.removed) throw new EngineError('REMOVED', 'You are no longer in this group');
    if (!e.group.writable) throw new EngineError('NOT_YET', 'Still joining this group');
    return e;
  }

  // ---- records ----

  _check(c, rid) {
    if (!NAME_RE.test(c ?? '')) throw new EngineError('BAD_ARGS', `Bad collection name: ${c}`);
    if (rid !== undefined && !ID_RE.test(rid ?? '')) throw new EngineError('BAD_ARGS', `Bad record id: ${rid}`);
  }

  async put(id, c, rid, v, at) {
    this._check(c, rid);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new EngineError('BAD_ARGS', 'A record is an object');
    if (JSON.stringify(v).length > 64 * 1024) throw new EngineError('TOO_BIG', 'Records are at most 64 KB; put big things in files');
    await this._writable(id).group.append({ t: 'put', c, id: rid, v, at: at ?? Date.now() });
    return true;
  }

  async patch(id, c, rid, v, at) {
    this._check(c, rid);
    const e = this._writable(id);
    if (!(await e.group.get(`c/${c}/${rid}`))) return false;
    await e.group.append({ t: 'patch', c, id: rid, v, at });
    return true;
  }

  async del(id, c, rid) {
    this._check(c, rid);
    const e = this._writable(id);
    if (!(await e.group.get(`c/${c}/${rid}`))) return false;
    await e.group.append({ t: 'del', c, id: rid });
    return true;
  }

  async query(id, c) {
    this._check(c);
    const e = this._entry(id);
    return (await e.group.list(`c/${c}/`)).map(({ key, value }) => ({ ...value.v, id: key, at: value.at, by: value.by, first: value.first }));
  }

  async get(id, c, rid) {
    this._check(c, rid);
    const r = await this._entry(id).group.get(`c/${c}/${rid}`);
    return r ? { ...r.v, id: rid, at: r.at, by: r.by, first: r.first } : null;
  }

  // ---- files ----

  /** Adds a file from a path or base64. Returns a reference to keep in a record. */
  async filePut(id, { path: from, base64, name = 'file', type = 'application/octet-stream' }) {
    const e = this._writable(id);
    const bytes = from ? fs.readFileSync(from) : b4a.from(base64 ?? '', 'base64');
    if (bytes.length > MAX_FILE) throw new EngineError('TOO_BIG', 'Files are at most 64 MB');
    const blob = await e.group.blobs.put(bytes);
    return { core: hex(e.group.blobs.core.key), blob, size: bytes.length, name: String(name).slice(0, 120), type };
  }

  /** Downloads a file (from whoever has it) into the cache; resolves its local path. */
  async fileGet(id, ref, { timeout = 60000 } = {}) {
    const e = this._entry(id);
    if (!ref || typeof ref.core !== 'string' || !ref.blob) throw new EngineError('BAD_ARGS', 'Not a file reference');
    const dir = path.join(this.dir, 'files', e.group.id.slice(0, 16));
    const name = `${ref.core.slice(0, 16)}-${ref.blob.blockOffset}-${ref.blob.blockLength}`;
    const out = path.join(dir, name);
    if (fs.existsSync(out)) return { path: out, size: fs.statSync(out).size };
    const blobs = e.group.remoteBlobs(ref.core);
    await blobs.ready();
    const bytes = await blobs.get(ref.blob, { timeout });
    if (!bytes) throw new EngineError('UNAVAILABLE', 'Nobody who has this file is online');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(out + '.tmp', bytes);
    fs.renameSync(out + '.tmp', out);
    return { path: out, size: bytes.length };
  }

  // ---- the app travels in the group, as its share link ----

  /**
   * The creator points the group at the app's share link (shares.js): members
   * fetch and follow it like anyone who got the link (SPEC 6.5, 6.10).
   */
  async setApp(id, { link, version, name }) {
    const e = this._writable(id);
    const meta = await e.group.get('meta');
    if (meta?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group sends app updates');
    if (e.rec.left) throw new EngineError('MOVED', 'This group moved to new keys');
    parseShareLink(link);
    const cur = await e.group.get('app');
    if (cur?.link === link && cur?.version === String(version)) return cur;
    await e.group.append({ t: 'app', link, version: String(version), name, at: Date.now() });
    await e.group.update();
    return e.group.get('app');
  }

  async appInfo(id) {
    return this._entry(id).group.get('app');
  }

  // ---- share links: one app, fetched from the sender's phone (SPEC 6.5) ----

  /**
   * Makes or reuses the link for an app and serves this package from now on.
   * `pkg.scope` (a group this phone made): the group's own share of the app.
   */
  async shareApp(appId, pkg = {}) {
    if (pkg.scope != null) {
      const e = this._writable(pkg.scope);
      // A group that moved to new keys never gets its app again: the removed phone would follow it.
      if (e.rec.left) throw new EngineError('MOVED', 'This group moved to new keys');
      if ((await e.group.get('meta'))?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group sends app updates');
    }
    return this.shares.share(appId, pkg);
  }

  shareList(opts) {
    return this.shares.list(opts ?? {});
  }

  shareStop(appId, opts) {
    return this.shares.stop(appId, opts ?? {});
  }

  /** What a share link says, and whether its sender's name is someone in a group on this phone. */
  async sharePeek(link) {
    const names = new Set();
    for (const e of this.groups.values()) {
      if (e.rec.removed) continue;
      for (const m of await e.group.members().catch(() => [])) if (!m.removed && m.device !== this.device && m.name) names.add(m.name);
    }
    return this.shares.peek(link, names);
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

  // ---- invites (blind pairing) ----

  /** A link anyone in the group can admit with while online. */
  async invite(id, { days = INVITE_DAYS } = {}) {
    const e = this._writable(id);
    const meta = (await e.group.get('meta')) ?? {};
    const { invite, publicKey, discoveryKey } = BlindPairing.createInvite(e.group.key);
    const iid = hex(discoveryKey).slice(0, 16);
    await e.group.append({ t: 'invite', id: iid, publicKey: hex(publicKey), discoveryKey: hex(discoveryKey), expires: Date.now() + days * 86400000, at: Date.now() });
    await e.group.update();
    await this._watchInvites(e);
    const link = makeLink(this.linkBase, { id: iid, invite: hex(invite), group: meta.name, from: this.me.name, app: meta.appName });
    return { link, id: iid, expires: Date.now() + days * 86400000 };
  }

  async _watchInvites(e) {
    if (e.rec.removed) return;
    const invites = await e.group.list('i/').catch(() => []);
    const now = Date.now();
    for (const { key, value } of invites) {
      const dk = value.discoveryKey;
      if (this.members.has(dk) || value.expires < now) continue;
      const publicKey = unhex(value.publicKey);
      const m = this.pairing.addMember({
        discoveryKey: unhex(dk),
        onadd: async (candidate) => {
          try {
            if (!e.group.writable || e.rec.removed) return;
            const inv = await e.group.get('i/' + key);
            if (!inv || inv.expires < Date.now()) return;
            candidate.open(publicKey);
            const u = JSON.parse(b4a.toString(candidate.userData));
            if (typeof u.d !== 'string' || typeof u.w !== 'string') return;
            const old = await e.group.get('m/' + u.d);
            if (old?.removed) return;
            await e.group.append({ t: 'member', device: u.d, writer: u.w, name: String(u.n ?? '').slice(0, 40), at: Date.now() });
            candidate.confirm({ key: e.group.key, encryptionKey: e.group.encryptionKey });
            this.onEvent({ type: 'joined', group: e.group.id, name: u.n ?? '' });
          } catch (err) {
            this.onEvent({ type: 'error', where: 'pairing', message: String(err?.message ?? err) });
          }
        },
      });
      this.members.set(dk, m);
    }
  }

  /** Reads an invite link without joining: what the "invited you" sheet shows. */
  peek(link) {
    const p = parseLink(link);
    return { id: p.id, group: p.group ?? null, from: p.from ?? null, app: p.app ?? null };
  }

  /**
   * Joins from a link. Resolves when a member who is online has let this phone in
   * (or rejects after `timeout`; the caller may try again later).
   */
  async join(link, { appId, timeout = 120000 } = {}) {
    const p = parseLink(link);
    const ns = hex(crypto.randomBytes(8));
    const nsStore = this.store.namespace('g-' + ns);
    const local = Autobase.getLocalCore(nsStore);
    await local.ready();
    const writer = hex(local.key);
    await local.close();
    const userData = b4a.from(JSON.stringify({ d: this.device, w: writer, n: this.me.name }));
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cand.destroy?.();
        reject(new EngineError('NOBODY_ONLINE', 'Nobody from the group is online right now'));
      }, timeout);
      const cand = this.pairing.addCandidate({
        invite: unhex(p.invite),
        userData,
        onadd: (r) => {
          clearTimeout(timer);
          resolve(r);
        },
      });
    });
    const id = hex(result.key);
    if (this.groups.has(id)) return this.info(id);
    const rec = { ns, key: id, encryptionKey: hex(result.encryptionKey), appId: appId ?? null, at: Date.now(), joined: true };
    this.index.push(rec);
    this._save();
    const e = await this._open(rec);
    const t0 = Date.now();
    while (!e.group.writable && Date.now() - t0 < timeout) {
      await e.group.update();
      if (!e.group.writable) await sleep(100);
    }
    return this.info(id);
  }

  // ---- leaving, removing, moving to a new key ----

  async leave(id) {
    const e = this._entry(id);
    if (e.group.writable && !e.rec.removed) await e.group.append({ t: 'leave', at: Date.now() }).catch(() => {});
    this.swarm.leave(e.group.discoveryKey);
    e.rec.left = true;
    this._save();
    await e.group.close();
    this.groups.delete(id);
    return true;
  }

  /**
   * Removes a member (creator only), then moves the group to a new key so they
   * see nothing new. They keep what they already had: nobody can take that back.
   */
  async remove(id, device) {
    const e = this._writable(id);
    const meta = await e.group.get('meta');
    if (meta?.creator !== this.device) throw new EngineError('NOT_CREATOR', 'Only the person who made the group can remove people');
    await e.group.append({ t: 'remove', device, at: Date.now() });
    await e.group.update();
    return this._move(e);
  }

  async _move(old) {
    const meta = await old.group.get('meta');
    const members = (await old.group.members()).filter((m) => !m.removed);
    const rec = { ns: hex(crypto.randomBytes(8)), key: null, encryptionKey: hex(crypto.randomBytes(32)), appId: old.rec.appId, at: Date.now() };
    const e = await this._open(rec);
    rec.key = e.group.id;
    await e.group.append({ t: 'meta', name: meta.name, appId: meta.appId, appName: meta.appName, creator: this.device, memberName: this.me.name, at: Date.now() });
    // Copy the current state: records, the app.
    for (const { key, value } of await old.group.list('c/')) {
      const [c, rid] = key.split('/');
      await e.group.append({ t: 'put', c, id: rid, v: value.v, at: value.at });
    }
    // The app's group share moves to a new core and secret; the old one stops, so the
    // removed phone keeps its copy and gets no more updates. Direct links are untouched.
    const app = await old.group.get('app');
    if (app?.link && old.rec.appId) {
      const next = await this.shares.rotate(old.rec.appId, old.group.id, e.group.id).catch(() => null);
      if (next) await this.setApp(e.group.id, { link: next.link, version: next.version, name: app.name });
    }
    // Hand the new keys to each remaining member, sealed to their device key.
    const sealed = {};
    const secret = b4a.from(JSON.stringify({ key: e.group.id, encryptionKey: rec.encryptionKey }));
    for (const m of members) if (m.device !== this.device) sealed[m.device] = hex(seal(secret, unhex(m.device)));
    await old.group.append({ t: 'moved', key: hex(crypto.hash(e.group.key)), sealed, at: Date.now() });
    old.rec.left = true;
    old.rec.movedTo = e.group.id;
    this.index.push(rec);
    this._save();
    old.successor = e;
    e.predecessor = old;
    await this._serveRekeys(old);
    this.onEvent({ type: 'moved', group: old.group.id, to: e.group.id });
    return this.info(e.group.id);
  }

  /** A member sees "moved": opens the new group and asks to be let in. */
  async _maybeMoved(e) {
    if (e.rec.removed || e.rec.movedTo) return;
    const moved = await e.group.get('moved').catch(() => null);
    if (!moved) return;
    const sealed = moved.sealed?.[this.device];
    if (!sealed) {
      e.rec.removed = true;
      this._save();
      return;
    }
    const secret = unseal(unhex(sealed), this.keyPair);
    if (!secret) return;
    const { key, encryptionKey } = JSON.parse(b4a.toString(secret));
    const rec = { ns: hex(crypto.randomBytes(8)), key, encryptionKey, appId: e.rec.appId, at: Date.now(), joined: true };
    e.rec.movedTo = key;
    this.index.push(rec);
    this._save();
    const next = await this._open(rec);
    await e.group.append({ t: 'rekey', device: this.device, writer: hex(next.group.writerKey), base: key }).catch(() => {});
    this.onEvent({ type: 'moved', group: e.group.id, to: key });
  }

  /** The creator lets members of the old group into the new one. */
  async _serveRekeys(old) {
    const next = old.successor ?? (old.rec.movedTo ? this.groups.get(old.rec.movedTo) : null);
    if (!next || !next.group.writable) return;
    for (const { key: device, value } of await old.group.list('k/')) {
      const m = await old.group.get('m/' + device);
      if (!m || m.removed) continue;
      if (await next.group.get('m/' + device)) continue;
      await next.group.append({ t: 'member', device, writer: value.writer, name: m.name, at: Date.now() });
    }
  }

  /** Offline on purpose (app closed, catch-up done): no network until resume(). */
  async suspend() {
    if (this.shares) this.shares.suspended = true;
    this.pairing.suspend?.();
    await this.swarm.suspend();
    for (const e of this.groups.values()) {
      e.online.clear();
      this.onEvent({ type: 'members', group: e.group.id });
    }
  }

  async resume() {
    if (this.shares) this.shares.suspended = false;
    await this.swarm.resume();
    this.pairing.resume?.();
  }

  async close() {
    this.closing = true;
    await this.pairing.close().catch(() => {});
    await this.swarm.destroy();
    await this.shares?.close();
    for (const e of this.groups.values()) await e.group.close().catch(() => {});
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
  const pk = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES);
  const sk = b4a.alloc(sodium.crypto_box_SECRETKEYBYTES);
  sodium.crypto_sign_ed25519_pk_to_curve25519(pk, keyPair.publicKey);
  sodium.crypto_sign_ed25519_sk_to_curve25519(sk, keyPair.secretKey);
  const out = b4a.alloc(box.length - sodium.crypto_box_SEALBYTES);
  return sodium.crypto_box_seal_open(out, box, pk, sk) ? out : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
