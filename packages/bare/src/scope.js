// One scope: an encrypted Autobase whose view is a Hyperbee, plus this device's
// Hyperblobs core for files. Every record on the phone lives in exactly one
// scope (SPEC 6.6):
//   personal  one per phone owner; writers are the owner's own devices.
//             Each app's records sit under its app id (the namespace, `ns`).
//   group     one per group; writers are the members' devices. One app owns
//             it, and its records sit under the namespace "_".
//
// Ops (what writers append) and the view keys they write:
//   meta     {t,kind,name,appId,appName,creator,memberName,at}  meta (first one only)
//   member   {t,device,writer,name,at,invite,proof,role} m/<device> {name,writer,role,..}, w/<writer>
//   invite   {t,id,publicKey,discoveryKey,expires,at,role} i/<id>
//   uninvite {t,id}                                  i/<id> deleted
//   role     {t,device,role}                         m/<device>.role (group creator only)
//   rules    {t}                                     meta.rules: who may do what (below)
//   put      {t,ns,c,id,v,at}                        r/<ns>/<c>/<id>, t/<ns>/<c>/<at>/<id>, n/.., f/..
//   update   {t,ns,c,id,v[,at]}                      fields merged; null deletes a field
//   del      {t,ns,c,id}                             record and its time key deleted
//   app      {t,link,version,name,at}                app   (group creator only; the app's share link)
//   rename   {t,name}                                meta.name (group creator only)
//   remove   {t,device}                              m/<device>.removed (group: creator; personal: any device)
//   leave    {t}                                     m/<own device>.removed
//   moved    {t,key,sealed,at}                       moved (whoever may remove)
//   rekey    {t,device,writer,base,proof}            k/<device> (after a move)
//   upgrade  {t,scope,at}                            a group made before the one data layer
//                                                    (legacy.js): its c/<c>/<id> records move to
//                                                    r/_/.., file references gain hatchFile/scope
//   patch    the old name of update (phones still on the old Hatch)
//
// Who may do what in a group (design/SHARING.md). Every phone applies the same log, so a changed
// Hatch that writes what it may not writes something nobody reads:
//   the maker (meta.creator)  everything, and alone: role, remove, app, rename, moved
//   "use"                     records, invites, letting people in with an invite
//   "look"                    nothing but leave and rekey
// A joining phone signs its writer with its device key (proof), so nobody joins as somebody else, and
// its role is the one written with the invite. A group made before this gets a `rules` op from its
// maker's phone; what is before that op in the log is read as it was then (the log is replayed).
//
// Record keys (the read paths, all bounded ranges or point gets):
//   r/<ns>/<c>/<id>            {v,at,by}  by id (point get; id order)
//   t/<ns>/<c>/<at15>/<id>     {v,at,by}  the same record by time (newest/oldest pages, "since")
//   n/<ns>/<c>                 {count,sum:{field:n}}  totals kept by apply(): no scan for a total
//   f/<ns>/<c>                 {field:type}           field types (what Claude is told, never values)
// A record is the last write in Autobase's causal order (last writer wins per
// record); `update` merges fields, so two phones changing different fields both
// keep theirs. apply() is deterministic and reads only the view.
import Autobase from 'autobase';
import Hyperbee from 'hyperbee';
import Hyperblobs from 'hyperblobs';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';

export const NS_RE = /^(_|[a-z0-9][a-z0-9._-]{0,63})$/;
export const C_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_VALUE = 64 * 1024;
export const MAX_FIELDS = 40;
/** The most one record may hold after changes to it are merged, and how deep it may nest. Past this it is not read. */
export const MAX_RECORD = 1024 * 1024;
export const MAX_DEPTH = 100;
/** One page of records stops here and continues with `next`. */
export const MAX_PAGE = 8 * 1024 * 1024;
export const KEY_RE = /^[0-9a-f]{64}$/i;
const PROOF_RE = /^[0-9a-f]{128}$/;
/**
 * In front of the public key of an invite that is for a member's next phone (carry.js), not for sending. Phones on
 * a Hatch from before this leave it alone: they listen for one invite only, and it must stay the one people are sent.
 */
const REJOIN = 'rejoin:';
export const rejoinKey = (key) => REJOIN + key;
export const isRejoin = (i) => typeof i?.publicKey === 'string' && i.publicKey.startsWith(REJOIN);
export const inviteKey = (i) => (isRejoin(i) ? i.publicKey.slice(REJOIN.length) : i?.publicKey);
/** What a person can do with what is in a group. The maker is neither: their role cannot change. */
export const ROLES = ['use', 'look'];
const hex = (b) => b4a.toString(b, 'hex');

const proofOf = (writer) => b4a.from('hatch-member-v1:' + String(writer).toLowerCase());
/** This device says: that writer is mine. */
export const prove = (writer, secretKey) => hex(crypto.sign(proofOf(writer), secretKey));
export const proven = (device, writer, proof) => fits(KEY_RE, device) && fits(KEY_RE, writer) && fits(PROOF_RE, proof) && crypto.verify(proofOf(writer), b4a.from(proof, 'hex'), b4a.from(device, 'hex'));

/** Fixed-width time so keys sort by time. */
export const at15 = (at) => String(Math.max(0, Math.min(999999999999999, Math.floor(at)))).padStart(15, '0');
export const rkey = (ns, c, id) => `r/${ns}/${c}/${id}`;
export const tkey = (ns, c, at, id) => `t/${ns}/${c}/${at15(at)}/${id}`;

function openView(store) {
  return new Hyperbee(store.get('view'), { keyEncoding: 'utf-8', valueEncoding: 'json', extension: false });
}

async function get(view, key) {
  const n = await view.get(key);
  return n ? n.value : null;
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Text from a member's op. Their phone may send anything: an object has no text. */
const text = (x) => (x !== null && typeof x === 'object' ? '' : String(x));
/** A name that fits `re`. Objects never do (a pattern test would turn them into text). */
export const fits = (re, x) => x != null && typeof x !== 'object' && re.test(x);

function deeperThan(v, left) {
  if (!v || typeof v !== 'object') return false;
  if (left === 0) return true;
  for (const x of Object.values(v)) if (deeperThan(x, left - 1)) return true;
  return false;
}

/** How long a record is as text, or Infinity when it is past what a phone reads. */
export function recordSize(v) {
  if (deeperThan(v, MAX_DEPTH)) return Infinity;
  const n = JSON.stringify(v).length;
  return n > MAX_RECORD ? Infinity : n;
}

/** Ops as JSON. One that cannot be read counts as an op that does nothing. */
const OPS = {
  encode: (op) => b4a.from(JSON.stringify(op)),
  decode: (bytes) => {
    try {
      const op = JSON.parse(b4a.toString(bytes));
      return deeperThan(op, 10 * MAX_DEPTH) ? {} : op;
    } catch {
      return {};
    }
  },
};

const typeOf = (x) => (Array.isArray(x) ? 'array' : x === null ? null : typeof x);
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

function cleanValue(v) {
  const out = {};
  for (const [k, x] of Object.entries(v)) if (x !== null && x !== undefined) out[k] = x;
  return out;
}

/** Totals and field types for one collection, kept in step with every record change. */
async function account(view, ns, c, oldV, newV, dCount) {
  const nk = `n/${ns}/${c}`;
  const n = (await get(view, nk)) ?? { count: 0, sum: {} };
  n.count += dCount;
  for (const [k, x] of Object.entries(oldV ?? {})) if (isNum(x) && has(n.sum, k)) n.sum[k] -= x;
  for (const [k, x] of Object.entries(newV ?? {})) {
    if (!isNum(x)) continue;
    if (!has(n.sum, k)) {
      if (Object.keys(n.sum).length >= MAX_FIELDS) continue;
      n.sum[k] = 0;
    }
    n.sum[k] += x;
  }
  // Float noise from adding and taking away (0.1 + 0.2 - 0.2) stays out of totals.
  for (const k of Object.keys(n.sum)) n.sum[k] = Math.round(n.sum[k] * 1e9) / 1e9;
  if (n.count <= 0) await view.del(nk);
  else await view.put(nk, n);
  if (!newV) return;
  const fk = `f/${ns}/${c}`;
  const f = (await get(view, fk)) ?? {};
  let changed = false;
  for (const [k, x] of Object.entries(newV)) {
    const t = typeOf(x);
    const known = has(f, k) ? f[k] : '';
    if (!t || known.split(' | ').includes(t)) continue;
    if (!known && Object.keys(f).length >= MAX_FIELDS) continue;
    f[k] = known ? `${known} | ${t}` : t;
    changed = true;
  }
  if (changed) await view.put(fk, f);
}

/** The deterministic reducer. Exported for tests. */
export async function apply(nodes, view, host) {
  for (const node of nodes) {
    const op = node.value;
    if (!op || typeof op !== 'object') continue;
    const writer = hex(node.from.key);
    const meta = await get(view, 'meta');
    const device = await get(view, 'w/' + writer);
    const self = device ? await get(view, 'm/' + device) : null;
    const personal = meta?.kind === 'personal';
    const isCreator = meta && device === meta.creator;
    const active = self && !self.removed;
    if (op.t === 'meta') {
      if (meta || typeof op.creator !== 'string') continue;
      const kind = op.kind === 'personal' ? 'personal' : 'group';
      await view.put('meta', { kind, name: text(op.name ?? '').slice(0, 80), appId: kind === 'group' ? op.appId : null, appName: op.appName ?? null, creator: op.creator, at: op.at, ...(kind === 'group' && op.rules === 1 ? { rules: 1 } : {}) });
      await view.put('w/' + writer, op.creator);
      await view.put('m/' + op.creator, { name: text(op.memberName ?? '').slice(0, 40), writer, at: op.at, creator: true });
      continue;
    }
    if (!active) continue; // only current members (devices) change anything
    const admin = personal ? true : isCreator;
    const ruled = meta.rules === 1;
    if (ruled && self.role === 'look' && op.t !== 'leave' && op.t !== 'rekey') continue;
    switch (op.t) {
      case 'rules':
        if (personal || !isCreator || ruled) break;
        await view.put('meta', { ...meta, rules: 1 });
        // Everyone in the group can make the one for next phones from before the rules: it lets in to look.
        for (const { key, value } of await invitesIn(view, isRejoin)) await view.put(key, { ...value, role: 'look' });
        break;
      case 'role': {
        if (!ruled || !isCreator || !fits(KEY_RE, op.device) || op.device === device || !ROLES.includes(op.role)) break;
        const m = await get(view, 'm/' + op.device);
        if (!m || m.removed || (m.role ?? 'use') === op.role) break;
        await view.put('m/' + op.device, { ...m, role: op.role });
        // An open link would let them back in as they were, on a phone that says it is new.
        if (op.role === 'look') await dropInvites(view, () => true);
        break;
      }
      case 'member': {
        if (ruled) {
          await admit(view, host, op, device, isCreator);
          break;
        }
        if (typeof op.device !== 'string' || typeof op.writer !== 'string' || !fits(KEY_RE, op.writer)) break;
        const old = await get(view, 'm/' + op.device);
        if (old && old.removed) break; // removed devices stay out
        await host.addWriter(b4a.from(op.writer, 'hex'), { indexer: false });
        await view.put('w/' + op.writer, op.device);
        await view.put('m/' + op.device, { name: text(op.name ?? '').slice(0, 40), writer: op.writer, at: op.at, by: device });
        break;
      }
      case 'invite':
        if (ruled) {
          if (!fits(ID_RE, op.id) || !fits(KEY_RE, inviteKey(op)) || !fits(KEY_RE, op.discoveryKey) || !isNum(op.expires) || (await get(view, 'i/' + op.id))) break;
          await view.put('i/' + op.id, { publicKey: op.publicKey, discoveryKey: op.discoveryKey, expires: op.expires, role: op.role === 'look' ? 'look' : 'use', by: device, at: isNum(op.at) ? op.at : 0 });
          break;
        }
        if (typeof op.id === 'string' && ID_RE.test(op.id)) {
          await view.put('i/' + op.id, { publicKey: op.publicKey, discoveryKey: op.discoveryKey, expires: op.expires, by: device, at: op.at });
        }
        break;
      case 'uninvite':
        if (ruled && !isCreator && (!fits(ID_RE, op.id) || (await get(view, 'i/' + op.id))?.by !== device)) break;
        if (typeof op.id === 'string') await view.del('i/' + op.id);
        break;
      case 'upgrade':
        if (!personal) await upgradeView(view, op);
        break;
      case 'put':
      case 'patch':
      case 'update': {
        const ns = personal ? op.ns : '_';
        if (!fits(NS_RE, ns) || !fits(C_RE, op.c) || !fits(ID_RE, op.id)) break;
        if (!op.v || typeof op.v !== 'object' || Array.isArray(op.v)) break;
        const rk = rkey(ns, op.c, op.id);
        const old = await get(view, rk);
        const merge = op.t !== 'put';
        if (merge && !old) break; // a deleted record stays deleted
        const v = cleanValue(merge ? { ...old.v, ...op.v } : op.v);
        const at = isNum(op.at) && op.at >= 0 ? op.at : (old?.at ?? 0);
        const rec = { v, at, by: op.t === 'put' ? device : (old?.by ?? device) };
        if (old) await view.del(tkey(ns, op.c, old.at, op.id));
        await view.put(rk, rec);
        await view.put(tkey(ns, op.c, at, op.id), rec);
        await account(view, ns, op.c, old?.v, v, old ? 0 : 1);
        break;
      }
      case 'del': {
        const ns = personal ? op.ns : '_';
        if (!fits(NS_RE, ns) || !fits(C_RE, op.c) || !fits(ID_RE, op.id)) break;
        const rk = rkey(ns, op.c, op.id);
        const old = await get(view, rk);
        if (!old) break;
        await view.del(rk);
        await view.del(tkey(ns, op.c, old.at, op.id));
        await account(view, ns, op.c, old.v, null, -1);
        break;
      }
      case 'app':
        if (!personal && isCreator && typeof op.link === 'string') await view.put('app', { link: op.link.slice(0, 1024), version: text(op.version), name: op.name ?? null, at: op.at, by: device });
        break;
      case 'rename':
        if (!personal && isCreator) await view.put('meta', { ...meta, name: text(op.name).slice(0, 80) });
        break;
      case 'remove':
      case 'leave': {
        const target = op.t === 'leave' ? device : text(op.device);
        if (op.t === 'remove' && (!admin || target === device)) break;
        const m = await get(view, 'm/' + target);
        if (!m || m.removed) break;
        await view.put('m/' + target, { ...m, removed: true, removedAt: op.at ?? 0 });
        const key = b4a.from(m.writer, 'hex');
        if (host.removeable(key)) await host.removeWriter(key);
        if (ruled) await dropInvites(view, (i) => i.by === target);
        break;
      }
      case 'moved':
        if (admin) await view.put('moved', { key: op.key, sealed: op.sealed, at: op.at, by: device });
        break;
      case 'rekey':
        if (op.device === device) await view.put('k/' + device, { writer: op.writer, base: op.base, ...(ruled && fits(PROOF_RE, op.proof) ? { proof: op.proof } : {}) });
        break;
    }
  }
}

async function invitesIn(view, which) {
  const out = [];
  for await (const n of view.createReadStream({ gt: 'i/', lt: 'i/\xff' })) if (which(n.value)) out.push(n);
  return out;
}

async function dropInvites(view, which) {
  for (const { key } of await invitesIn(view, which)) await view.del(key);
}

/**
 * A phone joins, let in by `by`. The maker lets in whom they like; anyone else only with an invite
 * that is in the group, and as what that invite says. A phone that is or was here is left as it is.
 */
async function admit(view, host, op, by, isCreator) {
  if (!fits(KEY_RE, op.device) || !fits(KEY_RE, op.writer) || (await get(view, 'w/' + op.writer)) || (await get(view, 'm/' + op.device))) return;
  const invite = fits(ID_RE, op.invite) ? await get(view, 'i/' + op.invite) : null;
  if (!isCreator && (!invite || !(op.at <= invite.expires) || !proven(op.device, op.writer, op.proof))) return;
  await host.addWriter(b4a.from(op.writer, 'hex'), { indexer: false });
  await view.put('w/' + op.writer, op.device);
  await view.put('m/' + op.device, { name: text(op.name ?? '').slice(0, 40), writer: op.writer, at: isNum(op.at) ? op.at : 0, by, invitedBy: invite?.by ?? (isCreator && fits(KEY_RE, op.invitedBy) ? op.invitedBy : by), role: (invite ?? op).role === 'look' ? 'look' : 'use' });
}

/** A file reference as groups kept it before the one data layer: {core, blob, size, name, type}. */
const isOldFileRef = (x) => !!x && typeof x === 'object' && !Array.isArray(x) && x.hatchFile === undefined && typeof x.core === 'string' && x.core.length === 64 && !!x.blob && typeof x.blob === 'object';

function upgradeFiles(v, scope) {
  if (typeof scope !== 'string' || !/^[0-9a-f]{64}$/.test(scope)) return v;
  const up = (x) => (isOldFileRef(x) ? { hatchFile: 1, scope, ...x } : x);
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = Array.isArray(x) ? x.map(up) : up(x);
  return out;
}

/**
 * A group from before the one data layer (legacy.js): its records were kept as
 * c/<c>/<id> {v,at,by,first}. Moved once, the first time any member's upgrade
 * op is applied; every device applies the same op the same way.
 */
async function upgradeView(view, op) {
  if (await get(view, 'upgraded')) return;
  const old = [];
  for await (const { key, value } of view.createReadStream({ gt: 'c/', lt: 'c/\xff' })) old.push({ key, value });
  for (const { key, value } of old) {
    await view.del(key);
    const i = key.indexOf('/', 2);
    const c = key.slice(2, i);
    const id = key.slice(i + 1);
    if (!C_RE.test(c) || !ID_RE.test(id) || !value?.v || typeof value.v !== 'object') continue;
    const at = isNum(value.at) && value.at >= 0 ? value.at : 0;
    const v = cleanValue(upgradeFiles(value.v, op.scope));
    const rec = { v, at, by: value.by ?? null };
    const had = await get(view, rkey('_', c, id));
    if (had) {
      await view.del(tkey('_', c, had.at, id));
      await account(view, '_', c, had.v, null, -1);
    }
    await view.put(rkey('_', c, id), rec);
    await view.put(tkey('_', c, at, id), rec);
    await account(view, '_', c, null, v, 1);
  }
  await view.put('upgraded', { at: isNum(op.at) ? op.at : 0, records: old.length });
}

/** A record as apps see it: their fields, then id, at (ms) and by (the device that last put it; update keeps it). */
export const shape = (id, rec) => ({ ...rec.v, id, at: rec.at, by: rec.by });

export class Scope {
  /**
   * @param {object} o
   * @param {import('corestore')} o.store  a namespace of the engine's store for this scope
   * @param {Buffer|null} o.key            null to create
   * @param {Buffer} o.encryptionKey
   * @param {boolean} [o.legacy]          a group made before the one data layer (its files core has the old name and key)
   */
  constructor({ store, key, encryptionKey, legacy = false }) {
    this.store = store;
    this.encryptionKey = encryptionKey;
    this.legacy = legacy;
    this.base = new Autobase(store, key, { open: openView, apply, valueEncoding: OPS, encryptionKey, ackInterval: 1000 });
    this.blobs = new Map(); // ns -> this device's Hyperblobs for that namespace
    // When Autobase takes a view the others signed, ours goes back to that and what came after is put on
    // top again. In between, records are missing that are not gone: nobody is shown that moment (_still).
    this.turn = null;
    this.turns = 0;
    for (const step of ['_applyFastForward', '_reboot']) {
      const take = this.base[step];
      this.base[step] = async (...x) => {
        this.turns++;
        const taken = take.apply(this.base, x);
        const turn = taken.then(() => this.base.update()).catch(() => {}).then(() => this.turn === turn && (this.turn = null));
        this.turn = turn;
        await taken;
      };
    }
  }

  /** What `read` finds in the view when it is whole. */
  async _still(read) {
    for (;;) {
      while (this.turn) await this.turn;
      const at = this.turns;
      try {
        const out = await read(this.base.view);
        if (at === this.turns) return out;
      } catch (err) {
        if (at === this.turns) throw err;
      }
    }
  }

  /** Takes the view the group's maker signed instead of ours. */
  takeSigned() {
    return this.base.forceFastForward();
  }

  async ready() {
    await this.base.ready();
  }

  /**
   * This device's files core for one namespace (an app in the personal scope,
   * "_" in a group). Each namespace has its own encryption key, so a file
   * reference from another app's records opens nothing for this one.
   */
  async blobsFor(ns) {
    let b = this.blobs.get(ns);
    if (!b) {
      const core = this.store.get({ name: this.legacy && ns === '_' ? 'files' : 'files/' + ns, encryption: { key: this._blobKey(ns) } });
      b = new Hyperblobs(core);
      this.blobs.set(ns, b);
    }
    await b.ready();
    return b;
  }

  /** Another device's files core for `ns` (read-only), or this device's own. */
  async remoteBlobs(ns, coreKeyHex) {
    const mine = await this.blobsFor(ns);
    if (coreKeyHex === hex(mine.core.key)) return mine;
    const core = this.store.get({ key: b4a.from(coreKeyHex, 'hex'), encryption: { key: this._blobKey(ns) } });
    const b = new Hyperblobs(core);
    await b.ready();
    return b;
  }

  _blobKey(ns) {
    return this.legacy && ns === '_' ? crypto.hash([this.encryptionKey, b4a.from('hatch-files')]) : blobKeyOf(this.encryptionKey, ns);
  }

  get key() { return this.base.key; }
  get id() { return hex(this.base.key); }
  get discoveryKey() { return this.base.discoveryKey; }
  get writerKey() { return this.base.local.key; }
  get writable() { return this.base.writable; }
  get view() { return this.base.view; }

  async append(op) {
    await this.base.append(op);
    this.said = this.base.local.length;
  }

  /** How far this phone has read a writer's log. */
  async read(writer) {
    const key = b4a.from(writer, 'hex');
    // Autobase replaces its own log while it changes who writes; what the open logs say is right meanwhile.
    const known = await this.base.system?.get(key, { unflushed: true }).catch((err) => {
      if (err?.code !== 'SESSION_CLOSED') throw err;
    });
    return Math.max(known?.length ?? 0, this.base.activeWriters.get(key)?.length ?? 0);
  }

  async update() { await this.base.update(); }

  get(key) { return this._still((view) => get(view, key)); }

  /** The entries of a range, in one go. */
  range(range) {
    return this._still(async (view) => {
      const out = [];
      for await (const x of view.createReadStream(range)) out.push(x);
      return out;
    });
  }

  /** Every entry under a prefix, however many: read in parts, so that not all of it is in memory. */
  async *each(prefix) {
    let gt = prefix;
    for (;;) {
      const part = await this.range({ gt, lt: prefix + '\xff', limit: 500 });
      yield* part;
      if (part.length < 500) return;
      gt = part.at(-1).key;
    }
  }

  async list(prefix, { limit = Infinity } = {}) {
    return (await this.range({ gt: prefix, lt: prefix + '\xff', limit })).map(({ key, value }) => ({ key: key.slice(prefix.length), value }));
  }

  async members() {
    return (await this.list('m/')).filter(({ key }) => KEY_RE.test(key)).map(({ key, value }) => ({ device: key, ...value }));
  }

  async has(ns, c, id) {
    return (await this.get(rkey(ns, c, id))) !== null;
  }

  async getRecord(ns, c, id) {
    const r = await this.get(rkey(ns, c, id));
    if (r && recordSize(r.v) === Infinity) throw Object.assign(new Error('This record is too big to open'), { code: 'TOO_BIG' });
    return r ? shape(id, r) : null;
  }

  /**
   * One page of a collection. order "newest" / "oldest" go by `at`, "id" by id
   * (with an optional id prefix). `after` is the `next` of the page before.
   * Never more than `limit` (at most 500) reads, and never more than MAX_PAGE of
   * text: a page may be shorter than asked for and still have a `next`. Records
   * past MAX_RECORD are left out and counted in `tooBig`.
   */
  page(ns, c, o) {
    return this._still((view) => this._page(view, ns, c, o));
  }

  async _page(view, ns, c, { order = 'newest', limit = 50, after = null, prefix = '' } = {}) {
    limit = Math.max(1, Math.min(500, Math.floor(limit) || 50));
    const byId = order === 'id';
    const base = byId ? `r/${ns}/${c}/` : `t/${ns}/${c}/`;
    const reverse = order === 'newest';
    const range = { limit: limit + 1, reverse };
    const lo = base + (byId ? prefix : '');
    const hi = base + (byId ? prefix : '') + '\xff';
    if (after != null && typeof after === 'string') {
      if (reverse) {
        range.gte = lo;
        range.lt = base + after;
      } else {
        range.gt = base + after;
        range.lt = hi;
      }
    } else {
      range.gte = lo;
      range.lt = hi;
    }
    const items = [];
    let next = null;
    let last = null;
    let seen = 0;
    let size = 0;
    let tooBig = 0;
    for await (const { key, value } of view.createReadStream(range)) {
      const tail = key.slice(base.length);
      const n = recordSize(value.v);
      if (seen === limit || (items.length && n !== Infinity && size + n > MAX_PAGE)) {
        next = last;
        break;
      }
      seen++;
      last = tail;
      if (n === Infinity) {
        tooBig++;
        continue;
      }
      size += n;
      items.push(shape(byId ? tail : tail.slice(16), value));
    }
    return { items, next, ...(tooBig ? { tooBig } : {}) };
  }

  /**
   * Count and sums of the numeric fields. With no window it reads one stored
   * key. With `since`/`until` (ms) it reads that time window only, up to `cap`
   * records (capped: true if there were more), filtered by `where` (equal fields).
   */
  totals(ns, c, o) {
    return this._still((view) => this._totals(view, ns, c, o));
  }

  async _totals(view, ns, c, { since = null, until = null, where = null, cap = 5000 } = {}) {
    if (since == null && until == null && !where) {
      const n = await get(view, `n/${ns}/${c}`);
      return { count: n?.count ?? 0, sum: n?.sum ?? {}, capped: false };
    }
    const base = `t/${ns}/${c}/`;
    const range = { gte: base + (since == null ? '' : at15(since)), lt: base + (until == null ? '\xff' : at15(until + 1)), limit: cap + 1 };
    let count = 0;
    const sum = {};
    let seen = 0;
    for await (const { value } of view.createReadStream(range)) {
      if (++seen > cap) return { count, sum: round(sum), capped: true };
      if (where && Object.entries(where).some(([k, x]) => value.v[k] !== x)) continue;
      count++;
      for (const [k, x] of Object.entries(value.v)) if (isNum(x)) sum[k] = (sum[k] ?? 0) + x;
    }
    return { count, sum: round(sum), capped: false };
  }

  /** [{ns, c, fields, count}] for every collection in this scope (no values). */
  async catalog() {
    const out = [];
    for (const { key, value } of await this.list('f/', { limit: 2000 })) {
      const [ns, c] = key.split('/');
      const n = await this.get(`n/${ns}/${c}`);
      out.push({ ns, c, fields: value, count: n?.count ?? 0 });
    }
    return out;
  }

  async close() {
    for (const b of this.blobs.values()) await b.close().catch(() => {});
    await this.base.close();
  }
}

export function blobKeyOf(encryptionKey, ns) {
  return crypto.hash([encryptionKey, b4a.from('hatch-files/' + ns)]);
}

function round(sum) {
  for (const k of Object.keys(sum)) sum[k] = Math.round(sum[k] * 1e9) / 1e9;
  return sum;
}
