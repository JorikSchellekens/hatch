// "Change how everything looks" (SPEC 4.0, design/DESIGN.md 10): requests
// like "make everything rounder" edit /sdcard/Hatch/theme.json, the shared
// token overrides every app's kit reads. The request is turned into a small
// patch by one tool-less claude call with a JSON schema, then validated
// here, so theme.json only ever holds the knobs DESIGN.md allows.
//
// theme.json is outside the apps git repo, so hatchd keeps its own history in
// <root>/.theme-history.json for Undo: each change gets a short hex id, and
// restoring "<id>^" puts back what was there before it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.mjs';
import { claudeOnce } from './claude.mjs';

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
export function applyTheme(next, text) {
  const before = readTheme();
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

// ---- classification and the patch --------------------------------------

const ALL = /\b(every ?thing|all (of )?(my |the )?apps|every app|all apps|the whole (phone|thing)|hatch itself)\b/i;
const LOOK = /\b(round|rounder|square|squarer|sharp|corners?|dens(e|er)|compact|roomy|roomier|spacious|spaced|font|text|type|colou?r(s|ful)?|vivid|calm(er)?|muted|bright(er)?|dark|light|theme|look|style|green|blue|red|pink|purple|orange|yellow|teal)\b/i;
const HOME_ONLY = /\b(dock|widgets?|grid|icons?|drawer|folders?|wallpaper|home ?screen)\b/i;

/** True for "make everything rounder"-style requests (inside an app or on home). */
export function isThemeRequest(text) {
  const t = String(text || '');
  return ALL.test(t) && LOOK.test(t) && !HOME_ONLY.test(t);
}

const SCHEMA = {
  type: 'object',
  properties: {
    mode: { type: 'string', enum: ['auto', 'light', 'dark'] },
    seed: { type: 'string', description: 'hex colour like #3F6FD8, or "" to go back to the wallpaper colours' },
    colorfulness: { type: 'string', enum: ['calm', 'default', 'vivid', 'wild'] },
    roundness: { type: 'number', minimum: 0, maximum: 2 },
    density: { type: 'string', enum: ['compact', 'default', 'roomy'] },
    textScale: { type: 'number', minimum: 0.85, maximum: 1.3 },
    fontFamily: { type: 'string', description: 'a font name, or "" for the system font' },
  },
};

const PROMPT = (text, current) =>
  `A phone's apps all share one look, set by these overrides (anything missing means the default):\n` +
  `${JSON.stringify(current)}\n\n` +
  `Knobs: mode (auto|light|dark), seed (hex colour; replaces the wallpaper colours; "" removes it), ` +
  `colorfulness (calm|default|vivid|wild), roundness (0 to 2, default 1: "rounder" is about 1.5, "squarer" 0.5), ` +
  `density (compact|default|roomy), textScale (0.85 to 1.3, default 1), fontFamily (font name, "" removes it; ` +
  `system fonts on Android include sans-serif, serif, monospace, sans-serif-condensed).\n\n` +
  `The person said: "${text}"\n\n` +
  `Return the complete new set of overrides: keep the current values they did not ask to change, change only what they asked for. ` +
  `Go relative from the current value when they say "more" or "less".`;

const COLORS = ['calm', 'default', 'vivid', 'wild'];
const DENS = ['compact', 'default', 'roomy'];
const step = (list, cur, d) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(cur ?? 'default') + d))];

/**
 * The common requests, decided here in microseconds with no claude call:
 * rounder/squarer, denser/roomier, dark/light, bigger/smaller text, more or
 * less colourful. Returns null when anything else is asked (a colour, a font,
 * "back to normal"), so claude decides those.
 */
export function themeByRules(text, current = {}) {
  const t = String(text || '').toLowerCase();
  if (/\b(font|typeface|serif|mono|colou?rs?|green|blue|red|pink|purple|orange|yellow|teal|normal|default|reset|undo|back)\b/.test(t)) return null;
  const next = { ...current };
  let hit = 0;
  const r = current.roundness ?? 1;
  if (/\b(round(er)?|softer|curv(y|ier))\b/.test(t)) (next.roundness = Math.min(2, r + 0.5)), hit++;
  if (/\b(squar(e|er)|sharp(er)?|boxier)\b/.test(t)) (next.roundness = Math.max(0, r - 0.5)), hit++;
  if (/\b(dens(e|er)|compact|tighter|more on (the )?screen)\b/.test(t)) (next.density = step(DENS, current.density, -1)), hit++;
  if (/\b(roomy|roomier|spacious|airier|more space)\b/.test(t)) (next.density = step(DENS, current.density, 1)), hit++;
  if (/\b(dark( mode)?|darker)\b/.test(t)) (next.mode = 'dark'), hit++;
  if (/\b(light( mode)?|lighter|brighter)\b/.test(t)) (next.mode = 'light'), hit++;
  if (/\b(bigger|larger|huge) (text|type|writing|letters)\b|\btext bigger\b/.test(t)) (next.textScale = Math.min(1.3, (current.textScale ?? 1) + 0.15)), hit++;
  if (/\b(smaller|tiny) (text|type|writing|letters)\b|\btext smaller\b/.test(t)) (next.textScale = Math.max(0.85, (current.textScale ?? 1) - 0.15)), hit++;
  if (/\b(more colou?rful|vivid|brighter colou?rs|wild(er)?|bolder)\b/.test(t)) (next.colorfulness = step(COLORS, current.colorfulness, 1)), hit++;
  if (/\b(calm(er)?|muted|less colou?rful|subtle(r)?)\b/.test(t)) (next.colorfulness = step(COLORS, current.colorfulness, -1)), hit++;
  if (!hit || (next.mode === 'dark' && /\b(light|lighter|brighter)\b/.test(t) && /\bdark/.test(t))) return null;
  return validTheme(next);
}

/** The new overrides for a request: rules first, then claude. Returns {ok, theme, ms, by} or {ok:false, error, login?}. */
export async function themeFromRequest(text) {
  const t0 = Date.now();
  const current = readTheme();
  const quick = themeByRules(text, current);
  if (quick) return { ok: true, theme: quick, ms: Date.now() - t0, by: 'rules' };
  const r = await claudeOnce(
    config.root,
    ['-p', '--model', config.classifyModel, '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), '--tools', '', '--no-session-persistence', PROMPT(text, current)],
    { timeoutMs: 60000 }
  );
  try {
    const j = JSON.parse(r.stdout);
    if (j.is_error) return { ok: false, error: j.result || 'claude error', login: /not logged in|\/login|authentication/i.test(j.result || '') };
    const out = j.structured_output ?? (typeof j.result === 'string' ? JSON.parse(j.result) : null);
    if (!out || typeof out !== 'object') return { ok: false, error: 'no answer' };
    const next = { ...current, ...out };
    if (next.seed === '') delete next.seed;
    if (next.fontFamily === '') delete next.fontFamily;
    return { ok: true, theme: validTheme(next), ms: Date.now() - t0, by: 'claude' };
  } catch {
    return { ok: false, error: (r.stderr || r.stdout).trim().slice(-300) || 'no answer' };
  }
}
