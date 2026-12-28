// Knobs (design/INSTANT.md): the named, typed values an app says a person may turn. Words that
// plainly turn one ("bigger icons", "hide the names under the icons") change it here, on the
// phone, without Claude. One mechanism for every app, home and the shared look:
//
// knobs.json, next to app.json:
//   { "tileSize": { "label": "Tile size", "say": ["tiles", "buttons"], "type": "number", "min": 40, "max": 96, "step": 8, "value": 64 },
//     "names":    { "label": "Names", "say": ["names"], "type": "switch", "at": "layout.json#grid.labels" } }
//
// `value` is the value itself: the app's code reads it (import knobs from './knobs.json';
// knobs.tileSize.value). With `at` it is one that another .json file of the app already has.
// Claude turns the same knobs by editing the same files.
//
// Every word has to be accounted for and exactly one knob has to fit; anything else is
// Claude's to understand. Nothing here guesses.
import fs from 'node:fs';
import path from 'node:path';
import { readInside } from '../bundler/inside.mjs';
import { normalize } from './actions.mjs';

export const KNOBS = 'knobs.json';
const TYPES = ['number', 'switch', 'choice', 'color', 'text'];
const ID_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const WORDS_RE = /^[a-z0-9 ]{2,40}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const AT_RE = /^([a-z][\w-]*\.json)#([A-Za-z]\w*(?:\.[A-Za-z]\w*){0,4})$/;
/** Files that say what an app is and may do: never behind a knob. */
const NOT_AT = new Set(['app.json', 'rules.json', 'package.json', 'tsconfig.json', KNOBS]);
const TEXT_MAX = 60;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (isObject(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const at = (json, keys) => keys.reduce(own, json);
const list = (v) => (Array.isArray(v) ? v : []);

/** Whether `v` is a value this knob may have. */
export function fits(k, v) {
  switch (k.type) {
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) && v >= k.min && v <= k.max;
    case 'switch':
      return typeof v === 'boolean';
    case 'choice':
      return typeof v === 'string' && Object.hasOwn(k.options, v);
    case 'color':
      return typeof v === 'string' && HEX_RE.test(v);
    case 'text':
      return typeof v === 'string' && v.length <= k.max;
  }
  return false;
}

/** Takes one declared knob apart: {knob} (with file, keys and value), {error}, or {} when its value cannot be turned now. `read(file)`: a .json file of the app. */
function parse(id, d, read) {
  const bad = (what) => ({ error: `"${id}" ${what}` });
  if (!ID_RE.test(id) || !isObject(d)) return bad('must be a short camelCase name with an object');
  if (typeof d.label !== 'string' || !d.label.trim() || d.label.length > 40) return bad('needs a "label" a person understands, like "Tile size"');
  const say = list(d.say).map((s) => normalize(s));
  if (!say.length || say.length > 8 || !say.every((s) => WORDS_RE.test(s))) return bad('needs "say": 1 to 8 plain names a person would use for it, like ["tiles"]');
  if (!TYPES.includes(d.type)) return bad(`"type" is one of ${TYPES.join(', ')}`);
  const k = { id, label: d.label.trim(), say, type: d.type, more: list(d.more).map(normalize).filter(Boolean), less: list(d.less).map(normalize).filter(Boolean) };
  if (k.type === 'number') {
    Object.assign(k, { min: d.min, max: d.max, step: d.step });
    if (![k.min, k.max, k.step].every(Number.isFinite) || k.min >= k.max || !(k.step > 0) || k.step > k.max - k.min) return bad('needs "min", "max" and "step"');
  }
  if (k.type === 'text') k.max = Number.isInteger(d.max) && d.max > 0 ? Math.min(d.max, TEXT_MAX) : TEXT_MAX;
  if (k.type === 'choice') {
    // ["compact", "roomy"], or the words for each: {"compact": ["compact", "tight"]}
    k.options = Object.fromEntries(Array.isArray(d.options) ? d.options.map((o) => [String(o), [normalize(o)]]) : Object.entries(isObject(d.options) ? d.options : {}).map(([o, w]) => [o, list(w).map(normalize)]));
    if (Object.keys(k.options).length < 2) return bad('needs "options", at least two');
  }
  if (d.at === undefined) Object.assign(k, { file: KNOBS, keys: [id, 'value'], value: d.value });
  else {
    const m = AT_RE.exec(String(d.at));
    if (!m || NOT_AT.has(m[1]) || 'value' in d) return bad('"at" names a value in another .json file of the app, like "layout.json#grid.labels", and then there is no "value"');
    Object.assign(k, { file: m[1], keys: m[2].split('.') });
    // What is in that file is the person's: not written yet, from an older version or beyond the
    // limits is no mistake in knobs.json. The knob is not there for now, and Claude gets the words.
    try {
      k.value = at(read(k.file), k.keys);
    } catch {}
    if (!fits(k, k.value)) return {};
  }
  if (!fits(k, k.value)) return bad(`has the value ${JSON.stringify(k.value)}, which does not fit its type or limits`);
  return { knob: k };
}

function reader(dir) {
  const files = new Map();
  return (file) => {
    if (!files.has(file)) files.set(file, JSON.parse(String(readInside(dir, path.join(dir, file)))));
    return files.get(file);
  };
}

/** {knobs, errors} of an app folder. No knobs.json: neither. */
export function readKnobs(dir) {
  if (!fs.existsSync(path.join(dir, KNOBS))) return { knobs: [], errors: [] };
  const read = reader(dir);
  const knobs = [];
  const errors = [];
  try {
    const all = read(KNOBS);
    if (!isObject(all)) return { knobs, errors: ['must be an object: {"<name>": {"label", "say", "type", "value"}}'] };
    for (const [id, d] of Object.entries(all).slice(0, 24)) {
      let r;
      try {
        r = parse(id, d, read);
      } catch (e) {
        r = { error: `"${id}" cannot be read: ${String(e?.message || e).slice(0, 120)}` };
      }
      if (r.knob) knobs.push(r.knob);
      else if (r.error) errors.push(r.error);
    }
  } catch (e) {
    errors.push(`cannot be read: ${String(e?.message || e).slice(0, 200)}`);
  }
  return { knobs, errors };
}

/** The file of an app with one knob turned, as {file, text}. The rest of the file stays as it is. */
export function turned(dir, knob, value) {
  if (!fits(knob, value)) throw new Error(`${knob.id} cannot be ${JSON.stringify(value)}`);
  const before = String(readInside(dir, path.join(dir, knob.file)));
  const json = JSON.parse(before);
  const holder = at(json, knob.keys.slice(0, -1));
  if (!isObject(holder) || !Object.hasOwn(holder, knob.keys.at(-1))) throw new Error(`${knob.id} is not there`);
  holder[knob.keys.at(-1)] = value;
  return { file: knob.file, before, text: `${JSON.stringify(json, null, 2)}\n` };
}

// ---- words ------------------------------------------------------------------------------------

const MORE = ['bigger', 'larger', 'more'];
const LESS = ['smaller', 'less', 'fewer'];
/** Everyday colours. Anything finer ("a nicer blue") is Claude's. */
export const COLORS = {
  red: '#C62F2F', orange: '#D9731A', yellow: '#D9A400', green: '#2E7D4F', teal: '#14807A', blue: '#2563C9', purple: '#7447C4', pink: '#C93D82', brown: '#7A5236', grey: '#6B7280', gray: '#6B7280', black: '#111111', white: '#FFFFFF',
};

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const any = (words) => `(?:${[...words].sort((a, b) => b.length - a.length).map(esc).join('|')})`;
const MAKE = '(?:make|set|change|turn|switch|put|move)';
const THE = '(?:(?:all )?(?:the|my) )?';
const A_BIT = '(?:(a bit|a little|slightly|much|a lot) )?';

function wanted(k, said, raw) {
  const n = `${THE}${any(k.say)}`;
  const is = (re) => new RegExp(`^${re}$`).exec(said);
  if (k.type === 'number') {
    const more = k.more.length || k.less.length ? k.more : MORE;
    const less = k.more.length || k.less.length ? k.less : LESS;
    for (const [words, sign] of [[more, 1], [less, -1]]) {
      if (!words.length) continue;
      const m = is(`(?:make )?${n} ${A_BIT}(${any(words)})`) ?? is(`(?:make )?${A_BIT}(${any(words)}) ${n}`);
      if (!m) continue;
      const size = /much|a lot/.test(m[1] ?? '') ? 2 : 1;
      const next = Math.min(k.max, Math.max(k.min, Math.round((k.value + sign * size * k.step) * 1000) / 1000));
      return { value: next, word: m[2] };
    }
    const m = is(`(?:set|make|change|put) ${n} (?:to )?(\\d+(?:\\.\\d+)?)`);
    return m ? { value: Number(m[1]) } : null;
  }
  if (k.type === 'switch') {
    if (is(`(?:show|turn on|switch on) ${n}`) || is(`(?:turn|switch) ${n} on`)) return { value: true };
    if (is(`(?:hide|turn off|switch off) ${n}`) || is(`(?:turn|switch) ${n} off`)) return { value: false };
    return null;
  }
  if (k.type === 'choice') {
    const hits = Object.entries(k.options).filter(([, words]) => words.length && (is(`${MAKE} ${n} (?:(?:to|on|in|at)(?: the)? )?${any(words)}`) || is(`(?:(?:use|turn on|switch to) )?${any(words)} ${n}`)));
    return hits.length === 1 ? { value: hits[0][0] } : null;
  }
  if (k.type === 'color') {
    const m = is(`${MAKE} ${n} (?:to )?(${any(Object.keys(COLORS))}|zzhex[0-9a-f]{6})`);
    if (!m) return null;
    return { value: m[1].startsWith('zzhex') ? `#${m[1].slice(5).toUpperCase()}` : COLORS[m[1]], word: m[1].startsWith('zzhex') ? undefined : m[1] };
  }
  // Text: only words marked as the text itself. "Change the title to something shorter" is not one.
  const q = /^(.*?)\s*["“”]([^"“”]+)["“”]\s*$/s.exec(raw);
  if (!q) return null;
  const before = normalize(q[1]);
  return new RegExp(`^(?:${MAKE} ${n} (?:to|say)|(?:set|change) ${n})$`).test(before) ? { value: q[2].trim() } : null;
}

/**
 * The one knob these words turn, and to what: {knob, value, word} or null. `knobs`: from
 * readKnobs and theme.mjs lookKnobs. Null too when it would change nothing (it is that way
 * already, or as big as it goes): somebody who asks for that wants something else.
 */
export function matchKnob(text, knobs) {
  const raw = String(text ?? '').trim();
  if (raw.length > 120 || (/\?/.test(raw) && !/^\W*(?:please\s+|hey\s+|hatch\W+)*(?:can|could|will|would) you\b/i.test(raw))) return null;
  // Not in English letters, or two sentences: normalize() would drop what it does not know.
  if (/[^\x20-\x7e“”’]/.test(raw) || /[.!?;]\s*\S/.test(raw.replace(/\d\.\d/g, ''))) return null;
  const said = normalize(raw.replace(/#([0-9a-f]{6})\b/gi, ' zzhex$1 '));
  if (!said) return null;
  const hits = knobs.flatMap((knob) => {
    const w = wanted(knob, said, raw);
    return w ? [{ knob, ...w }] : [];
  });
  if (hits.length !== 1) return null;
  const [{ knob, value, word }] = hits;
  if (!fits(knob, value) || value === knob.value) return null;
  return { knob, value, word: word ?? null };
}
