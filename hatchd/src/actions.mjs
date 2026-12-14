// Mini-app actions (SPEC 6.8): things an app can do without opening, like
// "add a glass". Declared in app.json, implemented as `export const actions`
// in index.tsx, run by the Hatch host (React Native), never by hatchd.
//
// app.json:
//   "actions": [{ "id": "addGlass", "title": "Add a glass",
//                 "phrases": ["add a glass", "add {count} glasses"],
//                 "params": { "count": { "type": "number", "default": 1 } } }]
//
// This file: reading the declarations, the phrase rules (microseconds), and
// runAction(), the entry point for running an action from hatchd without the
// bar (automations): it asks one connected Hatch window to run it.
import crypto from 'node:crypto';
import * as apps from './apps.mjs';
import { isReceived } from './received.mjs';

export const ACTION_ID_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const PARAM_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,29}$/;
const TYPES = new Set(['number', 'string', 'boolean']);

/**
 * Checks app.json's `actions`. Returns {actions, errors}: the valid ones, and a
 * plain list of what is wrong (sent to Claude by the turn check).
 */
export function readDeclared(manifest) {
  const errors = [];
  const out = [];
  const list = manifest?.actions;
  if (list == null) return { actions: out, errors };
  if (!Array.isArray(list)) return { actions: out, errors: ['app.json "actions" must be an array'] };
  const seen = new Set();
  for (const a of list.slice(0, 20)) {
    const id = a?.id;
    if (typeof id !== 'string' || !ACTION_ID_RE.test(id)) {
      errors.push(`action id ${JSON.stringify(id)} must be a short camelCase name like "addGlass"`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`action "${id}" is declared twice`);
      continue;
    }
    seen.add(id);
    const title = typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 60) : null;
    if (!title) errors.push(`action "${id}" needs a "title" like "Add a glass"`);
    const phrases = (Array.isArray(a.phrases) ? a.phrases : []).filter((p) => typeof p === 'string' && p.trim()).slice(0, 12).map((p) => p.trim().slice(0, 80));
    const params = {};
    for (const [k, v] of Object.entries(a.params && typeof a.params === 'object' ? a.params : {})) {
      if (!PARAM_RE.test(k)) {
        errors.push(`action "${id}" param "${k}" must be a simple name`);
        continue;
      }
      const type = TYPES.has(v?.type) ? v.type : 'string';
      params[k] = { type, ...(v?.default !== undefined ? { default: v.default } : {}), ...(typeof v?.description === 'string' ? { description: v.description.slice(0, 80) } : {}) };
    }
    for (const p of phrases) {
      for (const m of p.matchAll(/\{([^}]*)\}/g)) if (!(m[1] in params)) errors.push(`action "${id}" phrase "${p}" uses {${m[1]}}, which is not in its params`);
    }
    if (title) out.push({ id, title, phrases, params });
  }
  return { actions: out, errors };
}

/** Every action the bar may run: local apps only (a received app's code would run in the trusted instance). */
export function listActions() {
  const out = [];
  for (const { appId, name } of apps.listApps()) {
    const m = apps.readManifest(appId);
    if (!m || isReceived(appId) || !apps.hasEntry(appId)) continue;
    for (const a of readDeclared(m).actions) out.push({ appId, appName: name, ...a });
  }
  return out;
}

// ---- phrase rules ---------------------------------------------------------

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, a: 1, an: 1 };
const LEAD = /^((hey|ok|okay|please|hatch|so|and|just|now)\s+)*((can|could|would|will) you\s+)?(please\s+)?/;
const TAIL = /(\s+(please|thanks|thank you|now|for me))+$/;

/** Lowercase, no punctuation (apostrophes dropped), single spaces, polite words off both ends. */
export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LEAD, '')
    .replace(TAIL, '')
    .trim();
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const NUM_SLOT = '(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an?)';

function compile(phrase, params) {
  const names = [];
  // Slots become plain tokens so normalize() keeps them, then capture groups.
  const marked = phrase.replace(/\{([^}]*)\}/g, (_m, name) => ` zzslot${names.push(name) - 1}zz `);
  const src = esc(normalize(marked))
    .replace(/zzslot(\d+)zz/g, (_m, i) => (params[names[Number(i)]]?.type === 'number' ? NUM_SLOT : '(.+?)'))
    .replace(/ /g, '\\s+');
  return { re: new RegExp(`^${src}$`), names };
}

function coerce(value, spec) {
  if (spec?.type === 'number') {
    const n = value in NUMBER_WORDS ? NUMBER_WORDS[value] : Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  if (spec?.type === 'boolean') return /^(yes|true|on)$/.test(value);
  return value;
}

/** Defaults for missing params, values coerced to their declared type. */
export function fillParams(action, given = {}) {
  const out = {};
  for (const [k, spec] of Object.entries(action.params || {})) {
    const raw = given[k];
    const v = raw === undefined || raw === null || raw === '' ? undefined : spec.type === 'string' ? String(raw) : coerce(String(raw).toLowerCase(), spec);
    if (v !== undefined) out[k] = v;
    else if (spec.default !== undefined) out[k] = spec.default;
  }
  return out;
}

/**
 * The action these words call, by the declared phrases and titles only:
 * {appId, action, title, params} or null. When several apps match, the app
 * on screen wins; otherwise it is not a rules decision.
 */
export function matchAction(text, actions, fromApp = null) {
  const said = normalize(text);
  if (!said) return null;
  const hits = [];
  for (const a of actions) {
    for (const phrase of [a.title, ...a.phrases]) {
      const { re, names } = compile(phrase, a.params);
      const m = re.exec(said);
      if (!m) continue;
      const given = {};
      names.forEach((n, i) => (given[n] = m[i + 1]));
      hits.push({ appId: a.appId, appName: a.appName, action: a.id, title: a.title, params: fillParams(a, given) });
      break;
    }
  }
  const apps_ = new Set(hits.map((h) => `${h.appId}/${h.action}`));
  if (apps_.size === 1) return hits[0];
  if (hits.length && fromApp) {
    const own = hits.filter((h) => h.appId === fromApp);
    if (new Set(own.map((h) => h.action)).size === 1) return own[0];
  }
  return null;
}

/** "Add a glass" -> "Adding a glass…" (COPY bar.action.working); the title plus "…" when unsure. */
export function workingLine(title) {
  const t = String(title || '').trim();
  const m = /^([A-Za-z]+)(.*)$/.exec(t);
  if (!m) return `${t}…`;
  const verb = m[1].toLowerCase();
  const irregular = { log: 'logging', set: 'setting', stop: 'stopping', reset: 'resetting', put: 'putting', get: 'getting', run: 'running', plan: 'planning', jot: 'jotting', tap: 'tapping', skip: 'skipping', drop: 'dropping', swap: 'swapping', pin: 'pinning', see: 'seeing' };
  const known = /^(add|mark|record|track|start|count|note|save|clear|undo|end|finish|show|turn|open|send|check|tick|remove|delete|take|make|write|close|pause|resume|change|switch|move|rate|score|book|block|fill|pick|play|sync)$/;
  let ing = irregular[verb];
  if (!ing && known.test(verb)) ing = /e$/.test(verb) && !/ee$/.test(verb) ? verb.slice(0, -1) + 'ing' : verb + 'ing';
  if (!ing) return `${t}…`;
  return `${ing.charAt(0).toUpperCase()}${ing.slice(1)}${m[2]}…`;
}

// ---- running an action without the bar (automations) -----------------------

let runner = null; // { pick: () => ws | null, send: (ws, msg) => void }
const pending = new Map(); // requestId -> {resolve, timer}

/** index.mjs connects the runner to its WebSocket clients. */
export function attachRunner(r) {
  runner = r;
}

/**
 * Runs an app's action on the phone, without opening the app and without the
 * bar. Resolves {ok, text?, error?}: text is the action's result line ("6
 * glasses today"); error is "no-window" (no Hatch window is connected),
 * "unknown" (no such app or action), "received" (apps from other people have
 * no actions), "timeout", or the action's own error message.
 *
 *   import { runAction } from './actions.mjs';
 *   const r = await runAction('water', 'addGlass', { count: 1 });
 *
 * The same over the socket: {type:"runAction", appId, action, params, requestId}
 * -> {type:"actionRan", requestId, ok, text?, error?}.
 */
export async function runAction(appId, actionId, params = {}, { timeoutMs = 8000 } = {}) {
  const m = apps.ID_RE.test(String(appId)) ? apps.readManifest(appId) : null;
  if (!m) return { ok: false, error: 'unknown' };
  if (isReceived(appId)) return { ok: false, error: 'received' };
  const action = readDeclared(m).actions.find((a) => a.id === actionId);
  if (!action) return { ok: false, error: 'unknown' };
  const ws = runner?.pick();
  if (!ws) return { ok: false, error: 'no-window' };
  const requestId = `run-${crypto.randomUUID()}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      resolve({ ok: false, error: 'timeout' });
    }, timeoutMs);
    pending.set(requestId, { resolve, timer });
    runner.send(ws, { type: 'runAction', requestId, appId, action: actionId, params: fillParams(action, params), title: action.title });
  });
}

/** {type:"actionResult", requestId, ok, text?, error?} from the host. True if it answered a runAction. */
export function actionResult(msg) {
  const p = pending.get(msg.requestId);
  if (!p) return false;
  clearTimeout(p.timer);
  pending.delete(msg.requestId);
  p.resolve({ ok: !!msg.ok, ...(msg.text ? { text: String(msg.text).slice(0, 200) } : {}), ...(msg.error ? { error: String(msg.error).slice(0, 200) } : {}) });
  return true;
}
