// "Change how everything looks" (SPEC 4.0, design/DESIGN.md 10): requests
// like "make everything rounder" edit /sdcard/Hatch/theme.json, the shared
// token overrides every app's kit reads. The agent of the turn edits the file
// (sdk/miniapp-CLAUDE.md); engine.mjs then validates it here, so theme.json
// only ever holds the knobs DESIGN.md allows.
//
// theme.json is outside the apps git repo, so hatchd keeps its own history in
// <root>/.theme-history.json for Undo: each change gets a short hex id, and
// restoring "<id>^" puts back what was there before it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';

export const themeFile = () => path.join(config.root, 'theme.json');
const historyFile = () => path.join(config.root, '.theme-history.json');

const ENUMS = {
  mode: ['auto', 'light', 'dark'],
  colorfulness: ['calm', 'default', 'vivid', 'wild'],
  density: ['compact', 'default', 'roomy'],
};
const RANGES = { roundness: [0, 2], textScale: [0.85, 1.3] };

/** Keeps only the overrides DESIGN.md 10 allows, clamped. */
export function validTheme(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, allowed] of Object.entries(ENUMS)) if (allowed.includes(input[k])) out[k] = input[k];
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const v = Number(input[k]);
    if (input[k] != null && Number.isFinite(v)) out[k] = Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;
  }
  if (typeof input.seed === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.seed)) out.seed = input.seed.toUpperCase();
  if (typeof input.fontFamily === 'string' && /^[\w -]{1,40}$/.test(input.fontFamily)) out.fontFamily = input.fontFamily;
  return out;
}

export function readTheme() {
  try {
    return validTheme(JSON.parse(fs.readFileSync(themeFile(), 'utf8')));
  } catch {
    return {};
  }
}

/** Atomic write (tmp + rename), so the phone's file watcher sees one complete file. */
export function writeTheme(theme) {
  const v = validTheme(theme);
  fs.mkdirSync(config.root, { recursive: true });
  const tmp = themeFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n');
  fs.renameSync(tmp, themeFile());
  return v;
}

function readHistory() {
  try {
    const h = JSON.parse(fs.readFileSync(historyFile(), 'utf8'));
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
}

function record(entry) {
  const h = readHistory();
  h.push(entry);
  fs.writeFileSync(historyFile(), JSON.stringify(h.slice(-200), null, 2));
}

export function history() {
  return readHistory()
    .slice()
    .reverse()
    .map((e) => ({ commit: e.id, time: e.t, message: e.text }));
}

/** Writes a new theme and records it; returns the change id (null when nothing changed). */
export function applyTheme(next, text, before = readTheme()) {
  const after = validTheme(next);
  if (JSON.stringify(before) === JSON.stringify(after)) return null;
  writeTheme(after);
  const id = crypto.createHash('sha1').update(`${Date.now()}:${text}:${JSON.stringify(after)}`).digest('hex').slice(0, 7);
  record({ id, t: Date.now(), text, before, after });
  return id;
}

/** "<id>" = the look right after that change; "<id>^" = right before it. */
export function restoreTheme(ref) {
  const m = /^([0-9a-f]{4,40})(\^)?$/.exec(String(ref));
  if (!m) throw new Error('bad theme ref');
  const e = readHistory().find((x) => x.id === m[1]);
  if (!e) throw new Error('unknown theme change');
  const target = m[2] ? e.before : e.after;
  return applyTheme(target, m[2] ? `Go back to ${m[1]}^` : `Go back to ${m[1]}`);
}
