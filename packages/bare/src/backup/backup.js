// Making a backup (SPEC 13). Everything here is the same on the phone and in tests:
// the store, the three places and the export are handed in.
//
// In the folder the person picked, each phone has a folder of its own ("set"):
//   about.json          {"hatch": 1, "key": <which code>, "phone": name}   not sealed
//   p-<id>              a pack: pieces of files, about 2 MB, sealed (seal.js)
//   s-<UTC time>-<id>   a snapshot: every file at one time and the pieces it is made of, sealed
// A run writes only pieces that are not in a pack yet, reads each pack back, and
// writes the snapshot last. Until that is there and read back too, the backup before
// it is the newest one, whole and untouched. Nothing is ever written over or renamed.
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import { BackupError, seal, open, hash, hex, chunkId, cut, randomId, WHOLE } from './seal.js';
import { walk, groups, HISTORY } from './sources.js';
import { FileWriter, readFile } from './stores.js';

export const FORMAT = 1;
const PACK = 2 * 1024 * 1024;
const READ = 1 * 1024 * 1024;
const TRIES = 3;
/** Packs read back again each run, longest unread first, so a folder that loses data is found out while the phone still has it. */
const RECHECK = 2;
const DAY = 86400000;

const snapName = (at) => `s-${new Date(at).toISOString().replace(/[-:]/g, '').slice(0, 15)}-${randomId(3)}`;
export const snapTime = (name) => {
  const m = /^s-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)-[0-9a-f]{6}$/.exec(name);
  return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : null;
};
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
  fs.writeFileSync(f + '.tmp', JSON.stringify(v));
  fs.renameSync(f + '.tmp', f);
}

/** Which snapshots stay: the newest 3, and the newest of each of the 4 weeks before. */
export function keep(names, now) {
  const all = names.filter((n) => snapTime(n) !== null).sort().reverse();
  const out = new Set(all.slice(0, 3));
  for (let w = 0; w < 4; w++) {
    const one = all.find((n) => now - snapTime(n) >= w * 7 * DAY && now - snapTime(n) < (w + 1) * 7 * DAY);
    if (one) out.add(one);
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
    this.chunks = new Map(); // id -> pack name, null while it waits in `open`
    this.open = [];
    this.openSize = 0;
    this.wrote = 0;
    this.left = []; // files that could not be read
    this.stateDir = this.dir;
    this.last = readJson(path.join(this.dir, 'last.json'));
    if (this.last && (this.last.key !== this.keys.id || this.last.set !== this.set)) this.last = null;
  }

  know(name, p) {
    this.packs.set(name, p);
    for (const [id] of p.chunks) this.chunks.set(id, name);
  }

  // ---- what is there already ----

  /** Packs of the last backup, and of a run that was cut short, that are still in the folder and worth keeping. */
  async known() {
    const there = new Map((await this.store.list(this.set)).map((o) => [o.name, o.size]));
    const ok = (name, p) => there.get(name) === p.size;
    const live = new Set((this.last?.files ?? []).flatMap((f) => f.chunks));
    const old = Object.entries(this.last?.packs ?? {}).filter(([n, p]) => ok(n, p));
    const raw = (p) => p.chunks.reduce((n, [, len]) => n + len, 0);
    // A pack that is mostly old versions, or one of many small ones, is written anew: its pieces count as not there.
    const small = old.filter(([, p]) => raw(p) < PACK / 4);
    const tidy = new Set(small.length > 20 ? small.map(([n]) => n) : []);
    for (const [n, p] of old) if (p.chunks.reduce((s, [id, len]) => s + (live.has(id) ? len : 0), 0) < raw(p) * 0.4) tidy.add(n);
    const read = this.last?.read ?? {};
    const again = old.filter(([n]) => !tidy.has(n)).sort(([a], [b]) => (read[a] ?? 0) - (read[b] ?? 0)).slice(0, RECHECK);
    for (const [n, p] of again) {
      if (await this.same(n, p.hash)) read[n] = this.now();
      else tidy.add(n);
    }
    this.read = read;
    for (const [n, p] of old) if (!tidy.has(n)) this.know(n, p);
    let lines = [];
    try {
      lines = fs.readFileSync(path.join(this.stateDir, 'pending.jsonl'), 'utf-8').split('\n');
    } catch {}
    for (const line of lines) {
      try {
        const p = JSON.parse(line);
        if (p.key === this.keys.id && p.set === this.set && ok(p.name, p)) this.know(p.name, { size: p.size, hash: p.hash, chunks: p.chunks });
      } catch {}
    }
    this.there = there;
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
    return [...walk('hatch', this.places.hatch), ...walk('priv', this.places.priv), ...(await this.exported(all))];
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
      return { size: st.size, mtime: Math.floor(st.mtimeMs), chunks: ids };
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

  /** One file for the snapshot, or null when it is gone. One that cannot be read keeps its last version. */
  async readFile(f, old) {
    if (this.asBefore(f, old)) return old;
    try {
      const r = await this.readOne(f);
      // A file changed just now may change again without its time showing it.
      return { place: f.place, rel: f.rel, size: r.size, mtime: f.place !== 'data' && r.mtime > this.started - 2000 ? -1 : r.mtime, chunks: r.chunks };
    } catch (err) {
      if (err instanceof BackupError && err.code !== 'CHANGED') throw err;
      if (err?.code === 'ENOENT') return null; // deleted since the list was made
      this.left.push(keyOf(f));
      return this.has(old) ? old : null;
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
      if (!gone || n === TRIES) return out.filter(Boolean);
    }
  }

  /** Files that must fit together are read again when one of them changed meanwhile. */
  async readGroup(group, before) {
    const old = group.map((f) => before.get(keyOf(f)));
    if (group.every((f, i) => this.asBefore(f, old[i]))) return old;
    const together = group.length > 1 && group[0].place === 'priv';
    for (let n = 1; ; n++) {
      const out = [];
      for (const [i, f] of group.entries()) {
        const r = await this.readFile(f, old[i]);
        if (r) out.push(r);
      }
      if (!together) return out;
      const moved = group.some((f, i) => {
        try {
          const st = fs.statSync(path.join(this.places[f.place], f.rel));
          return !out[i] || st.size !== out[i].size || (out[i].mtime !== -1 && Math.floor(st.mtimeMs) !== out[i].mtime);
        } catch {
          return true;
        }
      });
      if (!moved) return out;
      if (n < TRIES) {
        await sleep(300);
        continue;
      }
      // Always busy: the version of the last backup, which fits together, is worth more than one that may not.
      this.left.push(keyOf(group[0]));
      return old.every((o) => this.has(o)) ? old : out;
    }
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
    if (!this.once) fs.appendFileSync(path.join(this.stateDir, 'pending.jsonl'), JSON.stringify({ key: this.keys.id, set: this.set, name, ...p }) + '\n');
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
    for (const g of groups(list.filter((f) => !reused.has(f) && !history(f)))) files.push(...(await this.readGroup(g, before)));
    await this.flush();
    const used = new Set(files.flatMap((f) => f.chunks));
    const packs = {};
    for (const [n, p] of this.packs) if (p.chunks.some(([id]) => used.has(id) && this.chunks.get(id) === n)) packs[n] = p;
    const snap = { v: FORMAT, at: this.started, phone: this.phone, hatch: this.version ?? null, apps: summary(this.places), files, packs };
    return { snap, name: snapName(this.started) };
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
    return { at: this.started, wrote: this.wrote, left: this.left, ...extra };
  }

  async toFolder() {
    this.started = this.now();
    fs.mkdirSync(this.stateDir, { recursive: true });
    await this.known();
    if (!this.there.has('about.json')) await this.write('about.json', this.about());
    const list = await this.list();
    if (this.last && this.there.has(this.last.name) && this.unchanged(list)) {
      writeJson(path.join(this.stateDir, 'last.json'), { ...this.last, read: this.read });
      return this.done({ unchanged: true });
    }
    const { snap, name } = await this.gather(list);
    const box = seal(this.keys, name, b4a.from(JSON.stringify(snap)));
    await this.write(name, box);
    writeJson(path.join(this.stateDir, 'last.json'), { key: this.keys.id, set: this.set, name, files: snap.files, packs: snap.packs, read: Object.fromEntries(Object.keys(snap.packs).map((n) => [n, this.read[n] ?? 0])) });
    fs.rmSync(path.join(this.stateDir, 'pending.jsonl'), { force: true });
    // The backup is made. Tidying up may fail without taking anything from it.
    const tidied = await this.tidy(name, snap).then(() => true, () => false);
    return this.done({ files: snap.files.length, tidied });
  }

  /** Old snapshots go, and then every pack that none of the ones left needs. */
  async tidy(newest, snap) {
    const names = (await this.store.list(this.set)).map((o) => o.name);
    const snaps = names.filter((n) => snapTime(n) !== null);
    const stay = keep(snaps, this.started).add(newest);
    const need = new Set(Object.keys(snap.packs));
    const drop = snaps.filter((n) => !stay.has(n));
    for (const n of stay) {
      if (n === newest || !snaps.includes(n)) continue;
      const box = await this.store.get(this.set, n);
      try {
        for (const p of Object.keys(JSON.parse(b4a.toString(open(this.keys, n, box))).packs)) need.add(p);
      } catch {
        drop.push(n); // nothing opens it any more
      }
    }
    for (const n of drop) await this.store.del(this.set, n);
    for (const n of names) if (n.startsWith('p-') && !need.has(n)) await this.store.del(this.set, n);
  }

  /** One of the two files (stores.js), whole each time: nothing before it is needed to read it, and the other one stays as it was. */
  async toFile(files) {
    this.started = this.now();
    fs.mkdirSync(this.stateDir, { recursive: true });
    this.once = true; // unchanged() asks about files only
    const size = this.last ? await files.size(this.last.file).catch(() => 0) : 0;
    if (this.last && (size === null || size === this.last.size) && this.unchanged(await this.list())) return this.done({ unchanged: true });
    const file = this.last?.file === 0 ? 1 : 0;
    await files.begin(file);
    this.once = new FileWriter((b) => files.write(b));
    let end;
    let made;
    try {
      await this.once.put('about.json', this.about());
      made = await this.gather(await this.list(true));
      await this.once.put(made.name, seal(this.keys, made.name, b4a.from(JSON.stringify(made.snap))));
      end = await this.once.end();
    } finally {
      await files.end();
    }
    const back = await readFile(files.read(file), async (n, bytes) => {
      if (n === made.name) open(this.keys, n, bytes);
    }).catch((err) => {
      throw err?.code === 'NO_PLACE' ? err : new BackupError('NOT_WRITTEN', String(err?.message));
    });
    if (back !== end) throw new BackupError('NOT_WRITTEN', 'the file came back different');
    writeJson(path.join(this.stateDir, 'last.json'), { key: this.keys.id, set: this.set, name: made.name, file, size: this.once.size, files: made.snap.files, packs: {} });
    return this.done({ files: made.snap.files.length });
  }
}

/**
 * One backup into the picked folder.
 * @param {object} o
 * @param {object} o.store      stores.js
 * @param {string} o.set        this phone's folder in it
 * @param {object} o.keys       keysOf(code)
 * @param {{hatch:string,priv:string,data:string}} o.places
 * @param {string} o.dir        where this phone remembers what it wrote (private)
 * @param {(have:string[])=>Promise<{files:string[]}>} o.exportData   writes places.data (../carry.js)
 * @param {string} o.phone      the phone's name, for the person
 */
export const backupToFolder = (o) => new Run(o).toFolder();

/** One backup into one of two files. `files`: size(i), begin(i), write(bytes), end(), read(i) (an async iterable). */
export const backupToFile = ({ files, ...o }) => new Run({ set: 'file', ...o }).toFile(files);
