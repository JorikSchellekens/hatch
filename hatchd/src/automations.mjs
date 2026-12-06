// Automations (SPEC 6.9): "at 9pm if I've had fewer than 6 glasses, nudge me".
// hatchd owns them: it turns the owner's words into an automation (one
// tool-less Haiku call with a JSON schema), validates it, stores it in Hatch's
// private storage with a revision history (the bar's Undo), and tells Android,
// which runs them with no screen (modules/hatch-engine Automations.kt).
//
// File ($HATCH_PRIVATE/automations.json, never on /sdcard):
//   {"rev":"<hex>","items":[{id,name,on,created,trigger,condition?,steps}]}
// History ($HATCH_PRIVATE/automations-history.json): the last 50 revisions,
// [{rev, t, text, items}]; restoring "<rev>^" puts back the items before it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.mjs';
import { claudeOnce } from './claude.mjs';
import * as apps from './apps.mjs';
import { readDeclared, fillParams, normalize } from './actions.mjs';

const dir = () => process.env.HATCH_PRIVATE || path.join(os.homedir(), '.hatch');
export const file = () => path.join(dir(), 'automations.json');
const historyFile = () => path.join(dir(), 'automations-history.json');

export const MAX_AUTOMATIONS = 30;
const MAX_STEPS = 5;
const ID_RE = /^[0-9a-f]{6,12}$/;
const COLLECTION_RE = /^[a-z][a-z0-9_-]{0,31}(\.[a-z][a-z0-9_-]{0,31}){1,3}$/;
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const SINCE = ['hour', 'today', '24h', 'week', '7d'];
const OPS = ['<', '<=', '>', '>=', '==', '!='];
const TRIGGERS = ['time', 'once', 'interval', 'charging', 'battery', 'wifi', 'notification', 'data'];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---- storage ---------------------------------------------------------------

export function read() {
  try {
    const j = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return { rev: typeof j.rev === 'string' ? j.rev : null, items: Array.isArray(j.items) ? j.items : [] };
  } catch {
    return { rev: null, items: [] };
  }
}

function readHistory() {
  try {
    const h = JSON.parse(fs.readFileSync(historyFile(), 'utf8'));
    return Array.isArray(h) ? h : [];
  } catch {
    return [];
  }
}

/** Atomic write (tmp + rename); Android reads the file at any time. */
function writeJson(f, value) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, f);
}

let onChange = () => {};
/** index.mjs: called after every change (prints @@hatch:automations for EngineV2). */
export function onChanged(fn) {
  onChange = fn;
}

/** Saves `items` as a new revision; returns its id. */
export function save(items, text) {
  const rev = crypto.randomBytes(4).toString('hex');
  const h = readHistory();
  // The first revision also records what was there before it (nothing), so "<rev>^" works.
  if (!h.length) h.push({ rev: '00000000', t: Date.now(), text: '', items: read().items });
  h.push({ rev, t: Date.now(), text: String(text || '').slice(0, 200), items });
  writeJson(historyFile(), h.slice(-50));
  writeJson(file(), { rev, items });
  onChange();
  return rev;
}

/** Undo: "<rev>^" restores the items before that revision, as a new revision. */
export function restore(commit) {
  const m = /^([0-9a-f]{4,40})(\^|~(\d+))?$/.exec(String(commit));
  if (!m) return null;
  const h = readHistory();
  const i = h.findIndex((e) => e.rev === m[1]);
  if (i < 0) return null;
  const back = m[2] ? (m[3] ? Number(m[3]) : 1) : 0;
  const target = h[i - back];
  if (!target) return null;
  return save(target.items, `Go back to ${commit}`);
}

// ---- validation ------------------------------------------------------------

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function hhmm(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** The local apps' declared actions, by "appId/actionId". */
function actionIndex() {
  const out = new Map();
  for (const { appId, name } of apps.listApps()) {
    const m = apps.readManifest(appId);
    if (!m || m.origin === 'received') continue;
    for (const a of readDeclared(m).actions) out.set(`${appId}/${a.id}`, { appId, appName: name, ...a });
  }
  return out;
}

function isLocalApp(appId) {
  if (!apps.ID_RE.test(String(appId)) || appId === 'home') return false;
  const m = apps.readManifest(appId);
  return !!m && m.origin !== 'received';
}

function cleanTrigger(t, errors) {
  const type = t?.type;
  if (!TRIGGERS.includes(type)) return errors.push(`trigger type must be one of ${TRIGGERS.join(', ')}`), null;
  switch (type) {
    case 'time': {
      const at = hhmm(t.at);
      if (!at) return errors.push('time trigger needs "at" like "21:00"'), null;
      const days = Array.isArray(t.days) ? [...new Set(t.days.map(Number).filter((d) => d >= 1 && d <= 7))].sort() : [];
      return { type, at, ...(days.length && days.length < 7 ? { days } : {}) };
    }
    case 'once': {
      const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})$/.exec(String(t.at || '').trim());
      const time = m && hhmm(m[2]);
      if (!m || !time || Number.isNaN(Date.parse(`${m[1]}T${time}:00`))) return errors.push('once trigger needs "at" like "2026-12-07T09:00"'), null;
      return { type, at: `${m[1]}T${time}` };
    }
    case 'interval': {
      const minutes = Math.round(Number(t.minutes));
      if (!Number.isFinite(minutes) || minutes < 15 || minutes > 7 * 24 * 60) return errors.push('interval trigger needs "minutes" from 15 to 10080'), null;
      return { type, minutes };
    }
    case 'charging':
      return { type, on: t.on !== false };
    case 'battery': {
      const below = Math.round(Number(t.below));
      if (!Number.isFinite(below) || below < 1 || below > 99) return errors.push('battery trigger needs "below" from 1 to 99'), null;
      return { type, below };
    }
    case 'wifi': {
      const ssid = str(t.ssid, 32);
      if (!ssid) return errors.push('wifi trigger needs the network name "ssid"'), null;
      return { type, ssid };
    }
    case 'notification': {
      const pkg = str(t.package, 100);
      if (!pkg || !PKG_RE.test(pkg) || pkg === 'dev.hatch') return errors.push('notification trigger needs the app\'s Android package name'), null;
      const contains = str(t.contains, 60);
      const label = str(t.label, 40);
      return { type, package: pkg, ...(label ? { label } : {}), ...(contains ? { contains } : {}) };
    }
    case 'data': {
      if (!COLLECTION_RE.test(String(t.collection))) return errors.push('data trigger needs a collection name like "water.glasses"'), null;
      return { type, collection: t.collection };
    }
  }
  return null;
}

function cleanCondition(c, errors) {
  if (c == null) return null;
  if (!COLLECTION_RE.test(String(c.collection))) return errors.push('condition needs a collection name'), null;
  const since = SINCE.includes(c.since) ? c.since : 'today';
  const measure = c.measure === 'count' || c.measure == null ? 'count' : /^sum:[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(String(c.measure)) ? c.measure : null;
  if (!measure) return errors.push('condition measure must be "count" or "sum:<field>"'), null;
  if (!OPS.includes(c.op)) return errors.push(`condition op must be one of ${OPS.join(' ')}`), null;
  const value = Number(c.value);
  if (!Number.isFinite(value)) return errors.push('condition needs a number "value"'), null;
  const where = {};
  for (const [k, v] of Object.entries(c.where && typeof c.where === 'object' ? c.where : {}).slice(0, 5)) {
    if (FIELD_RE.test(k) && ['string', 'number', 'boolean'].includes(typeof v)) where[k] = v;
  }
  return { collection: c.collection, since, ...(Object.keys(where).length ? { where } : {}), measure, op: c.op, value };
}

function cleanParams(index, key, params) {
  const a = index.get(key);
  return a ? fillParams(a, params && typeof params === 'object' ? params : {}) : {};
}

function cleanSteps(steps, trigger, errors) {
  const index = actionIndex();
  const out = [];
  for (const s of (Array.isArray(steps) ? steps : []).slice(0, MAX_STEPS)) {
    switch (s?.type) {
      case 'action': {
        const key = `${s.appId}/${s.action}`;
        if (!isLocalApp(s.appId)) {
          errors.push(`"${s.appId}" is not one of the owner's own apps`);
          break;
        }
        if (!index.has(key)) {
          errors.push(`${key} is not a declared action`);
          break;
        }
        out.push({ type: 'action', appId: s.appId, action: s.action, params: cleanParams(index, key, s.params) });
        break;
      }
      case 'notify': {
        const body = str(s.body, 160);
        if (!body) {
          errors.push('notify step needs a "body"');
          break;
        }
        const buttons = [];
        for (const b of (Array.isArray(s.buttons) ? s.buttons : []).slice(0, 2)) {
          const key = `${b?.appId}/${b?.action}`;
          const label = str(b?.label, 24);
          if (!label || !isLocalApp(b?.appId) || !index.has(key)) {
            errors.push(`button ${JSON.stringify(b?.label ?? '')} must run a declared action of one of the owner's apps`);
            continue;
          }
          buttons.push({ label, appId: b.appId, action: b.action, params: cleanParams(index, key, b.params) });
        }
        const open = s.open != null && isLocalApp(s.open) ? s.open : null;
        out.push({ type: 'notify', body, ...(buttons.length ? { buttons } : {}), ...(open ? { open } : {}) });
        break;
      }
      case 'write': {
        if (!COLLECTION_RE.test(String(s.collection))) {
          errors.push('write step needs a collection name');
          break;
        }
        if (!isLocalApp(s.app)) {
          errors.push('write step needs "app": the owner\'s app the record belongs to');
          break;
        }
        const fields = {};
        for (const [k, v] of Object.entries(s.fields && typeof s.fields === 'object' ? s.fields : {}).slice(0, 10)) {
          if (FIELD_RE.test(k) && ['string', 'number', 'boolean'].includes(typeof v) && !['id', 'at', 'app'].includes(k)) fields[k] = typeof v === 'string' ? v.slice(0, 200) : v;
        }
        out.push({ type: 'write', collection: s.collection, app: s.app, fields });
        break;
      }
      case 'open': {
        if (!isLocalApp(s.appId)) {
          errors.push('open step needs one of the owner\'s apps');
          break;
        }
        out.push({ type: 'open', appId: s.appId });
        break;
      }
      default:
        errors.push(`step type must be action, notify, write or open`);
    }
  }
  if (!out.length && !errors.length) errors.push('an automation needs at least one step');
  // No loops: an automation started by a collection must not change it.
  if (trigger?.type === 'data') {
    if (out.some((s) => s.type === 'action' || (s.type === 'write' && s.collection === trigger.collection))) {
      errors.push('an automation started by new data cannot run actions or write to the same collection');
    }
  }
  return out;
}

/**
 * A clean automation from Claude's answer, or {errors}. `prev` keeps the id,
 * created time and on/off of the automation it replaces.
 */
export function validate(input, prev = null) {
  const errors = [];
  const name = str(input?.name, 40);
  if (!name) errors.push('an automation needs a short "name" like "Water nudge"');
  const trigger = cleanTrigger(input?.trigger, errors);
  const condition = cleanCondition(input?.condition, errors);
  const steps = trigger ? cleanSteps(input?.steps, trigger, errors) : [];
  if (errors.length) return { errors };
  return {
    automation: {
      id: prev?.id ?? crypto.randomBytes(4).toString('hex'),
      name,
      on: prev ? prev.on !== false : true,
      created: prev?.created ?? Date.now(),
      trigger,
      ...(condition ? { condition } : {}),
      steps,
    },
  };
}

// ---- words -----------------------------------------------------------------

function daysLine(days) {
  if (!days?.length) return 'every day';
  const k = days.join(',');
  if (k === '1,2,3,4,5') return 'weekdays';
  if (k === '6,7') return 'weekends';
  return days.map((d) => DAY_NAMES[d - 1]).join(', ');
}

/** When it runs, in a few plain words (COPY auto.when.*). */
export function whenLine(t) {
  switch (t?.type) {
    case 'time':
      return `${daysLine(t.days)} at ${t.at}`; // auto.when.time
    case 'once': {
      const [d, time] = t.at.split('T');
      const today = new Date();
      const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      if (d === iso) return `today at ${time}`; // auto.when.today
      const date = new Date(`${d}T00:00:00`);
      return `${date.getDate()} ${date.toLocaleString('en-GB', { month: 'short' })} at ${time}`; // auto.when.once
    }
    case 'interval':
      return t.minutes % 60 === 0 ? `every ${t.minutes === 60 ? 'hour' : `${t.minutes / 60} hours`}` : `every ${t.minutes} minutes`; // auto.when.interval
    case 'charging':
      return t.on ? 'when charging starts' : 'when you unplug'; // auto.when.charging, auto.when.unplug
    case 'battery':
      return `when battery is under ${t.below}%`; // auto.when.battery
    case 'wifi':
      return `when you join ${t.ssid}`; // auto.when.wifi
    case 'notification':
      return `when ${t.label || t.package} notifies you`; // auto.when.notification
    case 'data':
      return `when you add to ${t.collection}`; // auto.when.data
  }
  return '';
}

/** One automation for Settings and the list answer. */
export function summary(a) {
  return { id: a.id, name: a.name, on: a.on !== false, when: whenLine(a.trigger), trigger: a.trigger.type };
}

export function list() {
  return read().items.map(summary);
}

const joinNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** The bar's line for each kind of answer (COPY bar.auto.*), at most about 60 characters. */
export const LINES = {
  created: (a) => `${a.name}: ${whenLine(a.trigger)}`, // bar.auto.created
  changed: (a) => `${a.name}: now ${whenLine(a.trigger)}`, // bar.auto.changed
  paused: (a) => `${a.name} is off`, // bar.auto.paused
  resumed: (a) => `${a.name} is on again`, // bar.auto.resumed
  deleted: (a) => `Removed ${a.name}`, // bar.auto.deleted
  none: 'No automations yet', // bar.auto.listNone
  // Name and schedule each, so the answer can be read without opening Settings. The bar
  // shows up to two lines (about 80 characters) and holds them longer.
  list: (items) => {
    const each = items.map((a) => `${a.name}${a.on === false ? ' (off)' : ''}, ${whenLine(a.trigger)}`);
    const all = each.join('; ');
    if (all.length <= 80) return all; // bar.auto.list
    const names = joinNames(items.map((a) => (a.on === false ? `${a.name} (off)` : a.name)));
    if (names.length + 16 <= 80) return `${items.length} automations: ${names}`; // bar.auto.listNames
    return `${items.length} automations, see Settings`; // bar.auto.listMany
  },
  cant: "Hatch can't do that on its own yet", // bar.auto.cant
  which: 'Which automation? Say its name.', // bar.auto.which
};

// ---- routing ----------------------------------------------------------------

const AUTO_RE =
  /\b(every ?(day|morning|evening|night|week|weekday|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|hour|\d+ ?(min(ute)?s?|hours?))|each (day|morning|evening|night)|at \d{1,2}([:.]\d{2})? ?(am|pm|o'?clock)?\b|at (noon|midnight)|tonight at|tomorrow at|when(ever)? (i|my|the battery|battery|i'?m)\b|remind me|nudge me|notify me|ping me|automations?|reminders?|nudges?)/i;
// Words that mean an automation even in "make me a ..." requests.
const STRONG_RE = /\b(remind me|nudge me|notify me|ping me|automations?|every ?(day|morning|evening|night|week|weekday|hour|\d+)|whenever|when (i|my)\b)/i;
const IT_RE = /\b(it|that|this one)\b/i;
const MANAGE_RE = /\b(stop|pause|turn (it )?off|switch (it )?off|disable|delete|remove|cancel|get rid of|resume|turn (it )?on|switch (it )?on|change|move|make|set)\b/i;

let lastTouched = { id: null, t: 0 }; // "change it to 10pm" right after making one

/**
 * True when the words are probably about automations: the rules (microseconds),
 * before any Claude call. Also the name of an existing automation, and "it"
 * within 10 minutes of the last automation change.
 */
/** A question about automations ("what automations do I have?"): the bar says Checking, not Setting that up. */
export function isQuestion(text) {
  const t = String(text || '').trim();
  return /\?$/.test(t) || /^(what|which|how many|do i|have i|list|show|tell me (what|which))\b/i.test(t);
}

export function strongAutomation(text) {
  return STRONG_RE.test(String(text || ''));
}

export function looksLikeAutomation(text) {
  const t = String(text || '');
  if (AUTO_RE.test(t)) return true;
  const said = normalize(t);
  const items = read().items;
  if (items.some((a) => a.name && said.includes(normalize(a.name)))) return true;
  if (lastTouched.id && Date.now() - lastTouched.t < 10 * 60 * 1000 && IT_RE.test(t) && MANAGE_RE.test(t)) return true;
  return false;
}

// ---- asking Claude ----------------------------------------------------------

const VALUE = { type: ['string', 'number', 'boolean'] };
const AUTOMATION_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Short neutral name from what it does, like "Water nudge"; no time of day the owner did not say' },
    trigger: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: TRIGGERS },
        at: { type: 'string', description: 'time: "HH:MM" 24h; once: "YYYY-MM-DDTHH:MM" local' },
        days: { type: 'array', items: { type: 'number' }, description: 'time: ISO weekdays 1 (Mon) to 7 (Sun); leave out for every day' },
        minutes: { type: 'number', description: 'interval: at least 15' },
        on: { type: 'boolean', description: 'charging: true when charging starts, false when unplugged' },
        below: { type: 'number', description: 'battery: percent' },
        ssid: { type: 'string', description: 'wifi: network name' },
        package: { type: 'string', description: 'notification: Android package name, like com.whatsapp' },
        label: { type: 'string', description: 'notification: the app\'s name, like WhatsApp' },
        contains: { type: 'string', description: 'notification: only when its text contains this' },
        collection: { type: 'string', description: 'data: collection name' },
      },
      required: ['type'],
    },
    condition: {
      type: 'object',
      properties: {
        collection: { type: 'string' },
        since: { type: 'string', enum: SINCE },
        where: { type: 'object', additionalProperties: VALUE },
        measure: { type: 'string', description: '"count", or "sum:<field>"' },
        op: { type: 'string', enum: OPS },
        value: { type: 'number' },
      },
      required: ['collection', 'measure', 'op', 'value'],
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['action', 'notify', 'write', 'open'] },
          appId: { type: 'string', description: 'action, open: the app id' },
          action: { type: 'string', description: 'action: the action id' },
          params: { type: 'object', additionalProperties: VALUE },
          body: { type: 'string', description: 'notify: the text; {result} is the last action\'s answer' },
          buttons: {
            type: 'array',
            items: { type: 'object', properties: { label: { type: 'string' }, appId: { type: 'string' }, action: { type: 'string' }, params: { type: 'object', additionalProperties: VALUE } }, required: ['label', 'appId', 'action'] },
          },
          open: { type: 'string', description: 'notify: app id to open when the notification is tapped' },
          collection: { type: 'string', description: 'write: collection name' },
          app: { type: 'string', description: 'write: the app id the record belongs to' },
          fields: { type: 'object', additionalProperties: VALUE },
        },
        required: ['type'],
      },
    },
  },
  required: ['name', 'trigger', 'steps'],
};

const SCHEMA = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: ['create', 'update', 'delete', 'pause', 'resume', 'list', 'none', 'needsApp', 'cant', 'which'] },
    id: { type: 'string', description: 'update, delete, pause, resume: the id of the automation from the list' },
    automation: AUTOMATION_SCHEMA,
    appRequest: { type: 'string', description: 'needsApp: what the new app should do, in the owner\'s words' },
    appName: { type: 'string', description: 'needsApp: a short title-case name for that app, 1 to 3 words' },
  },
  required: ['op'],
};

const actionLine = (a) =>
  `- ${a.appId}/${a.id}: "${a.title}" in ${a.appName}` +
  (Object.keys(a.params || {}).length ? ` (params: ${Object.entries(a.params).map(([k, p]) => `${k} ${p.type}${p.default !== undefined ? ` = ${JSON.stringify(p.default)}` : ''}`).join(', ')})` : '');

function localNow(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}, ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()]}`;
}

export function promptFor(text, { actions = [], collections = [], items = read().items, appId = null, recentId = null, note = null, now = new Date() } = {}) {
  return (
    `You manage Hatch automations on the owner's Android phone. Hatch runs them in the background with no screen.\n` +
    `The owner said${appId ? ` (inside their app "${appId}")` : ''}:\n\n"${text}"\n\n` +
    `Now: ${localNow(now)}.\n\n` +
    `Their automations (JSON):\n${JSON.stringify(items.map(({ created: _c, ...a }) => a))}\n` +
    (recentId ? `The one they changed last (what "it" means): ${recentId}\n` : '') +
    `\nActions their apps offer (an automation can only do things through these, by appId/actionId):\n${actions.length ? actions.map(actionLine).join('\n') : '(none)'}\n\n` +
    `Their data collections (names and field types; values stay on the phone):\n${collections.length ? collections.map((c) => `- ${c.name} (${c.owner ?? 'unknown app'}): ${Object.entries(c.fields || {}).map(([k, t]) => `${k} ${t}`).join(', ') || 'no fields yet'}`).join('\n') : '(none)'}\n\n` +
    `Answer with op:\n` +
    `- "create": a new automation. Triggers: time (at "HH:MM", days), once (at "YYYY-MM-DDTHH:MM"), interval (minutes >= 15), charging (on), battery (below %), wifi (ssid; "when I get home" means joining their home wifi: ask its name by answering "cant" if you do not know it), notification (package, label), data (collection). ` +
    `Optional condition: one number from a collection (count, or sum:<field>, since hour|today|24h|week|7d, optional where) compared with a value, e.g. "fewer than 6 glasses today" is {collection:"water.glasses", since:"today", measure:"count", op:"<", value:6}. ` +
    `Steps: action (run an app's action), notify (body; {result} is the last action's answer; buttons that run actions, e.g. an "Add a glass" button; open: an app id), write (a record with fields to a collection, app: the app it belongs to), open (a notification that opens an app). "Tell me X" means: run the action that gets X, then notify with body "{result}". "Nudge me" means a notify step. Name it in 1 to 3 plain words from what it does (\"Water count\", not \"Morning water count\"): no time of day or other words the owner did not say.\n` +
    `- "update" with the id and the whole changed automation; "delete" (remove it), "pause" (stop, turn off), "resume" (turn back on) with the id.\n` +
    `- "list": they ask what automations they have.\n` +
    `- "needsApp": an automation is wanted but no listed action can do the main part; give appRequest, what an app should do for it.\n` +
    `- "cant": Android does not let an app do it (like turning on Wi-Fi or changing system settings), or you need to know something you cannot guess.\n` +
    `- "which": they want to change one but it is not clear which.\n` +
    `- "none": this is not about automations at all (for example making a new app, or a change to an app's looks).` +
    (note ? `\n\nYour last answer to this was not valid: ${note}. Answer again.` : '')
  );
}

/**
 * One Haiku call: what the words do to the automations. Resolves
 * {op, id?, automation?, appRequest?} or {op:"error", login?}.
 */
export async function ask(text, ctx = {}) {
  const t0 = Date.now();
  const items = read().items;
  const prompt = promptFor(text, { ...ctx, items, recentId: lastTouched.id && Date.now() - lastTouched.t < 10 * 60 * 1000 ? lastTouched.id : null });
  const r = await claudeOnce(
    config.apps,
    ['-p', '--model', config.classifyModel, '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), '--tools', '', '--no-session-persistence', prompt],
    { timeoutMs: 60000 }
  );
  try {
    const j = JSON.parse(r.stdout);
    if (j.is_error) return { op: 'error', login: /not logged in|\/login|authentication/i.test(j.result || ''), ms: Date.now() - t0 };
    const out = j.structured_output ?? (typeof j.result === 'string' ? JSON.parse(j.result) : null);
    if (out && typeof out.op === 'string') return { ...out, ms: Date.now() - t0 };
  } catch {}
  return { op: 'error', ms: Date.now() - t0 };
}

let chain = Promise.resolve();
/** Changes run one at a time, so two quick requests never lose one. */
function serial(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

/**
 * Applies Claude's answer. Resolves {kind, line, rev?, automation?, errors?}:
 * kind is created, changed, deleted, paused, resumed, list, none, needsApp,
 * cant, which or invalid. `rev` is set when something changed (the bar's Undo).
 */
export function apply(answer, text) {
  return serial(() => {
    const { items } = read();
    const find = () => items.find((a) => a.id === answer.id) ?? null;
    const touch = (id) => (lastTouched = { id, t: Date.now() });
    switch (answer.op) {
      case 'create': {
        if (items.length >= MAX_AUTOMATIONS) return { kind: 'cant', line: LINES.cant };
        const v = validate(answer.automation);
        if (v.errors) return { kind: 'invalid', errors: v.errors, line: LINES.cant };
        const rev = save([...items, v.automation], text);
        touch(v.automation.id);
        return { kind: 'created', rev, automation: v.automation, line: LINES.created(v.automation) };
      }
      case 'update': {
        const prev = find();
        if (!prev) return { kind: 'which', line: LINES.which };
        const v = validate(answer.automation, prev);
        if (v.errors) return { kind: 'invalid', errors: v.errors, line: LINES.cant };
        const rev = save(items.map((a) => (a.id === prev.id ? v.automation : a)), text);
        touch(prev.id);
        return { kind: 'changed', rev, automation: v.automation, line: LINES.changed(v.automation) };
      }
      case 'delete':
      case 'pause':
      case 'resume': {
        const prev = find();
        if (!prev) return { kind: 'which', line: LINES.which };
        const next = answer.op === 'delete' ? items.filter((a) => a.id !== prev.id) : items.map((a) => (a.id === prev.id ? { ...a, on: answer.op === 'resume' } : a));
        const rev = save(next, text);
        touch(prev.id);
        const kind = answer.op === 'delete' ? 'deleted' : answer.op === 'pause' ? 'paused' : 'resumed';
        return { kind, rev, automation: prev, line: LINES[kind](prev) };
      }
      case 'list':
        return { kind: 'list', line: items.length ? LINES.list(items) : LINES.none, items: items.map(summary) };
      case 'needsApp':
        return { kind: 'needsApp', appRequest: str(answer.appRequest, 300) ?? text, appName: str(answer.appName, 40) };
      case 'cant':
        return { kind: 'cant', line: LINES.cant };
      case 'which':
        return { kind: 'which', line: LINES.which };
      default:
        return { kind: 'none' };
    }
  });
}

/** Settings' switch: on or off by id. Resolves the new list, or null for an unknown id. */
export function setOn(id, on) {
  return serial(() => {
    const { items } = read();
    if (!ID_RE.test(String(id)) || !items.some((a) => a.id === id)) return null;
    save(items.map((a) => (a.id === id ? { ...a, on: !!on } : a)), on ? 'Switched on in Settings' : 'Switched off in Settings');
    return list();
  });
}

/** `AUTOMATION: <request>` lines at the end of an app turn's answer (sdk/miniapp-CLAUDE.md). */
export function requestsIn(answer) {
  return [...String(answer || '').matchAll(/^\s*AUTOMATION:\s*(.+?)\s*$/gim)].map((m) => m[1]).slice(0, 2);
}

export function withoutRequests(answer) {
  return String(answer || '').replace(/^\s*AUTOMATION:.*$/gim, '').trim();
}
