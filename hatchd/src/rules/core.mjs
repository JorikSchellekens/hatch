// Rules (SPEC 6.9): the shape of a rule, its validation, the capabilities it
// needs and the plain words for it. Pure JavaScript with no imports, shared by
// hatchd (rules.json in app folders, quick rules from the bar) and the host
// (hatch.automations.set, the Automations app). The native engine (Rules.kt)
// runs rules and mirrors capsOf and nextFire; keep them in step.
//
// A rule: { id, name, when, if?, do, on?, onAt?, cooldown? }
//   when: one event      { type: "time", at: "21:00", days?: [1..7] } ...
//   if:   states, all    [{ type: "charging", on: true }, ...]
//   do:   steps          [{ type: "notify", body: "..." }, ...]

export const TRIGGERS = ['time', 'once', 'interval', 'sun', 'place', 'wifi', 'bluetooth', 'charging', 'battery', 'screen', 'headphones', 'appOpened', 'appClosed', 'orientation', 'shake', 'call', 'network', 'notification', 'calendar', 'media', 'data', 'event', 'manual'];
export const STATES = ['time', 'day', 'place', 'wifi', 'bluetooth', 'charging', 'battery', 'screen', 'dnd', 'headphones', 'data'];
export const STEPS = ['action', 'notify', 'write', 'open', 'speak', 'play', 'dnd', 'ringer', 'volume', 'torch', 'timer', 'alarm', 'emit', 'claude'];

export const MAX_STEPS = 8;
export const MAX_STATES = 5;
export const MAX_RULES_PER_APP = 30;
export const MAX_BUTTONS = 2;
/** Values a claude step can be asked for ("answer"); each becomes {name} in the steps after it. */
export const MAX_ANSWERS = 6;
/**
 * Kinds of places a place trigger can name instead of a saved place ("kind"):
 * looked up on OpenStreetMap around the phone. Mirror: Nearby.kt KINDS.
 */
export const PLACE_KINDS = ['pharmacy', 'supermarket', 'convenience', 'bakery', 'cafe', 'restaurant', 'pub', 'gym', 'station', 'park', 'library', 'post', 'atm', 'fuel', 'hospital', 'doctor'];
/** What a claude step can read besides its prompt ("with"). */
export const CLAUDE_WITH = ['notifications'];
/** New pictures a media trigger fires on. */
export const MEDIA_KINDS = ['screenshot', 'photo'];
/** Minutes between runs of one rule when it sets none and is not a time rule. */
export const DEFAULT_COOLDOWN = 1;

export const RULE_ID_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;
export const APP_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const ACTION_ID_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
/** A collection in an app's personal records (SPEC 6.6): "glasses". Which app's: the rule's, or `app`. */
export const COLLECTION_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,47}$/;
export const EVENT_RE = /^[a-zA-Z][a-zA-Z0-9_.-]{0,39}$/;
/** A saved place's name: 1 to 30 characters, no quotes, braces or control characters. Stored lowercase. */
export const PLACE_RE = /^[^\u0000-\u001f"\\{}]{1,30}$/;
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const PKG_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
const SINCE = ['hour', 'today', '24h', 'week', '7d'];
const OPS = ['<', '<=', '>', '>=', '==', '!='];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---- small helpers ---------------------------------------------------------

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

/** "9:05" -> "09:05"; null when it is not a time of day. */
export function hhmm(v) {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(v ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function days(v) {
  if (!Array.isArray(v)) return null;
  const d = [...new Set(v.map(Number).filter((x) => Number.isInteger(x) && x >= 1 && x <= 7))].sort((a, b) => a - b);
  return d.length && d.length < 7 ? d : null;
}

function num(v, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
}

function values(o, max = 10) {
  const out = {};
  for (const [k, v] of Object.entries(isObj(o) ? o : {}).slice(0, max)) {
    if (FIELD_RE.test(k) && ['string', 'number', 'boolean'].includes(typeof v)) out[k] = typeof v === 'string' ? v.slice(0, 200) : v;
  }
  return out;
}

const onOff = (v, a, b) => (v === a || v === b ? v : null);

// ---- validation --------------------------------------------------------------

/**
 * ctx (all optional):
 *   app        the app the rule belongs to
 *   received   true for an app from someone else (SPEC 13)
 *   action(appId, actionId) -> {params} | null   a declared action of one of the owner's apps
 *   isLocalApp(appId) -> boolean                 one of the owner's own apps
 *   ownerOf(collection, app) -> appId | null     the one other app whose imported hatch.data
 *                                                collection this is (rules made before the one data layer)
 * Without action/isLocalApp (the host), only the shape is checked; the native
 * engine checks again at run time.
 */
function cleanTrigger(t, ctx, errors) {
  if (!isObj(t)) return errors.push('"when" must be an object like {"type": "time", "at": "21:00"}'), null;
  const type = t.type;
  if (!TRIGGERS.includes(type)) return errors.push(`"when" type must be one of ${TRIGGERS.join(', ')}`), null;
  switch (type) {
    case 'time': {
      const at = hhmm(t.at);
      if (!at) return errors.push('time needs "at" like "21:00"'), null;
      const d = days(t.days);
      return { type, at, ...(d ? { days: d } : {}) };
    }
    case 'once': {
      const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})$/.exec(String(t.at ?? '').trim());
      const time = m && hhmm(m[2]);
      if (!m || !time || Number.isNaN(Date.parse(`${m[1]}T${time}:00`))) return errors.push('once needs "at" like "2026-12-07T09:00"'), null;
      return { type, at: `${m[1]}T${time}` };
    }
    case 'interval': {
      const minutes = num(Math.round(Number(t.minutes)), 15, 7 * 24 * 60);
      if (minutes == null) return errors.push('interval needs "minutes" from 15 to 10080'), null;
      return { type, minutes };
    }
    case 'sun': {
      const event = onOff(t.event, 'sunrise', 'sunset');
      if (!event) return errors.push('sun needs "event": "sunrise" or "sunset"'), null;
      const offset = t.offset == null ? 0 : num(Math.round(Number(t.offset)), -240, 240);
      if (offset == null) return errors.push('sun "offset" is minutes from -240 to 240'), null;
      const d = days(t.days);
      return { type, event, ...(offset ? { offset } : {}), ...(d ? { days: d } : {}) };
    }
    case 'place': {
      const on = onOff(t.on ?? 'arrive', 'arrive', 'leave');
      if (!on) return errors.push('place "on" must be "arrive" or "leave"'), null;
      // A kind of place near the phone ("pharmacy"): any one of them, {place} is its name.
      if (t.kind != null) {
        if (!PLACE_KINDS.includes(t.kind)) return errors.push(`place "kind" must be one of ${PLACE_KINDS.join(', ')}`), null;
        return { type, kind: t.kind, on };
      }
      const place = str(t.place, 30);
      if (!place || !PLACE_RE.test(place)) return errors.push('place needs "place": the name of a saved place, like "gym", or "kind", like "pharmacy"'), null;
      return { type, place: place.toLowerCase(), on };
    }
    case 'wifi': {
      const on = onOff(t.on ?? 'connect', 'connect', 'disconnect');
      if (!on) return errors.push('wifi "on" must be "connect" or "disconnect"'), null;
      const ssid = str(t.ssid, 32);
      return { type, on, ...(ssid ? { ssid } : {}) };
    }
    case 'bluetooth': {
      const on = onOff(t.on ?? 'connect', 'connect', 'disconnect');
      if (!on) return errors.push('bluetooth "on" must be "connect" or "disconnect"'), null;
      const device = str(t.device, 60);
      return { type, on, ...(device ? { device } : {}) };
    }
    case 'charging':
      return { type, on: t.on !== false };
    case 'battery': {
      if (t.above != null && t.below == null) {
        const above = num(Math.round(Number(t.above)), 1, 100);
        if (above == null) return errors.push('battery "above" must be from 1 to 100'), null;
        return { type, above };
      }
      const below = num(Math.round(Number(t.below)), 1, 99);
      if (below == null) return errors.push('battery needs "below" (1 to 99) or "above" (1 to 100)'), null;
      return { type, below };
    }
    case 'screen': {
      const on = ['on', 'off', 'unlock'].includes(t.on) ? t.on : null;
      if (!on) return errors.push('screen "on" must be "on", "off" or "unlock"'), null;
      return { type, on };
    }
    case 'headphones': {
      const on = onOff(t.on ?? 'connect', 'connect', 'disconnect');
      if (!on) return errors.push('headphones "on" must be "connect" or "disconnect"'), null;
      return { type, on };
    }
    case 'appOpened':
    case 'appClosed': {
      const pkg = str(t.package, 100);
      const app = str(t.app, 64);
      if (pkg && PKG_RE.test(pkg)) return { type, package: pkg, ...(str(t.label, 40) ? { label: str(t.label, 40) } : {}) };
      if (app && APP_ID_RE.test(app)) return { type, app };
      return errors.push(`${type} needs "package" (an Android app) or "app" (a Hatch app id)`), null;
    }
    case 'orientation': {
      const on = onOff(t.on ?? 'faceDown', 'faceDown', 'faceUp');
      if (!on) return errors.push('orientation "on" must be "faceDown" or "faceUp"'), null;
      return { type, on };
    }
    case 'shake':
      return { type };
    case 'call': {
      const on = ['ringing', 'answered', 'ended', 'missed'].includes(t.on) ? t.on : null;
      if (!on) return errors.push('call "on" must be "ringing", "answered", "ended" or "missed"'), null;
      return { type, on };
    }
    case 'network': {
      const on = ['roaming', 'offline', 'online'].includes(t.on) ? t.on : null;
      if (!on) return errors.push('network "on" must be "roaming", "offline" or "online"'), null;
      return { type, on };
    }
    case 'notification': {
      const pkg = str(t.package, 100);
      if (!pkg || !PKG_RE.test(pkg) || pkg === 'dev.hatch') return errors.push("notification needs the other app's Android package name, like com.whatsapp"), null;
      const contains = str(t.contains, 60);
      const label = str(t.label, 40);
      // "match": a regular expression over "<title> <text>"; its first group (a number,
      // like the 2 in "2 min away") becomes {n} and can be compared with "number".
      const match = str(t.match, 80);
      if (match) {
        try {
          new RegExp(match, 'i');
        } catch {
          return errors.push('notification "match" is not a valid regular expression'), null;
        }
      }
      let number = null;
      if (t.number != null) {
        const value = Number(t.number?.value);
        if (!match || !OPS.includes(t.number?.op) || !Number.isFinite(value)) return errors.push('notification "number" needs "match" with a (group) and {"op", "value"}, like {"op": "<=", "value": 2}'), null;
        number = { op: t.number.op, value };
      }
      // Updates of one notification (an ongoing ride, a download) fire once while it is
      // showing, unless "every": true; it fires again after it is gone and comes back.
      const every = t.every === true;
      return { type, package: pkg, ...(label ? { label } : {}), ...(contains ? { contains } : {}), ...(match ? { match } : {}), ...(number ? { number } : {}), ...(every ? { every } : {}) };
    }
    case 'calendar': {
      const on = onOff(t.on ?? 'start', 'start', 'end');
      if (!on) return errors.push('calendar "on" must be "start" or "end"'), null;
      const before = t.before == null ? 0 : num(Math.round(Number(t.before)), 0, 120);
      if (before == null) return errors.push('calendar "before" is minutes from 0 to 120'), null;
      const contains = str(t.contains, 60);
      return { type, on, ...(before ? { before } : {}), ...(contains ? { contains } : {}) };
    }
    case 'media': {
      // A new screenshot or camera photo on the phone. {path}: a private copy Claude can read; {uri}: the picture.
      const kind = t.kind ?? 'screenshot';
      if (!MEDIA_KINDS.includes(kind)) return errors.push('media "kind" must be "screenshot" or "photo"'), null;
      return { type, kind };
    }
    case 'data': {
      const where = dataOf(t, ctx, errors, 'data');
      return where && { type, ...where };
    }
    case 'event': {
      const name = str(t.name, 40);
      if (!name || !EVENT_RE.test(name)) return errors.push('event needs "name" like "goalReached"'), null;
      const app = t.app == null ? null : str(t.app, 64);
      if (app != null && !APP_ID_RE.test(app)) return errors.push('event "app" must be an app id'), null;
      return { type, name, ...(app && app !== ctx.app ? { app } : {}) };
    }
    case 'manual':
      return { type };
  }
  return null;
}

/** {collection, app}: a collection of the rule's app, or of `app` (another of the owner's apps). */
function dataOf(x, ctx, errors, what) {
  if (!COLLECTION_RE.test(String(x.collection))) return errors.push(`${what} needs "collection" like "glasses"`), null;
  // A rule from before the one data layer names an old hatch.data collection of another app
  // (now in that app's records after the import): ownerOf finds it.
  const app = x.app ?? ctx.ownerOf?.(x.collection, ctx.app) ?? ctx.app ?? null;
  if (app != null && !APP_ID_RE.test(String(app))) return errors.push(`${what} "app" must be an app id`), null;
  if (app != null && ctx.isLocalApp && app !== ctx.app && !ctx.isLocalApp(app)) return errors.push(`${what} "app" must be one of the owner's apps`), null;
  return { collection: x.collection, ...(app ? { app } : {}) };
}

function cleanState(c, errors, ctx = {}) {
  if (!isObj(c) || !STATES.includes(c.type)) return errors.push(`each "if" needs "type": one of ${STATES.join(', ')}`), null;
  const type = c.type;
  switch (type) {
    case 'time': {
      const from = hhmm(c.from);
      const to = hhmm(c.to);
      if (!from || !to) return errors.push('time state needs "from" and "to" like "22:00" and "07:00"'), null;
      return { type, from, to };
    }
    case 'day': {
      const d = days(c.days);
      if (!d) return errors.push('day state needs "days": some of 1 (Mon) to 7 (Sun)'), null;
      return { type, days: d };
    }
    case 'place': {
      const place = str(c.place, 30);
      if (!place || !PLACE_RE.test(place)) return errors.push('place state needs "place": a saved place name'), null;
      return { type, place: place.toLowerCase(), at: c.at !== false };
    }
    case 'wifi': {
      const ssid = str(c.ssid, 32);
      return { type, on: c.on !== false, ...(ssid ? { ssid } : {}) };
    }
    case 'bluetooth': {
      const device = str(c.device, 60);
      return { type, on: c.on !== false, ...(device ? { device } : {}) };
    }
    case 'charging':
    case 'screen':
    case 'dnd':
    case 'headphones':
      return { type, on: c.on !== false };
    case 'battery': {
      const value = num(c.value, 0, 100);
      if (!OPS.includes(c.op) || value == null) return errors.push(`battery state needs "op" (${OPS.join(' ')}) and "value" 0 to 100`), null;
      return { type, op: c.op, value };
    }
    case 'data': {
      const at = dataOf(c, ctx, errors, 'data state');
      if (!at) return null;
      const since = SINCE.includes(c.since) ? c.since : 'today';
      const measure = c.measure == null || c.measure === 'count' ? 'count' : /^sum:[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(String(c.measure)) ? c.measure : null;
      if (!measure) return errors.push('data state "measure" must be "count" or "sum:<field>"'), null;
      if (!OPS.includes(c.op)) return errors.push(`data state "op" must be one of ${OPS.join(' ')}`), null;
      const value = Number(c.value);
      if (!Number.isFinite(value)) return errors.push('data state needs a number "value"'), null;
      const where = values(c.where, 5);
      return { type, ...at, since, ...(Object.keys(where).length ? { where } : {}), measure, op: c.op, value };
    }
  }
  return null;
}

/** An action reference ({action, app?, params?}) checked against the declared actions. */
function cleanActionRef(s, ctx, errors, what) {
  const action = String(s.action ?? '');
  const app = s.app == null || s.app === ctx.app ? null : String(s.app);
  const target = app ?? ctx.app;
  if (!ACTION_ID_RE.test(action)) return errors.push(`${what} needs "action": an action id like "addGlass"`), null;
  if (app != null && !APP_ID_RE.test(app)) return errors.push(`${what} "app" must be an app id`), null;
  if (ctx.received) return errors.push(`${what}: apps from someone else cannot run actions in the background`), null;
  if (app != null && ctx.isLocalApp && !ctx.isLocalApp(app)) return errors.push(`${what}: "${app}" is not one of the owner's own apps`), null;
  let params = isObj(s.params) ? values(s.params) : {};
  if (ctx.action && target) {
    const decl = ctx.action(target, action);
    if (!decl) return errors.push(`${what}: "${action}" is not declared in ${target === ctx.app ? 'this app' : `${target}'s`} app.json "actions"`), null;
    if (decl.params) params = fillParams(decl.params, params);
  }
  return { action, ...(app ? { app } : {}), ...(Object.keys(params).length ? { params } : {}) };
}

/** Declared param types and defaults applied (the same rules as actions.mjs fillParams). */
export function fillParams(spec, given) {
  const out = {};
  for (const [k, p] of Object.entries(spec || {})) {
    const raw = given?.[k];
    let v;
    if (raw !== undefined && raw !== null && raw !== '') {
      if (p.type === 'number') v = Number.isFinite(Number(raw)) ? Number(raw) : undefined;
      else if (p.type === 'boolean') v = raw === true || /^(yes|true|on)$/i.test(String(raw));
      else v = String(raw);
    }
    if (v !== undefined) out[k] = v;
    else if (p.default !== undefined) out[k] = p.default;
  }
  return out;
}

function cleanStep(s, ctx, errors) {
  if (!isObj(s) || !STEPS.includes(s.type)) return errors.push(`each "do" needs "type": one of ${STEPS.join(', ')}`), null;
  const type = s.type;
  switch (type) {
    case 'action': {
      const ref = cleanActionRef(s, ctx, errors, 'action step');
      return ref ? { type, ...ref } : null;
    }
    case 'notify': {
      const body = str(s.body, 200);
      if (!body) return errors.push('notify needs a "body"'), null;
      const title = str(s.title, 60);
      const buttons = [];
      for (const b of (Array.isArray(s.buttons) ? s.buttons : []).slice(0, MAX_BUTTONS)) {
        const label = str(b?.label, 24);
        if (!label) {
          errors.push('each notify button needs a short "label"');
          continue;
        }
        const ref = cleanActionRef(b, ctx, errors, `button "${label}"`);
        if (ref) buttons.push({ label, ...ref });
      }
      const open = s.open == null ? null : str(s.open, 64);
      if (open != null && (!APP_ID_RE.test(open) || (ctx.isLocalApp && open !== ctx.app && !ctx.isLocalApp(open)))) return errors.push('notify "open" must be one of the owner\'s app ids'), null;
      return { type, body, ...(title ? { title } : {}), ...(buttons.length ? { buttons } : {}), ...(open ? { open } : {}) };
    }
    case 'write': {
      // Writes go to the rule's own app's records only.
      if (!COLLECTION_RE.test(String(s.collection))) return errors.push('write needs "collection" like "glasses"'), null;
      if (s.app != null && s.app !== ctx.app) return errors.push("write goes to the rule's own app's records"), null;
      return { type, collection: s.collection, fields: values(s.fields) };
    }
    case 'open': {
      const app = str(s.app, 64);
      const pkg = str(s.package, 100);
      if (pkg && PKG_RE.test(pkg)) return { type, package: pkg, ...(str(s.label, 40) ? { label: str(s.label, 40) } : {}) };
      if (app && APP_ID_RE.test(app) && (!ctx.isLocalApp || app === ctx.app || ctx.isLocalApp(app))) return { type, app };
      return errors.push('open needs "app" (one of the owner\'s app ids) or "package" (an Android app)'), null;
    }
    case 'speak': {
      const text = str(s.text, 300);
      if (!text) return errors.push('speak needs "text"'), null;
      const volume = s.volume == null ? null : num(Math.round(Number(s.volume)), 0, 100);
      return { type, text, ...(volume != null ? { volume } : {}) };
    }
    case 'play': {
      // A song, artist or playlist by name ("query"), or a URI the music app knows
      // ("spotify:playlist:..."), in the owner's music app ("package", default: the one
      // playing last). "volume": media volume in percent for this.
      const query = str(s.query, 120);
      const uri = musicUri(str(s.uri, 200));
      const pkg = str(s.package, 100);
      if (!query && !uri) return errors.push('play needs "query" (a song, artist or playlist name) or "uri"'), null;
      if (uri && !/^[a-z][a-z0-9+.-]*:/i.test(uri)) return errors.push('play "uri" must look like "spotify:playlist:..." or "https://..."'), null;
      if (pkg && !PKG_RE.test(pkg)) return errors.push('play "package" must be an Android package name, like com.spotify.music'), null;
      const volume = s.volume == null ? null : num(Math.round(Number(s.volume)), 0, 100);
      return { type, ...(query ? { query } : {}), ...(uri ? { uri } : {}), ...(pkg ? { package: pkg } : {}), ...(volume != null ? { volume } : {}) };
    }
    case 'dnd': {
      const mode = ['off', 'priority', 'alarms', 'silence'].includes(s.mode) ? s.mode : null;
      if (!mode) return errors.push('dnd "mode" must be off, priority, alarms or silence'), null;
      return { type, mode };
    }
    case 'ringer': {
      const mode = ['normal', 'vibrate', 'silent'].includes(s.mode) ? s.mode : null;
      if (!mode) return errors.push('ringer "mode" must be normal, vibrate or silent'), null;
      return { type, mode };
    }
    case 'volume': {
      const stream = ['media', 'ring', 'alarm', 'notification'].includes(s.stream) ? s.stream : null;
      const percent = num(Math.round(Number(s.percent)), 0, 100);
      if (!stream || percent == null) return errors.push('volume needs "stream" (media, ring, alarm, notification) and "percent" 0 to 100'), null;
      return { type, stream, percent };
    }
    case 'torch':
      return { type, on: s.on !== false };
    case 'timer': {
      const minutes = num(Math.round(Number(s.minutes)), 1, 24 * 60);
      if (minutes == null) return errors.push('timer needs "minutes" from 1 to 1440'), null;
      const label = str(s.label, 40);
      return { type, minutes, ...(label ? { label } : {}) };
    }
    case 'alarm': {
      const at = hhmm(s.at);
      if (!at) return errors.push('alarm needs "at" like "07:30"'), null;
      const label = str(s.label, 40);
      const d = days(s.days);
      return { type, at, ...(label ? { label } : {}), ...(d ? { days: d } : {}) };
    }
    case 'emit': {
      const name = str(s.name, 40);
      if (!name || !EVENT_RE.test(name)) return errors.push('emit needs "name" like "goalReached"'), null;
      const data = values(s.data);
      return { type, name, ...(Object.keys(data).length ? { data } : {}) };
    }
    case 'claude': {
      if (ctx.received) return errors.push('apps from someone else cannot start Claude'), null;
      const prompt = str(s.prompt, 500);
      if (!prompt) return errors.push('claude needs "prompt": what to change, in plain words'), null;
      const app = s.app == null ? null : str(s.app, 64);
      if (app != null && (!APP_ID_RE.test(app) || (ctx.isLocalApp && app !== ctx.app && !ctx.isLocalApp(app)))) return errors.push('claude "app" must be one of the owner\'s app ids'), null;
      // "answer": Claude only reads and answers these values (no app changes); the steps after it use {name}.
      let answer = null;
      if (s.answer != null) {
        const list = Array.isArray(s.answer) ? s.answer : [];
        if (!list.length || list.length > MAX_ANSWERS || !list.every((n) => typeof n === 'string' && FIELD_RE.test(n))) return errors.push(`claude "answer" is a list of 1 to ${MAX_ANSWERS} value names, like ["title", "start"]`), null;
        answer = [...new Set(list)];
      }
      // "with": ["notifications"]: the last day's notifications go with the prompt (asked once: notificationLog).
      let withList = null;
      if (s.with != null) {
        if (!Array.isArray(s.with) || !s.with.length || !s.with.every((w) => CLAUDE_WITH.includes(w))) return errors.push(`claude "with" is a list of: ${CLAUDE_WITH.join(', ')}`), null;
        withList = [...new Set(s.with)];
      }
      return { type, prompt, ...(app && app !== ctx.app ? { app } : {}), ...(answer ? { answer } : {}), ...(withList ? { with: withList } : {}) };
    }
  }
  return null;
}

/**
 * One rule. Returns {rule} or {errors}. `prev` keeps on/onAt of the rule it
 * replaces when the input does not set them.
 */
export function validateRule(input, ctx = {}, prev = null) {
  const errors = [];
  if (!isObj(input)) return { errors: ['a rule must be an object with "id", "name", "when" and "do"'] };
  const id = str(input.id, 40);
  if (!id || !RULE_ID_RE.test(id)) errors.push('a rule needs "id": letters and digits, like "waterNudge"');
  const name = str(input.name, 40);
  if (!name) errors.push('a rule needs a short "name" like "Water nudge"');
  const when = cleanTrigger(input.when, ctx, errors);
  const conds = [];
  for (const c of (Array.isArray(input.if) ? input.if : input.if == null ? [] : [input.if]).slice(0, MAX_STATES)) {
    const s = cleanState(c, errors, ctx);
    if (s) conds.push(s);
  }
  const steps = [];
  const doList = Array.isArray(input.do) ? input.do : input.do == null ? [] : [input.do];
  if (doList.length > MAX_STEPS) errors.push(`a rule has at most ${MAX_STEPS} steps`);
  for (const s of doList.slice(0, MAX_STEPS)) {
    const c = cleanStep(s, ctx, errors);
    if (c) steps.push(c);
  }
  if (!doList.length) errors.push('a rule needs at least one step in "do"');
  // No loops: a rule started by new data may not write to that collection.
  if (when?.type === 'data' && (when.app ?? ctx.app) === ctx.app && steps.some((s) => s.type === 'write' && s.collection === when.collection)) {
    errors.push('a rule started by new data cannot write to the same collection');
  }
  if (when?.type === 'event' && !when.app && steps.some((s) => s.type === 'emit' && s.name === when.name)) {
    errors.push('a rule cannot emit the event that starts it');
  }
  let cooldown;
  if (input.cooldown != null) {
    cooldown = num(Math.round(Number(input.cooldown)), 0, 24 * 60);
    if (cooldown == null) errors.push('"cooldown" is minutes from 0 to 1440');
  }
  if (errors.length) return { errors };
  const on = typeof input.on === 'boolean' ? input.on : prev ? prev.on !== false : true;
  const onAt = Number.isFinite(Number(input.onAt)) && Number(input.onAt) > 0 ? Number(input.onAt) : prev?.onAt;
  return {
    rule: {
      id,
      name,
      when,
      ...(conds.length ? { if: conds } : {}),
      do: steps,
      ...(on === false ? { on: false } : {}),
      ...(onAt ? { onAt } : {}),
      ...(cooldown != null ? { cooldown } : {}),
    },
  };
}

/**
 * Every rule of one app (rules.json's "rules", or a bare array). Returns
 * {rules, errors}: the valid ones, and one plain line per problem, prefixed
 * with the rule's id, for Claude's fix round.
 */
export function validateRules(list, ctx = {}) {
  const errors = [];
  const rules = [];
  const raw = Array.isArray(list) ? list : isObj(list) && Array.isArray(list.rules) ? list.rules : null;
  if (raw == null) return { rules, errors: ['rules.json must be {"rules": [...]}'] };
  if (raw.length > MAX_RULES_PER_APP) errors.push(`an app has at most ${MAX_RULES_PER_APP} rules`);
  const seen = new Set();
  for (const [i, r] of raw.slice(0, MAX_RULES_PER_APP).entries()) {
    const label = isObj(r) && typeof r.id === 'string' ? `rule "${r.id}"` : `rule ${i + 1}`;
    const v = validateRule(r, ctx);
    if (v.errors) {
      errors.push(...v.errors.map((e) => `${label}: ${e}`));
      continue;
    }
    if (seen.has(v.rule.id)) {
      errors.push(`${label}: the id is used twice`);
      continue;
    }
    seen.add(v.rule.id);
    rules.push(v.rule);
  }
  return { rules, errors };
}

// ---- capabilities (mirror: Rules.kt capsOf) -------------------------------------

/**
 * What a rule needs allowed (SPEC 6.9 "Permissions"). For the owner's own
 * apps only the personal ones ask; for an app from someone else every one
 * does, starting with "auto".
 */
export function capsOf(rule, { received = false } = {}) {
  const caps = new Set();
  if (received) caps.add('auto');
  const t = rule?.when ?? {};
  if (t.type === 'place') caps.add(t.kind ? 'auto:nearby' : 'auto:place');
  if (t.type === 'appOpened' || t.type === 'appClosed') caps.add('auto:apps');
  if (t.type === 'notification') caps.add(`notifications:${t.package}`);
  if (t.type === 'calendar') caps.add('calendar');
  if (t.type === 'media') caps.add('auto:media');
  for (const c of rule?.if ?? []) if (c.type === 'place') caps.add('auto:place');
  for (const s of rule?.do ?? []) {
    if (s.type === 'claude') caps.add('auto:claude');
    if (s.type === 'claude' && s.with?.includes('notifications')) caps.add('notificationLog');
    if (received && (['dnd', 'ringer', 'volume', 'torch', 'play'].includes(s.type) || (s.type === 'speak' && s.volume != null))) caps.add('auto:phone');
    if (received && (s.type === 'timer' || s.type === 'alarm' || (s.type === 'open' && s.package))) caps.add('openApps');
  }
  return [...caps].sort();
}

/**
 * A Spotify web link (https://open.spotify.com/track/<id>, also album,
 * playlist, artist, episode, show) as Spotify's own link (spotify:track:<id>),
 * which plays when opened (measured on the S22); anything else as given.
 * Mirror: RulePhone.kt musicUri.
 */
export function musicUri(raw) {
  const u = String(raw ?? '').trim();
  const m = u.match(/^https?:\/\/open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/);
  return m ? `spotify:${m[1]}:${m[2]}` : u;
}

// ---- Android settings (mirror: RuleAccess.kt of) ------------------------------------

/** Android settings only the owner can switch on, in the order they are listed. */
export const ACCESS_KINDS = ['notifications', 'notificationAccess', 'usageAccess', 'backgroundLocation', 'location', 'exactAlarm', 'dndAccess', 'calendar', 'bluetooth', 'photos', 'phone'];
const TIMED = ['time', 'once', 'interval', 'sun', 'calendar'];

/**
 * The Android settings a rule needs to work fully (not Hatch's own per-app
 * grants: capsOf). appOpened on an Android app fires without usage access
 * only when it is opened from Hatch's home, so it is listed.
 */
export function accessOf(rule) {
  const out = new Set();
  const t = rule?.when ?? {};
  if (t.type === 'notification') out.add('notificationAccess');
  if ((t.type === 'appOpened' || t.type === 'appClosed') && t.package) out.add('usageAccess');
  if (t.type === 'place') out.add('backgroundLocation');
  if (t.type === 'wifi' || t.type === 'sun') out.add('location');
  if (t.type === 'calendar') out.add('calendar');
  if (t.type === 'bluetooth') out.add('bluetooth');
  if (t.type === 'media') out.add('photos');
  if (t.type === 'call') out.add('phone');
  if (TIMED.includes(t.type)) out.add('exactAlarm');
  for (const c of rule?.if ?? []) {
    if (c.type === 'place') out.add('backgroundLocation');
    if (c.type === 'wifi') out.add('location');
  }
  for (const s of rule?.do ?? []) {
    // A notification, or "Tap to ..." when Hatch is not in front.
    if (['notify', 'open', 'timer', 'alarm', 'claude', 'play'].includes(s.type)) out.add('notifications');
    // The notification log fills only with notification access.
    if (s.type === 'claude' && s.with?.includes('notifications')) out.add('notificationAccess');
    // Starting a song and knowing it plays both need the music app's media session.
    if (s.type === 'play') out.add('notificationAccess');
    if (s.type === 'dnd' || s.type === 'ringer') out.add('dndAccess');
  }
  return ACCESS_KINDS.filter((k) => out.has(k));
}

/** Capabilities a live subscription (hatch.automations.on) needs. */
export function capsOfTrigger(trigger, opts) {
  return capsOf({ when: trigger, do: [] }, opts);
}

/** Whether the rule is on: the newest of the rule's own on/onAt and the switch's {on, t}. */
export function effectiveOn(rule, override) {
  if (override && typeof override.on === 'boolean' && Number(override.t) > Number(rule?.onAt || 0)) return override.on;
  return rule?.on !== false;
}

// ---- words (COPY rules.when.*) ------------------------------------------------------

function daysLine(d) {
  if (!d?.length) return 'every day';
  const k = d.join(',');
  if (k === '1,2,3,4,5') return 'weekdays';
  if (k === '6,7') return 'weekends';
  return d.map((x) => DAY_NAMES[x - 1]).join(', ');
}

const pkgName = (t) => t.label || t.package;

/** When it runs, in a few plain words. `today` (YYYY-MM-DD) for "once". */
export function whenLine(t, { today = null } = {}) {
  switch (t?.type) {
    case 'time':
      return `${daysLine(t.days)} at ${t.at}`;
    case 'once': {
      const [d, time] = String(t.at).split('T');
      if (today && d === today) return `today at ${time}`;
      const [, mo, da] = d.split('-').map(Number);
      return `${da} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1]} at ${time}`;
    }
    case 'interval':
      return t.minutes % 60 === 0 ? `every ${t.minutes === 60 ? 'hour' : `${t.minutes / 60} hours`}` : `every ${t.minutes} minutes`;
    case 'sun': {
      const off = t.offset ? `${Math.abs(t.offset)} min ${t.offset < 0 ? 'before' : 'after'} ` : 'at ';
      return `${t.days ? `${daysLine(t.days)}, ` : ''}${off}${t.event}`;
    }
    case 'place': {
      const where = t.kind ? `a ${t.kind === 'atm' ? 'cash machine' : t.kind === 'post' ? 'post office' : t.kind}` : t.place;
      if (t.kind) return t.on === 'leave' ? `when you leave ${where}` : `when you're near ${where}`;
      return t.on === 'leave' ? `when you leave ${where}` : `when you get to ${where}`;
    }
    case 'wifi':
      return t.on === 'disconnect' ? `when you leave ${t.ssid ?? 'Wi-Fi'}` : `when you join ${t.ssid ?? 'Wi-Fi'}`;
    case 'bluetooth':
      return `when ${t.device ?? 'a Bluetooth device'} ${t.on === 'disconnect' ? 'disconnects' : 'connects'}`;
    case 'charging':
      return t.on ? 'when charging starts' : 'when you unplug';
    case 'battery':
      return t.above != null ? `when battery reaches ${t.above}%` : `when battery is under ${t.below}%`;
    case 'screen':
      return t.on === 'unlock' ? 'when you unlock' : t.on === 'off' ? 'when the screen goes off' : 'when the screen comes on';
    case 'headphones':
      return t.on === 'disconnect' ? 'when headphones come out' : 'when headphones go in';
    case 'appOpened':
      return `when you open ${t.package ? pkgName(t) : t.app}`;
    case 'appClosed':
      return `when you leave ${t.package ? pkgName(t) : t.app}`;
    case 'orientation':
      return t.on === 'faceDown' ? 'when you put the phone face down' : 'when you pick the phone up';
    case 'shake':
      return 'when you shake the phone';
    case 'call':
      return t.on === 'ringing' ? 'when the phone rings' : t.on === 'answered' ? 'when you answer a call' : t.on === 'ended' ? 'when a call ends' : 'when you miss a call';
    case 'network':
      return t.on === 'roaming' ? 'when roaming starts' : t.on === 'offline' ? 'when you go offline' : "when you're back online";
    case 'notification':
      return t.number ? `when ${pkgName(t)} says ${t.number.op} ${t.number.value}` : t.contains ? `when ${pkgName(t)} says "${t.contains}"` : `when ${pkgName(t)} notifies you`;
    case 'calendar':
      return t.before ? `${t.before} min before events` : t.on === 'end' ? 'when events end' : 'when events start';
    case 'media':
      return t.kind === 'photo' ? 'when you take a photo' : 'when you take a screenshot';
    case 'data':
      return `when you add to ${t.app ? `${t.app} ` : ''}${t.collection}`;
    case 'event':
      return `on ${t.app ? `${t.app} ` : ''}${t.name}`;
    case 'manual':
      return 'when you run it';
  }
  return '';
}

/** One line for a rule: "Water nudge: every day at 21:00". */
export function ruleLine(rule, opts) {
  return `${rule.name}: ${whenLine(rule.when, opts)}`;
}

// ---- text in steps --------------------------------------------------------------------

/** "{result} glasses" with the run's values; unknown names become empty. */
export function fill(text, vars = {}) {
  return String(text ?? '')
    .replace(/\{([A-Za-z][A-Za-z0-9_]{0,30})\}/g, (_m, k) => (vars[k] == null ? '' : String(vars[k])))
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- time (mirror: Rules.kt nextFire, Sun.kt) ---------------------------------------------

const DAY_MS = 86400000;

/**
 * Sunrise and sunset (ms) on the local calendar day that contains `dayMs`, at
 * lat/lon, with `tzOffsetMin` minutes east of UTC (new Date().getTimezoneOffset()
 * is the negative). The NOAA approximation, good to about a minute away from
 * the poles. Null for polar day or night.
 */
export function sunTimes(dayMs, lat, lon, tzOffsetMin) {
  const rad = Math.PI / 180;
  const local = new Date(dayMs + tzOffsetMin * 60000);
  const y = local.getUTCFullYear();
  const start = Date.UTC(y, 0, 1);
  const dayOfYear = Math.floor((Date.UTC(y, local.getUTCMonth(), local.getUTCDate()) - start) / DAY_MS) + 1;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosH = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl);
  if (cosH > 1 || cosH < -1) return null;
  const ha = Math.acos(cosH) / rad;
  // Minutes after UTC midnight of that calendar date.
  const riseMin = 720 - 4 * (lon + ha) - eqTime;
  const setMin = 720 - 4 * (lon - ha) - eqTime;
  const utcMidnight = Date.UTC(y, local.getUTCMonth(), local.getUTCDate());
  return { sunrise: utcMidnight + Math.round(riseMin * 60000), sunset: utcMidnight + Math.round(setMin * 60000) };
}

/**
 * The first time a time-like trigger fires after `after` (ms), or null.
 * `tz(ms)` gives the local offset in minutes east of UTC at that time (DST);
 * `where` {lat, lon} is needed for "sun".
 */
export function nextFire(t, after, { tz = (ms) => -new Date(ms).getTimezoneOffset(), where = null } = {}) {
  const localDay = (ms) => {
    const d = new Date(ms + tz(ms) * 60000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: ((d.getUTCDay() + 6) % 7) + 1 };
  };
  const at = (day, h, min) => {
    const guess = Date.UTC(day.y, day.m, day.d, h, min);
    return guess - tz(guess - tz(guess) * 60000) * 60000;
  };
  switch (t?.type) {
    case 'time': {
      const [h, min] = t.at.split(':').map(Number);
      for (let i = 0; i <= 8; i++) {
        const day = localDay(after + i * DAY_MS);
        if (t.days?.length && !t.days.includes(day.dow)) continue;
        const ms = at(day, h, min);
        if (ms > after) return ms;
      }
      return null;
    }
    case 'once': {
      const [d, time] = t.at.split('T');
      const [y, m, da] = d.split('-').map(Number);
      const [h, min] = time.split(':').map(Number);
      const ms = at({ y, m: m - 1, d: da }, h, min);
      return ms > after ? ms : null;
    }
    case 'interval':
      return after + t.minutes * 60000;
    case 'sun': {
      if (!where) return null;
      for (let i = 0; i <= 8; i++) {
        const probe = after + i * DAY_MS;
        const day = localDay(probe);
        if (t.days?.length && !t.days.includes(day.dow)) continue;
        const s = sunTimes(probe, where.lat, where.lon, tz(probe));
        if (!s) continue;
        const ms = (t.event === 'sunrise' ? s.sunrise : s.sunset) + (t.offset || 0) * 60000;
        if (ms > after) return ms;
      }
      return null;
    }
  }
  return null;
}

/** True when the local time `hm` ("HH:MM") is in [from, to), across midnight when to < from. */
export function inWindow(hm, from, to) {
  if (from === to) return true;
  return from < to ? hm >= from && hm < to : hm >= from || hm < to;
}

/** A state's comparison. */
export function compare(v, op, value) {
  switch (op) {
    case '<':
      return v < value;
    case '<=':
      return v <= value;
    case '>':
      return v > value;
    case '>=':
      return v >= value;
    case '==':
      return v === value;
    case '!=':
      return v !== value;
  }
  return false;
}

// ---- notifications (mirror: Rules.kt matchNotification) ------------------------

/**
 * Whether a notification from the trigger's package matches it, and the values
 * it gives the steps: {title, text, n}. Null when it does not match.
 */
export function matchNotification(t, title, text) {
  const all = `${title ?? ''} ${text ?? ''}`.trim();
  if (t.contains && !all.toLowerCase().includes(String(t.contains).toLowerCase())) return null;
  const vars = { title: title ?? '', text: text ?? '' };
  if (t.match) {
    const m = new RegExp(t.match, 'i').exec(all);
    if (!m) return null;
    if (m[1] != null) vars.n = m[1];
    if (t.number) {
      const n = Number(String(m[1] ?? '').replace(',', '.'));
      if (!Number.isFinite(n) || !compare(n, t.number.op, t.number.value)) return null;
    }
  }
  return vars;
}
