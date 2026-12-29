// Making a backup (SPEC 13). Everything here is the same on the phone and in tests:
// the store, the three places and the export are handed in.
//
// In the folder the person picked, each phone has a folder of its own ("set"):
//   about.json          {"hatch": 1, "key": <which code>, "phone": name}   not sealed
//   p-<id>              a pack: pieces of files, about 2 MB, sealed (seal.js)
//   s-<count>-<UTC time>-<id>   a snapshot: every file at one time and the pieces it is made of, sealed.
//                       The count says which is newer: the phone's clock may have been wrong.
// A run writes only pieces that are not in a pack yet, reads each pack back, and
// writes the snapshot last. Until that is there and read back too, the backup before
// it is the newest one, whole and untouched. Nothing is ever written over or renamed.
//
// A folder belongs to one code: with another code a run starts a folder of its own.
// A run only says it worked once the newest backup was opened with the code in use,
// and only then do old ones go.
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import { BackupError, seal, open, hash, hex, chunkId, cut, randomId, WHOLE } from './seal.js';
import { belongs, walk, groups, groupOf, ownStores, inOwnStore, SIDECARS, HISTORY } from './sources.js';
import { FileWriter, readFile } from './stores.js';

export const FORMAT = 1;
const PACK = 2 * 1024 * 1024;
const READ = 1 * 1024 * 1024;
const TRIES = 3;
/** Packs read back again each run, longest unread first, so a folder that loses data is found out while the phone still has it. */
const RECHECK = 2;
/** One of two files is read from start to end this often when nothing changed. */
const FULL = 7 * 86400000;
const DAY = 86400000;

const snapName = (n, at) => `s-${String(n).padStart(8, '0')}-${new Date(at).toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomId(3)}`;
export const snapTime = (name) => {
  const m = /^s-\d{8}-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)-[0-9a-f]{6}$/.exec(name);
  return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : null;
};
const countOf = (names) => Math.max(0, ...names.filter((n) => snapTime(n) !== null).map((n) => Number(n.slice(2, 10))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The place's own reason (Backup.kt: NO_PLACE, NO_SPACE), or that it could not be written to. Never mistaken for a file that cannot be read. */
const notWritten = (err) => {
  throw err instanceof BackupError ? err : new BackupError(err?.code === 'ENOSPC' ? 'NO_SPACE' : 'NOT_WRITTEN', String(err?.message ?? err));
};
const keyOf = (f) => `${f.place}/${f.rel}`;

export const readJson = (f, or = null) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf-8'));
  } catch {
    return or;
  }
};
export function writeJson(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const fd = fs.openSync(f + '.tmp', 'w');
  try {
    const b = b4a.from(JSON.stringify(v)); // Bare's writeFileSync takes no descriptor
    for (let n = 0; n < b.length; ) n += fs.writeSync(fd, b, n, b.length - n);
    fs.fsyncSync(fd); // else the new name can outlive a power cut and its bytes not
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(f + '.tmp', f);
  const dir = fs.openSync(path.dirname(f), 'r');
  try {
    fs.fsyncSync(dir);
  } catch (err) {
    if (err?.code !== 'EINVAL') throw err; // not every file system does this for a folder
  } finally {
    fs.closeSync(dir);
  }
}

/** Whether `name` is there with its size. Not every place says how large a file is: then that it is there has to do. */
const sized = (there, name, size) => there.has(name) && (there.get(name) === size || !(there.get(name) >= 0));

/**
 * Which snapshots stay: the newest 3 by their count, and the newest of each week (of the calendar) for
 * the last 5 weeks that have one. A week's newest stays its newest however often this
 * runs, so a version lives long enough to become an old one.
 */
export function keep(names) {
  const all = names.filter((n) => snapTime(n) !== null).sort().reverse();
  const out = new Set(all.slice(0, 3));
  const weeks = new Set();
  for (const n of all) {
    const w = Math.floor((snapTime(n) / DAY + 3) / 7); // Monday to Sunday
    if (weeks.has(w)) continue;
    if (weeks.add(w).size > 5) break;
    out.add(n);
  }
  return out;
}

/** What the person is told about a backup before they put it back: counts and names, nothing else. */
function summary(places) {
  const apps = [];
  const sent = readJson(path.join(places.priv, 'hatch/received.json'), {}) ?? {};
  const own = readJson(path.join(places.priv, 'hatch/own-apps.json'), {})?.ids ?? [];
  let ids = [];
  try {
    ids = fs.readdirSync(path.join(places.hatch, 'apps')).sort();
  } catch {}
  for (const id of ids) {
    const m = readJson(path.join(places.hatch, 'apps', id, 'app.json'));
    if (!m) continue;
    const local = sent[id] ? sent[id].local === true : Array.isArray(own) && own.includes(id);
    apps.push({ id, name: String(m.name ?? id).slice(0, 60), ...(local || id === 'home' ? {} : { received: true }) });
  }
  return apps;
}

class Run {
  constructor(o) {
    Object.assign(this, { tell: () => {}, now: Date.now, ...o });
    this.packs = new Map(); // name -> {size, hash, chunks: [[id, length]]}
    this.spare = new Map(); // packs of the last backup that are written anew, unless a file cannot be read and needs its old pieces
    this.chunks = new Map(); // id -> pack name, null while it waits in `open`
    this.open = [];
    this.openSize = 0;
    this.wrote = 0;
    this.missing = new Set(); // files that could not be read and are not in this backup
    this.older = new Set(); // files that were in use: the backup has them as they were in the last one
    this.apart = []; // apps whose worker keeps a store of its own (sources.js ownStores)
    this.stateDir = this.dir;
  }

  /** What this phone remembers of its last backup, if that was to this place, folder and code. */
  remember() {
    this.prior = readJson(path.join(this.dir, 'last.json'));
    const l = this.prior;
    this.last = l && l.key === this.keys.id && l.set === this.set && l.place === this.place ? l : null;
  }

  noted(name, more) {
    writeJson(path.join(this.stateDir, 'last.json'), { key: this.keys.id, set: this.set, place: this.place, name, apps: this.apps.length, ...more });
  }

  // ---- whose folder it is ----

  /**
   * A folder is written to with the code it was started with. With another code (the
   * person restored somebody's backup, or their own older one) a new folder is started
   * beside it; the one that is there stays whole for the code it has.
   */
  async ownSet() {
    const first = this.set;
    for (let n = 0; ; n++) {
      this.set = n ? `${first} ${this.keys.id.slice(0, 6)}${n > 1 ? `-${n}` : ''}` : first;
      const names = (await this.store.list(this.set)).map((o) => o.name);
      const whose = names.includes('about.json') ? await this.whose() : null;
      if (whose === this.keys.id) return;
      if (whose) continue;
      // Nothing that says whose: ours when it is empty, or when something in it opens.
      const snaps = names.filter((x) => snapTime(x) !== null).sort().reverse();
      let ours = !snaps.length;
      for (const s of snaps) if (!ours) ours = !!(await this.opened(s));
      if (!ours) continue;
      await this.write('about.json', this.about());
      return;
    }
  }

  /** The key about.json names; null when it cannot be understood. */
  async whose() {
    const b = await this.store.get(this.set, 'about.json').catch(notWritten);
    try {
      const a = JSON.parse(b4a.toString(b));
      if (Number.isInteger(a.hatch) && typeof a.key === 'string') return a.hatch > FORMAT ? 'newer' : a.key;
    } catch {}
    return null;
  }

  /** A snapshot read from the folder and opened with the code in use, or null when it does not open. */
  async opened(name) {
    const box = await this.store.get(this.set, name).catch(notWritten);
    try {
      return JSON.parse(b4a.toString(open(this.keys, name, box)));
    } catch {
      return null;
    }
  }

  /** The backup `name` is there as somebody would find it: the folder's code, the list opens, every pack it needs has its size. */
  async good(name) {
    if ((await this.whose()) !== this.keys.id) return false;
    const snap = await this.opened(name);
    if (!snap) return false;
    const there = new Map((await this.store.list(this.set)).map((o) => [o.name, o.size]));
    return Object.entries(snap.packs).every(([n, p]) => sized(there, n, p.size));
  }

  know(name, p) {
    this.packs.set(name, p);
    for (const [id] of p.chunks) this.chunks.set(id, name);
  }

  // ---- what is there already ----

  /** Packs of the last backup, and of a run that was cut short, that are still in the folder and worth keeping. */
  async known() {
    const there = new Map((await this.store.list(this.set)).map((o) => [o.name, o.size]));
    const ok = (name, p) => sized(there, name, p.size);
    const live = new Set((this.last?.files ?? []).flatMap((f) => f.chunks));
    const old = Object.entries(this.last?.packs ?? {}).filter(([n, p]) => ok(n, p));
    const raw = (p) => p.chunks.reduce((n, [, len]) => n + len, 0);
    // A pack that is mostly old versions, or one of many small ones, is written anew: its pieces count as not there.
    const small = old.filter(([, p]) => raw(p) < PACK / 4);
    const tidy = new Set(small.length > 20 ? small.map(([n]) => n) : []);
    for (const [n, p] of old) if (p.chunks.reduce((s, [id, len]) => s + (live.has(id) ? len : 0), 0) < raw(p) * 0.4) tidy.add(n);
    const read = this.last?.read ?? {};
    const bad = new Set();
    const again = old.filter(([n]) => !tidy.has(n)).sort(([a], [b]) => (read[a] ?? 0) - (read[b] ?? 0)).slice(0, RECHECK);
    for (const [n, p] of again) {
      if (await this.same(n, p.hash)) read[n] = this.now();
      else bad.add(n);
    }
    this.read = read;
    for (const [n, p] of old) if (!bad.has(n)) tidy.has(n) ? this.spare.set(n, p) : this.know(n, p);
    let lines = [];
    try {
      lines = fs.readFileSync(path.join(this.stateDir, 'pending.jsonl'), 'utf-8').split('\n');
    } catch {}
    for (const line of lines) {
      try {
        const p = JSON.parse(line);
        if (p.key === this.keys.id && p.set === this.set && p.place === this.place && ok(p.name, p)) this.know(p.name, { size: p.size, hash: p.hash, chunks: p.chunks });
      } catch {}
    }
    this.there = there;
    this.count = countOf([...there.keys()]) + 1;
  }

  async same(name, want) {
    let back;
    try {
      back = await this.store.get(this.set, name);
    } catch (err) {
      if (err?.code === 'NO_PLACE') throw err;
      return false;
    }
    return !!back && hex(hash([back])) === want;
  }

  // ---- reading the phone ----

  /** The records and files of the data engine, written out; files that are in the last backup are not written out again. */
  async exported(all) {
    const had = new Map();
    if (!all) for (const f of this.last?.files ?? []) if (f.place === 'data' && f.rel.startsWith('files/') && f.chunks.every((c) => this.once || this.chunks.has(c))) had.set(f.rel.slice(6), f);
    const { files } = await this.exportData([...had.keys()]);
    const out = walk('data', this.places.data);
    const there = new Set(out.map((f) => f.rel));
    for (const id of files) if (!there.has(`files/${id}`) && had.has(id)) out.push(had.get(id));
    return out;
  }

  async list(all = false) {
    const hatch = walk('hatch', this.places.hatch);
    if (!fs.existsSync(path.join(this.places.hatch, 'apps'))) throw new BackupError('UNREADABLE', 'the apps folder is not there');
    this.apps = summary(this.places);
    // Home alone makes one: none at all is a folder that is not what it was, not a person without apps.
    if (!this.apps.length && this.prior?.apps) throw new BackupError('EMPTY');
    const priv = walk('priv', this.places.priv);
    const stores = ownStores(priv);
    this.apart = [...stores].map((id) => this.apps.find((a) => a.id === id)?.name ?? id).sort();
    return [...hatch, ...priv.filter((f) => !inOwnStore(stores, f)), ...(await this.exported(all))];
  }

  /** The pieces of one file, added to a pack where they are not in one. Reads what the file was when it was opened: a log may grow meanwhile. */
  async readOne(f) {
    const fd = fs.openSync(path.join(this.places[f.place], f.rel), 'r');
    try {
      const st = fs.fstatSync(fd);
      const ids = [];
      let buf = b4a.alloc(0);
      let at = 0;
      const more = () => {
        const b = b4a.alloc(Math.min(READ, st.size - at));
        const n = b.length ? fs.readSync(fd, b, 0, b.length, at) : 0;
        if (n < b.length && n === 0) throw new BackupError('CHANGED');
        at += n;
        buf = buf.length ? b4a.concat([buf, b.subarray(0, n)]) : b.subarray(0, n);
      };
      while (at < st.size || buf.length) {
        if (!buf.length) more();
        let n = st.size <= WHOLE ? (at < st.size ? 0 : buf.length) : cut(buf, at >= st.size);
        if (!n) {
          more();
          continue;
        }
        ids.push(await this.piece(buf.subarray(0, n)));
        buf = buf.subarray(n);
      }
      return { size: st.size, mtime: Math.floor(st.mtimeMs), real: st.mtimeMs, chunks: ids };
    } finally {
      fs.closeSync(fd);
    }
  }

  /** The file as it was in the last backup, when nothing about it changed and its pieces are still there. */
  asBefore(f, old) {
    return !!old && old.size === f.size && old.mtime === f.mtime && this.has(old);
  }

  has(old) {
    return !!old && old.chunks.every((c) => this.chunks.has(c));
  }

  /** The last versions of files that cannot be read now, when all their pieces are still there, also in a pack that was on its way out. */
  async canKeep(olds) {
    const need = new Set(olds.flatMap((o) => o.chunks).filter((c) => !this.chunks.has(c)));
    const from = [...this.spare].filter(([, p]) => p.chunks.some(([id]) => need.has(id)));
    for (const [n, p] of from) {
      if (!(await this.same(n, p.hash))) continue;
      this.spare.delete(n);
      this.know(n, p);
    }
    return olds.every((o) => this.has(o));
  }

  /** What the snapshot says of a file that was just read. One changed just now may change again without its time showing it. */
  entry(f, r) {
    return { place: f.place, rel: f.rel, size: r.size, mtime: f.place !== 'data' && r.mtime > this.started - 2000 ? -1 : r.mtime, chunks: r.chunks };
  }

  /** One file for the snapshot, or null when it is gone. One that cannot be read keeps its last version. */
  async readFile(f, old) {
    if (this.asBefore(f, old)) return old;
    try {
      return this.entry(f, await this.readOne(f));
    } catch (err) {
      if (err instanceof BackupError && err.code !== 'CHANGED') throw err;
      if (err?.code === 'ENOENT') return null; // deleted since the list was made
      const kept = !!old && (await this.canKeep([old]));
      (kept ? this.older : this.missing).add(keyOf(f));
      return kept ? old : null;
    }
  }

  /**
   * The version history. Names (HEAD, branches) are read first and the objects listed
   * after: a change saved meanwhile only adds objects. When git tidied its objects up
   * while they were read, all of it is read again.
   */
  async readHistory(before) {
    for (let n = 1; ; n++) {
      const all = () => walk('hatch', this.places.hatch, HISTORY);
      const isObject = (f) => f.rel.startsWith(`${HISTORY}/objects/`);
      const out = [];
      let gone = false;
      for (const f of all().filter((x) => !isObject(x))) out.push(await this.readFile(f, before.get(keyOf(f))));
      for (const f of all().filter(isObject)) {
        const r = await this.readFile(f, before.get(keyOf(f)));
        gone ||= !r;
        out.push(r);
      }
      if (gone && n === TRIES) this.missing.add(`hatch/${HISTORY}`);
      if (!gone || n === TRIES) return out.filter(Boolean);
    }
  }

  /** What the phone has of a private file and the ones that go with it, right now: when this changed while they were read, the copy may be torn. */
  stamp(group) {
    const base = groupOf(group[0]).slice('priv/'.length);
    return [...new Set([...group.map((f) => f.rel), base, ...SIDECARS.map((s) => base + s)])]
      .sort()
      .map((rel) => {
        try {
          const st = fs.statSync(path.join(this.places.priv, rel));
          return `${rel} ${st.size} ${st.mtimeMs}`;
        } catch (err) {
          return `${rel} ${err?.code}`;
        }
      })
      .join('\n');
  }

  /**
   * A private file, with its log when it is a database. They are written while Hatch
   * runs, so they are read again when anything about them changed meanwhile. One that
   * never holds still, or cannot be read, stays as it was in the last backup, or is
   * left out: never a copy that may be torn.
   */
  async readPrivate(group, old) {
    if (old.length === group.length && group.every((f) => this.asBefore(f, old.find((o) => o.rel === f.rel)))) return old;
    const base = groupOf(group[0]).slice('priv/'.length);
    for (let n = 1; n <= TRIES; n++) {
      if (n > 1) await sleep(300);
      const before = this.stamp(group);
      const out = [];
      try {
        // Its log may have come or gone since the list was made.
        for (const rel of new Set([...group.map((f) => f.rel), base, ...SIDECARS.map((s) => base + s)])) {
          const f = { place: 'priv', rel };
          try {
            if (!belongs('priv', rel) || !fs.lstatSync(path.join(this.places.priv, rel)).isFile()) continue;
            out.push(this.entry(f, await this.readOne(f)));
          } catch (err) {
            if (err?.code !== 'ENOENT') throw err;
          }
        }
      } catch (err) {
        if (err instanceof BackupError && err.code !== 'CHANGED') throw err;
        continue;
      }
      if (this.stamp(group) === before) return out;
    }
    const kept = old.length > 0 && (await this.canKeep(old));
    for (const f of kept ? old : group) (kept ? this.older : this.missing).add(keyOf(f));
    return kept ? old : [];
  }

  // ---- writing ----

  async piece(bytes) {
    const id = chunkId(this.keys, bytes);
    if (this.chunks.has(id)) return id;
    this.chunks.set(id, null);
    this.open.push([id, b4a.from(bytes)]);
    this.openSize += bytes.length;
    if (this.openSize >= PACK) await this.flush();
    return id;
  }

  async flush() {
    if (!this.open.length) return;
    const list = this.open;
    this.open = [];
    this.openSize = 0;
    const name = `p-${randomId(12)}`;
    const box = seal(this.keys, name, b4a.concat(list.map(([, b]) => b)));
    const p = { size: box.length, hash: hex(hash([box])), chunks: list.map(([id, b]) => [id, b.length]) };
    await this.write(name, box, p.hash);
    if (!this.once) fs.appendFileSync(path.join(this.stateDir, 'pending.jsonl'), JSON.stringify({ key: this.keys.id, set: this.set, place: this.place, name, ...p }) + '\n');
    this.know(name, p);
    this.tell({ type: 'backup', wrote: this.wrote });
  }

  /** Writes one object and reads it back. One more try, under the same name, before it counts as a folder that cannot be written to. */
  async write(name, bytes, want = hex(hash([bytes]))) {
    if (this.once) {
      await this.once.put(name, bytes).catch(notWritten);
    } else {
      for (let n = 1; ; n++) {
        await this.store.put(this.set, name, bytes).catch(notWritten);
        if (await this.same(name, want)) break;
        await this.store.del(this.set, name).catch(() => {});
        if (n === 2) throw new BackupError('NOT_WRITTEN', `${name} came back different`);
      }
      if (this.read && name.startsWith('p-')) this.read[name] = this.now();
    }
    this.wrote += bytes.length;
  }

  // ---- a run ----

  about() {
    return b4a.from(JSON.stringify({ hatch: FORMAT, key: this.keys.id, phone: this.phone }));
  }

  /** Every file read and every new piece written; resolves the snapshot, sealed but not written. */
  async gather(list) {
    const before = new Map((this.last?.files ?? []).map((f) => [keyOf(f), f]));
    const files = [];
    const reused = new Set(list.filter((f) => f.chunks));
    files.push(...reused);
    const history = (f) => f.place === 'hatch' && f.rel.startsWith(`${HISTORY}/`);
    files.push(...(await this.readHistory(before)));
    const was = new Map(groups(this.last?.files ?? []).map((g) => [groupOf(g[0]), g]));
    for (const g of groups(list.filter((f) => !reused.has(f) && !history(f)))) {
      if (g[0].place === 'priv') files.push(...(await this.readPrivate(g, was.get(groupOf(g[0])) ?? [])));
      else files.push(...(await Promise.all(g.map((f) => this.readFile(f, before.get(keyOf(f)))))).filter(Boolean));
    }
    await this.flush();
    const used = new Set(files.flatMap((f) => f.chunks));
    const packs = {};
    for (const [n, p] of this.packs) if (p.chunks.some(([id]) => used.has(id) && this.chunks.get(id) === n)) packs[n] = p;
    const snap = { v: FORMAT, at: this.started, phone: this.phone, hatch: this.version ?? null, apps: this.apps, files, packs };
    return { snap, name: snapName(this.count, this.started) };
  }

  unchanged(list) {
    const before = new Map((this.last?.files ?? []).map((f) => [keyOf(f), f]));
    return before.size === list.length && list.every((f) => {
      const o = before.get(keyOf(f));
      return o && (o === f || (o.size === f.size && o.mtime === f.mtime)) && (this.once || o.chunks.every((c) => this.chunks.has(c)));
    });
  }

  done(extra) {
    fs.rmSync(path.join(this.places.data, 'files'), { recursive: true, force: true });
    return { at: this.started, wrote: this.wrote, missing: [...this.missing], older: [...this.older], apart: this.apart, checked: this.checked ?? null, ...extra };
  }

  /** Since when every pack of the backup was read back at least once. */
  checkedPacks(packs) {
    this.checked = Math.min(this.started, ...Object.keys(packs).map((n) => this.read[n] ?? 0)) || null;
  }

  async toFolder() {
    this.started = this.now();
    fs.mkdirSync(this.stateDir, { recursive: true });
    await this.ownSet();
    this.remember();
    await this.known();
    const list = await this.list();
    if (this.last && this.there.has(this.last.name) && this.unchanged(list) && (await this.good(this.last.name))) {
      this.noted(this.last.name, { files: this.last.files, packs: this.last.packs, read: this.read });
      this.checkedPacks(this.last.packs);
      return this.done({ unchanged: true });
    }
    const { snap, name } = await this.gather(list);
    const box = seal(this.keys, name, b4a.from(JSON.stringify(snap)));
    await this.write(name, box);
    if (!(await this.good(name))) throw new BackupError('NOT_WRITTEN', 'the backup does not open');
    this.noted(name, { files: snap.files, packs: snap.packs, read: Object.fromEntries(Object.keys(snap.packs).map((n) => [n, this.read[n] ?? 0])) });
    fs.rmSync(path.join(this.stateDir, 'pending.jsonl'), { force: true });
    this.checkedPacks(snap.packs);
    // The backup is made. Tidying up may fail without taking anything from it.
    const tidied = await this.tidy(name, snap).then(() => true, () => false);
    return this.done({ files: snap.files.length, tidied });
  }

  /**
   * Old snapshots go by their age, and then every pack that none of the ones left needs.
   * One that does not open is not kept instead of one that does, and is not deleted for
   * it either: it goes when it is old. Until then no pack goes, for it may need any.
   */
  async tidy(newest, snap) {
    const names = (await this.store.list(this.set)).map((o) => o.name);
    const snaps = names.filter((n) => snapTime(n) !== null);
    const need = new Set(Object.keys(snap.packs));
    const good = new Set([newest]);
    const shut = new Set();
    let stay;
    for (;;) {
      stay = new Set([...keep(snaps), ...keep(snaps.filter((n) => !shut.has(n))), newest]);
      const next = [...stay].find((n) => !good.has(n) && !shut.has(n));
      if (!next) break;
      const s = await this.opened(next);
      (s ? good : shut).add(next);
      for (const p of Object.keys(s?.packs ?? {})) need.add(p);
    }
    for (const n of snaps) if (!stay.has(n)) await this.store.del(this.set, n);
    if (shut.size) return;
    for (const n of names) if (n.startsWith('p-') && !need.has(n)) await this.store.del(this.set, n);
  }

  /** What one of the two files is worth: 3 a backup that opens with the code in use (and when it was made), 2 one with another code, 1 a broken one, 0 none. */
  async worth(files, i) {
    let key = null;
    let snap = null;
    try {
      if ((await files.size(i)) === 0) return { n: 0 };
      const end = await readFile(files.read(i), async (n, bytes) => {
        if (n === 'about.json') key = JSON.parse(b4a.toString(bytes)).key;
        else if (snapTime(n) !== null && key === this.keys.id) snap = { name: n, ...JSON.parse(b4a.toString(open(this.keys, n, bytes))) };
      });
      return snap ? { n: 3, at: snap.at, name: snap.name, end } : { n: key ? 2 : 1 };
    } catch (err) {
      if (err?.code === 'NO_PLACE') throw err;
      return { n: err?.code === 'NOT_ONE' ? 0 : err?.code === 'NEWER' ? 2 : 1 };
    }
  }

  /** Whether the file is the size it was, or where that is not told, still starts as a backup with this code. Cheap: for the nights between full checks. */
  async glance(files, i, size) {
    const is = await files.size(i);
    if (is !== null) return is === size;
    let key = null;
    const enough = new Error('enough');
    await readFile(files.read(i), async (n, bytes) => {
      if (n === 'about.json') key = JSON.parse(b4a.toString(bytes)).key;
      throw enough;
    }).catch((err) => {
      if (err?.code === 'NO_PLACE') throw err;
    });
    return key === this.keys.id;
  }

  /**
   * One of the two files (stores.js), whole each time: nothing before it is needed to
   * read it, and the other one stays as it was. The last one is looked at first: the other
   * file is only written over while this one is there. It is read from start to end when it
   * was written and once a week (FULL); on other nights its size has to do.
   */
  async toFile(files) {
    this.started = this.now();
    fs.mkdirSync(this.stateDir, { recursive: true });
    this.once = true; // unchanged() asks about files only
    this.remember();
    const waiting = path.join(this.stateDir, 'written.json');
    let read = false;
    // Written to the end, but the run was stopped before all of it was read back: only that is left to do.
    const half = readJson(waiting);
    if (half && half.key === this.keys.id && half.set === this.set && half.place === this.place) {
      const w = await this.worth(files, half.file);
      if (w.n === 3 && w.end === half.end) {
        this.last = { ...half, checked: this.started };
        writeJson(path.join(this.stateDir, 'last.json'), this.last);
        read = true;
      }
    }
    fs.rmSync(waiting, { force: true });
    const known = [];
    let good = read;
    if (this.last && !read) {
      const ago = this.started - (this.last.checked ?? 0);
      good = ago >= 0 && ago < FULL && (await this.glance(files, this.last.file, this.last.size));
      if (!good) {
        const w = await this.worth(files, this.last.file);
        good = w.n === 3 && w.name === this.last.name;
        if (good) this.last.checked = this.started;
      }
    }
    if (good) known.push(this.last.name);
    else this.last = null;
    const list = await this.list();
    if (good && this.unchanged(list)) {
      this.checked = this.last.checked;
      writeJson(path.join(this.stateDir, 'last.json'), this.last);
      return this.done({ unchanged: true });
    }
    let file;
    if (good) file = this.last.file === 0 ? 1 : 0;
    else {
      const [a, b] = [await this.worth(files, 0), await this.worth(files, 1)];
      for (const w of [a, b]) if (w.name) known.push(w.name);
      file = b.n < a.n || (b.n === 3 && a.n === 3 && countOf([b.name]) < countOf([a.name])) ? 1 : 0;
    }
    this.count = countOf(known) + 1;
    const all = await this.list(true);
    await files.begin(file);
    this.once = new FileWriter((b) => files.write(b));
    let end;
    let made;
    try {
      await this.once.put('about.json', this.about());
      made = await this.gather(all);
      await this.once.put(made.name, seal(this.keys, made.name, b4a.from(JSON.stringify(made.snap))));
      end = await this.once.end();
    } finally {
      await files.end();
    }
    const last = { key: this.keys.id, set: this.set, place: this.place, name: made.name, apps: this.apps.length, file, size: this.once.size, end, files: made.snap.files, packs: {} };
    writeJson(waiting, last);
    const back = await this.worth(files, file);
    if (back.n !== 3 || back.end !== end) throw new BackupError('NOT_WRITTEN', 'the file came back different');
    this.checked = this.now();
    writeJson(path.join(this.stateDir, 'last.json'), { ...last, checked: this.checked });
    fs.rmSync(waiting, { force: true });
    return this.done({ files: made.snap.files.length });
  }
}

/**
 * One backup into the picked folder.
 * @param {object} o
 * @param {object} o.store      stores.js
 * @param {string} o.set        this phone's folder in it
 * @param {string} o.place      which place the person picked: what was remembered of another one does not count
 * @param {object} o.keys       keysOf(code)
 * @param {{hatch:string,priv:string,data:string}} o.places
 * @param {string} o.dir        where this phone remembers what it wrote (private)
 * @param {(have:string[])=>Promise<{files:string[]}>} o.exportData   writes places.data (../carry.js)
 * @param {string} o.phone      the phone's name, for the person
 */
export const backupToFolder = (o) => new Run(o).toFolder();

/** One backup into one of two files. `files`: size(i), begin(i), write(bytes), end(), read(i) (an async iterable). */
export const backupToFile = ({ files, ...o }) => new Run({ set: 'file', ...o }).toFile(files);
