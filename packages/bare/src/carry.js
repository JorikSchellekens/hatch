// What the data engine gives to a backup, and how it comes back (SPEC 13).
//
// Never the store itself. Each phone writes logs signed with keys of its own; a store
// put back on a second phone, or put back older than it was, would write a different
// "next line" into a log others already have, and they would stop believing it. So a
// backup holds what the logs say, not the logs: the records and files as they are now.
// They go into a brand new store with new keys: the phone is a new device.
//
// <data>/
//   data.json              {v, name, follows, groups: [{key, name, appId, appName, alone, rejoin, mine, server}]}
//   personal/<ns>.jsonl    one record a line: {c, id, v, at}, in key order
//   groups/<key>.jsonl     the same for each group
//   files/<id>             a file some record refers to; the same file always has the same id
//
// On the new phone:
//   the person's own records go into its new personal scope;
//   a group nobody else was in is made again, with new keys;
//   a group with others in it is joined again, as a new member, the next time one of
//   them is online: the backup holds an invite for that. Until then it waits (Waiting),
//   and the person can also start it again from their own copy.
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import crypto from 'hypercore-crypto';
import BlindPairing from 'blind-pairing';
import { NS_RE, C_RE, ID_RE, KEY_RE, recordSize, rejoinKey } from './scope.js';

const hex = (b) => b4a.toString(b, 'hex');
const DAY = 86400000;
/** The invite in the backup is good for this long after the last backup of anyone in the group, and made again when less than half is left. */
const REJOIN_DAYS = 180;
const BATCH = 200;

const isRef = (x) => !!x && typeof x === 'object' && x.hatchFile === 1 && typeof x.core === 'string' && !!x.blob;
export const fileId = (ref) => hex(crypto.hash(b4a.from(`${ref.scope}/${ref.core}/${ref.blob.byteOffset}/${ref.blob.blockOffset}/${ref.blob.blockLength}/${ref.size}`))).slice(0, 32);

function* refsOf(v) {
  for (const x of Object.values(v)) {
    if (isRef(x)) yield x;
    else if (Array.isArray(x)) for (const y of x) if (isRef(y)) yield y;
  }
}

/** Leaves a file alone when it would say the same, so its time says when it last changed. */
function writeSame(file, text) {
  try {
    if (fs.readFileSync(file, 'utf-8') === text) return;
  } catch {}
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.new', text);
  fs.renameSync(file + '.new', file);
}

/**
 * The invite a backup holds, so this person's next phone comes back as what they are. Each is made from a
 * seed, so it is the same at every backup:
 *   someone who can use the group  their own, from their device's secret
 *   someone who can only look      one for all of them, from the group's key. They cannot write it:
 *                                  whoever can use the group does, at their own backup
 * A group from before the rules has the second one only (scope.js, "rules").
 */
async function rejoinInvite(engine, e) {
  const now = Date.now();
  const half = (REJOIN_DAYS / 2) * DAY;
  const members = (await e.scope.members()).filter((m) => !m.removed);
  const ruled = (await e.scope.get('meta'))?.rules === 1;
  const looks = members.find((m) => m.device === engine.device)?.role === 'look';
  let added = false;
  const make = async (who, secret, role) => {
    const { invite, publicKey, discoveryKey } = BlindPairing.createInvite(e.scope.key, { seed: crypto.hash([secret, e.scope.key, b4a.from('hatch-rejoin')]) });
    const id = `rejoin-${who}-${Math.floor(now / half)}`;
    if (!looks && e.scope.writable && !(await e.scope.get('i/' + id))) {
      await e.scope.append({ t: 'invite', id, publicKey: rejoinKey(hex(publicKey)), discoveryKey: hex(discoveryKey), expires: now + 2 * half, at: now, ...(role ? { role } : {}) });
      added = true;
    }
    return hex(invite);
  };
  const own = ruled && !looks ? await make(engine.device.slice(0, 16), engine.keyPair.secretKey, 'use') : null;
  const all = !own || members.some((m) => m.role === 'look') ? await make('all', e.scope.encryptionKey, ruled ? 'look' : null) : null;
  if (added) {
    await e.scope.update();
    await engine._watchInvites(e);
  }
  return own ?? all;
}

/** Writes everything into `dir`. `have`: files not to write out again. Resolves {files}: every file the records refer to and this phone has. */
export async function exportData(engine, { dir, have = [] }) {
  const had = new Set(have);
  const files = new Set();
  fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
  const keepFile = async (e, ns, ref) => {
    const id = fileId(ref);
    if (files.has(id)) return;
    const out = path.join(dir, 'files', id);
    if (!had.has(id) && !fs.existsSync(out)) {
      const from = ref.scope === e.scope.id ? e : engine.scopes.get(ref.scope);
      if (!from) return;
      const bytes = await (await from.scope.remoteBlobs(ns, ref.core)).get(ref.blob, { wait: false }).catch(() => null);
      if (!bytes) return; // never fetched to this phone
      fs.writeFileSync(out + '.new', bytes);
      fs.renameSync(out + '.new', out);
    }
    files.add(id);
  };
  const records = async (e, byNs) => {
    let ns = null;
    let lines = [];
    const done = () => ns !== null && lines.length && byNs(ns, lines.join('\n') + '\n');
    for await (const { key, value } of e.scope.view.createReadStream({ gt: 'r/', lt: 'r/\xff' })) {
      const [, n, c, id] = key.split('/');
      if (n !== ns) {
        done();
        ns = n;
        lines = [];
      }
      if (recordSize(value.v) === Infinity) continue; // nobody could read it
      for (const ref of refsOf(value.v)) await keepFile(e, n, ref);
      lines.push(JSON.stringify({ c, id, v: value.v, at: value.at }));
    }
    done();
  };

  const wrote = new Set(['data.json']);
  const put = (rel, text) => {
    wrote.add(rel);
    writeSame(path.join(dir, rel), text);
  };
  await records(engine._personalEntry(), (ns, text) => put(`personal/${ns}.jsonl`, text));
  const groups = [];
  for (const e of [...engine.scopes.values()].sort((a, b) => (a.scope.id < b.scope.id ? -1 : 1))) {
    if (e.rec.kind !== 'group' || e.rec.left || e.rec.movedTo) continue;
    const meta = (await e.scope.get('meta')) ?? {};
    const others = !e.rec.removed && (await engine.hasOthers(e.scope.id));
    groups.push({
      key: e.scope.id,
      name: meta.name ?? '',
      appId: e.rec.appId ?? meta.appId ?? null,
      appName: meta.appName ?? null,
      alone: !others,
      rejoin: others ? await rejoinInvite(engine, e) : null,
      mine: hex((await e.scope.blobsFor('_')).core.key),
      server: e.rec.server ?? null,
    });
    await records(e, (_, text) => put(`groups/${e.scope.id}.jsonl`, text));
  }
  // Groups still waiting from the last restore are as they were in it.
  for (const w of engine.waiting.list) {
    groups.push(w.group);
    for (const rel of [`groups/${w.group.key}.jsonl`]) {
      const from = path.join(engine.waiting.dir, rel);
      if (fs.existsSync(from)) put(rel, fs.readFileSync(from, 'utf-8'));
    }
    for (const id of w.files) {
      files.add(id);
      const from = path.join(engine.waiting.dir, 'files', id);
      if (!had.has(id) && fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, 'files', id));
    }
  }
  put('data.json', JSON.stringify({ v: 1, name: engine.me.name, follows: engine.shares.follows, groups }));
  for (const d of ['personal', 'groups', 'files']) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(dir, d));
    } catch {}
    for (const n of names) if (d === 'files' ? !files.has(n) : !wrote.has(`${d}/${n}`)) fs.rmSync(path.join(dir, d, n), { force: true });
  }
  return { files: [...files].sort() };
}

function* linesOf(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf-8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line); // a line that cannot be read stops the restore: it was sealed whole
    if (C_RE.test(r?.c ?? '') && ID_RE.test(r?.id ?? '') && r.v && typeof r.v === 'object' && !Array.isArray(r.v)) yield r;
  }
}

/** Puts records into a scope, their files with them. Resolves how many. */
async function fill(e, ns, file, filesDir, renamed) {
  const blobs = await e.scope.blobsFor(ns);
  const moved = new Map();
  const swap = async (ref) => {
    const id = fileId(ref);
    const from = path.join(filesDir, id);
    if (!moved.has(id)) {
      if (!fs.existsSync(from)) moved.set(id, null);
      else moved.set(id, { scope: e.scope.id, core: hex(blobs.core.key), blob: await blobs.put(fs.readFileSync(from)) });
    }
    return moved.get(id) ? { ...ref, ...moved.get(id) } : ref;
  };
  let ops = [];
  let n = 0;
  const flush = async () => {
    if (ops.length) await e.scope.append(ops);
    ops = [];
  };
  for (const r of linesOf(file)) {
    const v = {};
    for (const [k, x] of Object.entries(r.v)) {
      if (isRef(x)) v[k] = await swap(x);
      else if (Array.isArray(x) && x.some(isRef)) {
        v[k] = [];
        for (const y of x) v[k].push(isRef(y) ? await swap(y) : y);
      } else v[k] = x;
    }
    // An app that kept the id of a group that has a new one now finds it.
    let text = JSON.stringify(v);
    for (const [from, to] of renamed) if (text.includes(from)) text = text.replaceAll(from, to);
    ops.push({ t: 'put', ns, c: r.c, id: r.id, v: JSON.parse(text), at: r.at });
    n++;
    if (ops.length >= BATCH) await flush();
  }
  await flush();
  await e.scope.update();
  return n;
}

const count = async (e) => {
  let n = 0;
  for await (const _ of e.scope.view.createReadStream({ gt: 'r/', lt: 'r/\xff' })) n++;
  return n;
};

const distinct = (file) => new Set([...linesOf(file)].map((r) => `${r.c}/${r.id}`)).size;

/** Makes a group again from a copy of its records, with new keys and only this phone in it. */
async function again(engine, group, dir, renamed) {
  const e = await engine._create('group', { appId: NS_RE.test(group.appId ?? '') ? group.appId : null, appName: group.appName, name: group.name });
  const f = path.join(dir, 'groups', `${group.key}.jsonl`);
  await fill(e, '_', f, path.join(dir, 'files'), renamed);
  if ((await count(e)) !== distinct(f)) throw new Error('not every record of a group came back');
  return e;
}

/** Fills a brand new engine from an export. Every record is counted afterwards; one that is missing fails the whole. */
export async function importData(engine, dir) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf-8'));
  engine.setMe({ name: data.name });
  const groups = (Array.isArray(data.groups) ? data.groups : []).filter((g) => typeof g?.key === 'string' && KEY_RE.test(g.key));
  const renamed = [];
  let made = 0;
  for (const g of groups) {
    if (!g.alone && typeof g.rejoin === 'string') continue;
    const e = await again(engine, g, dir, []);
    renamed.push([g.key, e.scope.id]);
    made++;
  }
  const me = engine._personalEntry();
  me.rec.restored = true; // joinDevice: what the other device has is newer than what came from a backup
  let expected = 0;
  let names = [];
  try {
    names = fs.readdirSync(path.join(dir, 'personal'));
  } catch {}
  for (const name of names) {
    const ns = name.replace(/\.jsonl$/, '');
    if (!NS_RE.test(ns) || ns === '_') continue;
    const f = path.join(dir, 'personal', name);
    await fill(me, ns, f, path.join(dir, 'files'), renamed);
    expected += distinct(f);
  }
  const records = await count(me);
  if (records !== expected) throw new Error(`${records} of ${expected} records came back`);
  engine._save();
  for (const [appId, f] of Object.entries(data.follows ?? {})) {
    if (NS_RE.test(appId) && KEY_RE.test(f?.key ?? '') && typeof f.secret === 'string') engine.shares.follows[appId] = { id: f.id, key: f.key, secret: f.secret, version: f.version, ...(f.told ? { told: f.told } : {}) };
  }
  fs.writeFileSync(path.join(engine.dir, 'follows.json'), JSON.stringify(engine.shares.follows));
  for (const g of groups) if (!g.alone && typeof g.rejoin === 'string') engine.waiting.keep(g, dir);
  return { records, groups: made, waiting: engine.waiting.list.length };
}

/** Groups from a backup that wait for somebody in them to be online. <engine dir>/waiting/: the list and this phone's copy. */
export class Waiting {
  constructor(engine) {
    this.engine = engine;
    this.dir = path.join(engine.dir, 'waiting');
    try {
      this.list = JSON.parse(fs.readFileSync(path.join(this.dir, 'list.json'), 'utf-8'));
    } catch {
      this.list = [];
    }
  }

  _save() {
    fs.mkdirSync(this.dir, { recursive: true });
    const f = path.join(this.dir, 'list.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(this.list));
    fs.renameSync(f + '.tmp', f);
  }

  keep(group, from) {
    const files = new Set();
    const src = path.join(from, 'groups', `${group.key}.jsonl`);
    fs.mkdirSync(path.join(this.dir, 'groups'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'files'), { recursive: true });
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(this.dir, 'groups', `${group.key}.jsonl`));
    for (const r of linesOf(src))
      for (const ref of refsOf(r.v)) {
        const id = fileId(ref);
        if (files.has(id) || !fs.existsSync(path.join(from, 'files', id))) continue;
        fs.copyFileSync(path.join(from, 'files', id), path.join(this.dir, 'files', id));
        files.add(id);
      }
    this.list.push({ group, files: [...files], ns: hex(crypto.randomBytes(8)) });
    this._save();
  }

  _drop(w) {
    this.list = this.list.filter((x) => x !== w);
    this._save();
    fs.rmSync(path.join(this.dir, 'groups', `${w.group.key}.jsonl`), { force: true });
    for (const id of w.files) if (!this.list.some((x) => x.files.includes(id))) fs.rmSync(path.join(this.dir, 'files', id), { force: true });
  }

  /** Asks to be let in again, for as long as the engine runs. Does nothing for the network by itself (net.js). */
  start() {
    for (const w of this.list) void this._ask(w);
  }

  async _ask(w) {
    const e = this.engine;
    const server = e._serverOf({ server: KEY_RE.test(w.group.server ?? '') ? w.group.server : null });
    while (!e.closing && this.list.includes(w)) {
      let r;
      try {
        // The same namespace each time: being let in twice is being let in once.
        r = await e._pair(w.group.rejoin, 10 * 60000, { ns: w.ns, server });
      } catch (err) {
        if (err?.code === 'NOBODY_ONLINE') continue;
        if (!e.closing) e._failed('rejoin', err);
        return;
      }
      if (e.closing || !this.list.includes(w)) return;
      try {
        if (!e.scopes.has(r.key)) {
          const g = await e._openJoined({ ns: r.ns, key: r.key, encryptionKey: r.encryptionKey, kind: 'group', appId: w.group.appId, at: Date.now(), joined: true, ...(server ? { server } : {}) }, 120000);
          await this._files(g, w);
          e._emit(g, { type: 'change', ns: null, collection: null });
          e._emit(g, { type: 'members' });
        }
        this._drop(w);
        e.onEvent({ type: 'waiting', scope: 'personal' });
      } catch (err) {
        e._failed('rejoin', err);
      }
      return;
    }
  }

  /** Files this phone's old self added may be nowhere else: they are added again, where the record still has them. */
  async _files(g, w) {
    const file = path.join(this.dir, 'groups', `${w.group.key}.jsonl`);
    for (const r of linesOf(file)) {
      const patch = {};
      for (const [k, x] of Object.entries(r.v)) {
        const lost = (y) => isRef(y) && y.core === w.group.mine && w.files.includes(fileId(y));
        if (!lost(x) && !(Array.isArray(x) && x.some(lost))) continue;
        const now = await g.scope.getRecord('_', r.c, r.id);
        if (!now || JSON.stringify(now[k]) !== JSON.stringify(x)) continue;
        const up = async (y) => (lost(y) ? { ...y, ...(await this._add(g, fileId(y))) } : y);
        patch[k] = Array.isArray(x) ? await Promise.all(x.map(up)) : await up(x);
      }
      if (Object.keys(patch).length) await g.scope.append({ t: 'update', ns: '_', c: r.c, id: r.id, v: patch });
    }
    await g.scope.update();
  }

  async _add(g, id) {
    const blobs = await g.scope.blobsFor('_');
    return { scope: g.scope.id, core: hex(blobs.core.key), blob: await blobs.put(fs.readFileSync(path.join(this.dir, 'files', id))) };
  }

  /** What the person sees: [{id, name, app}]. */
  shown() {
    return this.list.map((w) => ({ id: w.group.key, name: String(w.group.name ?? '').slice(0, 80), appId: w.group.appId }));
  }

  /** Nobody comes: the group is made again from this phone's copy, with only this phone in it. */
  async startAgain(id) {
    const w = this.list.find((x) => x.group.key === id);
    if (!w) return null;
    this.list = this.list.filter((x) => x !== w); // stops asking
    try {
      const e = await again(this.engine, w.group, this.dir, []);
      this._drop(w);
      return this.engine.info(e.scope.id);
    } catch (err) {
      this.list.push(w);
      throw err;
    }
  }
}
