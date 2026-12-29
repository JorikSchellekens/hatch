// What a backup holds, and what a restore may put back. One list, read both ways:
// a restore takes nothing a backup would not have taken, whatever the backup says.
//
// Three places on the phone:
//   hatch  /sdcard/Hatch: the apps with their history, the look, removed apps
//   priv   Hatch's private files folder: who made each app, automations, what
//          apps keep in files and databases of their own
//   data   records and files from the data engine, written out for the backup (../carry.js)
//
// Never in a backup: Claude's sign-in and sessions, the engine and its token, saved
// passwords and keys (SecureStore), the answers to "may this app", notifications,
// and the data engine's own store (two phones with one identity would break groups),
// nor what an app's worker keeps when it has such a store of its own (ownStores).
import fs from 'fs';
import path from 'path';
import { BackupError } from './seal.js';

/**
 * Hatch's own names in the private files folder (PrivateFiles.kt IN_FILES; gates.test.ts compares them). Every other
 * name is an app's, and so are two that no app reaches as files: "stores", each app's databases and an app's from
 * someone else its files, and "SQLite", where databases were before that (StoreMove.kt moves them after a restore too).
 */
export const HATCH_NAMES = ['hatch', 'hatchd-token', 'hatchd-token.tmp', 'nightly.json', 'engine', 'home', 'update'];
/** Also not worth taking: caches and leftovers libraries put there. */
export const NOT_APPS = ['profileInstalled', 'ProfileInstaller', '.expo-internal', 'ReactNativeDevBundle.js', 'BridgeReactNativeDevBundle.js', '.hatch-try'];

/** /sdcard/Hatch, by first name. Shared storage does not tell upper from lower case: neither does this. */
export const HATCH_TOP = ['apps', 'removed', 'theme.json', '.theme-history.json', 'engine.json', 'improve.json'];
/** files/hatch, by first name; rules by the names in it. */
export const PRIV_TOP = ['received.json', 'own-apps.json', 'rules', 'workers', 'calendar'];
const RULES = ['runtime', 'state.json', 'places.json'];
/** In an app's .hatch folder: answers to questions, Claude's session (it is on the old phone), work in progress. */
const DOT_HATCH_NOT = ['grants.json', 'session.json', 'selftest'];
const GIT = ['HEAD', 'packed-refs', 'refs', 'index', 'objects'];

/** Set aside on this phone when a backup is put back: they belong to the apps that were there (answers, old records, unfinished work). */
export const CLEARED = ['hatch/grants', 'hatch/data', 'hatch/store', 'hatch/shared', 'hatch/photos', 'hatch/share-prev', 'hatch/app-status.json', 'hatch/after-update.json', 'hatch/turns-running.json'];

/** May this file, by its path in one of the places, be in a backup? */
export function belongs(place, rel) {
  const parts = rel.split('/');
  if (rel.length > 1024 || rel.includes('\\') || rel.includes('\0') || parts.some((p) => p === '' || p === '.' || p === '..')) return false;
  if (place === 'data') return true;
  if (place === 'hatch') {
    const low = parts.map((p) => p.toLowerCase());
    if (low[0] !== parts[0] || !HATCH_TOP.includes(low[0]) || low.at(-1).endsWith('.tmp')) return false;
    if (low[0] !== 'apps' && low[0] !== 'removed') return parts.length === 1;
    if (low[0] === 'apps' && low[1] === '.git') return parts[1] === '.git' && GIT.includes(parts[2]) && !low.at(-1).endsWith('.lock') && !(parts[2] === 'objects' && (low[3] === 'info' && low[4] === 'alternates' || low.at(-1).startsWith('tmp_')));
    if (low.includes('node_modules') || low.includes('.git')) return false;
    if (low[2] === '.hatch') return !DOT_HATCH_NOT.includes(low[3]);
    return parts.length > 1;
  }
  if (place !== 'priv') return false;
  if (parts[0] === 'hatch') {
    if (!PRIV_TOP.includes(parts[1]) || parts.at(-1).endsWith('.tmp')) return false;
    if (parts[1] === 'rules') return RULES.includes(parts[2]);
    return true;
  }
  return !HATCH_NAMES.includes(parts[0]) && !NOT_APPS.includes(parts[0]) && !parts.at(-1).endsWith('-shm');
}

/** Whether anything under a folder can belong, so the walk does not go through what it will not take. */
function enter(place, rel) {
  const parts = rel.split('/');
  if (place === 'priv' && parts[0] === 'hatch') return parts.length === 1 || PRIV_TOP.includes(parts[1]);
  if (place === 'priv') return !HATCH_NAMES.includes(parts[0]) && !NOT_APPS.includes(parts[0]);
  const low = parts.map((p) => p.toLowerCase());
  if (place === 'hatch') return ['apps', 'removed'].includes(low[0]) && !low.includes('node_modules') && !(low[2] === '.hatch' && DOT_HATCH_NOT.includes(low[3]));
  return true;
}

/** The version history. Its files are read in an order of their own (backup.js readHistory). */
export const HISTORY = 'apps/.git';

/**
 * Every file of one place (or of one folder in it), in name order.
 * Links are left out: what they point to is not the phone's to give. A folder that
 * cannot be read is an error, never an empty folder: a backup without it would push
 * out the good ones. Only something deleted since its folder was read may be missing.
 */
export function walk(place, root, from = '') {
  const out = [];
  const into = (dir, rel) => {
    let names;
    try {
      names = fs.readdirSync(dir).sort();
    } catch (err) {
      if (err?.code === 'ENOENT' && rel) return;
      throw new BackupError('UNREADABLE', `${place}/${rel}: ${err?.message}`);
    }
    for (const n of names) {
      const r = rel ? `${rel}/${n}` : n;
      const p = path.join(dir, n);
      let st;
      try {
        st = fs.lstatSync(p);
      } catch (err) {
        if (err?.code === 'ENOENT') continue; // gone since the folder was read
        throw new BackupError('UNREADABLE', `${place}/${r}: ${err?.message}`);
      }
      if (st.isDirectory()) {
        if (enter(place, r)) into(p, r);
      } else if (st.isFile() && belongs(place, r)) out.push({ place, rel: r, size: st.size, mtime: Math.floor(st.mtimeMs) });
    }
  };
  into(path.join(root, from), from);
  return out;
}

/**
 * Apps whose worker has a store of its own (a Corestore: append-only logs under keys
 * of this phone). Copied while it runs it is torn, and the same keys alive on two phones
 * would write two versions of one log. Nothing in that worker's folder travels: a file
 * beside the store may hold its keys. The app starts a new one on the other phone.
 */
export function ownStores(files) {
  const out = new Set();
  for (const f of files) {
    const m = f.place === 'priv' && /^hatch\/workers\/([^/]+)\/(?:.*\/)?(?:CORESTORE|primary-key|oplog|MANIFEST-\d+)$/.exec(f.rel);
    if (m) out.add(m[1]);
  }
  return out;
}
export const inOwnStore = (stores, f) => f.place === 'priv' && f.rel.startsWith('hatch/workers/') && stores.has(f.rel.split('/')[2]);

/** The files next to a database that hold part of it. */
export const SIDECARS = ['-wal', '-journal'];
export const groupOf = (f) => `${f.place}/${f.place === 'priv' ? f.rel.replace(/-(wal|journal)$/, '') : f.rel}`;

/** A database is only whole together with its log: which files must be read as one. */
export function groups(files) {
  const out = new Map();
  for (const f of files) {
    const k = groupOf(f);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(f);
  }
  return [...out.values()];
}
