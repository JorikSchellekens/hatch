// Share links (SPEC 6.5): one app sent as a link, fetched over P2P from the
// sender's phone.
//
// The sender keeps one Hypercore per shared app (in the engine's store, name
// "share/<appId>") and a 32-byte secret, both in <dir>/shares.json (Hatch's
// private storage). Each version of the app is appended in one batch:
//   [chunk 0 .. chunk n-1, header]
// chunks: the .hatch zip sealed with the secret (secretbox, random nonce),
//         cut into 64 KB blocks
// header: {v, start, blocks, size, sha256, name, from, version, at}, sealed too
// so the core key alone (or the discovery topic, or the site's /a/<id>) reads
// nothing. Versions older than the previous one are cleared after an append.
//
// The link carries the core key and the secret in the fragment
// (link.js). The receiver joins the core's discovery topic as a
// client, reads the last block (the header), downloads the chunks with
// progress events, opens the box, checks the sha256 and writes the zip into
// <dir>/incoming/. The caller (Hatch) runs the same checks as a .hatch file.
// After installing, the receiver follows the share (follow below): the
// sender's later versions arrive as "shareUpdate" events.
//
// The transport is one append-only log of sealed blocks keyed per share. It
// does not depend on groups, so it can move onto another primitive (an
// Autobase view, a group's blobs) by replacing _seed/_header/_download.
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import sodium from 'sodium-native';
import fs from 'fs';
import path from 'path';
import { makeLink, parseAppLink } from './link.js';

const hex = (b) => b4a.toString(b, 'hex');
const unhex = (s) => b4a.from(s, 'hex');
export const CHUNK = 64 * 1024;
// The import checks allow 64 MB unpacked; a zip is never bigger than that.
export const MAX_PACKAGE = 64 * 1024 * 1024;
const APP_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
// How long a stopped share keeps answering "stopped" (followers who were offline learn it then).
const STOPPED_KEEP = 30 * 86400000;
// A phone at the other end of a connection says something at least every 5 s (HyperDHT's
// connectionKeepAlive). Past this, with a question open, it is not there any more.
const SILENT_MS = 6000;
/** shares.json key: the app's direct link, or its share for one group. */
const shareKey = (appId, scope) => (scope ? `${appId}~${scope}` : appId);

const NO_MAIL = { keep() {}, stop() {}, read() {} };

class ShareError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** The key that seals a share's blocks, derived from the link secret. */
function boxKey(secret) {
  const out = b4a.alloc(sodium.crypto_secretbox_KEYBYTES);
  sodium.crypto_generichash(out, b4a.from('hatch-share-v1'), secret);
  return out;
}

export function seal(msg, key) {
  const nonce = b4a.alloc(sodium.crypto_secretbox_NONCEBYTES);
  sodium.randombytes_buf(nonce);
  const out = b4a.alloc(nonce.length + msg.length + sodium.crypto_secretbox_MACBYTES);
  out.set(nonce, 0);
  sodium.crypto_secretbox_easy(out.subarray(nonce.length), msg, nonce, key);
  return out;
}

export function open(box, key) {
  const n = sodium.crypto_secretbox_NONCEBYTES;
  if (box.length < n + sodium.crypto_secretbox_MACBYTES) return null;
  const out = b4a.alloc(box.length - n - sodium.crypto_secretbox_MACBYTES);
  return sodium.crypto_secretbox_open_easy(out, box.subarray(n), box.subarray(0, n), key) ? out : null;
}

function sha256(bytes) {
  const out = b4a.alloc(32);
  sodium.crypto_hash_sha256(out, bytes);
  return hex(out);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Shares {
  /**
   * @param {object} o
   * @param {import('corestore')} o.store
   * @param {import('hyperswarm')} o.swarm
   * @param {string} o.dir
   * @param {string} o.linkBase
   * @param {() => string} o.me     the sender's name, for the link
   * @param {(bytes) => {by, sig}} [o.sign]  signs links as this phone
   * @param {(e:object)=>void} o.onEvent
   * @param {object} [o.mail]  the mailbox side (engine.js): keep(core, rec) sets rec.server, stop(core), read(key, server)
   */
  constructor({ store, swarm, dir, linkBase, me, sign, onEvent, followEvery = 60000, mail = NO_MAIL }) {
    this.mail = mail;
    this.store = store;
    this.swarm = swarm;
    this.dir = dir;
    this.linkBase = linkBase;
    this.me = me;
    this.sign = sign;
    this.onEvent = onEvent;
    this.index = {}; // share key -> { appId, scope, secret, version, sha256, name, at, start } or { appId, scope, stopped }
    this.open = new Map(); // share key -> core
    this.fetching = new Map(); // share id -> promise
    this.follows = {}; // receiver: appId on this phone -> { id, key, secret, version, told }
    this.followed = new Map(); // appId -> { core, discovery, key, timer }
    this.followEvery = followEvery;
    this.suspended = false;
  }

  async ready() {
    try {
      this.index = JSON.parse(fs.readFileSync(path.join(this.dir, 'shares.json'), 'utf-8'));
    } catch {
      this.index = {};
    }
    for (const [k, rec] of Object.entries(this.index)) {
      // A stopped share keeps answering "stopped" for a while, then goes.
      if (rec.stopped && Date.now() - rec.stopped > STOPPED_KEEP) {
        const core = await this._core(k).catch(() => null);
        if (core) this.mail.stop(core);
        await core?.purge().catch(() => {});
        this.open.delete(k);
        delete this.index[k];
        continue;
      }
      await this._seed(k).catch(() => {});
    }
    this._save();
    await this._openFollows();
  }

  _save() {
    const f = path.join(this.dir, 'shares.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(this.index));
    fs.renameSync(f + '.tmp', f);
  }

  async _core(k) {
    let core = this.open.get(k);
    if (core) return core;
    core = this.store.get({ name: 'share/' + k });
    await core.ready();
    this.open.set(k, core);
    return core;
  }

  async _seed(k, { flush = false } = {}) {
    const core = await this._core(k);
    // Serve only: this phone is never the one looking for the topic.
    const d = this.swarm.join(core.discoveryKey, { server: true, client: false });
    // On share, wait until the topic is announced, so the link works the moment it is sent.
    if (flush) await d.flushed().catch(() => {});
    await this.mail.keep(core, () => this.index[k]);
    return core;
  }

  _link(k, core) {
    const rec = this.index[k];
    return makeLink(this.linkBase, { id: hex(core.discoveryKey).slice(0, 16), key: core.key, secret: unhex(rec.secret), name: rec.name, from: this.me(), icon: rec.icon, color: rec.color, server: rec.server, sign: this.sign });
  }

  /**
   * Makes (or reuses) a share of one app and serves the given package.
   * `scope` (a group id) makes a separate share for that group: its own core
   * and secret, so it can be rotated without touching the direct link.
   * Re-sharing after the app changed appends the new version; the link stays the same.
   */
  async share(appId, { path: from, base64, name, version, icon = null, color = null, scope = null }) {
    if (typeof appId !== 'string' || !APP_ID_RE.test(appId)) throw new ShareError('BAD_ARGS', 'Not a valid app id');
    if (scope != null && !/^[0-9a-f]{64}$/.test(scope)) throw new ShareError('BAD_ARGS', 'Not a valid group id');
    const zip = from ? fs.readFileSync(from) : b4a.from(base64 ?? '', 'base64');
    if (!zip.length) throw new ShareError('BAD_ARGS', 'The package is empty');
    if (zip.length > MAX_PACKAGE) throw new ShareError('TOO_BIG', 'Apps are at most 64 MB to share');
    const k = shareKey(appId, scope);
    let rec = this.index[k];
    // A stopped share is never revived: sharing again makes a new link.
    if (rec?.stopped) {
      const old = await this._core(k);
      this.mail.stop(old);
      await this.swarm.leave(old.discoveryKey).catch(() => {});
      await old.purge().catch(() => {});
      this.open.delete(k);
      rec = null;
    }
    if (!rec) {
      rec = { appId, scope, secret: hex(crypto.randomBytes(32)), at: Date.now() };
      this.index[k] = rec;
    }
    rec.name = String(name || appId).slice(0, 80);
    rec.icon = icon;
    rec.color = color;
    const core = await this._seed(k, { flush: true });
    const sum = sha256(zip);
    // Same code (same version, or the same bytes): nothing new to serve. A zip packed twice differs
    // in timestamps, so the version (hash of dist/, from Hatch) decides when there is one.
    const same = core.length > 0 && (version != null ? rec.version === String(version) : rec.sha256 === sum);
    if (!same) {
      const key = boxKey(unhex(rec.secret));
      const box = seal(zip, key);
      const blocks = [];
      for (let i = 0; i < box.length; i += CHUNK) blocks.push(box.subarray(i, i + CHUNK));
      const start = core.length;
      const header = { v: 1, start, blocks: blocks.length, size: zip.length, sha256: sum, name: rec.name, from: this.me() || null, version: String(version ?? sum.slice(0, 12)), at: Date.now() };
      blocks.push(seal(b4a.from(JSON.stringify(header)), key));
      await core.append(blocks);
      // Keep the version before this one too: a follower may be reading its header right now.
      if (rec.start > 0) await core.clear(0, rec.start).catch(() => {});
      rec.start = start;
      rec.sha256 = sum;
      rec.version = header.version;
      rec.size = zip.length;
    }
    await this.mail.keep(core, () => this.index[k]);
    this._save();
    return { link: this._link(k, core), id: hex(core.discoveryKey).slice(0, 16), version: rec.version, size: rec.size, at: rec.at };
  }

  /** Every share at the mailbox it belongs to (the person chose another server, or one again). */
  async mailAll() {
    for (const [k, core] of this.open) if (!core.mail) await this.mail.keep(core, () => this.index[k]);
    for (const [appId, f] of this.followed) this.mail.read(f.core.key, this.follows[appId]?.server);
  }

  /** Active shares (served while the engine runs). Direct links have scope null; group shares the group id. */
  list({ appId } = {}) {
    return Object.values(this.index)
      .filter((r) => !r.stopped && (!appId || r.appId === appId))
      .map((r) => ({ appId: r.appId, scope: r.scope ?? null, name: r.name, version: r.version ?? null, size: r.size ?? null, at: r.at }));
  }

  /**
   * Stops a share (the direct link of `appId`, or its share for group `scope`).
   * The core gets a sealed "stopped" header and loses every version; the
   * secret is dropped. Followers learn "no longer updated" and keep their copy;
   * nobody can fetch the app with the link any more. The core keeps answering
   * "stopped" for 30 days, then goes.
   */
  async stop(appId, { scope = null } = {}) {
    const k = shareKey(appId, scope);
    const rec = this.index[k];
    if (!rec || rec.stopped) return false;
    const core = await this._core(k);
    const key = boxKey(unhex(rec.secret));
    const start = core.length;
    await core.append(seal(b4a.from(JSON.stringify({ v: 1, stopped: true, start, at: Date.now() })), key));
    if (start > 0) await core.clear(0, start).catch(() => {});
    this.index[k] = { appId: rec.appId, scope: rec.scope ?? null, server: rec.server, at: rec.at, start, stopped: Date.now() };
    this._save();
    await this.mail.keep(core, () => this.index[k]);
    return true;
  }

  /**
   * A group moved to new keys (a member was removed): its app share moves to a
   * new core and secret for the new group, from the version already here; the
   * old share stops, so the removed phone gets no more updates.
   */
  async rotate(appId, fromScope, toScope) {
    const k = shareKey(appId, fromScope);
    const rec = this.index[k];
    if (!rec || rec.stopped) return null;
    const core = await this._core(k);
    const key = boxKey(unhex(rec.secret));
    const h = await this._header(core, key, 5000);
    const parts = [];
    for (let i = 0; i < h.blocks; i++) parts.push(await core.get(h.start + i, { wait: false }));
    const zip = parts.every(Boolean) ? open(b4a.concat(parts), key) : null;
    if (!zip) throw new ShareError('BAD_APP', 'The app is not complete on this phone');
    const next = await this.share(appId, { base64: zip.toString('base64'), name: rec.name, version: rec.version, icon: rec.icon, color: rec.color, scope: toScope });
    await this.stop(appId, { scope: fromScope });
    return next;
  }

  /**
   * Fetches the app from the sender's phone. `reach` is how long to wait for
   * the sender (NOT_REACHABLE after that); `timeout` bounds the whole fetch.
   * Emits {type:'shareProgress', id, got, total} while blocks arrive.
   */
  fetch(link, opts = {}) {
    const p = parseAppLink(link);
    const running = this.fetching.get(p.id);
    if (running) return running;
    const run = this._fetch(p, opts).finally(() => this.fetching.delete(p.id));
    this.fetching.set(p.id, run);
    return run;
  }

  async _fetch(p, { reach = 45000, timeout = 170000 } = {}) {
    const t0 = Date.now();
    const deadline = t0 + timeout;
    const own = Object.keys(this.index).find((a) => this.open.get(a) && b4a.equals(this.open.get(a).key, p.key));
    const followed = [...this.followed.values()].find((f) => b4a.equals(f.core.key, p.key));
    const core = this.store.get({ key: p.key });
    await core.ready();
    this.mail.read(core.key, p.server);
    const key = boxKey(p.secret);
    const topic = core.discoveryKey;
    let discovery = null;
    try {
      if (!own && !followed) {
        const done = core.findingPeers();
        discovery = this.swarm.join(topic, { server: false, client: true });
        this.swarm.flush().then(done, done);
      }
      await this._reach(core, followed?.discovery ?? discovery, t0, reach);
      const h = await this._header(core, key, Math.max(1000, deadline - Date.now()));
      return { ...(await this._download(core, key, h, p.id, deadline)), name: String(h.name ?? '').slice(0, 80) || p.name, from: h.from ?? p.from, ms: Date.now() - t0 };
    } catch (err) {
      throw notReachable(err);
    } finally {
      if (discovery) await this.swarm.leave(topic).catch(() => {});
      // The receiver keeps nothing of the share but the zip it asked for.
      if (!own && !followed) await core.purge().catch(() => {});
      await core.close().catch(() => {});
    }
  }

  /**
   * Waits until the sender's core has data; looks the topic up again every few seconds.
   * When the sender's Hatch ended without saying goodbye (killed, or its network changed), the
   * connection to it looks open for some 15 s more, and the swarm does not dial a phone it
   * is connected to. So a connection to a phone that announces this share and says nothing is
   * closed here, and the next look dials it again.
   */
  async _reach(core, discovery, t0, reach) {
    let looked = Date.now();
    const heard = new Map(); // connection -> {bytes, at}: when it last said something
    const dropSilent = () => {
      const topic = hex(core.discoveryKey);
      for (const conn of this.swarm.connections) {
        const now = { bytes: conn.rawBytesRead, at: Date.now() };
        const was = heard.get(conn);
        if (!was || was.bytes !== now.bytes) heard.set(conn, now);
        else if (now.at - was.at > SILENT_MS && this.swarm.peers.get(hex(conn.remotePublicKey))?.topics.some((x) => hex(x) === topic)) conn.destroy();
      }
    };
    while (core.length === 0) {
      if (Date.now() - t0 > reach) throw new ShareError('NOT_REACHABLE', "The sender's phone isn't reachable right now");
      if (core.peers.length) await Promise.race([core.update({ wait: true }).catch(() => false), sleep(1000)]);
      else {
        dropSilent();
        await sleep(250);
      }
      if (discovery && !core.peers.length && Date.now() - looked > 3000) {
        looked = Date.now();
        discovery.refresh({ client: true, server: false }).catch(() => {});
      }
    }
  }

  /** The latest version's header (the last block). BAD_SECRET when the link's secret does not open it. */
  async _header(core, key, timeout) {
    const headBox = await core.get(core.length - 1, { timeout });
    const head = headBox && open(headBox, key);
    if (!head) throw new ShareError('BAD_SECRET', 'That share link is damaged');
    let h;
    try {
      h = JSON.parse(b4a.toString(head)) ?? {};
    } catch {
      throw new ShareError('BAD_SECRET', 'That share link is damaged');
    }
    if (h.v === 1 && h.stopped === true) throw new ShareError('STOPPED', 'The sender stopped sharing this app');
    if (h.v !== 1 || !(h.blocks > 0) || !(h.size > 0) || h.size > MAX_PACKAGE || h.start + h.blocks !== core.length - 1) {
      throw new ShareError('BAD_APP', 'The app did not arrive intact');
    }
    const text = (x, n) => (typeof x === 'string' ? x.slice(0, n) : null);
    return { ...h, name: text(h.name, 80), from: text(h.from, 80), version: text(h.version, 200) };
  }

  /** The chunks of one version, with progress events; checks and writes the zip. */
  async _download(core, key, h, id, deadline) {
    const left = () => Math.max(1000, deadline - Date.now());
    const range = core.download({ start: h.start, end: h.start + h.blocks });
    const parts = [];
    let bytes = 0;
    this.onEvent({ type: 'shareProgress', id, got: 0, total: h.blocks, bytes, size: h.size });
    try {
      for (let i = 0; i < h.blocks; i++) {
        if (Date.now() > deadline) throw new ShareError('NOT_REACHABLE', "The sender's phone stopped answering");
        const b = await core.get(h.start + i, { timeout: Math.min(60000, left()) });
        if (!b) throw new ShareError('NOT_REACHABLE', "The sender's phone stopped answering");
        parts.push(b);
        bytes += b.length;
        if (bytes > MAX_PACKAGE + 1024) throw new ShareError('TOO_BIG', 'Apps are at most 64 MB to share');
        this.onEvent({ type: 'shareProgress', id, got: i + 1, total: h.blocks, bytes, size: h.size });
      }
    } finally {
      range.destroy?.();
    }
    const zip = open(b4a.concat(parts), key);
    if (!zip || zip.length !== h.size || sha256(zip) !== h.sha256) throw new ShareError('BAD_APP', 'The app did not arrive intact');
    const dir = path.join(this.dir, 'incoming');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${id}.hatch`);
    fs.writeFileSync(out + '.tmp', zip);
    fs.renameSync(out + '.tmp', out);
    return { path: out, size: zip.length, version: h.version ?? null };
  }

  // ---- following a share: the receiver's copy gets the sender's changes ----
  //
  // After installing an app from a link, Hatch follows the share under the
  // app's id on this phone (follows.json). While the engine runs, the core
  // stays open as a client on its topic; when the sender appends a version
  // other than the one installed, a {type:'shareUpdate', appId, version}
  // event goes to Hatch, which decides (fork, skipped version) and calls
  // followGet for the zip. Only the latest version's blocks are kept.

  async _openFollows() {
    try {
      this.follows = JSON.parse(fs.readFileSync(path.join(this.dir, 'follows.json'), 'utf-8'));
    } catch {
      this.follows = {};
    }
    for (const appId of Object.keys(this.follows)) await this._watch(appId).catch(() => {});
  }

  _saveFollows() {
    const f = path.join(this.dir, 'follows.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(this.follows));
    fs.renameSync(f + '.tmp', f);
  }

  async _watch(appId) {
    const rec = this.follows[appId];
    if (!rec || this.followed.has(appId)) return;
    const core = this.store.get({ key: unhex(rec.key) });
    await core.ready();
    this.mail.read(core.key, rec.server);
    const discovery = this.swarm.join(core.discoveryKey, { server: false, client: true });
    const f = { core, discovery, key: boxKey(unhex(rec.secret)), timer: null, checking: false, again: false };
    this.followed.set(appId, f);
    core.on('append', () => this._check(appId));
    core.on('peer-add', () => core.update({ wait: true }).then(() => this._check(appId), () => {}));
    // No peer: look the topic up again now and then (the sender may have come online).
    f.timer = setInterval(() => {
      if (this.suspended) return;
      if (core.peers.length) core.update({ wait: true }).then(() => this._check(appId), () => {});
      else discovery.refresh({ client: true, server: false }).catch(() => {});
    }, this.followEvery);
    f.timer.unref?.();
    this._check(appId);
  }

  _check(appId) {
    const f = this.followed.get(appId);
    if (!f) return;
    // A version that lands while a check runs is checked right after it.
    if (f.checking) {
      f.again = true;
      return;
    }
    f.checking = true;
    f.again = false;
    this._checkOnce(appId, f)
      .catch(() => {})
      .finally(() => {
        f.checking = false;
        if (f.again && this.followed.get(appId) === f) this._check(appId);
      });
  }

  async _checkOnce(appId, f) {
    await null; // never run inside the caller's tick (append handlers)
    const rec = this.follows[appId];
    if (!rec || f.core.length === 0) return;
    // Short wait: a header the sender already replaced (and cleared) never comes;
    // the newer one arrives as another append, or on the next tick.
    let h;
    try {
      h = await this._header(f.core, f.key, 5000);
    } catch (err) {
      if (err?.code !== 'STOPPED') throw err;
      // Already following another link for this app (the group moved): nothing to end.
      if (this.followed.get(appId) !== f) return;
      // The sender stopped sharing (or the group moved on): this copy stays, no more updates.
      await this.unfollow(appId);
      this.onEvent({ type: 'shareStopped', appId, id: rec.id });
      return;
    }
    if (this.followed.get(appId) !== f) return;
    if (h.version === rec.version || h.version === rec.told) return;
    rec.told = h.version;
    this.onEvent({ type: 'shareUpdate', appId, id: rec.id, version: h.version, name: h.name ?? null, from: h.from ?? null });
  }

  /** Starts following a share for an installed app (its id on this phone). */
  async follow(link, { appId, version = null } = {}) {
    if (typeof appId !== 'string' || !APP_ID_RE.test(appId)) throw new ShareError('BAD_ARGS', 'Not a valid app id');
    const p = parseAppLink(link);
    await this.unfollow(appId);
    this.follows[appId] = { id: p.id, key: hex(p.key), secret: hex(p.secret), version, at: Date.now(), ...(p.server ? { server: p.server } : {}) };
    this._saveFollows();
    await this._watch(appId);
    return true;
  }

  /** The newest version of a followed app as a zip (from the sender, or already here). */
  async followGet(appId, { timeout = 170000 } = {}) {
    const f = this.followed.get(appId);
    if (!f) throw new ShareError('NOT_FOLLOWING', 'This app does not follow a share');
    const t0 = Date.now();
    try {
      if (f.core.length === 0) await this._reach(f.core, f.discovery, t0, Math.min(timeout, 45000));
      const h = await this._header(f.core, f.key, timeout);
      const got = await this._download(f.core, f.key, h, this.follows[appId].id, t0 + timeout);
      // Keep only this version's blocks.
      if (h.start > 0) await f.core.clear(0, h.start).catch(() => {});
      return { ...got, name: h.name ?? null, from: h.from ?? null };
    } catch (err) {
      throw notReachable(err);
    }
  }

  /** Hatch installed (or skipped) this version: no more events for it. */
  followSet(appId, version) {
    const rec = this.follows[appId];
    if (!rec) return false;
    rec.version = String(version);
    this._saveFollows();
    return true;
  }

  /** Every followed app was compared with a copy at one of these mailboxes, and there is nothing newer to look at. */
  settled(servers) {
    return [...this.followed.values()].every((f) => !f.checking && f.core.peers.some((p) => servers.includes(hex(p.stream.remotePublicKey)) && p.remoteOpened && p.remoteSynced && p.remoteLength <= f.core.length));
  }

  followList() {
    return Object.entries(this.follows).map(([appId, r]) => ({ appId, id: r.id, version: r.version ?? null }));
  }

  /** Stops following (the app was deleted, or the owner changed it and keeps their own). */
  async unfollow(appId) {
    const f = this.followed.get(appId);
    if (f) {
      clearInterval(f.timer);
      this.followed.delete(appId);
      await this.swarm.leave(f.core.discoveryKey).catch(() => {});
      await f.core.purge().catch(() => {});
      await f.core.close().catch(() => {});
    }
    if (!this.follows[appId]) return false;
    delete this.follows[appId];
    this._saveFollows();
    return true;
  }

  async close() {
    for (const f of this.followed.values()) {
      clearInterval(f.timer);
      await f.core.close().catch(() => {});
    }
    this.followed.clear();
    for (const core of this.open.values()) await core.close().catch(() => {});
    this.open.clear();
  }
}

/** A timed-out block read from hypercore means the sender went away. */
function notReachable(err) {
  if (err && !(err instanceof ShareError) && /timeout|REQUEST_TIMEOUT|REQUEST_CANCELLED/i.test(String(err.code ?? err.message))) {
    return new ShareError('NOT_REACHABLE', "The sender's phone stopped answering");
  }
  return err;
}
