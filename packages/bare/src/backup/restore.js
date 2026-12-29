// Putting a backup back (SPEC 13): all of it or nothing.
//
//   look()     which backups there are, and what is in the newest
//   prepare()  fetches everything into folders next to the real ones, checks every
//              byte of it, makes a fresh data store from the records, and only then
//              writes the plan (files/hatch/restore.json). Nothing of the phone has changed.
//   finish()   run by RestoreActivity, while nothing else of Hatch runs: moves what is
//              there aside and the new in. Only renames. Cut short, the next go goes on,
//              the counting of files too (Counted).
//              It first proves that it can, and that everything it is about to put in place
//              is still there and whole; when not, nothing has changed. When a move
//              fails halfway it goes back to where it came from. Only when neither way can be
//              finished does the plan stay `moving`, and Backup.kt shows a screen about it.
//   undo()     the same moves back, while what was there is still kept.
//   sweep()    deletes a restore's workings, later and in the background: finish()
//              only renames, so nobody waits for a folder to be deleted.
//   forget()   deletes what restores moved aside: each copy after KEPT, or all when the person says so.
//
// Whatever a restore moves out of the way, taking one back included, goes to a folder of its
// own and stays there for KEPT. Nothing is deleted while an app is missing that should be there.
// A second restore while the first can still be taken back keeps the first one's: "before" is
// how the phone was before any of them.
//
// Both places are ones other apps can delete from (a cleaner, a file manager), so the plan
// says what each thing holds, and what is gone is told by name (`lost`).
//
// What a backup says is checked like anything from outside: only files a backup
// would hold (sources.js), answers to "may this app" never come back, and an app that
// came from someone else on this phone stays someone else's whatever the backup says.
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import { BackupError, open, chunkId, randomId } from './seal.js';
import { FORMAT, snapTime, readJson, writeJson } from './backup.js';
import { belongs, CLEARED, HATCH_NAMES, HATCH_TOP, PRIV_TOP, NOT_APPS, HISTORY, ownStores, inOwnStore } from './sources.js';

export const PLAN = 'hatch/restore.json';
const STAGE = { hatch: '.restore', priv: 'hatch/restoring' };
const ASIDE = { hatch: '.before-restore', priv: 'hatch/before-restore' };
const SPARE = 64 * 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const at = (places, place, dir, rel = '') => path.join(places[place], dir, rel);

/** What about.json of a set says; NEWER when this Hatch cannot read it. */
export async function about(store, set) {
  let a;
  try {
    a = JSON.parse(b4a.toString(await store.get(set, 'about.json')));
  } catch (err) {
    throw err?.code === 'NO_PLACE' ? err : new BackupError('NOT_ONE');
  }
  if (!Number.isInteger(a?.hatch) || typeof a.key !== 'string') throw new BackupError('NOT_ONE');
  if (a.hatch > FORMAT) throw new BackupError('NEWER');
  return { key: a.key, phone: String(a.phone ?? '').slice(0, 60) };
}

/** Every phone's backups in the place, newest first: {set, phone, key, at, snaps}. No code needed. */
export async function sets(store) {
  const out = [];
  let newer = false;
  for (const set of await store.list()) {
    try {
      const a = await about(store, set);
      const snaps = (await store.list(set)).map((o) => o.name).filter((n) => snapTime(n) !== null).sort().reverse();
      if (snaps.length) out.push({ set, ...a, at: snapTime(snaps[0]), snaps });
    } catch (err) {
      if (err?.code === 'NEWER') newer = true;
      else if (err?.code !== 'NOT_ONE') throw err;
    }
  }
  if (!out.length) throw new BackupError(newer ? 'NEWER' : 'NOT_ONE');
  return out.sort((a, b) => b.at - a.at);
}

async function snapshot(store, set, keys, name) {
  const snap = JSON.parse(b4a.toString(open(keys, name, await store.get(set, name))));
  if (snap?.v > FORMAT) throw new BackupError('NEWER');
  if (snap?.v !== FORMAT || !Array.isArray(snap.files) || !snap.packs) throw new BackupError('DAMAGED');
  return snap;
}

/** The newest backup of a set that opens with this code: what the person sees before saying yes. */
export async function look({ store, set, keys }) {
  const a = await about(store, set);
  if (a.key !== keys.id) throw new BackupError('WRONG_CODE');
  const names = (await store.list(set)).map((o) => o.name).filter((n) => snapTime(n) !== null).sort().reverse();
  let last = new BackupError('DAMAGED');
  for (const name of names) {
    try {
      const s = await snapshot(store, set, keys, name);
      const size = s.files.reduce((n, f) => n + f.size, 0);
      return { set, name, at: s.at, phone: a.phone, apps: (s.apps ?? []).slice(0, 500), size, older: name !== names[0] };
    } catch (err) {
      if (err?.code !== 'DAMAGED') throw err;
      last = err;
    }
  }
  throw last;
}

/** What of the person's is on this phone already: how many apps that did not come with Hatch, and whether their home screen was ever used. */
export function here(places) {
  const app = (...rel) => entry(path.join(places.hatch, ...rel));
  const apps = names(path.join(places.hatch, 'apps')).filter((id) => ID.test(id) && app('apps', id, 'app.json') && !app('.shipped', id)).length;
  return { apps, used: apps > 0 || app('apps/home/layout.json') !== null };
}

function room(dir, need) {
  const s = fs.statfsSync(dir);
  if (s.bavail * s.bsize < need) throw new BackupError('NO_ROOM', String(need));
}

/**
 * @param {object} o  store, set, name (a snapshot), keys, places {hatch, priv}
 * @param {(dir:string, data:string)=>Promise<object>} o.importData  makes a data store in `dir` from the export in `data` (../carry.js)
 */
export async function prepare({ store, set, name, keys, places, importData, tell = () => {}, free = room }) {
  const plan = path.join(places.priv, PLAN);
  const earlier = readJson(plan);
  if (['in', 'out'].includes(earlier?.step)) throw new BackupError('BUSY');
  uncount(places);
  const stage = { hatch: at(places, 'hatch', STAGE.hatch), priv: at(places, 'priv', STAGE.priv) };
  stage.data = path.join(stage.priv, '.data');
  const clear = () => {
    fs.rmSync(stage.hatch, { recursive: true, force: true });
    fs.rmSync(stage.priv, { recursive: true, force: true });
  };
  clear();
  try {
    const snap = await snapshot(store, set, keys, name);
    const seen = new Set();
    const files = snap.files.filter((f) => {
      const k = `${f.place}/${f.place === 'hatch' ? String(f.rel).toLowerCase() : f.rel}`;
      if (typeof f.rel !== 'string' || !Array.isArray(f.chunks) || !belongs(f.place, f.rel) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // Never a log's keys from another phone (sources.js ownStores), also when the backup has them.
    const stores = ownStores(files);
    if (stores.size) files.splice(0, files.length, ...files.filter((f) => !inOwnStore(stores, f)));
    const need = (which) => files.reduce((n, f) => n + (which(f.place) ? f.size + 4096 : 0), 0);
    fs.mkdirSync(stage.hatch, { recursive: true });
    fs.mkdirSync(stage.data, { recursive: true });
    // Android keeps both places on one disk: everything has to fit, and the records twice (the export and the new store).
    free(stage.priv, need(() => true) + need((p) => p === 'data') + SPARE);
    const lens = await fetch({ store, set, keys, snap, files, stage, tell });
    // Read back from the phone's own storage: what is put in place is what was backed up.
    for (const f of files) verify(keys, path.join(stage[f.place], f.rel), f, lens);
    const report = settle(places, stage);
    report.data = await importData(path.join(stage.priv, 'hatch/groups'), stage.data);
    fs.rmSync(stage.data, { recursive: true, force: true });
    // `before`: the restore before this one, while it can still be taken back.
    writeJson(plan, { v: 1, step: 'in', id: randomId(4), from: { phone: snap.phone, at: snap.at }, moves: moves(places), live: holds(places, 'hatch', 'apps')?.ids ?? [], copies: earlier?.copies, ...(earlier?.step === 'done' ? { before: earlier } : {}) });
    return { at: snap.at, files: files.length, ...report };
  } catch (err) {
    clear();
    throw err;
  }
}

/** Every pack once, each piece written wherever it belongs. */
async function fetch({ store, set, keys, snap, files, stage, tell }) {
  const where = new Map(); // piece -> [[path, offset]]
  const packOf = new Map();
  for (const [name, p] of Object.entries(snap.packs)) for (const [id, len] of p.chunks) if (!packOf.has(id)) packOf.set(id, { name, len });
  for (const f of files) {
    const p = path.join(stage[f.place], f.rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, '');
    let off = 0;
    for (const id of f.chunks) {
      const c = packOf.get(id);
      if (!c) throw new BackupError('DAMAGED', `${f.rel} is not whole`);
      if (!where.has(id)) where.set(id, []);
      where.get(id).push([p, off]);
      off += c.len;
    }
    if (off !== f.size) throw new BackupError('DAMAGED', `${f.rel} is not whole`);
  }
  const wanted = new Set([...where.keys()].map((id) => packOf.get(id).name));
  let n = 0;
  for (const name of wanted) {
    let box;
    try {
      box = await store.get(set, name);
    } catch (err) {
      if (err instanceof BackupError) throw err;
      throw new BackupError('DAMAGED', `${name} is missing`);
    }
    const raw = open(keys, name, box);
    let o = 0;
    for (const [id, len] of snap.packs[name].chunks) {
      const bytes = raw.subarray(o, o + len);
      o += len;
      if (packOf.get(id).name !== name) continue;
      for (const [p, off] of where.get(id) ?? []) {
        const fd = fs.openSync(p, 'r+');
        try {
          fs.writeSync(fd, bytes, 0, bytes.length, off);
        } catch (err) {
          throw err?.code === 'ENOSPC' ? new BackupError('NO_ROOM') : err;
        } finally {
          fs.closeSync(fd);
        }
      }
    }
    tell({ type: 'restore', done: ++n, of: wanted.size });
  }
  return new Map([...where.keys()].map((id) => [id, packOf.get(id).len]));
}

function verify(keys, p, f, lens) {
  const fd = fs.openSync(p, 'r');
  try {
    let off = 0;
    for (const id of f.chunks) {
      const b = b4a.alloc(lens.get(id));
      fs.readSync(fd, b, 0, b.length, off);
      if (chunkId(keys, b) !== id) throw new BackupError('DAMAGED', `${f.rel} came out different`);
      off += b.length;
    }
  } finally {
    fs.closeSync(fd);
  }
  if (f.mtime > 0) fs.utimesSync(p, f.mtime / 1000, f.mtime / 1000);
}

/** Who made each app, the version history and the settings, made right for this phone. */
function settle(places, stage) {
  // Received stays received: from the backup, and from what this phone knows itself.
  const file = (root, n) => path.join(root, 'hatch', n);
  const theirs = readJson(file(stage.priv, 'received.json'), {}) ?? {};
  const mine = readJson(file(places.priv, 'received.json'), {}) ?? {};
  const sent = {};
  // Being tried, and the link it came with, stay too: it is not a kept app because the phone changed.
  const link = (v) => ({ ...(/^[0-9a-f]{16}$/.test(v?.share) ? { share: v.share } : {}), ...(typeof v?.trial?.link === 'string' ? { trial: { link: v.trial.link, version: String(v.trial.version ?? ''), at: Number(v.trial.at) || 0 } } : {}) });
  const entry = (v, id) => (v?.local === true ? { local: true, at: Number(v.at) || 0 } : { name: String(v?.name ?? id).slice(0, 80), from: String(v?.from ?? '').slice(0, 80), at: Number(v?.at) || 0, ...link(v) });
  for (const [id, v] of Object.entries(theirs)) if (ID.test(id)) sent[id] = entry(v, id);
  for (const [id, v] of Object.entries(mine)) if (ID.test(id) && v?.local !== true) sent[id] = entry(v, id);
  const own = readJson(file(stage.priv, 'own-apps.json'), {})?.ids;
  const ids = (Array.isArray(own) ? own : []).filter((id) => typeof id === 'string' && ID.test(id) && !(sent[id] && sent[id].local !== true));
  writeJson(file(stage.priv, 'received.json'), sent);
  // Always written, also when empty: without it the engine would take every app for the person's own.
  writeJson(file(stage.priv, 'own-apps.json'), { v: 1, ids: [...new Set(ids)].sort() });

  // The model and effort come back; what the person allowed Claude does not.
  const engine = path.join(stage.hatch, 'engine.json');
  if (fs.existsSync(engine)) {
    const e = readJson(engine, {}) ?? {};
    writeJson(engine, { ...(typeof e.model === 'string' ? { model: e.model } : {}), ...(typeof e.effort === 'string' ? { effort: e.effort } : {}) });
  }

  arrange(places, stage);

  const git = path.join(stage.hatch, HISTORY);
  const history = fs.existsSync(git) && whole(git);
  if (!history) fs.rmSync(git, { recursive: true, force: true }); // the engine starts a new one
  let apps = 0;
  try {
    for (const id of fs.readdirSync(path.join(stage.hatch, 'apps'))) if (readJson(path.join(stage.hatch, 'apps', id, 'app.json'))) apps++;
  } catch {}
  return { apps, history };
}

/** Android apps come back in their own time (Play Store): home keeps their places this long. */
const APPS_COME = 14 * 86400000;

/** The home screen's arrangement, for a phone that may not have those Android apps and widgets (apps-default/home/layout.ts `waiting`). */
function arrange(places, stage) {
  const rel = 'apps/home/layout.json';
  const l = readJson(path.join(stage.hatch, rel));
  if (!Array.isArray(l?.pages)) return;
  const widgets = (x) => (Array.isArray(x?.pages) ? x.pages : []).flatMap((p) => p?.items ?? []).filter((i) => i?.type === 'widget');
  // A widget is only its number, which Android gave this Hatch on this phone: one this phone does not have is gone.
  const live = new Set(widgets(readJson(path.join(places.hatch, rel))).map((w) => w.widgetId));
  const pages = l.pages.map((p) => ({ ...p, items: (p?.items ?? []).filter((i) => i?.type !== 'widget' || live.has(i.widgetId)) }));
  const refs = [...(Array.isArray(l.dock) ? l.dock : []), ...pages.flatMap((p) => p.items.flatMap((i) => (i?.type === 'folder' ? i.items ?? [] : [i])))];
  const keys = refs.flatMap((r) => (r?.type === 'app' ? [r.key] : r?.type === 'shortcut' ? [r.package] : [])).filter((k) => typeof k === 'string');
  writeJson(path.join(stage.hatch, rel), { ...l, pages, waiting: { keys: [...new Set(keys)], until: Date.now() + APPS_COME } });
}

/** Whether the version history can be used: its newest change is there. */
function whole(git) {
  // Folders git wants even when they are empty, which a backup of files does not keep.
  for (const d of ['refs/heads', 'objects/pack']) fs.mkdirSync(path.join(git, d), { recursive: true });
  try {
    const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf-8').trim();
    let sha = head;
    const ref = /^ref: (refs\/[\w./-]+)$/.exec(head)?.[1];
    if (ref) {
      const f = path.join(git, ref);
      sha = fs.existsSync(f) ? fs.readFileSync(f, 'utf-8').trim() : fs.readFileSync(path.join(git, 'packed-refs'), 'utf-8').split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0];
    }
    if (!/^[0-9a-f]{40,64}$/.test(sha)) return false;
    return fs.existsSync(path.join(git, 'objects', sha.slice(0, 2), sha.slice(2))) || fs.readdirSync(path.join(git, 'objects/pack')).some((n) => n.endsWith('.pack'));
  } catch {
    return false;
  }
}

/** What is there, or null. Anything but "not there" is thrown: a folder that cannot be read is not an empty one. */
function entry(p) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return null;
    throw err;
  }
}

function count(dir, seen) {
  let n = seen?.get(dir);
  if (n !== undefined) return n;
  n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) n += 1 + (e.isDirectory() ? count(path.join(dir, e.name), seen) : 0);
  seen?.add(dir, n);
  return n;
}

const COUNTED = 'hatch/restore.counted';

/**
 * Counting many files can take longer than Android lets it: what is counted is written down now and
 * then, and the next go starts after it. One part of the work at a time (`part`), because things move
 * in between. Without room for it, it only counts again.
 */
class Counted {
  constructor(places, every, tell) {
    Object.assign(this, { file: path.join(places.priv, COUNTED), every, tell, last: Date.now(), used: false });
  }

  part(name) {
    this.name = name;
    this.fresh = [];
    this.known = new Map();
    let was = [];
    try {
      was = fs.readFileSync(this.file, 'utf-8').split('\n');
    } catch {}
    this.begun = was[0] === name;
    if (!this.begun) return;
    for (const line of was.slice(1)) {
      try {
        const [dir, n] = JSON.parse(line);
        this.known.set(dir, n);
      } catch {} // the last one before it was stopped
    }
  }

  get(dir) {
    const n = this.known.get(dir);
    if (n !== undefined) this.used = true;
    return n;
  }

  add(dir, n) {
    while (this.fresh.at(-1)?.[0].startsWith(`${dir}/`)) this.fresh.pop();
    this.fresh.push([dir, n]);
        if (Date.now() - this.last < this.every) return;
    const lines = this.fresh.map((l) => `\n${JSON.stringify(l)}`).join('');
    this.fresh = [];
    this.last = Date.now();
    try {
      if (this.begun) fs.appendFileSync(this.file, lines);
      else fs.writeFileSync(this.file, this.name + lines);
      this.begun = true;
    } catch {}
    this.tell({ type: 'counting' }); // still at it (Backup.kt waits for as long as something is heard)
  }
}

const uncount = (places) => fs.rmSync(path.join(places.priv, COUNTED), { force: true });

/** What one name in a place holds: how many files and folders, and for the apps how many each and which are apps. Null when it is not there. */
function holds(places, place, rel, dir = '', seen = null) {
  const p = at(places, place, dir, rel);
  const is = entry(p);
  if (!is) return null;
  if (!is.isDirectory()) return { n: 1, size: is.size, time: Math.floor(is.mtimeMs) }; // one file: another may have its name by now
  if (place !== 'hatch') return { n: count(p, seen) };
  const names = fs.readdirSync(p, { withFileTypes: true }).map((e) => [e.name, e.isDirectory() ? count(path.join(p, e.name), seen) : 0]);
  return { n: names.reduce((n, [, m]) => n + 1 + m, 0), in: Object.fromEntries(names), ids: names.map(([id]) => id).filter((id) => ID.test(id) && entry(path.join(p, id, 'app.json'))) };
}

/** What is not in `now` of what it held, by name: `apps/<id>` for an app. */
function gone(rel, was, now) {
  if (!was) return [];
  const names = Object.entries(was.in ?? {}).filter(([name, n]) => !(now?.in?.[name] >= n)).map(([name]) => `${rel}/${name}`);
  return names.length ? names : now && now.n >= was.n && now.size === was.size && now.time === was.time ? [] : [rel];
}

/** Every name that changes places: what the backup brings (`has`, from `plan` once there is one) and what the phone has now (`had`), as holds(). */
function moves(places, plan = null, seen = null) {
  const apps = new Set([...names(at(places, 'priv', STAGE.priv)), ...names(places.priv)].filter((n) => !HATCH_NAMES.includes(n) && !NOT_APPS.includes(n)));
  const list = [...HATCH_TOP.map((rel) => ['hatch', rel]), ...PRIV_TOP.map((n) => ['priv', `hatch/${n}`]), ['priv', 'hatch/groups'], ...CLEARED.map((rel) => ['priv', rel]), ...[...apps].sort().map((rel) => ['priv', rel])];
  const has = (m) => (plan ? plan.moves.find(same(m))?.has ?? null : holds(places, m.place, m.rel, STAGE[m.place]));
  return list.map(([place, rel]) => ({ place, rel, has: has({ place, rel }), had: holds(places, place, rel, '', seen) })).filter((m) => m.has || m.had);
}

const same = (a) => (b) => a.place === b.place && a.rel === b.rel;

/** The plan with what is on the phone now: Hatch was open since it was made. */
function fresh(places, plan, seen) {
  if (plan.step === 'out') {
    const list = plan.moves.map(({ place, rel, had }) => ({ place, rel, has: had, had: holds(places, place, rel, '', seen) })).filter((m) => m.has || m.had);
    return { ...plan, now: { id: `now-${randomId(4)}`, moves: list } };
  }
  const list = moves(places, plan, seen);
  return { ...plan, moves: [...list, ...plan.moves.filter((m) => m.has && !list.some(same(m))).map((m) => ({ ...m, had: null }))] };
}

const move = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
};

/** Out of the way at once, next to the copy that is being made. */
function away(places, all, m, from) {
  for (let n = 0; ; n++) {
    const to = at(places, m.place, `${all.to(m.place)}-${n}`, m.rel);
    if (!entry(to)) return move(from, to);
  }
}

/** The folders a plan's moves go between: what comes in is in `from`, what is there now goes to `to`. */
function between(plan) {
  const before = (p) => path.join(ASIDE[p], plan.id);
  return plan.step === 'in' ? { moves: plan.moves, from: (p) => STAGE[p], to: before } : { moves: plan.now.moves, from: before, to: (p) => path.join(ASIDE[p], plan.now.id) };
}

/** Where one thing of a plan is: in place, still to come, and moved aside. */
const spots = (places, m, { from, to }) => ({ cur: path.join(places[m.place], m.rel), next: at(places, m.place, from(m.place), m.rel), old: at(places, m.place, to(m.place), m.rel) });

/**
 * Is it in place, with nothing waiting and nothing aside, although there were two? Then one of
 * the two was deleted by something else and what is in place may be either.
 */
function unsure(places, m, all) {
  const { cur, next, old } = spots(places, m, all);
  return Boolean(m.has && m.had && entry(cur) && !entry(next) && !entry(old));
}

/** All the way in. What was done already is seen from where things are. */
function there(places, all) {
  for (const m of all.moves) {
    const { cur, next, old } = spots(places, m, all);
    if (unsure(places, m, all)) throw new Gone(gone(m.rel, m.has, null));
    if (m.had && !entry(old) && entry(cur)) move(cur, old);
    if (!m.has || !entry(next)) continue;
    if (entry(cur)) away(places, all, m, cur); // made since
    move(next, cur);
  }
}

/** The same moves back, from wherever they stopped. `late`: things may have been made in what was put in place already. */
function back(places, all, late) {
  for (const m of [...all.moves].reverse()) {
    const { cur, next, old } = spots(places, m, all);
    // Without an old one aside, what is in place is the old one, or all there is.
    if (m.has && !entry(next) && entry(cur) && (!m.had || entry(old))) {
      if (!late) move(cur, next);
      else {
        // What came in is the backup's and is deleted after this. Not when somebody has put something in it.
        away(places, all, m, cur);
        fs.mkdirSync(next, { recursive: true }); // says that what is in place next is the old one
      }
    }
    if (!m.had || !entry(old)) continue;
    if (entry(cur)) away(places, all, m, cur);
    move(old, cur);
  }
}

/** Something that has to be there is not: `lost` says what, by name. */
class Gone extends BackupError {
  constructor(lost) {
    super('GONE', lost.join(', '));
    this.lost = lost;
  }
}

/** Why something could not be moved, as the person can do something about it. */
function why(err) {
  if (['NO_ACCESS', 'NO_ROOM', 'STUCK'].includes(err?.code)) return err;
  const code = ['EACCES', 'EPERM', 'EROFS'].includes(err?.code) ? 'NO_ACCESS' : ['ENOSPC', 'EDQUOT'].includes(err?.code) ? 'NO_ROOM' : 'STUCK';
  return new BackupError(code, String(err?.message ?? err));
}

const ROOM = 'hatch/restore.room';
const TRY = '.hatch-try';

/** Every folder things move out of or into takes a folder by renaming, and there is room to write down how it went. Throws while nothing has moved. */
function prove(places, { moves, from, to }, free) {
  // Early after the phone starts its shared storage may not be there: that is not a folder without files.
  if (!entry(places.hatch)) throw new BackupError('NO_ACCESS', 'the Hatch folder is not there');
  for (const place of ['hatch', 'priv']) {
    const mine = moves.filter((m) => m.place === place);
    free(places[place], 1024 * 1024);
    const dirs = new Set(mine.flatMap((m) => [m.rel, path.join(from(place), m.rel), path.join(to(place), m.rel)]).map((rel) => path.dirname(path.join(places[place], rel))));
    dirs.add(path.join(places[place], ASIDE[place]));
    const other = path.join(places[place], ASIDE[place], TRY);
    if (dirs.size) fs.mkdirSync(path.dirname(other), { recursive: true });
    if (fs.existsSync(other)) fs.rmdirSync(other);
    for (const d of dirs) {
      fs.mkdirSync(d, { recursive: true });
      const here = path.join(d, TRY);
      if (!fs.existsSync(here)) fs.mkdirSync(here);
      if (here === other) {
        fs.rmdirSync(here);
        continue;
      }
      fs.renameSync(here, other);
      fs.renameSync(other, here);
      fs.rmdirSync(here);
    }
  }
  // Kept until the end, so that the last word can be written on a disk that filled up meanwhile.
  fs.writeFileSync(path.join(places.priv, ROOM), b4a.alloc(256 * 1024, 'room'));
}

/**
 * A plan is there and nothing else of Hatch runs: carry it out. Only renames. Safe to run again
 * after being cut short anywhere. Resolves the plan as it is now, or null without one.
 * Throws NO_ACCESS, NO_ROOM or STUCK: without `moving` in the plan nothing has changed and
 * Hatch can open; with it things are in between, and only another run changes that.
 */
export function finish(places, { free = room, every = 1000, tell = () => {}, log = () => {} } = {}) {
  const file = path.join(places.priv, PLAN);
  let plan = readJson(file);
  if (!plan || !['in', 'out'].includes(plan.step)) return plan;
  const again = plan.moving === true && (plan.step === 'in' || Boolean(plan.now));
  const seen = new Counted(places, every, tell);
  const part = (name) => seen.part(`${plan.step} ${plan.id} ${name}`);
  let from = Date.now();
  const lap = (what) => {
    log(`${what}: ${Date.now() - from} ms`);
    from = Date.now();
  };
  try {
    let all;
    if (!again) {
      part('before');
      plan = fresh(places, plan, seen);
      all = between(plan);
      lap('counting what is here');
      prove(places, all, free);
      lap('trying the folders');
      const lost = all.moves.flatMap((m) => gone(m.rel, m.has, holds(places, m.place, m.rel, all.from(m.place), seen)));
      lap('counting what comes');
      if (lost.length) {
        uncount(places);
        writeJson(file, after(plan, new Gone(lost), lost));
        return readJson(file);
      }
      plan = { ...plan, moving: true };
      writeJson(file, plan);
    } else if (!entry(places.hatch)) {
      // Deleted by the person, or the storage is not there: only the first lets it be made.
      try {
        fs.mkdirSync(places.hatch);
      } catch {
        throw new BackupError('NO_ACCESS', 'the Hatch folder is not there');
      }
    }
    all = between(plan);
    // Straight through, a rename moved all of it or threw. Cut short, time has passed: look inside as well.
    const inside = again || seen.used;
    const missing = (m, what, p, dir) => (inside ? gone(m.rel, m[what], holds(places, m.place, m.rel, dir, seen)) : m[what] && !entry(p) ? gone(m.rel, m[what], null) : []);
    let failed = null;
    const lost = [];
    try {
      part('after');
      there(places, all);
      lap('moving');
      const out = all.moves.flatMap((m) => missing(m, 'has', spots(places, m, all).cur, ''));
      if (out.length) throw new Gone(out);
      lost.push(...all.moves.flatMap((m) => missing(m, 'had', spots(places, m, all).old, all.to(m.place))));
      if (inside) lap('counting what is in place');
    } catch (err) {
      failed = err; // nothing half new and half old: back to how it was, and say so
      try {
        // Neither waiting nor aside: what is in place now is not the old one, or nobody can tell.
        lost.push(...all.moves.filter((m) => m.has && m.had && !entry(spots(places, m, all).next) && !entry(spots(places, m, all).old)).flatMap((m) => gone(m.rel, m.had, null)));
        part('back');
        back(places, all, again && plan.step === 'in');
        lost.push(...all.moves.flatMap((m) => missing(m, 'had', spots(places, m, all).cur, '')));
      } catch {
        throw failed;
      }
      lost.push(...(plan.step === 'out' ? failed.lost ?? [] : [])); // what the person had before the restore
    }
    for (const f of [ROOM, COUNTED]) {
      try {
        fs.unlinkSync(path.join(places.priv, f));
      } catch {}
    }
    writeJson(file, after(plan, failed, [...new Set(lost)]));
  } catch (err) {
    // The last word may be written although writing it failed at the very end.
    const now = readJson(file);
    if (!['in', 'out'].includes(now?.step)) return now;
    if (!now.moving) {
      // Hatch opens as it was, and what is counted may change.
      try {
        uncount(places);
      } catch {}
    }
    throw why(err);
  }
  return readJson(file);
}

/** The plan once everything is on one side. `live`: the apps that belong there now. */
function after({ moving, before, now, ...rest }, err, lost) {
  const made = { id: rest.step === 'out' ? now.id : rest.id, at: Date.now() };
  const all = [...(rest.copies ?? []), ...(moving ? [made] : [])]; // before that nothing was moved aside
  const apps = (rest.step === 'out' ? now.moves : rest.moves).find(same({ place: 'hatch', rel: 'apps' }));
  const live = (err ? apps?.had : apps?.has)?.ids ?? [];
  const said = { live, copies: all, ...(lost.length ? { lost } : {}), ...(err ? { failed: String(err.message ?? err) } : {}) };
  if (rest.step === 'out') return err ? { ...rest, ...said, step: 'done', swept: false, stays: true } : { ...rest, ...said, step: 'undone', at: Date.now(), swept: false, moves: [] };
  // A second restore that did not work leaves the first one as it was, still to be taken back.
  if (err) return before ? { ...before, ...said, swept: false } : { ...rest, ...said, step: 'failed', at: Date.now(), moves: [] };
  const done = { ...rest, ...said, step: 'done', at: Date.now() };
  if (!before) return done;
  // Taking it back goes to before the first one. What only this one moved was not there then.
  return { ...done, id: before.id, moves: [...before.moves, ...rest.moves.filter((m) => !before.moves.some(same(m))).map((m) => ({ ...m, had: null }))] };
}

/** The person does not want to wait for a restore, or for taking one back, that cannot be done now. Only while nothing has moved. */
export function cancel(places) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (!['in', 'out'].includes(plan?.step) || plan.moving) return false;
  const { before, ...rest } = plan;
  writeJson(file, plan.step === 'out' ? { ...rest, step: 'done', swept: false } : before ? { ...before, swept: false } : { step: 'kept', at: Date.now(), live: plan.live, copies: plan.copies });
  return sweep(places);
}

/** Is every app there that belongs there, or removed by the person? Until then nothing is deleted. */
function allThere(places, plan) {
  const ids = holds(places, 'hatch', 'apps')?.ids ?? [];
  return ids.length > 0 && (plan?.live ?? []).every((id) => ids.includes(id) || entry(path.join(places.hatch, 'removed', id)));
}

/** Deletes a restore's workings, and what was there before once that is let go. Never while a restore is prepared or carried out, or an app is missing. */
export function sweep(places) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (['in', 'out'].includes(plan?.step)) return false;
  const all = plan?.sure === true || allThere(places, plan);
  if (all) for (const p of ['hatch', 'priv']) for (const dir of plan?.step === 'over' ? [STAGE, ASIDE] : [STAGE]) fs.rmSync(at(places, p, dir[p]), { recursive: true, force: true });
  fs.rmSync(path.join(places.priv, ROOM), { force: true });
  if (plan) writeJson(file, { ...plan, size: copies(places).size, swept: true }); // Backup.kt asks again until it says so
  return all;
}

/** The person has read how it went. One that was put in place can still be taken back; what was moved aside stays for KEPT. */
export function told(places) {
  const file = path.join(places.priv, PLAN);
  const { failed, stays, lost, ...rest } = readJson(file) ?? {};
  if (rest.step) writeJson(file, { ...rest, step: rest.step === 'failed' ? 'kept' : rest.step });
}

/** Back to how the phone was before the restore: finish() carries it out. */
export function undo(places) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (plan?.step !== 'done') throw new BackupError('NOTHING');
  const { failed, stays, lost, ...rest } = plan;
  uncount(places);
  writeJson(file, { ...rest, step: 'out' });
}

/** What was there before a restore is kept this long. */
export const KEPT = 7 * 86400000;

const names = (dir) => (entry(dir) ? fs.readdirSync(dir) : []);

/** The folders of one copy: what was moved aside, and what was in the way then (away). */
const ofCopy = (places, place, id) => names(at(places, place, ASIDE[place])).filter((n) => n === id || n.startsWith(`${id}-`)).map((n) => at(places, place, ASIDE[place], n));

function bytes(p) {
  const is = entry(p);
  if (!is) return 0;
  return is.isDirectory() ? names(p).reduce((n, name) => n + bytes(path.join(p, name)), 0) : is.size;
}

/** How much the kept copies hold, and the apps that are only in them: [{id, name}]. */
export function copies(places) {
  const live = holds(places, 'hatch', 'apps')?.ids ?? [];
  const only = new Map();
  for (const n of names(at(places, 'hatch', ASIDE.hatch))) {
    const dir = at(places, 'hatch', ASIDE.hatch, path.join(n, 'apps'));
    for (const id of names(dir)) {
      if (!ID.test(id) || live.includes(id) || entry(path.join(places.hatch, 'removed', id)) || !entry(path.join(dir, id, 'app.json'))) continue;
      only.set(id, String(readJson(path.join(dir, id, 'app.json'), {})?.name ?? id));
    }
  }
  return { size: ['hatch', 'priv'].reduce((n, p) => n + bytes(at(places, p, ASIDE[p])), 0), only: [...only].map(([id, name]) => ({ id, name })) };
}

/**
 * Lets go of what restores moved aside. By itself: each copy once it is KEPT old, and none while an
 * app is missing. `all`: the person said so, after reading the names of the apps that are only in
 * the copies (`known`, their ids). Throws FEWER when there are others by now.
 */
export function forget(places, { all = false, known = [], now = Date.now() } = {}) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (!plan || ['in', 'out'].includes(plan.step)) return false;
  if (all) {
    if (copies(places).only.some((a) => !known.includes(a.id))) throw new BackupError('FEWER');
  } else if (plan.step !== 'over') {
    const all = plan.copies ?? [];
    const old = all.filter((c) => now - c.at >= KEPT).map((c) => c.id);
    if (!(all.length ? old.length : now - plan.at >= KEPT) || !allThere(places, plan)) return false;
    if (old.length < all.length) {
      // At 0 it goes on at the next start when it is stopped halfway; nothing can be taken back to it any more.
      const next = { ...plan, step: plan.step === 'done' && old.includes(plan.id) ? 'kept' : plan.step, copies: all.map((c) => (old.includes(c.id) ? { ...c, at: 0 } : c)) };
      writeJson(file, next);
      for (const id of old) for (const p of ['hatch', 'priv']) for (const dir of ofCopy(places, p, id)) fs.rmSync(dir, { recursive: true, force: true });
      writeJson(file, { ...next, copies: next.copies.filter((c) => c.at), size: copies(places).size });
      return true;
    }
  }
  writeJson(file, { step: 'over', live: plan.live, sure: all || plan.sure, copies: plan.copies?.map((c) => ({ ...c, at: 0 })) }); // stopped halfway, the next start goes on
  if (!sweep(places)) return false;
  fs.rmSync(file, { force: true });
  return true;
}
