// Which apps came from someone else (SPEC 13). An app from someone else runs
// locked and its turns change only its own folder, so this is never decided from
// app.json or anything else in the app's folder: a turn, or the app, can write there.
// Two records in Hatch's private storage ($HATCH_PRIVATE), which no turn and no app
// can write, and which Android reads the same way (ReceivedApps.kt isReceived):
//   received.json  written only by Android: {id: {name, from, at}} for an app someone
//                  sent; {id: {local: true}} once the person tapped Unlock, or for an
//                  app Hatch itself put there (DefaultApps.kt).
//   own-apps.json  written only here: {v: 1, ids: [...]}, the apps made on this phone.
// Entries are never removed: an id keeps its answer through Remove, Undo, Go back,
// updates and reinstalls (a new app never takes an id received.json has, apps.newAppId).
// Anything else is locked: an id in neither record, a record that cannot be read, or
// an app in own-apps.json whose app.json says it was received.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.mjs';

const priv = () => process.env.HATCH_PRIVATE || path.join(os.homedir(), '.hatch');
const ownFile = () => path.join(priv(), 'own-apps.json');

/** A JSON object from a file: undefined when there is no file, null when it cannot be read. */
function record(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch (e) {
    return e?.code === 'ENOENT' ? undefined : null;
  }
}
const sent = () => record(path.join(priv(), 'received.json'));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function saysReceived(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(config.apps, id, 'app.json'), 'utf8'))?.origin === 'received';
  } catch {
    return false;
  }
}

/** True for an app from someone else, and for any app Hatch cannot say is the person's own. */
export function isReceived(id) {
  if (id === 'home') return false; // always the person's own (a home someone sent is taken over by choice, sharedHome.mjs)
  const r = sent();
  if (r === null) return true;
  if (r && has(r, id)) return r[id]?.local !== true;
  const own = record(ownFile());
  // Before the first start with this record (noteOwnApps runs before anything is served).
  if (own === undefined) return saysReceived(id);
  return !Array.isArray(own?.ids) || !own.ids.includes(id) || saysReceived(id);
}

/** True when Android has a record for this id, so a new app must not take it. */
export function idTaken(id) {
  const r = sent();
  return r === null || (!!r && has(r, id));
}

function write(ids) {
  fs.mkdirSync(priv(), { recursive: true });
  const tmp = `${ownFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, ids: [...new Set(ids)].sort() }) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, ownFile());
}

/** An app Hatch just made for the person. Only for a folder that was not there before. */
export function addOwn(id) {
  const own = record(ownFile());
  // No record yet: the first start writes it from what is there. One that cannot be read is left alone (locked).
  if (!Array.isArray(own?.ids) || own.ids.includes(id)) return;
  write([...own.ids, id]);
}

/** True once this phone's apps are sorted: the next starts need not read the history for noteOwnApps. */
export const ownAppsNoted = () => record(ownFile()) !== undefined;

/**
 * The first start with this record: every app on the phone, and every removed one that
 * can come back, is sorted once. received.json has listed the apps people sent since the
 * first version that could receive one, so an app in it stays locked whatever its
 * app.json says by now. Apps not in it are the person's own, unless their app.json says
 * "received". `removed`: [{appId, origin}] from git. When received.json cannot be read,
 * nothing is recorded: every app is locked until the person unlocks it.
 */
export function noteOwnApps(removed = []) {
  if (ownAppsNoted()) return null;
  const r = sent();
  const ids = [];
  if (r !== null) {
    let here = [];
    try {
      here = fs.readdirSync(config.apps, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
    } catch {}
    for (const id of here) if (!(r && has(r, id)) && !saysReceived(id)) ids.push(id);
    for (const x of removed) if (!here.includes(x.appId) && !(r && has(r, x.appId)) && x.origin !== 'received') ids.push(x.appId);
  }
  write(ids);
  return ids;
}
