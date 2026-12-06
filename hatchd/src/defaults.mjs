// Built-in apps (home, hello, tip-splitter, ...) follow Hatch updates.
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
// - Code the owner (or Claude for them) changed: a shipped file whose content
//   matches no shipped version, or an added .ts/.tsx/.js/package.json. Then
//   nothing is replaced: the owner's version stays, the stamp records the
//   skipped version, and the app log says so. (A three-way merge could break a
//   working home screen; keeping theirs cannot.)
// - NOTES.md or ui.json (the bar and sheets look, SPEC 3.4) changed by
//   Claude: kept as it is, does not block the update.
// - app.json changed: the new one, with the owner's name, icon and color.
// - Otherwise: shipped files replaced, files dropped from the shipped app
//   removed (only if unchanged), dist/ copied from the APK (the same build),
//   and one commit "Hatch updated your home screen", so Changes shows it and
//   Go back works.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import * as git from './git.mjs';

export const shippedRoot = () => path.join(config.root, '.shipped');

/** Files that are the owner's data, never replaced. */
const DATA = new Set(['layout.json']);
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
export async function updateOne(id, v, { log = () => {}, commit = true } = {}) {
  const appDir = path.join(config.apps, id);
  const shippedDir = path.join(shippedRoot(), id);
  if (!fs.existsSync(appDir)) return { appId: id, result: 'skipped', reason: 'not installed' };
  const stamp = readStamp(id);
  if (stamp?.version === v.version) return { appId: id, result: 'current' };
  // Already looked at this version and kept the owner's changes: say it once only.
  if (stamp?.skipped === v.version) return { appId: id, result: 'kept', changed: stamp.changed || [] };
  // The staged copy must be whole (Kotlin writes versions.json last, but check).
  for (const [f, hash] of Object.entries(v.files || {})) {
    let got = null;
    try {
      got = blobHash(fs.readFileSync(path.join(shippedDir, f)));
    } catch {}
    if (got !== hash) return { appId: id, result: 'skipped', reason: `shipped copy incomplete (${f})` };
  }
  const plan = planUpdate(appDir, v);
  if (plan.state === 'changed') {
    writeStamp(id, { version: stamp?.version ?? null, skipped: v.version, changed: plan.changed });
    log(id, `not updated: you changed ${plan.changed.join(', ')}; your version stays`);
    return { appId: id, result: 'kept', changed: plan.changed };
  }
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
export async function updateAll({ log = () => {}, run = (_id, job) => job() } = {}) {
  const versions = readJson(path.join(shippedRoot(), 'versions.json'));
  if (!versions || typeof versions !== 'object') return [];
  const out = [];
  for (const [id, v] of Object.entries(versions)) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || !v?.version) continue;
    try {
      out.push(await run(id, () => updateOne(id, v, { log })));
    } catch (e) {
      log(id, `update failed: ${e?.message || e}`);
      out.push({ appId: id, result: 'skipped', reason: String(e?.message || e) });
    }
  }
  return out;
}
