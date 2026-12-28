// Which parts a turn may change (design/PLAN.md section 3). Everything that decides it is
// in this file; claude.mjs turns the answer into the CLI's rules and engine.mjs puts back
// what went past them.
//
// A turn writes its own folder. It also writes the parts the person named in their own
// words, which hatchd matches here: what Claude read in a page, a record or a file never
// counts. For anything else Claude asks with one tool, the bar asks the person in fixed
// words, and a Yes is for that turn only. A turn on an app from someone else, and a turn
// nobody asked for (overnight, a rule, after an update), write their own folder only.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { isReceived } from './received.mjs';

/**
 * The one setting: what a turn may do to a part the person did not name. Override it with
 * {"otherParts": "..."} in <root>/engine.json, which no turn can write.
 *   ask   one tap in the bar (the default)
 *   home  the home screen is open to every asked turn; other parts still ask
 *   open  all of the person's own parts are open
 */
export const OTHER_PARTS = 'ask';
export function otherParts() {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(config.root, 'engine.json'), 'utf8')).otherParts;
    if (['ask', 'home', 'open'].includes(v)) return v;
  } catch {}
  return OTHER_PARTS;
}

/**
 * Open to a request said on home without naming it: a reminder goes into Automations' rules
 * ("remind me at 9"), and nobody says "Automations" for that. It gives away nothing, because
 * home, which the turn may write anyway, can hold the same rules.
 */
const HOME_OPENS = ['automations'];

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const NOT_PARTS = new Set(['theme']);

/** Every folder in the apps repo now (a part or not). */
export function folders() {
  try {
    return fs.readdirSync(config.apps, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
  } catch {
    return [];
  }
}

function nameOf(id) {
  if (id === 'home') return 'Home';
  try {
    const m = JSON.parse(fs.readFileSync(path.join(config.apps, id, 'app.json'), 'utf8'));
    if (m && typeof m === 'object') return typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : id;
  } catch {}
  return null;
}

/** [{id, name, received}] for every part on the phone. */
export function parts() {
  return folders()
    .filter((id) => ID_RE.test(id) && !NOT_PARTS.has(id))
    .map((id) => ({ id, name: nameOf(id) }))
    .filter((p) => p.name !== null)
    .map((p) => ({ ...p, received: isReceived(p.id) }));
}

/** Lower case, no accents, one space between words, one at each end. */
const plain = (s) => ` ${String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
// Scripts that put no space between words: the name counts wherever it stands.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
// "home" is also where people live ("when I get home"), so alone it needs a word that places something on the screen.
const HOME_RE = / (home ?(screen|page)|launcher|app drawer|dock|(on|onto|to|change|fix) (my )?home) /;

/** The ids of `list` ([{id, name}]) that `text` names. */
export function namedIn(text, list) {
  const said = plain(text);
  return list
    .filter(({ id, name }) => {
      if (id === 'home') return HOME_RE.test(said);
      return [name, id].some((n) => {
        const w = plain(n);
        if (w.trim().length < 2) return false;
        return said.includes(UNSPACED.test(w) ? w.trim() : w);
      });
    })
    .map((p) => p.id);
}

/** A part by its folder id or its name, as Claude writes it ("../water" too), or null. */
export function partCalled(said) {
  const w = String(said ?? '').replace(/^["'`]+|["'`.]+$/g, '').trim().replace(/^(\.\.\/)+/, '').replace(/\/.*$/, '');
  const list = parts();
  return list.find((p) => p.id === w.toLowerCase()) ?? list.find((p) => plain(p.name) === plain(w)) ?? null;
}

/**
 * What a turn starts with: {named, open}. `named`: the parts the person's own words name
 * (`text` is what they said, never a prompt Hatch wrote). `open`: every other part it may write.
 */
export function startingScope({ appId, text = '', asked = true }) {
  if (!asked || isReceived(appId)) return { named: [], open: [] };
  const own = parts().filter((p) => !p.received && p.id !== appId);
  const named = namedIn(text, own);
  const open = new Set(named);
  if (appId === 'home') for (const id of HOME_OPENS) open.add(id);
  const setting = otherParts();
  if (setting === 'home') open.add('home');
  if (setting === 'open') for (const p of own) open.add(p.id);
  return { named, open: own.map((p) => p.id).filter((id) => open.has(id)) };
}
