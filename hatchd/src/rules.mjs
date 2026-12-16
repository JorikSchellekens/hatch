// Rules (SPEC 6.9): hatchd's part. Rules live in the apps: <app>/rules.json,
// written by Claude with the code or by hatchd for a quick rule said in the
// bar. This file
//   - checks an app's rules.json after a turn (the errors go to the fix round),
//   - compiles every app's rules into one registry in Hatch's private storage
//     (rules/code.json) after any change to the apps folder, and tells Android,
//   - turns the owner's words into a quick rule (one Haiku call), a change to
//     one, or a list, and plans the rules.json write (the engine commits it, so
//     the bar's Undo is a normal restore),
//   - moves the 2026-12-06 automations into the Automations app once,
//   - counts background Claude tasks (at most CLAUDE_PER_DAY).
// Android (Rules.kt) owns the switches, the runtime rules apps set, the saved
// places and the run log; hatchd only reads those files.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readInside } from '../bundler/inside.mjs';
import { config } from './config.mjs';
import { claudeOnce } from './claude.mjs';
import * as apps from './apps.mjs';
import { readDeclared, normalize } from './actions.mjs';
import * as core from './rules/core.mjs';
import { getCatalog } from './data.mjs';
import { isReceived } from './received.mjs';

export { core };

const priv = () => process.env.HATCH_PRIVATE || path.join(os.homedir(), '.hatch');
const dir = () => path.join(priv(), 'rules');
export const registryFile = () => path.join(dir(), 'code.json');
const stateFile = () => path.join(dir(), 'state.json');
const runtimeDir = () => path.join(dir(), 'runtime');
const placesFile = () => path.join(dir(), 'places.json');
const runsFile = () => path.join(dir(), 'runs.jsonl');
const claudeFile = () => path.join(dir(), 'claude.json');
const oldFile = () => path.join(priv(), 'automations.json');

/** The default app that owns rules said on home (apps-default/automations). */
export const MANAGER = 'automations';
/** Background Claude tasks a day, across all rules (owner 2026-12-07: "a small daily cap"). */
export const CLAUDE_PER_DAY = 3;
/**
 * Claude steps that only read and answer ("answer": no app changes), a day.
 * A policy cap, not a measurement: a screenshot rule may run often, and each
 * answer costs the owner's usage.
 */
export const ASK_PER_DAY = 20;

export const rulesPath = (appId) => path.join(apps.appDir(appId), 'rules.json');

function readJson(f, fallback) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Atomic write (tmp + rename): Android reads these files at any time. */
function writeJson(f, value, pretty = false) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, pretty ? 2 : 0) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, f);
}

// ---- one app's rules ------------------------------------------------------------

export function isLocalApp(appId) {
  if (!apps.ID_RE.test(String(appId))) return false;
  // Home is always the owner's own (a morning brief written onto it), app.json or not.
  if (appId === 'home') return apps.isApp('home');
  const m = apps.readManifest(appId);
  return !!m && !isReceived(appId);
}

/** Which app holds an imported hatch.data collection, when `app` has none of that name and exactly one app does. */
export function ownerOf(collection, app, list = getCatalog()) {
  if (list.some((c) => c.app === app && c.name === collection)) return null;
  const owners = list.filter((c) => c.name === collection && c.old === 'hatch.data').map((c) => c.app);
  return owners.length === 1 ? owners[0] : null;
}

/** The validation context for rules owned by `appId`. */
export function contextFor(appId) {
  return {
    app: appId,
    received: isReceived(appId),
    isLocalApp,
    ownerOf,
    action: (a, id) => {
      const mm = apps.readManifest(a);
      if (!mm || isReceived(a)) return null;
      const d = readDeclared(mm).actions.find((x) => x.id === id);
      return d ? { params: d.params } : null;
    },
  };
}

/** {present, raw, rules, errors} for an app's rules.json. */
export function readApp(appId) {
  const f = rulesPath(appId);
  if (!fs.existsSync(f)) return { present: false, raw: null, rules: [], errors: [] };
  let raw;
  try {
    raw = JSON.parse(readInside(path.dirname(f), f));
  } catch (e) {
    return { present: true, raw: null, rules: [], errors: [`${e?.outside ? '' : 'rules.json is not valid JSON: '}${String(e?.message || e).slice(0, 160)}`] };
  }
  const v = core.validateRules(raw, contextFor(appId));
  return { present: true, raw, ...v };
}

/** The turn check: one line per problem in the app's rules.json ([] when fine or absent). */
export function checkApp(appId) {
  return readApp(appId).errors;
}

/** Replaces an app's rules, keeping any other keys in its rules.json. */
export function writeApp(appId, rules) {
  const { raw } = readApp(appId);
  const base = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  fs.writeFileSync(rulesPath(appId), JSON.stringify({ ...base, rules }, null, 2) + '\n');
}

// ---- the registry ------------------------------------------------------------------

let onChange = () => {};
/** index.mjs: called when the registry changed (prints @@hatch:automations for EngineV2). */
export function onChanged(fn) {
  onChange = fn;
}

/**
 * Every app's valid rules, as Android reads them:
 * {v, rules: [{key, app, source, received, ...rule, caps}], errors: {appId: [...]}}.
 * Writes rules/code.json only when it changed. Returns true when it did.
 */
export function compile() {
  const rules = [];
  const errors = {};
  // Home too: listApps() leaves home out, but a rule said on home lives in home/rules.json
  // (device 2026-12-07: "every evening at 9..." from the home bar never armed).
  for (const appId of ['home', ...apps.listApps().map((x) => x.appId)]) {
    const r = readApp(appId);
    if (!r.present) continue;
    if (r.errors.length) errors[appId] = r.errors.slice(0, 10);
    const received = isReceived(appId);
    for (const rule of r.rules) rules.push({ key: `${appId}/${rule.id}`, app: appId, source: 'code', ...(received ? { received: true } : {}), ...rule, caps: core.capsOf(rule, { received }) });
  }
  const next = { v: 1, rules, errors };
  const prev = readJson(registryFile(), null);
  if (prev && JSON.stringify({ v: prev.v, rules: prev.rules, errors: prev.errors }) === JSON.stringify(next)) return false;
  writeJson(registryFile(), { ...next, t: Date.now() });
  return true;
}

/** Compiles now and tells Android when something changed. */
export function sync() {
  try {
    if (compile()) onChange();
  } catch (e) {
    console.log(new Date().toISOString(), 'rules sync failed', String(e?.message || e));
  }
}

let syncTimer = null;
/** After a change to the apps folder: one compile for a burst of changes. */
export function scheduleSync(ms = 300) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, ms);
}

// ---- what Android keeps (read only here) ----------------------------------------------

export function overrides() {
  const s = readJson(stateFile(), {});
  return s && typeof s.overrides === 'object' && s.overrides ? s.overrides : {};
}

export function places() {
  const p = readJson(placesFile(), {});
  return Array.isArray(p?.places) ? p.places.filter((x) => x && typeof x.name === 'string') : [];
}

export function runtimeRules() {
  const out = [];
  let files = [];
  try {
    files = fs.readdirSync(runtimeDir()).filter((f) => f.endsWith('.json'));
  } catch {}
  for (const f of files) {
    const app = f.slice(0, -5);
    if (!apps.isApp(app)) continue;
    const j = readJson(path.join(runtimeDir(), f), {});
    for (const r of Array.isArray(j?.rules) ? j.rules : []) if (r && typeof r.id === 'string' && r.when) out.push({ key: `${app}/~${r.id}`, app, source: 'runtime', ...r });
  }
  return out;
}

export function recentRuns(limit = 50) {
  try {
    return fs
      .readFileSync(runsFile(), 'utf8')
      .trim()
      .split('\n')
      .slice(-limit)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

// ---- what the phone allows (never silent about it) ----------------------------------------

const accessFile = () => path.join(dir(), 'access.json');
const grantsFile = (appId) => path.join(priv(), 'grants', `${appId}.json`);

/**
 * {kind: allowed} for the Android settings in core.ACCESS_KINDS, as Android
 * last wrote them (RuleAccess.kt, on every rules sync and when Hatch comes
 * to the front). null when Android never wrote it: then hatchd does not know
 * and claims nothing.
 */
export function phoneAccess() {
  const j = readJson(accessFile(), null);
  if (!j || typeof j !== 'object') return null;
  const out = {};
  for (const k of core.ACCESS_KINDS) if (typeof j[k] === 'boolean') out[k] = j[k];
  return out;
}

/** The kinds the phone does not allow (kinds Android did not report are not claimed). */
export function lacking(kinds, access = phoneAccess()) {
  if (!access) return [];
  return kinds.filter((k) => access[k] === false);
}

/** Hatch's personal grants: asked per app, for the owner's own apps too (mirror: Grants.kt PERSONAL). */
const PERSONAL = new Set(['health', 'calendar', 'calendarWrite', 'contacts', 'photos', 'auto:place', 'auto:nearby', 'auto:apps', 'auto:claude', 'auto:manage', 'auto:media', 'notificationLog']);
const isPersonal = (cap) => PERSONAL.has(cap) || (cap.startsWith('notifications:') && cap.length > 14);

/**
 * Hatch grants a rule of `appId` needs and the app does not have saved
 * ("Always"). The owner's own apps only ask for personal ones; an app from
 * someone else asks for all. An "Allow once" still running is not seen here,
 * so at worst the bar offers an Allow that finds nothing left to ask.
 */
export function missingGrants(appId, rule) {
  const received = isReceived(appId);
  const saved = readJson(grantsFile(appId), {}) || {};
  return core.capsOf(rule, { received }).filter((c) => (received || isPersonal(c)) && saved[c] !== true);
}

/** Every app's rules.json rules as {key: JSON}, to see what a turn added or changed. */
export function snapshot() {
  const out = {};
  for (const appId of ['home', ...apps.listApps().map((x) => x.appId)]) {
    for (const rule of readApp(appId).rules) out[`${appId}/${rule.id}`] = JSON.stringify(rule);
  }
  return out;
}

/** The done card's line per need (bar.allow.*, design/COPY.md). */
export const ALLOW_LINES = {
  notifications: 'It can tell you once you allow notifications', // bar.allow.notifications
  notificationAccess: 'Works once Hatch can read notifications', // bar.allow.notificationAccess
  usageAccess: 'Works from anywhere once you allow usage access', // bar.allow.usageAccess
  backgroundLocation: 'Works once location is allowed all the time', // bar.allow.backgroundLocation
  location: 'Works once you allow location', // bar.allow.location
  exactAlarm: 'Runs on the minute once you allow alarms', // bar.allow.exactAlarm
  dndAccess: 'Works once you allow Do Not Disturb access', // bar.allow.dndAccess
  calendar: 'Works once you allow the calendar', // bar.allow.calendar
  bluetooth: 'Works once you allow nearby devices', // bar.allow.bluetooth
  photos: 'Works once you allow photos', // bar.allow.photos
  phone: 'Works once you allow phone state', // bar.allow.phone
  grant: 'Starts once you allow it', // bar.allow.grant
  apps: 'Starts once you allow it to see which apps you open', // bar.allow.apps
  place: 'Starts once you allow it to use your places', // bar.allow.place
  media: 'Starts once you allow it to see new screenshots and photos', // bar.allow.media
  nearby: 'Starts once you allow it to look up places near you', // bar.allow.nearby
  notificationLog: 'Starts once you allow it to read your notifications', // bar.allow.notificationLog
  notificationsFrom: (label) => `Starts once you allow it to read ${label} notifications`, // bar.allow.notificationsFrom
};

/** A short name for a package: the few Claude uses most, else its last meaningful part. */
export function packageLabel(pkg) {
  const known = { 'com.whatsapp': 'WhatsApp', 'com.instagram.android': 'Instagram', 'com.spotify.music': 'Spotify', 'com.ubercab': 'Uber', 'org.telegram.messenger': 'Telegram', 'com.google.android.gm': 'Gmail', 'com.Slack': 'Slack' };
  if (known[pkg]) return known[pkg];
  const last = String(pkg).split('.').filter((p) => !['com', 'org', 'net', 'android', 'app', 'apps', 'mobile'].includes(p)).pop() || String(pkg);
  return last.charAt(0).toUpperCase() + last.slice(1);
}

function grantLine(cap) {
  if (cap === 'auto:apps') return ALLOW_LINES.apps;
  if (cap === 'auto:place') return ALLOW_LINES.place;
  if (cap === 'auto:media') return ALLOW_LINES.media;
  if (cap === 'auto:nearby') return ALLOW_LINES.nearby;
  if (cap === 'notificationLog') return ALLOW_LINES.notificationLog;
  if (cap.startsWith('notifications:')) return ALLOW_LINES.notificationsFrom(packageLabel(cap.slice(14)));
  return ALLOW_LINES.grant;
}

/**
 * What the rules a turn added or changed (and left on) need and the phone or
 * Hatch does not allow yet, in the order the bar asks: Android settings
 * first, then Hatch's grants. `before`: snapshot() from the turn's start.
 * {kind, line} for a setting; {kind: 'grant', cap, app, key, line} for a grant.
 */
export function turnNeeds(before, { after = snapshot(), access = phoneAccess() } = {}) {
  if (!before) return [];
  const settings = new Set();
  const grants = new Map();
  for (const [key, json] of Object.entries(after)) {
    if (before[key] === json) continue;
    let rule;
    try {
      rule = JSON.parse(json);
    } catch {
      continue;
    }
    if (rule.on === false) continue;
    const app = key.slice(0, key.indexOf('/'));
    for (const k of lacking(core.accessOf(rule), access)) settings.add(k);
    for (const cap of missingGrants(app, rule)) if (!grants.has(cap)) grants.set(cap, { kind: 'grant', cap, app, key, line: grantLine(cap) });
  }
  return [...core.ACCESS_KINDS.filter((k) => settings.has(k)).map((kind) => ({ kind, line: ALLOW_LINES[kind] })), ...grants.values()];
}

/** What each missing setting stops, for Claude (accessNote). */
const ACCESS_WHAT = {
  notifications: 'posting notifications (notify steps, "Tap to ..." prompts)',
  notificationAccess: "notification access (notification triggers; play steps starting and confirming music; cards that show other apps' notifications)",
  usageAccess: "usage access (appOpened on an Android app fires only when it is opened from Hatch's home)",
  backgroundLocation: 'location all the time (place triggers and states)',
  location: 'location (Wi-Fi names, sunrise and sunset)',
  exactAlarm: 'exact alarms (timed rules can run late)',
  dndAccess: 'Do Not Disturb access (dnd steps, the silent ringer)',
  calendar: 'the calendar (calendar triggers)',
  bluetooth: 'nearby devices (Bluetooth names)',
  phone: 'phone state (call triggers)',
};

/**
 * A line for the turn prompt: the Android settings this phone has not given
 * Hatch, so Claude knows instead of guessing. '' when it allows them all or
 * Android never said.
 */
export function accessNote(access = phoneAccess()) {
  const missing = lacking(core.ACCESS_KINDS, access);
  if (!missing.length) return '';
  return (
    `\n\n(Hatch note, not from the person: this phone has not given Hatch ${missing.map((k) => ACCESS_WHAT[k]).join('; ')}. ` +
    `A rule or card that needs one of these does not work until the person allows it: say so in one plain line ` +
    `("It starts working once you allow notification access"); the Done card shows an Allow button. Never say it works already.)`
  );
}

/** Every rule on the phone, for the bar's answers and the Settings list. */
export function all() {
  const reg = readJson(registryFile(), { rules: [] });
  const ov = overrides();
  return [...(reg.rules || []), ...runtimeRules()].map((r) => ({
    key: r.key,
    app: r.app,
    appName: apps.readManifest(r.app)?.name ?? r.app,
    source: r.source,
    id: r.id,
    name: r.name,
    on: core.effectiveOn(r, ov[r.key]),
    when: core.whenLine(r.when, { today: today() }),
    trigger: r.when?.type,
    rule: r,
  }));
}

function today(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** The old Settings list shape (home's settings, hatch.launcher.miniApps.automations). */
export function list() {
  return all().map((r) => ({ id: r.key, name: r.name, on: r.on, when: r.when, trigger: r.trigger, app: r.app }));
}

// ---- the bar: words to a quick rule --------------------------------------------------------

/** The app that owns a rule said in the bar: the app it was said in, else the Automations app. */
export function ownerFor(from) {
  if (from && from !== 'home' && isLocalApp(from)) return from;
  if (isLocalApp(MANAGER)) return MANAGER;
  return 'home';
}

const RULE_RE =
  /\b(every ?(day|morning|evening|night|week|weekday|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|hour|\d+ ?(min(ute)?s?|hours?))|each (day|morning|evening|night)|at \d{1,2}([:.]\d{2})? ?(am|pm|o'?clock)?\b|at (noon|midnight|sunrise|sunset)|tonight at|tomorrow at|when(ever)? (i|my|the|a|an|battery|i'?m|someone|uber|it'?s)\b|as soon as|if i (get|arrive|leave)|remind me|nudge me|notify me|ping me|automations?|reminders?|nudges?|triggers?|rules?)/i;
const STRONG_RE = /\b(remind me|nudge me|notify me|ping me|automations?|every ?(day|morning|evening|night|week|weekday|hour|\d+)|whenever|when (i|my|the|a|an|someone|uber)\b|as soon as|triggers?)/i;
const IT_RE = /\b(it|that|this one)\b/i;
const MANAGE_RE = /\b(stop|pause|turn (it )?off|switch (it )?off|disable|delete|remove|cancel|get rid of|resume|turn (it )?on|switch (it )?on|change|move|make|set)\b/i;

let lastTouched = { key: null, t: 0 }; // "change it to 10pm" right after making one
const recentKey = () => (lastTouched.key && Date.now() - lastTouched.t < 10 * 60 * 1000 ? lastTouched.key : null);

/** A question ("what automations do I have?"): the bar says Checking, not Setting that up. */
export function isQuestion(text) {
  const t = String(text || '').trim();
  return /\?$/.test(t) || /^(what|which|how many|do i|have i|list|show|tell me (what|which))\b/i.test(t);
}

export function strongRule(text) {
  return STRONG_RE.test(String(text || ''));
}

/** The rules (microseconds) before any Claude call; also a rule's name, and "it" just after one. */
export function looksLikeRule(text) {
  const t = String(text || '');
  if (RULE_RE.test(t)) return true;
  const said = normalize(t);
  if (all().some((r) => r.name && said.includes(normalize(r.name)))) return true;
  if (recentKey() && IT_RE.test(t) && MANAGE_RE.test(t)) return true;
  return false;
}

const actionLine = (a) =>
  `- ${a.appId}/${a.id}: "${a.title}" in ${a.appName}` +
  (Object.keys(a.params || {}).length ? ` (params: ${Object.entries(a.params).map(([k, p]) => `${k} ${p.type}${p.default !== undefined ? ` = ${JSON.stringify(p.default)}` : ''}`).join(', ')})` : '');

function localNow(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${today(now)} ${p(now.getHours())}:${p(now.getMinutes())}, ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()]}`;
}

const KINDS =
  `Events ("when", exactly one): time {at "HH:MM", days [1=Mon..7=Sun]}, once {at "YYYY-MM-DDTHH:MM"}, interval {minutes >= 15}, sun {event sunrise|sunset, offset minutes}, ` +
  `place {place: a saved place name, on arrive|leave} or {kind: ${core.PLACE_KINDS.join('|')}, on} (near any one), wifi {on connect|disconnect, ssid?}, bluetooth {on connect|disconnect, device?}, charging {on true|false}, battery {below % | above %}, ` +
  `screen {on on|off|unlock}, headphones {on connect|disconnect}, appOpened {package (Android) or app (Hatch app id)}, appClosed {package (Android) or app (Hatch app id)}, ` +
  `orientation {on faceDown|faceUp}, shake {}, call {on ringing|answered|ended|missed}, network {on roaming|offline|online}, ` +
  `notification {package (Android package, e.g. com.ubercab for Uber, com.whatsapp), label (its name), contains? (words), match? (a regular expression over title and text whose first group is a number), number? {op, value} (compares that number)}, ` +
  `calendar {on start|end, before minutes?}, media {kind screenshot|photo} (a new picture; {path} {uri}), data {collection, app?} (a record was added; app defaults to the rule's own app), event {name, app?} (an app emitted it), manual {} (only when run by hand).\n` +
  `States ("if", all must hold, optional): time {from, to}, day {days}, place {place, at bool}, wifi {ssid?, on bool}, bluetooth {device?, on bool}, charging {on}, battery {op, value}, screen {on}, dnd {on}, headphones {on}, ` +
  `data {collection, app?, since hour|today|24h|week|7d, where?, measure count|sum:<field>, op, value} (e.g. "fewer than 6 glasses today" is {type:"data", app:"water", collection:"glasses", since:"today", measure:"count", op:"<", value:6}).\n` +
  `Steps ("do", 1 to 8): action {action, app?, params?} (an app's action from the list; app defaults to the rule's own app), notify {body, title?, buttons? [{label, action, app?}], open? (app id)}, ` +
  `write {collection, fields} (a record in the rule's own app), open {app | package}, speak {text, volume? %}, play {query (song, artist or playlist name) | uri, package? (com.spotify.music for Spotify), volume? %}, dnd {mode off|priority|alarms|silence}, ` +
  `ringer {mode normal|vibrate|silent}, volume {stream media|ring|alarm|notification, percent}, torch {on}, timer {minutes, label?}, alarm {at, label?}, emit {name, data?}, claude {prompt, app?, answer?, with?} (Claude changes an app in the background; only when they ask for that; ` +
  `answer ["title","start"] makes it only read and answer values the later steps use as {title} {start}; with ["notifications"] gives it the last day's notifications). ` +
  `Text may use {result} (the last action's answer) and the event's values: {title} {text} {n} (notification; n is the number "match" found), {level}, {ssid}, {device}, {place}, {event}.\n` +
  `Every type field is "type", e.g. {"type": "time", "at": "21:00"}. "Tell me X" means: run the action that gets X, then notify with body "{result}". "Nudge me" or "remind me" means a notify step. ` +
  `"Ongoing" notifications that update (a ride's ETA) fire once per notification; "when the uber is 2 minutes away" is {type:"notification", package:"com.ubercab", label:"Uber", match:"(\\\\d+)\\\\s*min", number:{op:"<=", value:2}}.`;

export function promptFor(text, { actions = [], collections = [], rules = all(), appId = null, owner = MANAGER, recent = null, note = null, now = new Date(), placeList = places() } = {}) {
  const shown = rules.map((r) => ({ key: r.key, app: r.app, source: r.source, on: r.on, name: r.name, when: r.rule.when, if: r.rule.if, do: r.rule.do }));
  return (
    `You manage Hatch rules (automations) on the owner's Android phone. Hatch runs them in the background with no screen.\n` +
    `The owner said${appId ? ` (inside their app "${appId}")` : ''}:\n\n"${text}"\n\nNow: ${localNow(now)}.\n` +
    `A new rule will belong to the app "${owner}".\n\n` +
    `Their rules (JSON):\n${JSON.stringify(shown)}\n` +
    (recent ? `The one they changed last (what "it" means): ${recent}\n` : '') +
    `\nActions their apps offer (appId/actionId):\n${actions.length ? actions.map(actionLine).join('\n') : '(none)'}\n\n` +
    `Their apps' collections (app/collection and field types; values stay on the phone):\n${collections.length ? collections.map((c) => `- ${c.app}/${c.name}: ${Object.entries(c.fields || {}).map(([k, t]) => `${k} ${t}`).join(', ') || 'no fields yet'}`).join('\n') : '(none)'}\n\n` +
    `Saved places: ${placeList.length ? placeList.map((p) => p.name).join(', ') : '(none)'}\n\n` +
    `${KINDS}\n\n` +
    `Answer with op:\n` +
    `- "create" with "rule": {name (1 to 3 plain words from what it does, no time of day they did not say), when, if?, do}.\n` +
    `- "update" with "key" and the whole changed "rule"; "delete", "pause" (stop, turn off), "resume" (turn back on) with "key".\n` +
    `- "list": they ask what rules or automations they have.\n` +
    `- "needsCode": a rule is wanted but no listed action or step can do the main part; give "request": what the app should do, in their words, and "appName" for a new app.\n` +
    `- "needsPlace" with "place": they name a place that is not saved yet.\n` +
    `- "cant": Android does not let an app do it (like turning Wi-Fi or mobile data on or off), or you cannot know something you would have to guess.\n` +
    `- "which": they want to change one but it is not clear which.\n` +
    `- "none": this is not about rules or automations at all (making an app, changing how an app looks).` +
    (note ? `\n\nYour last answer to this was not valid: ${note}. Answer again.` : '')
  );
}

const SCHEMA = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: ['create', 'update', 'delete', 'pause', 'resume', 'list', 'needsCode', 'needsPlace', 'cant', 'which', 'none'] },
    key: { type: 'string', description: 'update, delete, pause, resume: the key of the rule from the list' },
    rule: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        when: { type: 'object' },
        if: { type: 'array', items: { type: 'object' } },
        do: { type: 'array', items: { type: 'object' } },
      },
      required: ['name', 'when', 'do'],
    },
    request: { type: 'string' },
    appName: { type: 'string' },
    place: { type: 'string' },
  },
  required: ['op'],
};

/** One Haiku call. Resolves the answer {op, ...} or {op:"error", login?}. */
export async function ask(text, ctx = {}) {
  const t0 = Date.now();
  const prompt = promptFor(text, { ...ctx, recent: recentKey() });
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

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** "Water nudge" -> "waterNudge", unique within `taken`. */
export function idFor(name, taken) {
  const words = String(name || 'rule')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let base = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('').slice(0, 32) || 'rule';
  if (!/^[a-zA-Z]/.test(base)) base = `r${base}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`;
  return id;
}

/** The bar's lines (COPY bar.auto.*). */
export const LINES = {
  created: (r) => core.ruleLine(r, { today: today() }), // bar.auto.created
  changed: (r) => `${r.name}: now ${core.whenLine(r.when, { today: today() })}`, // bar.auto.changed
  paused: (r) => `${r.name} is off`, // bar.auto.paused
  resumed: (r) => `${r.name} is on again`, // bar.auto.resumed
  deleted: (r) => `Removed ${r.name}`, // bar.auto.deleted
  none: 'No automations yet', // bar.auto.listNone
  list: (items) => {
    const each = items.map((a) => `${a.name}${a.on === false ? ' (off)' : ''}, ${a.when}`);
    const all_ = each.join('; ');
    if (all_.length <= 80) return all_; // bar.auto.list
    const names = items.map((a) => (a.on === false ? `${a.name} (off)` : a.name));
    const joined = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    if (joined.length + 16 <= 80) return `${items.length} automations: ${joined}`; // bar.auto.listNames
    return `${items.length} automations, see Automations`; // bar.auto.listMany
  },
  cant: "Hatch can't do that on its own yet", // bar.auto.cant
  which: 'Which automation? Say its name.', // bar.auto.which
  needsPlace: (p) => `Save ${p} as a place first, in Automations`, // bar.auto.needsPlace
  inApp: (name) => `Change that one in ${name}`, // bar.auto.inApp
};

/**
 * What the answer does. Pure apart from reading files: resolves a plan the
 * engine carries out (and commits, for `write`):
 *   {kind:"write", app, rules, rule, verb, line}  verb: created|changed|paused|resumed|deleted
 *   {kind:"list"|"cant"|"which"|"needsPlace"|"inApp", line}
 *   {kind:"needsCode", request, appName}   {kind:"none"}   {kind:"invalid", errors}
 */
export function plan(answer, { from = null } = {}) {
  const find = () => all().find((r) => r.key === answer.key) ?? null;
  switch (answer.op) {
    case 'create': {
      const app = ownerFor(from);
      const { rules: have } = readApp(app);
      if (have.length >= core.MAX_RULES_PER_APP) return { kind: 'cant', line: LINES.cant };
      const input = { ...(answer.rule || {}) };
      input.id = idFor(input.name, new Set(have.map((r) => r.id)));
      const v = core.validateRule(input, contextFor(app));
      if (v.errors) return { kind: 'invalid', errors: v.errors };
      const unsaved = placeNeeded(v.rule);
      if (unsaved) return { kind: 'needsPlace', line: LINES.needsPlace(unsaved) };
      return { kind: 'write', app, rules: [...have, v.rule], rule: v.rule, verb: 'created', line: LINES.created(v.rule) };
    }
    case 'update':
    case 'delete':
    case 'pause':
    case 'resume': {
      const prev = find();
      if (!prev) return { kind: 'which', line: LINES.which };
      if (prev.source !== 'code') return { kind: 'inApp', line: LINES.inApp(prev.appName) };
      const { rules: have } = readApp(prev.app);
      const old = have.find((r) => r.id === prev.id);
      if (!old) return { kind: 'which', line: LINES.which };
      let next;
      let rule = old;
      if (answer.op === 'delete') next = have.filter((r) => r.id !== old.id);
      else if (answer.op === 'update') {
        const v = core.validateRule({ ...(answer.rule || {}), id: old.id }, contextFor(prev.app), old);
        if (v.errors) return { kind: 'invalid', errors: v.errors };
        rule = v.rule;
        next = have.map((r) => (r.id === old.id ? rule : r));
      } else {
        // The bar's switch is in rules.json, with the time, so it is newer than the switch in Automations.
        rule = { ...old, on: answer.op === 'resume', onAt: Date.now() };
        if (rule.on) delete rule.on;
        next = have.map((r) => (r.id === old.id ? rule : r));
      }
      const verb = { update: 'changed', delete: 'deleted', pause: 'paused', resume: 'resumed' }[answer.op];
      return { kind: 'write', app: prev.app, rules: next, rule, verb, line: LINES[verb](rule) };
    }
    case 'list': {
      const items = all();
      return { kind: 'list', line: items.length ? LINES.list(items) : LINES.none, items: items.map(({ rule: _r, ...x }) => x) };
    }
    case 'needsCode':
      return { kind: 'needsCode', request: str(answer.request, 300), appName: str(answer.appName, 40) };
    case 'needsPlace':
      return { kind: 'needsPlace', line: LINES.needsPlace(str(answer.place, 30) ?? 'it') };
    case 'cant':
      return { kind: 'cant', line: LINES.cant };
    case 'which':
      return { kind: 'which', line: LINES.which };
    default:
      return { kind: 'none' };
  }
}

/** A place the rule names that is not saved yet, or null. */
function placeNeeded(rule) {
  const saved = new Set(places().map((p) => String(p.name).toLowerCase()));
  const named = [rule.when?.type === 'place' ? rule.when.place : null, ...(rule.if || []).filter((c) => c.type === 'place').map((c) => c.place)].filter(Boolean);
  return named.find((p) => !saved.has(p)) ?? null;
}

/** After the engine wrote and committed a plan: "it" now means this rule. */
export function touched(app, id) {
  lastTouched = { key: `${app}/${id}`, t: Date.now() };
}

/** `AUTOMATION: <request>` lines (the 2026-12-06 protocol, still honoured as quick rules). */
export function requestsIn(answer) {
  return [...String(answer || '').matchAll(/^\s*AUTOMATION:\s*(.+?)\s*$/gim)].map((m) => m[1]).slice(0, 2);
}

export function withoutRequests(answer) {
  return String(answer || '').replace(/^\s*AUTOMATION:.*$/gim, '').trim();
}

// ---- background Claude: the daily cap -----------------------------------------------

/** Takes one of today's background Claude tasks. {ok, used, left}. */
export function claudeTake({ app, rule, ask = false, now = new Date() } = {}) {
  const day = today(now);
  const j = readJson(claudeFile(), {});
  const all = Array.isArray(j.runs) ? j.runs.filter((r) => r.day === day) : [];
  // Changes and answers have their own caps.
  const mine = all.filter((r) => !!r.ask === ask);
  const cap = ask ? ASK_PER_DAY : CLAUDE_PER_DAY;
  if (mine.length >= cap) return { ok: false, used: mine.length, left: 0 };
  all.push({ day, t: now.getTime(), app, rule, ...(ask ? { ask: true } : {}) });
  writeJson(claudeFile(), { runs: all });
  return { ok: true, used: mine.length + 1, left: cap - mine.length - 1 };
}

// ---- migration of the 2026-12-06 automations -----------------------------------------

/** One old automation as a rule (ids get an "a" in front: rule ids start with a letter). */
export function fromAutomation(a) {
  const t = { ...(a.trigger || {}) };
  if (t.type === 'wifi') t.on = 'connect';
  const step = (s) => {
    switch (s?.type) {
      case 'action':
        return { type: 'action', app: s.appId, action: s.action, ...(s.params ? { params: s.params } : {}) };
      case 'notify':
        return {
          type: 'notify',
          body: s.body,
          ...(s.buttons?.length ? { buttons: s.buttons.map((b) => ({ label: b.label, app: b.appId, action: b.action, ...(b.params ? { params: b.params } : {}) })) } : {}),
          ...(s.open ? { open: s.open } : {}),
        };
      case 'write':
        return { type: 'write', collection: s.collection, fields: s.fields || {} };
      case 'open':
        return { type: 'open', app: s.appId };
    }
    return null;
  };
  return {
    id: `a${String(a.id || crypto.randomBytes(4).toString('hex'))}`,
    name: a.name,
    when: t,
    ...(a.condition ? { if: [{ type: 'data', ...a.condition }] } : {}),
    do: (a.steps || []).map(step).filter(Boolean),
    ...(a.on === false ? { on: false, onAt: Date.now() } : {}),
  };
}

/**
 * Moves the old automations.json into the Automations app's rules.json, once.
 * `commit(appId, message)` commits it. Resolves the number moved, or null when
 * there is nothing to move (or the Automations app is not there yet).
 */
export async function migrate(commit) {
  const old = readJson(oldFile(), null);
  if (!old) return null;
  const items = Array.isArray(old.items) ? old.items : [];
  if (!items.length) {
    try {
      fs.renameSync(oldFile(), `${oldFile()}.migrated`);
    } catch {}
    return 0;
  }
  const app = isLocalApp(MANAGER) ? MANAGER : null;
  if (!app) return null;
  const { rules: have } = readApp(app);
  const taken = new Set(have.map((r) => r.id));
  const ctx = contextFor(app);
  const moved = [];
  for (const a of items) {
    const v = core.validateRule(fromAutomation(a), ctx);
    if (v.errors || taken.has(v.rule.id)) continue;
    taken.add(v.rule.id);
    moved.push(v.rule);
  }
  writeApp(app, [...have, ...moved]);
  await commit(app, 'Moved your automations here');
  fs.renameSync(oldFile(), `${oldFile()}.migrated`);
  return moved.length;
}
