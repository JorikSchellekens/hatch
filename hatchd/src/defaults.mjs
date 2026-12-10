// Built-in apps (home, automations, the shipped examples) follow Hatch updates.
//
// The APK carries each built-in app (assets/apps-default/<id>) and
// apps-default-versions.json (written at build time by app/plugins/withHatch.js):
//   { "<id>": { version, files: {path: blob}, known: {path: [blob, ...]} } }
// `files` is this APK's copy (git blob hashes, dist/ not included); `known` is
// every version of each file the repo has ever shipped. Hatch (DefaultApps.kt)
// puts this APK's copies in <root>/.shipped/<id>/ and the list in
// <root>/.shipped/versions.json. A missing app is still installed by Kotlin;
// this file updates the ones that are already there.
//
// The stamp <app>/.hatch/default.json {version} says which shipped version the
// app was last brought to. No stamp means "installed before stamps": old.
//
// Rules:
// - Never touched: layout.json, .hatch/, node_modules/, files the owner added
//   that are not code. Data store collections live in Hatch's private storage.
// - NOTES.md or ui.json (the bar and sheets look, SPEC 3.4) changed by
//   Claude: kept as it is, does not block the update.
// - app.json changed: the new one, with the owner's name, icon and color.
// - Nothing else changed by the owner: shipped files replaced, files dropped
//   from the shipped app removed (only if unchanged), dist/ copied from the
//   APK (the same build), and one commit "Hatch updated your home screen", so
//   Changes shows it and Go back works.
// - Code the owner (or Claude for them) changed (SPEC 0, the malleability
//   rule: owners change home all the time and must still get Hatch's fixes):
//   a three-way merge per file (mergeOne). base = the shipped version the
//   owner's copy came from (the newest version of the file in the app's git
//   history whose hash is a shipped one), ours = the owner's file now,
//   theirs = this APK's. A clean merge, after the normal checks and the
//   self-test (`finish`), lands as one change with Go back. Conflicts get one
//   bounded Claude turn that keeps the owner's intent, then the same checks.
//   If that fails, every file goes back to the owner's version, the update
//   waits (stamp `waiting`), and Changes offers to try again. The owner's
//   changes are never lost: an app they deleted stays deleted, a file they
//   deleted stays deleted, their own files stay.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bundleApp } from '../bundler/bundle.mjs';
import { failureLine } from './checks.mjs';
import { config } from './config.mjs';
import * as git from './git.mjs';

export const shippedRoot = () => path.join(config.root, '.shipped');

/** Files that are the owner's data, never replaced: home's layout, and every app's rules (SPEC 6.9). */
const DATA = new Set(['layout.json', 'rules.json']);
/**
 * Shipped files the owner (through Claude) may change without that counting
 * as changed code: kept as they are, and they do not block the update.
 * ui.json is Hatch's own look (SPEC 3.4); the host fills in any knob it lacks.
 */
const KEEP_IF_CHANGED = new Set(['NOTES.md', 'ui.json']);
/** Folders never read or written here (dist/ is handled on its own). */
const SKIP_DIRS = new Set(['.hatch', 'dist', 'node_modules', '.git']);
const CODE_RE = /\.(tsx?|jsx?|mjs|cjs)$/;
/** app.json keys the owner may have changed; everything else comes from the update. */
const OWNER_KEYS = ['name', 'icon', 'color'];

/** git's blob hash of a file's bytes. */
export function blobHash(buf) {
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

function readJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

/** Every file under dir (relative, forward slashes), without SKIP_DIRS and dot-files. */
function listFiles(dir, rel = '') {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) out.push(...listFiles(dir, r));
    } else if (e.isFile()) out.push(r);
  }
  return out;
}

const stampFile = (id) => path.join(config.apps, id, '.hatch', 'default.json');
export function readStamp(id) {
  return readJson(stampFile(id));
}
function writeStamp(id, stamp) {
  fs.mkdirSync(path.dirname(stampFile(id)), { recursive: true });
  fs.writeFileSync(stampFile(id), JSON.stringify({ ...stamp, at: new Date().toISOString() }, null, 2) + '\n');
}

/** "your home screen" for home, the app's name otherwise. */
function updateMessage(id, name) {
  return id === 'home' ? 'Hatch updated your home screen' : `Hatch updated ${name || id}`;
}

/**
 * What an update of one app would do. Pure apart from reading files.
 * Returns {state: 'current'|'changed'|'update', changed?, write?, remove?, keep?}.
 */
export function planUpdate(appDir, v) {
  const known = v.known || {};
  const files = v.files || {};
  const current = listFiles(appDir);
  const changed = [];
  const keep = [];
  const write = [];
  const remove = [];
  for (const f of current) {
    if (DATA.has(f)) continue;
    const hash = blobHash(fs.readFileSync(path.join(appDir, f)));
    if (known[f]) {
      if (known[f].includes(hash)) {
        // Shipped and untouched: replaced below, or removed when the new version dropped it.
        if (!files[f]) remove.push(f);
        continue;
      }
      if (KEEP_IF_CHANGED.has(f)) keep.push(f);
      else if (f === 'app.json') continue; // merged below
      else changed.push(f);
    } else if (CODE_RE.test(f) || f === 'package.json') {
      changed.push(f);
    } else keep.push(f);
  }
  if (changed.length) return { state: 'changed', changed };
  for (const [f, hash] of Object.entries(files)) {
    if (DATA.has(f) || keep.includes(f)) continue;
    const dest = path.join(appDir, f);
    let now = null;
    try {
      now = blobHash(fs.readFileSync(dest));
    } catch {}
    if (f === 'app.json' && now !== null && !(known[f] || []).includes(now)) {
      write.push({ f, merge: true });
      continue;
    }
    if (now !== hash) write.push({ f });
  }
  if (!write.length && !remove.length) return { state: 'current' };
  return { state: 'update', write, remove, keep };
}

function mergeManifest(ownText, newText) {
  let own = {};
  try {
    own = JSON.parse(ownText);
  } catch {}
  const next = JSON.parse(newText);
  for (const k of OWNER_KEYS) if (own[k] !== undefined) next[k] = own[k];
  return JSON.stringify(next, null, 2) + '\n';
}

function writeAtomic(dest, data) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = path.join(path.dirname(dest), `.${path.basename(dest)}.updating`);
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, dest);
}

/** Copies the APK's dist/ over the app's; app.js last, so the reload sees a whole bundle. */
function copyDist(shippedDir, appDir) {
  const src = path.join(shippedDir, 'dist');
  const files = listFiles(src).sort((a, b) => (a === 'app.js') - (b === 'app.js'));
  for (const f of files) writeAtomic(path.join(appDir, 'dist', f), fs.readFileSync(path.join(src, f)));
}

/** True when git tracks any file of the app at HEAD. */
async function tracked(id) {
  const r = await git.git(['ls-tree', '-r', '--name-only', 'HEAD', '--', `${id}/`], { allowFail: true });
  return r.ok && r.stdout.trim().length > 0;
}

/**
 * Brings one built-in app up to the shipped version. Returns
 * {appId, result: 'current'|'updated'|'kept'|'skipped', commit?, changed?}.
 */
export async function updateOne(id, v, { log = () => {}, commit = true, finish = defaultFinish, retry = false } = {}) {
  const appDir = path.join(config.apps, id);
  const shippedDir = path.join(shippedRoot(), id);
  if (!fs.existsSync(appDir)) return { appId: id, result: 'skipped', reason: 'not installed' };
  const stamp = readStamp(id);
  if (stamp?.version === v.version) return { appId: id, result: 'current' };
  // This version could not be merged before: it waits for "Try again" in
  // Changes (retry) or the next APK. (An older stamp's `skipped` is not
  // honoured: those updates are merged now.)
  if (stamp?.waiting === v.version && !retry) return { appId: id, result: 'kept', waiting: true, changed: stamp.conflicts || [], ...(stamp.reason ? { reason: stamp.reason } : null) };
  // The staged copy must be whole (Kotlin writes versions.json last, but check).
  for (const [f, hash] of Object.entries(v.files || {})) {
    let got = null;
    try {
      got = blobHash(fs.readFileSync(path.join(shippedDir, f)));
    } catch {}
    if (got !== hash) return { appId: id, result: 'skipped', reason: `shipped copy incomplete (${f})` };
  }
  const plan = planUpdate(appDir, v);
  if (plan.state === 'changed') return mergeOne(id, v, { stamp, changed: plan.changed, log, commit, finish });
  if (plan.state === 'current') {
    writeStamp(id, { version: v.version });
    return { appId: id, result: 'current' };
  }
  const name = readJson(path.join(appDir, 'app.json'))?.name;
  // Never-committed app: keep its old state first, so Go back has something to go back to.
  if (commit && !(await tracked(id))) await git.commitPaths([`${id}/`], `${name || id} before the Hatch update`);
  for (const { f, merge } of plan.write) {
    const src = fs.readFileSync(path.join(shippedDir, f));
    const dest = path.join(appDir, f);
    writeAtomic(dest, merge ? mergeManifest(fs.readFileSync(dest, 'utf8'), String(src)) : src);
  }
  for (const f of plan.remove) fs.rmSync(path.join(appDir, f), { force: true });
  copyDist(shippedDir, appDir);
  writeStamp(id, { version: v.version });
  let made = null;
  if (commit) {
    const message = updateMessage(id, name);
    // The card line is the message itself (no summary call for it).
    const paths = [...plan.write.map((w) => w.f), ...plan.remove].map((f) => `${id}/${f}`);
    made = await git.commitPaths(paths, `${message}\n\nHatch-Summary: ${message}\nHatch-Update: ${v.version}`);
  }
  log(id, `updated to the shipped version ${v.version.slice(0, 8)}: ${plan.write.length} files written, ${plan.remove.length} removed${made ? `, commit ${made}` : ''}`);
  return { appId: id, result: 'updated', commit: made, written: plan.write.map((w) => w.f), removed: plan.remove };
}

/**
 * Every built-in app in <root>/.shipped/versions.json. `run(id, job)` lets the
 * engine queue each app's update behind a turn on that app.
 */
export async function updateAll({ log = () => {}, run = (_id, job) => job(), finish = defaultFinish } = {}) {
  const versions = readJson(path.join(shippedRoot(), 'versions.json'));
  if (!versions || typeof versions !== 'object') return [];
  const out = [];
  for (const [id, v] of Object.entries(versions)) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || !v?.version) continue;
    try {
      out.push(await run(id, () => updateOne(id, v, { log, finish })));
    } catch (e) {
      log(id, `update failed: ${e?.message || e}`);
      out.push({ appId: id, result: 'skipped', reason: String(e?.message || e) });
    }
  }
  return out;
}

/** This APK's entry for one built-in app in <root>/.shipped/versions.json, or null. */
export function shippedVersion(id) {
  const versions = readJson(path.join(shippedRoot(), 'versions.json'));
  const v = versions && typeof versions === 'object' ? versions[id] : null;
  return v?.version ? v : null;
}

/**
 * The update that waits for "Try again" in Changes (index.mjs adds it to the
 * history message): {version, conflicts, reason?} while the shipped copy is
 * still this APK's, else null. `reason`: what stopped the last try.
 */
export function waitingUpdate(id) {
  const stamp = readStamp(id);
  if (!stamp?.waiting) return null;
  const v = shippedVersion(id);
  if (!(v && v.version === stamp.waiting && fs.existsSync(path.join(config.apps, id)))) return null;
  return { version: stamp.waiting, conflicts: stamp.conflicts || [], ...(stamp.reason ? { reason: stamp.reason } : null) };
}

/** "Try again" in Changes: the waiting update, once more. */
export async function retryOne(id, opts = {}) {
  const v = shippedVersion(id);
  if (!v) return { appId: id, result: 'skipped', reason: 'nothing shipped' };
  return updateOne(id, v, { ...opts, retry: true });
}

/** Folders a reset never touches: Hatch's own state, and installed packages. */
const RESET_KEEP = new Set(['.hatch', 'node_modules']);

/**
 * "Reset home screen" (the rescue, SPEC 3.3): the app exactly as this APK
 * shipped it, as one change with Go back. Every file goes back or goes away,
 * layout.json too (a broken layout is one of the things a reset is for), except
 * .hatch/ (sessions, chat, stamp) and node_modules/. The owner's last layout is
 * committed first when it was not, so Go back brings it back exactly. dist/ is
 * overwritten in place (app.js last), never emptied, so the running home never
 * sees a missing bundle. Other apps and their data are not touched.
 * Returns {appId, result: 'reset'|'current'|'unavailable', commit?, reason?}.
 */
export async function resetToShipped(id, { log = () => {}, message = id === 'home' ? 'Reset your home screen' : `Reset ${id}` } = {}) {
  const v = shippedVersion(id);
  const shippedDir = path.join(shippedRoot(), id);
  if (!v) return { appId: id, result: 'unavailable', reason: 'nothing shipped' };
  for (const [f, hash] of Object.entries(v.files || {})) {
    let got = null;
    try {
      got = blobHash(fs.readFileSync(path.join(shippedDir, f)));
    } catch {}
    if (got !== hash) return { appId: id, result: 'unavailable', reason: `shipped copy incomplete (${f})` };
  }
  if (!fs.existsSync(path.join(shippedDir, 'dist', 'app.js'))) return { appId: id, result: 'unavailable', reason: 'shipped copy has no bundle' };
  const appDir = path.join(config.apps, id);
  fs.mkdirSync(appDir, { recursive: true });
  await git.ensureRepo();
  // Never-committed app: keep its state first, so Go back has something to go back to.
  if (!(await tracked(id))) await git.commitPaths([`${id}/`], `${id === 'home' ? 'Your home screen' : id} before the reset`);
  // The layout as the owner left it (the home app saves it without a commit).
  else if (id === 'home') await git.commitPaths(['home/layout.json'], 'Your home layout\n\nHatch-Summary: Your home layout as it was');
  for (const e of fs.readdirSync(appDir)) {
    if (RESET_KEEP.has(e) || e === 'dist') continue;
    fs.rmSync(path.join(appDir, e), { recursive: true, force: true });
  }
  for (const f of listFiles(shippedDir)) writeAtomic(path.join(appDir, f), fs.readFileSync(path.join(shippedDir, f)));
  copyDist(shippedDir, appDir);
  const keepDist = new Set(listFiles(path.join(shippedDir, 'dist')));
  for (const f of listFiles(path.join(appDir, 'dist'))) if (!keepDist.has(f)) fs.rmSync(path.join(appDir, 'dist', f), { force: true });
  writeStamp(id, { version: v.version });
  const commit = await git.commitPaths([`${id}/`], `${message}\n\nHatch-Summary: ${id === 'home' ? 'Home screen back to how Hatch shipped it' : message}\nHatch-Reset: ${v.version}`);
  log(id, `reset to the shipped version ${v.version.slice(0, 8)}${commit ? `, commit ${commit}` : ', nothing to change'}`);
  return { appId: id, result: commit ? 'reset' : 'current', commit };
}

// ---- three-way merge ------------------------------------------------------

/** Lines git merge-file leaves around a conflict. */
const MARKER_RE = /^(<{7}|>{7}|={7}|\|{7})( |$)/m;
const MERGE_LABELS = ['yours', 'shipped before', 'Hatch update'];

/** True when the bytes look like text (no NUL in the first 8000 bytes, as git decides). */
function isText(buf) {
  return !buf.subarray(0, 8000).includes(0);
}

/**
 * Every version of `<id>/<f>` in the apps repo's history, newest first, as
 * blob hashes (one git log). Empty when git never saw the file.
 */
async function blobsInHistory(id, f) {
  const r = await git.git(['log', '-n300', '--format=', '--raw', '--no-abbrev', '--', `${id}/${f}`], { allowFail: true });
  if (!r.ok) return [];
  const out = [];
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^:\d+ \d+ ([0-9a-f]{40}) ([0-9a-f]{40}) /);
    if (!m) continue;
    for (const h of [m[2], m[1]]) if (!/^0+$/.test(h) && !out.includes(h)) out.push(h);
  }
  return out;
}

/**
 * The base for one file: the newest version in the app's history that Hatch
 * shipped (its hash is in `known`), as a Buffer; null when there is none.
 */
async function findBase(id, f, known) {
  const shippedHashes = known[f] || [];
  if (!shippedHashes.length) return null;
  for (const h of await blobsInHistory(id, f)) {
    if (!shippedHashes.includes(h)) continue;
    const r = await new Promise((resolve) =>
      execFile('git', ['-c', 'safe.directory=*', 'cat-file', 'blob', h], { cwd: config.apps, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout))
    );
    if (r) return r;
  }
  return null;
}

/** git merge-file: {text, conflicts} (conflicts: how many). */
function mergeText(dir, ours, base, theirs) {
  fs.mkdirSync(dir, { recursive: true });
  const [o, b, t] = ['ours', 'base', 'theirs'].map((n) => path.join(dir, n));
  fs.writeFileSync(o, ours);
  fs.writeFileSync(b, base);
  fs.writeFileSync(t, theirs);
  const args = ['-c', 'safe.directory=*', 'merge-file', '-p', '--diff3', ...MERGE_LABELS.flatMap((l) => ['-L', l]), o, b, t];
  return new Promise((resolve, reject) =>
    execFile('git', args, { cwd: dir, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      fs.rmSync(dir, { recursive: true, force: true });
      const code = err ? err.code : 0;
      // Exit code = number of conflicts (capped at 127); negative or other errors are real failures.
      if (typeof code === 'number' && code >= 0 && code < 128) return resolve({ text: stdout, conflicts: code });
      reject(new Error(`git merge-file: ${String(stderr || err?.message).trim()}`));
    })
  );
}

const isPlainObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * app.json, key by key: a key the owner changed keeps theirs (ours), a key
 * only Hatch changed takes the update's. No base: the update's, with the
 * owner's name, icon and color (as before).
 */
function mergeManifest3(baseText, oursText, theirsText) {
  let base = null;
  let ours = null;
  try {
    base = baseText == null ? null : JSON.parse(baseText);
    ours = JSON.parse(oursText);
  } catch {}
  if (!isPlainObject(base) || !isPlainObject(ours)) return mergeManifest(oursText, theirsText);
  const theirs = JSON.parse(theirsText);
  const out = { ...theirs };
  for (const k of new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)])) {
    if (same(ours[k], base[k])) continue; // the owner left it: the update's (or gone, if the update dropped it)
    if (ours[k] === undefined) delete out[k];
    else out[k] = ours[k];
  }
  return JSON.stringify(out, null, 2) + '\n';
}

/**
 * What a merge of one app would write. Reads files and git, writes nothing.
 * Returns {write: [{f, data}], remove: [f], merged: [f], conflicts: [f], notes: [string]}.
 */
export async function planMerge(id, appDir, shippedDir, v) {
  const known = v.known || {};
  const files = v.files || {};
  const write = [];
  const remove = [];
  const merged = [];
  const conflicts = [];
  const notes = [];
  const tmp = path.join(appDir, '.hatch', 'merge');
  const all = new Set([...listFiles(appDir), ...Object.keys(files)]);
  for (const f of [...all].sort()) {
    if (DATA.has(f)) continue;
    let ours = null;
    try {
      ours = fs.readFileSync(path.join(appDir, f));
    } catch {}
    const theirs = files[f] ? fs.readFileSync(path.join(shippedDir, f)) : null;
    if (ours === null) {
      if (theirs === null) continue;
      // Shipped before and gone now: the owner deleted it, and it stays deleted.
      if ((await blobsInHistory(id, f)).length) {
        notes.push(`${f} stays deleted`);
        continue;
      }
      write.push({ f, data: theirs }); // new in this version
      continue;
    }
    const oursHash = blobHash(ours);
    if ((known[f] || []).includes(oursHash)) {
      // As Hatch shipped it: the update's version, or removed when the update dropped it.
      if (theirs === null) remove.push(f);
      else if (oursHash !== files[f]) write.push({ f, data: theirs });
      continue;
    }
    // Changed by the owner, or their own file.
    if (theirs === null || oursHash === files[f] || KEEP_IF_CHANGED.has(f)) continue;
    const base = await findBase(id, f, known);
    if (base && blobHash(base) === files[f]) continue; // Hatch did not change this file
    if (f === 'app.json') {
      const data = Buffer.from(mergeManifest3(base ? String(base) : null, String(ours), String(theirs)));
      if (!data.equals(ours)) write.push({ f, data });
      continue;
    }
    if (!isText(ours) || !isText(theirs) || (base && !isText(base))) {
      notes.push(`${f} stays yours (not text, cannot be merged)`);
      continue;
    }
    const r = await mergeText(path.join(tmp, String(write.length)), ours, base ?? Buffer.alloc(0), theirs);
    if (r.text.equals(ours)) continue;
    write.push({ f, data: r.text });
    merged.push(f);
    if (r.conflicts > 0) conflicts.push(f);
  }
  return { write, remove, merged, conflicts, notes };
}

/** The app's own files (not dist/, .hatch/, node_modules/, layout.json), to put the owner's version back. */
function snapshot(dir) {
  const out = new Map();
  for (const f of listFiles(dir)) if (!DATA.has(f)) out.set(f, fs.readFileSync(path.join(dir, f)));
  return out;
}

function restoreSnapshot(dir, before) {
  for (const f of listFiles(dir)) if (!DATA.has(f) && !before.has(f)) fs.rmSync(path.join(dir, f), { force: true });
  for (const [f, b] of before) {
    let now = null;
    try {
      now = fs.readFileSync(path.join(dir, f));
    } catch {}
    if (!now || !now.equals(b)) writeAtomic(path.join(dir, f), b);
  }
}

/** Files that differ between a snapshot and the app now. */
function changedSince(dir, before) {
  const now = snapshot(dir);
  const out = [];
  for (const [f, b] of now) if (!before.get(f)?.equals(b)) out.push(f);
  for (const f of before.keys()) if (!now.has(f)) out.push(f);
  return out.sort();
}

/**
 * Without the engine (tests, tools): a clean merge is checked by building it;
 * conflicts are not resolved.
 */
async function defaultFinish({ appId, conflicts }) {
  if (conflicts.length) return { ok: false, reason: 'conflicts and no one to resolve them' };
  try {
    await bundleApp(path.join(config.apps, appId));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: `the app could not be built: ${failureLine(e?.message || e)}` };
  }
}

/**
 * The three-way merge of one app the owner changed (see Rules at the top).
 * `finish({appId, conflicts, merged, version})` resolves conflicts (one
 * bounded Claude turn) and runs the checks and self-test; it resolves
 * {ok, reason?}. After a failed try the owner's files and their built
 * bundle (dist/) are put back exactly as they were.
 */
async function mergeOne(id, v, { stamp, changed, log, commit, finish }) {
  const appDir = path.join(config.apps, id);
  const shippedDir = path.join(shippedRoot(), id);
  const plan = await planMerge(id, appDir, shippedDir, v);
  if (!plan.write.length && !plan.remove.length) {
    // The owner's copy already has everything this version brings.
    writeStamp(id, { version: v.version });
    if (plan.notes.length) log(id, `shipped version ${v.version.slice(0, 8)}: nothing to bring in (${plan.notes.join('; ')})`);
    return { appId: id, result: 'current' };
  }
  const name = readJson(path.join(appDir, 'app.json'))?.name;
  if (commit && !(await tracked(id))) await git.commitPaths([`${id}/`], `${name || id} before the Hatch update`);
  const before = snapshot(appDir);
  const distDir = path.join(appDir, 'dist');
  const distBefore = new Map(listFiles(distDir).map((f) => [f, fs.readFileSync(path.join(distDir, f))]));
  const keepWaiting = async (why) => {
    // Always a specific reason: it goes to the log, the stamp and Changes.
    const reason = failureLine(why, 400);
    restoreSnapshot(appDir, before);
    // The bundle the owner had, app.js last so a reload sees a whole bundle.
    for (const f of listFiles(distDir)) if (!distBefore.has(f)) fs.rmSync(path.join(distDir, f), { force: true });
    for (const [f, b] of [...distBefore].sort(([a], [b2]) => (a === 'app.js') - (b2 === 'app.js'))) writeAtomic(path.join(distDir, f), b);
    writeStamp(id, { version: stamp?.version ?? null, waiting: v.version, conflicts: plan.conflicts, changed, reason });
    log(id, `update ${v.version.slice(0, 8)} waits: ${reason}; your version stays, Changes offers to try again`);
    return { appId: id, result: 'kept', waiting: true, changed, conflicts: plan.conflicts, reason };
  };
  for (const { f, data } of plan.write) writeAtomic(path.join(appDir, f), data);
  for (const f of plan.remove) fs.rmSync(path.join(appDir, f), { force: true });
  let done;
  try {
    done = await finish({ appId: id, conflicts: plan.conflicts, merged: plan.merged, version: v.version });
  } catch (e) {
    done = { ok: false, reason: typeof e === 'string' ? e : e?.message || '' };
  }
  if (!done?.ok) {
    const why = String(done?.reason ?? '').trim();
    return keepWaiting(!why ? 'the checks did not pass (no reason was given)' : /:$/.test(why) ? `${why} (no details were given)` : why);
  }
  const left = snapshot(appDir);
  const marked = [...left].filter(([f, b]) => (CODE_RE.test(f) || plan.conflicts.includes(f)) && MARKER_RE.test(String(b)) && !MARKER_RE.test(String(before.get(f) ?? ''))).map(([f]) => f);
  if (marked.length) return keepWaiting(`conflict markers left in ${marked.join(', ')}`);
  const paths = changedSince(appDir, before);
  writeStamp(id, { version: v.version });
  let made = null;
  if (commit && paths.length) {
    const message = updateMessage(id, name);
    made = await git.commitPaths(
      paths.map((f) => `${id}/${f}`),
      `${message}\n\nHatch-Summary: ${message}\nHatch-Update: ${v.version}\nHatch-Merged: ${plan.conflicts.length ? 'resolved' : 'clean'}`
    );
  }
  log(
    id,
    `merged the shipped version ${v.version.slice(0, 8)} with your changes: ${plan.merged.length} merged` +
      `${plan.conflicts.length ? ` (${plan.conflicts.length} resolved)` : ''}, ${paths.length} files changed${made ? `, commit ${made}` : ''}` +
      `${plan.notes.length ? `; ${plan.notes.join('; ')}` : ''}`
  );
  return { appId: id, result: 'updated', merged: true, commit: made, written: paths, conflicts: plan.conflicts };
}
