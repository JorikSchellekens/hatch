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
    out.push({ app: c.app, name: c.name, fields });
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
