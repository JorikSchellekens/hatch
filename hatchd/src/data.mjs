// What Claude knows about the person's data (SPEC 6.6). The records stay in
// Hatch's data engine on the phone; the host sends hatchd only each app's
// collection names and field types ({type:"data", collections:[{app, name,
// fields}]}), and hatchd adds that list to every turn's prompt so Claude
// reuses collections.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
const APP_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const FIELD_RE = /^[A-Za-z_$][A-Za-z0-9_$]{0,39}$/;
const TYPE_RE = /^(string|number|boolean|object|array)( \| (string|number|boolean|object|array))*$/;
/** Where an imported collection came from (packages/bare/src/legacy.js). */
export const OLD = {
  'hatch.data': 'its hatch.data collection of the same name, same ids and `at`',
  useStore: 'useStore / hatch.store: one record per key, id = the key, fields {key, value}',
  useShared: 'useShared: one record per key, id = the key, fields {key, value}',
  useSharedList: 'useSharedList (and useShared arrays too big for one record): one record per item, id = "<key>-<index, 6 digits>", fields {list, index, value}; read in order with useList(\'lists\', {order: \'id\', prefix: \'<key>-\'})',
  useSharedText: 'useSharedText: one record per key, id = the key, fields {key, text}',
  'hatch.shared': 'other roots of hatch.shared.doc(): one record per root, id = its name, fields {name, value}',
};

// Termux's (or the v2 engine's) private home, never /sdcard.
const file = () => process.env.HATCH_DATA_FILE || path.join(os.homedir(), '.hatch', 'collections.json');

let catalog = null;

function load() {
  if (catalog) return catalog;
  try {
    catalog = clean(JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    catalog = [];
  }
  return catalog;
}

/** Only well-formed names, app ids and type names get through (this text goes into prompts). */
export function clean(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const c of list.slice(0, 200)) {
    if (!c || !NAME_RE.test(String(c.name)) || !APP_RE.test(String(c.app))) continue;
    const fields = {};
    for (const [k, t] of Object.entries(c.fields && typeof c.fields === 'object' ? c.fields : {}).slice(0, 30)) {
      if (FIELD_RE.test(k) && TYPE_RE.test(String(t))) fields[k] = String(t);
    }
    out.push({ app: c.app, name: c.name, fields, ...(Object.hasOwn(OLD, c.old) ? { old: c.old } : {}) });
  }
  return out.sort((a, b) => a.app.localeCompare(b.app) || a.name.localeCompare(b.name));
}

/** {type:"data", collections} from the host. */
export function setCatalog(list) {
  catalog = clean(list);
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(catalog), { mode: 0o600 });
  } catch {}
  return catalog;
}

export function getCatalog() {
  return load();
}

/**
 * For the fix turn after the update that brought the one data layer: what this
 * app saved with the old APIs, now records in its personal scope. For home,
 * every app's (home read other apps' collections).
 */
export function importedContext(appId, source = '') {
  const list = load().filter((c) => c.old && (c.app === appId || appId === 'home'));
  const usedOld = /\b(useShared|useSharedList|useSharedText|useStore|useCollection|useGroupList|useGroup)\b|hatch\.(store|shared|data\.collection|group)\b/.test(source);
  if (!list.length && !usedOld) return '';
  const lines = list.map((c) => {
    const f = Object.entries(c.fields).map(([k, t]) => `${k}: ${t}`).join(', ');
    const who = c.app === appId ? '' : ` (app "${c.app}": useList('${c.name}', {app: '${c.app}'}))`;
    return `- ${c.name}${who}${f ? `: ${f}` : ''}. From ${OLD[c.old]}.`;
  });
  return (
    `\n\nHatch moved the data saved with the old APIs into records (the app's personal scope), so the rewrite must read them, not start empty. ` +
    `useShared / useStore / hatch.data.collection are gone: use useData / useList / useRecord / useTotals (sdk/miniapp-CLAUDE.md "Saving data"). ` +
    `Old groups (useGroup / useGroupList) are now this app's groups (useGroups, GroupSwitch, useData(group.id)), same members, same collection names and ids.` +
    (lines.length ? `\nImported collections:\n${lines.join('\n')}` : `\nThe phone has not reported the imported collections yet; the mapping is: hatch.data collection "<name>" -> collection "<name>"; useStore keys -> collection "store"; useShared keys -> "shared"; useSharedList -> "lists"; useSharedText -> "texts".`) +
    `\nA value that was too big for one record is a JSON file instead: the record has \`file\` and no \`value\` (read it with useData().files.uri(file) and fetch it).` +
    `\nKeep these collections and ids: never move or rename them in this fix.`
  );
}

/** The block appended to a turn's prompt ('' when the phone has no collections yet). */
export function dataContext(appId) {
  const list = load();
  if (!list.length) return '';
  const lines = list.map((c) => {
    const f = Object.entries(c.fields).map(([k, t]) => `${k}: ${t}`).join(', ');
    const who = c.app === appId ? 'this app' : `app "${c.app}", read with useList('${c.name}', {app: '${c.app}'})`;
    return `- ${c.name} (${who})${f ? `: ${f}` : ''}`;
  });
  return (
    `\n\n(Hatch note, not from the person: collections in the apps' personal records on this phone. ` +
    `Reuse one when it holds the same kind of thing; never make a parallel one. Values stay on the phone.\n${lines.join('\n')})`
  );
}
