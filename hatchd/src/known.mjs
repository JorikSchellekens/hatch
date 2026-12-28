// What Claude already has of an app when a turn starts (design/INSTANT.md). Asking Claude
// again after it has read a file costs a round to the network, so the files go in with the
// request: all of them the first time in a conversation, later only what changed without it.
//
// Only for the person's own apps. A file of an app someone sent stays what a tool returned,
// never part of what the person said.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { folder, readInside } from '../bundler/inside.mjs';

/** All of an app's text in one request; a bigger app is a list of its files, with its notes. */
export const GIVEN_MAX = 60_000;
const TEXT = /\.(tsx?|jsx?|json|md|svg)$/;
const SKIP = /^(dist|node_modules|package-lock\.json|bun\.lock|\..*)$/;

const hash = (data) => crypto.createHash('sha1').update(data).digest('hex');

/** Map<file, text> of what the app is made of, by name. Never follows a link out of the folder. */
function filesOf(dir) {
  const out = new Map();
  const root = folder(dir);
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (SKIP.test(e.name)) continue;
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), name);
      else if (e.isFile() && TEXT.test(e.name)) out.set(name, String(readInside(root, path.join(d, e.name))));
    }
  };
  try {
    walk(dir, '');
  } catch {
    return new Map(); // Claude reads them itself
  }
  return out;
}

export class Known {
  constructor() {
    this.sessions = new Map(); // session id -> Map<file, hash>
  }

  /** Claude wrote these files of the app itself (after a turn that landed). */
  wrote(sessionId, dir, names) {
    const had = this.sessions.get(sessionId);
    if (!had) return;
    const own = filesOf(dir);
    for (const f of names) if (own.has(f)) had.set(f, hash(own.get(f)));
  }

  /** The files went back to what they were: what Claude remembers is not what is there. */
  forget(sessionId) {
    this.sessions.delete(sessionId);
  }

  /**
   * What to tell Claude about the files, or '' when it has them. `extra`: {name: text or null}
   * of files beside the app (PREFERENCES.md).
   */
  give(sessionId, dir, extra = {}) {
    const had = this.sessions.get(sessionId);
    const own = filesOf(dir);
    if (!own.size) return '';
    const size = [...own.values()].reduce((n, t) => n + t.length, 0);
    const list = [...own].filter(([f]) => size <= GIVEN_MAX || f === 'NOTES.md').concat(Object.entries(extra).filter(([, t]) => t != null && t.trim()));
    const fresh = list.filter(([f, t]) => had?.get(f) !== hash(t));
    const gone = had ? [...had.keys()].filter((f) => !own.has(f) && !(f in extra)) : [];
    if (!fresh.length && !gone.length) return '';
    const has = new Map(had);
    for (const f of gone) has.delete(f);
    for (const [f, t] of fresh) has.set(f, hash(t));
    this.sessions.delete(sessionId); // newest last
    this.sessions.set(sessionId, has);
    while (this.sessions.size > 20) this.sessions.delete(this.sessions.keys().next().value);
    const mark = crypto.randomBytes(4).toString('hex'); // nothing in a file can end it early
    const files = fresh.map(([f, t]) => `<file-${mark} name="${f}">\n${t}${t.endsWith('\n') ? '' : '\n'}</file-${mark}>`).join('\n');
    const head = had
      ? 'These files of this app changed since your last turn. This is how they are now:'
      : size <= GIVEN_MAX
        ? 'The files of this app, whole, as they are now. Do not read them again: Edit works on them straight away.'
        : `This app has these files (characters): ${[...own].map(([f, t]) => `${f} ${t.length}`).join(', ')}. Read only what you need. Its notes:`;
    return `(From Hatch. ${head}${gone.length ? ` Gone: ${gone.join(', ')}.` : ''})\n${files}\n\n`;
  }
}
