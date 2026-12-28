// PREFERENCES.md: the person's taste, one line each, read by every turn on their own
// apps. No turn writes it: what is in it steers every later turn, so a line gets there
// only through the remember tool (turnTools.mjs), is shown in the bar word for word, and
// leaves again with Undo. The person can edit the file themselves.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';

export const PREFERENCES = 'PREFERENCES.md';
const file = () => path.join(config.apps, PREFERENCES);
/** Short enough to read whole in the bar. */
export const PREFERENCE_MAX = 120;
/** Lines one turn may add. */
export const PREFERENCES_PER_TURN = 3;

/** One preference as a plain line: {line} or {error} in words Claude can act on. */
export function cleanPreference(said) {
  const line = String(said ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().replace(/^[-*#>\s]+/, '');
  if (line.length < 3) return { error: 'Not saved: there is no preference in it.' };
  if (line.length > PREFERENCE_MAX) return { error: `Not saved: keep it under ${PREFERENCE_MAX} characters, one preference at a time.` };
  return { line };
}

export function readPreferences() {
  try {
    return fs.readFileSync(file(), 'utf8');
  } catch {
    return null;
  }
}

export function writePreferences(text) {
  if (text === null) return fs.rmSync(file(), { force: true });
  fs.writeFileSync(file(), text);
}

/** Adds and takes out whole lines; true when the file changed. */
export function changeLines({ add = [], remove = [] }) {
  const before = readPreferences() ?? '';
  const gone = new Set(remove.map((l) => l.trim()));
  const kept = before.split('\n').filter((l) => !(l.trim() && gone.has(l.trim())));
  const have = new Set(kept.map((l) => l.trim()));
  const fresh = add.filter((l) => !have.has(l.trim()));
  let after = kept.join('\n');
  if (fresh.length) after = `${after && !after.endsWith('\n') ? `${after}\n` : after}${fresh.join('\n')}\n`;
  if (after === before) return false;
  writePreferences(after);
  return true;
}
