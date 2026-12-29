// "Change how everything looks" (SPEC 4.0, design/DESIGN.md 10): requests
// like "make everything rounder" change /sdcard/Hatch/theme.json, the shared
// token overrides every app's kit reads. No turn writes the file: Claude calls
// the set_look tool (turnTools.mjs), and engine.mjs writes what passes here when
// the turn lands, so theme.json only ever holds the knobs DESIGN.md allows.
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
const KEYS = [...Object.keys(ENUMS), ...Object.keys(RANGES), 'seed', 'fontFamily'];

/** The set_look tool's input (turnTools.mjs), from the same knobs. */
export const LOOK_SCHEMA = {
  type: 'object',
  properties: {
    ...Object.fromEntries(Object.entries(ENUMS).map(([k, v]) => [k, { type: 'string', enum: v }])),
    ...Object.fromEntries(Object.entries(RANGES).map(([k, [minimum, maximum]]) => [k, { type: 'number', minimum, maximum }])),
    seed: { type: 'string', description: 'A colour as #rrggbb; it replaces the wallpaper colours.' },
    fontFamily: { type: 'string', description: 'A font the phone has.' },
    reset: { type: 'array', items: { type: 'string', enum: KEYS }, description: 'Keys to put back to the default.' },
  },
  additionalProperties: false,
};

/** What a set_look call asks for, checked: {change: {set, reset}} or {error} in words Claude can act on. */
export function lookChange(input) {
  const { reset = [], ...said } = input && typeof input === 'object' ? input : {};
  const set = validTheme(said);
  const bad = Object.keys(said).filter((k) => !(k in set));
  if (bad.length) return { error: `Not changed: ${bad.map((k) => `${k} cannot be ${JSON.stringify(said[k])}`).join(', ')}.` };
  const gone = (Array.isArray(reset) ? reset : []).filter((k) => KEYS.includes(k));
  if (!Object.keys(set).length && !gone.length) return { error: 'Nothing to change: give at least one key.' };
  return { change: { set, reset: gone } };
}

/** `look` with one lookChange applied. */
export function withChange(look, { set, reset }) {
  const out = { ...look };
  for (const k of reset) delete out[k];
  return validTheme({ ...out, ...set });
}

/**
 * The same keys as knobs (knobs.mjs), for words that say they mean every app. fontFamily is
 * Claude's: which fonts the phone has takes a look.
 */
export function lookKnobs(look = readTheme()) {
  const all = ['everything', 'all apps', 'all my apps', 'every app'];
  const choice = (id, label, say, words) => ({ id, label, say, type: 'choice', options: words, value: look[id] ?? ENUMS[id][id === 'mode' ? 0 : 1] });
  const range = (id, label, step, k) => ({ id, label, type: 'number', min: RANGES[id][0], max: RANGES[id][1], step, more: [], less: [], value: look[id] ?? 1, ...k });
  return [
    choice('mode', 'Every app', [...all, 'mode'], { dark: ['dark'], light: ['light'], auto: [] }),
    choice('density', 'Every app', all, { compact: ['compact'], default: [], roomy: ['roomy'] }),
    range('roundness', 'Every app', 0.4, { say: all, more: ['rounder'], less: ['squarer', 'less round'] }),
    range('textScale', 'Text everywhere', 0.1, { say: ['all text', 'text everywhere', 'text in all apps', 'text in every app', 'text in all my apps'] }),
    { id: 'seed', label: 'Every app', say: all, type: 'color', value: look.seed ?? null },
  ].map((k) => ({ ...k, look: true }));
}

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

/** Takes one change back while it is still the look; the new change's id, or null (changed since, or unknown). */
export function undoChange(id) {
  const e = readHistory().find((x) => x.id === id);
  if (!e || JSON.stringify(validTheme(e.after)) !== JSON.stringify(readTheme())) return null;
  return applyTheme(e.before, `Go back to ${id}^`);
}
