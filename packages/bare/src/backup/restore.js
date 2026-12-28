// Putting a backup back (SPEC 13): all of it or nothing.
//
//   look()     which backups there are, and what is in the newest
//   prepare()  fetches everything into folders next to the real ones, checks every
//              byte of it, makes a fresh data store from the records, and only then
//              writes the plan (files/hatch/restore.json). Nothing of the phone has changed.
//   finish()   run at Hatch's next start, before anything else opens a file: moves what
//              is there aside and the new in. Only renames. Cut short, the next start goes on.
//   undo()     the same moves back, while what was there is still kept.
//
// What a backup says is checked like anything from outside: only files a backup
// would hold (sources.js), answers to "may this app" never come back, and an app that
// came from someone else on this phone stays someone else's whatever the backup says.
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import { BackupError, open, chunkId } from './seal.js';
import { FORMAT, snapTime, readJson, writeJson } from './backup.js';
import { belongs, CLEARED, HATCH_NAMES, HATCH_TOP, PRIV_TOP, NOT_APPS, HISTORY } from './sources.js';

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

/** Whether anything of the person's is on this phone already, so that it asks. */
export function here(places) {
  const own = readJson(path.join(places.priv, 'hatch/own-apps.json'), {})?.ids ?? [];
  const sent = readJson(path.join(places.priv, 'hatch/received.json'), {}) ?? {};
  const is = (id) => fs.existsSync(path.join(places.hatch, 'apps', id, 'app.json'));
  const mine = new Set([...(Array.isArray(own) ? own : []), ...Object.keys(sent)].filter((id) => ID.test(id) && is(id) && !fs.existsSync(path.join(places.hatch, '.shipped', id))));
  return { apps: mine.size };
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
  if (['in', 'out'].includes(readJson(plan)?.step)) throw new BackupError('BUSY');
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
    for (const p of ['hatch', 'priv']) fs.rmSync(at(places, p, ASIDE[p]), { recursive: true, force: true });
    writeJson(plan, { v: 1, step: 'in', from: { phone: snap.phone, at: snap.at }, moves: moves(places, stage) });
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

/** Every name that changes places: `has` when the backup brings one, `had` when the phone has one now. */
function moves(places, stage) {
  const names = (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  };
  const apps = new Set([...names(stage.priv), ...names(places.priv)].filter((n) => !HATCH_NAMES.includes(n) && !NOT_APPS.includes(n)));
  const list = [...HATCH_TOP.map((rel) => ['hatch', rel]), ...PRIV_TOP.map((n) => ['priv', `hatch/${n}`]), ['priv', 'hatch/groups'], ...CLEARED.map((rel) => ['priv', rel]), ...[...apps].sort().map((rel) => ['priv', rel])];
  return list.map(([place, rel]) => ({ place, rel, has: fs.existsSync(path.join(stage[place], rel)), had: fs.existsSync(path.join(places[place], rel)) })).filter((m) => m.has || m.had);
}

const move = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
};

function goIn(places, m) {
  const cur = path.join(places[m.place], m.rel);
  const next = at(places, m.place, STAGE[m.place], m.rel);
  const old = at(places, m.place, ASIDE[m.place], m.rel);
  if (m.has && !fs.existsSync(next)) return; // done before Hatch was stopped
  if (fs.existsSync(cur)) {
    if (!fs.existsSync(old)) move(cur, old);
    else if (m.has) fs.rmSync(cur, { recursive: true, force: true }); // an empty one made since
  }
  if (m.has) move(next, cur);
}

function goOut(places, m) {
  const cur = path.join(places[m.place], m.rel);
  const old = at(places, m.place, ASIDE[m.place], m.rel);
  if (fs.existsSync(old)) {
    fs.rmSync(cur, { recursive: true, force: true });
    move(old, cur);
  } else if (!m.had) fs.rmSync(cur, { recursive: true, force: true });
}

/**
 * Hatch is starting and a plan is there: carry it out. Safe to run again after
 * being cut short anywhere. Resolves the plan as it is now, or null without one.
 */
export function finish(places) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (!plan || !['in', 'out'].includes(plan.step)) return plan;
  const stop = () => {
    for (const p of ['hatch', 'priv']) fs.rmSync(at(places, p, STAGE[p]), { recursive: true, force: true });
  };
  if (plan.step === 'in') {
    try {
      for (const m of plan.moves) goIn(places, m);
    } catch (err) {
      // Nothing half new and half old: back to how it was, and say so.
      plan.step = 'out';
      plan.failed = String(err?.message ?? err);
      writeJson(file, plan);
    }
  }
  if (plan.step === 'out') {
    for (const m of [...plan.moves].reverse()) goOut(places, m);
    writeJson(file, { ...plan, step: plan.failed ? 'failed' : 'undone', moves: [] });
    stop();
    for (const p of ['hatch', 'priv']) fs.rmSync(at(places, p, ASIDE[p]), { recursive: true, force: true });
    return readJson(file);
  }
  writeJson(file, { ...plan, step: 'done', at: Date.now() });
  stop();
  return readJson(file);
}

/** Back to how the phone was before the restore, at Hatch's next start. */
export function undo(places) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (plan?.step !== 'done') throw new BackupError('NOTHING');
  writeJson(file, { ...plan, step: 'out' });
}

/** What was there before a restore is kept this long. */
export const KEPT = 7 * 86400000;

/** Lets go of what was there before, `now` or once KEPT is over. */
export function forget(places, { all = false, now = Date.now() } = {}) {
  const file = path.join(places.priv, PLAN);
  const plan = readJson(file);
  if (!plan || ['in', 'out'].includes(plan.step) || (!all && plan.step === 'done' && now - plan.at < KEPT)) return false;
  for (const p of ['hatch', 'priv']) fs.rmSync(at(places, p, ASIDE[p]), { recursive: true, force: true });
  fs.rmSync(file, { force: true });
  return true;
}
