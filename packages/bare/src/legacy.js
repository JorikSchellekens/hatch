// One-time import of what apps saved before the one data layer (owner
// 2026-12-08: never wipe Hatch data). Runs on the first engine start after the
// update; <dir>/imported.json marks it done (with what came over), so it runs
// once. The old files are never deleted or changed.
//
// Marker versions:
//   v1  the first import: a hatch.data collection went to the app in its meta
//       line's owner, and that was often `home` (a home widget wrote first).
//   v2  re-homing (below). A phone with a v1 marker gets a top-up on its next
//       start: only the re-homed hatch.data collections, nothing else, so
//       store/shared settings changed since the update stay as they are.
// Every run puts a record only when its id is not there yet, so edits and
// deletes since the update are kept and a run cut short is safe to repeat.
//
// Re-homing: DataStore.kt gave a collection to whichever app appended first.
// When that is a widget host (`home`) or nobody, the collection goes to the
// app that wrote most of its versions (each version line has `app`); with no
// such app it stays with the owner (or is skipped when there is no owner).
// The v1 copy under `home` is left in place.
//
// Old stores, all in Hatch's private files/hatch (`root`):
//   data/<name>.jsonl    hatch.data collections (DataStore.kt): a meta line {meta:{owner}},
//                        then {id,at,app,v} versions and {id,del:1}; the newest line wins
//   store/<app>.json     useStore / hatch.store: one JSON object per app
//   shared/<app>.log     useShared / useSharedList / useSharedText / hatch.shared.doc():
//                        a Yjs update log, one base64 update per line
//   groups/groups.json   groups (old engine): reopened as group scopes, same keys and
//                        members (legacy: true; scope.js "upgrade" moves their records)
//
// Into each app's personal namespace:
//   collection <name>    one record per old record, same id, same `at`
//   store                one record per useStore key: id = key, {key, value}
//   shared               one record per useShared key: id = key, {key, value}
//   lists                one record per item of a useSharedList (or of a useShared array
//                        too big for one record): id = <key>-<index>, {list, index, value}
//   texts                one record per useSharedText: id = key, {key, text}
//   doc                  anything else in hatch.shared.doc(): id = name, {name, value}
// A value too big for one record (64 KB) goes in a JSON file; the record keeps
// its key and {file} instead of the value.
// `at` is the time the old record had, else the old file's last change.
// yjs loads only when there is a Yjs log to read (in Bare, lib0 needs the
// node:crypto mapping that scripts/pack-android.sh gives bare-pack).
import fs from 'fs';
import path from 'path';
import b4a from 'b4a';
import { NS_RE, C_RE, ID_RE, MAX_VALUE } from './scope.js';

const MARK = 'imported.json';
export const MARK_V = 2;
/** Apps that host other apps' widgets: never the real owner of a collection. */
const HOSTS = new Set(['home']);
const BATCH = 200;
const ROOM = MAX_VALUE - 1024; // what one record may hold, with room for the fields around it

/** The marker, or null when the import has not run on this phone. */
export function readImported(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, MARK), 'utf-8'));
  } catch {
    return null;
  }
}

/** Scope records for the old engine's groups (groups.json in the same folder). */
export function legacyGroups(dir) {
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(path.join(dir, 'groups.json'), 'utf-8'));
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && typeof r.ns === 'string' && typeof r.key === 'string' && /^[0-9a-f]{64}$/.test(r.key) && typeof r.encryptionKey === 'string')
    .map((r) => ({ ...r, kind: 'group', legacy: true, at: r.at ?? 0 }));
}

const size = (v) => JSON.stringify(v).length;
const mtime = (f) => {
  try {
    return Math.floor(fs.statSync(f).mtimeMs);
  } catch {
    return 0;
  }
};
const files = (d, ext) => {
  try {
    return fs.readdirSync(d).filter((n) => n.endsWith(ext)).sort();
  } catch {
    return [];
  }
};

/** Ids the new store takes; the old key stays in the record. Unique within one collection. */
function idMaker() {
  const used = new Set();
  return (raw) => {
    let id = String(raw).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || '_';
    if (used.has(id)) {
      let n = 2;
      while (used.has(`${id}_${n}`)) n++;
      id = `${id}_${n}`;
    }
    used.add(id);
    return id;
  };
}

/**
 * Everything the old stores hold, as put ops for the personal scope, plus what
 * could not come over. Pure reading: nothing is written here.
 * only: 'rehomed' reads just the hatch.data collections that re-homing moves
 * (the top-up after a v1 import); store/ and shared/ are not read.
 */
export async function readLegacy(root, { only = null } = {}) {
  const ops = [];
  const skipped = [];
  const collections = new Map(); // "ns/c" -> {ns, c, old, count, from?}
  const add = (ns, c, id, v, at, old, from) => {
    // Too big for one record: the value goes in a JSON file, the record keeps {key|name, file}.
    if (size(v) > ROOM) ops.push({ t: 'put', ns, c, id, v: null, big: v, at });
    else ops.push({ t: 'put', ns, c, id, v, at });
    const k = ns + '/' + c;
    if (!collections.has(k)) collections.set(k, { ns, c, old, count: 0, ...(from !== undefined ? { from } : {}) });
    collections.get(k).count++;
  };

  // hatch.data collections
  const dataDir = path.join(root, 'data');
  for (const f of files(dataDir, '.jsonl')) {
    const name = f.slice(0, -'.jsonl'.length);
    const file = path.join(dataDir, f);
    let owner = null;
    const latest = new Map();
    const writers = new Map(); // app -> version lines it wrote, in first-seen order
    for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue; // a torn line (power loss mid-write), as the old store did
      }
      if (o.meta) {
        owner ??= o.meta.owner ?? null;
        continue;
      }
      if (typeof o.id !== 'string' || !o.id) continue;
      if (o.del !== 1 && typeof o.app === 'string' && NS_RE.test(o.app) && o.app !== '_' && !HOSTS.has(o.app)) writers.set(o.app, (writers.get(o.app) ?? 0) + 1);
      if (o.del === 1) latest.delete(o.id);
      else {
        latest.delete(o.id); // the newest version keeps its place at the end
        latest.set(o.id, o);
      }
    }
    const valid = typeof owner === 'string' && NS_RE.test(owner) && owner !== '_';
    let target = valid ? owner : null;
    if (!valid || HOSTS.has(owner)) {
      let best = null;
      for (const [app, n] of writers) if (!best || n > best[1]) best = [app, n];
      if (best) target = best[0];
    }
    if (!target) {
      if (latest.size) skipped.push({ app: valid ? owner : null, what: `hatch.data ${name}`, why: 'no owner app' });
      continue;
    }
    if (!C_RE.test(name)) {
      if (latest.size) skipped.push({ app: target, what: `hatch.data ${name}`, why: 'name too long for a collection' });
      continue;
    }
    const rehomed = target !== owner;
    if (only === 'rehomed' && !rehomed) continue;
    const id = idMaker();
    for (const o of latest.values()) {
      const v = o.v && typeof o.v === 'object' && !Array.isArray(o.v) ? o.v : { value: o.v };
      add(target, name, id(o.id), v, typeof o.at === 'number' ? o.at : mtime(file), 'hatch.data', rehomed ? (valid ? owner : null) : undefined);
    }
  }
  if (only === 'rehomed') return { ops, skipped, collections: [...collections.values()] };

  // useStore / hatch.store
  const storeDir = path.join(root, 'store');
  for (const f of files(storeDir, '.json')) {
    const app = f.slice(0, -'.json'.length);
    const file = path.join(storeDir, f);
    if (!NS_RE.test(app) || app === '_') continue;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch {
      skipped.push({ app, what: 'useStore', why: 'the file does not parse' });
      continue;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
    const id = idMaker();
    const at = mtime(file);
    for (const [key, value] of Object.entries(data)) if (value !== undefined && value !== null) add(app, 'store', id(key), { key, value }, at, 'useStore');
  }

  // useShared / useSharedList / useSharedText / hatch.shared.doc()
  const sharedDir = path.join(root, 'shared');
  const logs = files(sharedDir, '.log');
  const Y = logs.length ? await import('yjs') : null;
  for (const f of logs) {
    const app = f.slice(0, -'.log'.length);
    const file = path.join(sharedDir, f);
    if (!NS_RE.test(app) || app === '_') continue;
    const doc = new Y.Doc();
    let bad = 0;
    for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      try {
        Y.applyUpdate(doc, new Uint8Array(b4a.from(line.trim(), 'base64')));
      } catch {
        bad++; // a torn last line; the others still apply
      }
    }
    if (bad) skipped.push({ app, what: `useShared: ${bad} unreadable update line(s)`, why: 'torn or not Yjs' });
    const at = mtime(file);
    const sharedId = idMaker();
    const textId = idMaker();
    const docId = idMaker();
    const listId = idMaker();
    const list = (key, items) => {
      const base = listId(key);
      items.forEach((value, index) => add(app, 'lists', `${base}-${String(index).padStart(6, '0')}`, { list: key, index, value }, at, 'useSharedList'));
    };
    for (const [name, type] of [...doc.share.entries()]) {
      const kind = kindOf(Y, type);
      if (name === 'shared' && kind === 'map') {
        for (const [key, value] of Object.entries(doc.getMap('shared').toJSON())) {
          if (value === undefined || value === null) continue;
          const v = { key, value };
          if (size(v) > ROOM && Array.isArray(value)) list(key, value);
          else add(app, 'shared', sharedId(key), v, at, 'useShared');
        }
      } else if (name.startsWith('list:') && kind !== 'map') {
        list(name.slice(5), doc.getArray(name).toJSON());
      } else if (name.startsWith('text:') && kind !== 'map') {
        const key = name.slice(5);
        add(app, 'texts', textId(key), { key, text: doc.getText(name).toString() }, at, 'useSharedText');
      } else {
        const value = kind === 'map' ? doc.getMap(name).toJSON() : kind === 'text' ? doc.getText(name).toString() : kind === 'array' ? doc.getArray(name).toJSON() : null;
        if (value === null) continue;
        add(app, 'doc', docId(name), { name, value }, at, 'hatch.shared');
      }
    }
    doc.destroy();
  }
  return { ops, skipped, collections: [...collections.values()] };
}

/** Which Yjs type a root holds (a root nobody asked for by type yet has the base type). */
function kindOf(Y, type) {
  if (type instanceof Y.Map) return 'map';
  if (type instanceof Y.Array) return 'array';
  if (type instanceof Y.Text) return 'text';
  if (type._map?.size) return 'map';
  const first = type._start?.content;
  if (!first) return 'empty';
  return first instanceof Y.ContentString || first instanceof Y.ContentFormat || first instanceof Y.ContentEmbed ? 'text' : 'array';
}

/**
 * Puts what readLegacy finds into the personal scope and writes the marker.
 * Records keep their ids, and a record whose id is already there is left
 * alone, so a run cut short (power loss) simply runs again on the next start.
 * prev: a v1 marker. Then only the re-homed hatch.data collections are read
 * (the top-up), and the new marker keeps prev's report with them added.
 * Returns the report, or null when it failed (nothing marked: the next start
 * tries again; the old files are still there).
 */
export async function importLegacy(engine, root, prev = null) {
  const topup = prev != null;
  let added = 0;
  let read;
  try {
    read = await readLegacy(root, { only: topup ? 'rehomed' : null });
    const e = engine._personalEntry();
    const kept = [];
    const count = new Map(); // "ns/c" -> records added
    const empty = new Map(); // "ns/c" -> no records yet (the usual first run: one read per collection)
    for (const op of read.ops) {
      const k = op.ns + '/' + op.c;
      if (!empty.has(k)) empty.set(k, !(await e.scope.page(op.ns, op.c, { order: 'id', limit: 1 })).items.length);
      if (!empty.get(k) && (await e.scope.getRecord(op.ns, op.c, op.id))) continue;
      kept.push(op);
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    for (const op of kept) {
      if (!op.big) continue;
      const { big } = op;
      delete op.big;
      const file = await engine.filePut({ scope: 'personal', ns: op.ns, base64: b4a.toString(b4a.from(JSON.stringify(big)), 'base64'), name: `${op.c}-${op.id}.json`, type: 'application/json' });
      op.v = { ...(big.key != null ? { key: big.key } : {}), ...(big.name != null ? { name: big.name } : {}), ...(big.list != null ? { list: big.list, index: big.index } : {}), file };
    }
    for (let i = 0; i < kept.length; i += BATCH) await e.scope.append(kept.slice(i, i + BATCH));
    if (kept.length) await e.scope.update();
    added = kept.length;
    for (const x of read.collections) {
      x.found = x.count;
      x.count = count.get(x.ns + '/' + x.c) ?? 0;
    }
  } catch (err) {
    const message = String(err?.message ?? err);
    engine.onEvent({ type: 'error', where: 'import', message });
    engine.onEvent({ type: 'import', mode: 'error', lines: [`import ${topup ? 'top-up' : 'full'} failed, will retry on next start: ${message}`] });
    return null;
  }
  const rehomed = read.collections.filter((x) => x.from !== undefined).map(({ from, ns, c, count, found }) => ({ from, ns, c, count, found }));
  let report;
  if (!topup) {
    report = { v: MARK_V, at: Date.now(), records: added, collections: read.collections, skipped: read.skipped, rehomed, groups: [] };
    report.groups = engine.index.filter((r) => r.legacy).map((r) => ({ key: r.key, appId: r.appId ?? null }));
  } else {
    // The v1 copy under the host (home/<name>) stays in the scope but is no longer
    // reported as imported, so catalog() and the after-update fix point at the app's own.
    const moved = new Set(rehomed.map((x) => x.from + '/' + x.c));
    const mine = new Set(read.collections.map((x) => x.ns + '/' + x.c));
    const collections = [...(prev.collections ?? []).filter((x) => !moved.has(x.ns + '/' + x.c) && !mine.has(x.ns + '/' + x.c)), ...read.collections];
    // hatch.data skips are reported afresh (re-homing takes some of them); the others stay.
    const skipped = [...(prev.skipped ?? []).filter((s) => !String(s.what).startsWith('hatch.data ')), ...read.skipped];
    report = { ...prev, v: MARK_V, records: (prev.records ?? 0) + added, collections, skipped, rehomed, topupAt: Date.now() };
  }
  const f = path.join(engine.dir, MARK);
  fs.writeFileSync(f + '.tmp', JSON.stringify(report));
  fs.renameSync(f + '.tmp', f);
  engine.onEvent({ type: 'import', mode: topup ? 'topup' : 'full', lines: importLines(report, topup ? 'top-up' : 'full', added) });
  return report;
}

/**
 * The import outcome as log lines (Kotlin logs them under the HatchImport tag):
 * app ids, collection names and counts only, never a record's value.
 */
export function importLines(report, mode, added = null) {
  const lines = [`import ${mode}: marker v${report.v ?? 1}, ${added != null ? `${added} record(s) added now, ` : ''}${report.records ?? 0} record(s) in all, ${(report.collections ?? []).length} collection(s), ${(report.skipped ?? []).length} skipped, ${(report.groups ?? []).length} old group(s)`];
  if (added === null) return lines;
  for (const x of report.rehomed ?? []) lines.push(`re-homed ${x.from ?? '(no owner)'}/${x.c} -> ${x.ns}/${x.c}: ${x.count} added of ${x.found}`);
  for (const x of report.collections ?? []) lines.push(`collection ${x.ns}/${x.c} (${x.old}): ${x.count}${x.found != null ? ` added of ${x.found}` : ''}`);
  for (const s of report.skipped ?? []) lines.push(`skipped ${s.app ?? '(no app)'}: ${s.what}: ${s.why}`);
  return lines;
}
