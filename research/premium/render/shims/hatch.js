// Web stand-in for the 'hatch' module (app/src/runtime/hatch.ts). Data is the kit's
// in-memory store; phone data returns a small fixed sample so screens are not empty
// only because there is no phone. Nothing here leaves the page.
import { data as dataOf, groups as groupsOf, setBackend } from '../../../../packages/kit/src/records';
const APP = globalThis.__HATCH_APP_ID || 'app';
const day = 86400000;
const at = (d, h, m = 0) => { const x = new Date(); x.setHours(0, 0, 0, 0); return x.getTime() + d * day + (h * 60 + m) * 60000; };
const sat = (() => { const n = new Date(); return (6 - n.getDay() + 7) % 7; })();
const EVENTS = [
  { id: 'e1', title: 'Brunch with Sam', start: at(sat, 11), end: at(sat, 12, 30), allDay: false, location: 'Cafe Lumen' },
  { id: 'e2', title: 'Climbing', start: at(sat, 16), end: at(sat, 18), allDay: false },
  { id: 'e3', title: 'Farmers market', start: at(sat + 1, 9), end: at(sat + 1, 10, 30), allDay: false },
  { id: 'e4', title: 'Mum\'s birthday dinner', start: at(sat + 1, 19), end: at(sat + 1, 21, 30), allDay: false, location: 'Home' },
  { id: 'e5', title: 'Team standup', start: at(1, 9, 30), end: at(1, 9, 45), allDay: false },
];
const nop = () => {};
const quiet = new Proxy(() => Promise.resolve(null), { get: (_t, k) => (k === 'then' ? undefined : k === 'on' ? () => nop : quiet), apply: () => Promise.resolve(null) });
// An in-memory engine with the call shapes of packages/bare (as packages/kit/test/records.test.ts).
// A fixture may set globalThis.__HATCH_GROUPS (GroupInfo[]) before the app loads.
const mem = (() => {
  const store = new Map();
  const listeners = new Set();
  const key = (o, ns) => `${o.scope ?? 'personal'}|${o.scope && o.scope !== 'personal' ? '_' : ns}|${o.c}`;
  const shape = (id, x) => ({ ...x.v, id, at: x.at, by: x.by });
  const emit = (e) => setTimeout(() => listeners.forEach((f) => f(e)), 0);
  return {
    async call(m, args, appId, ns) {
      const a = args[0];
      if (m === 'hello') return { device: 'me' };
      const groups = globalThis.__HATCH_GROUPS || [];
      if (m === 'list') return groups;
      if (m === 'info') return groups.find((g) => g.id === a) || null;
      if (m === 'invites') return globalThis.__HATCH_INVITES || [];
      // globalThis.__HATCH_CALLS: {call: answer}, for what Hatch's own screens ask of the engine.
      if (globalThis.__HATCH_CALLS && m in globalThis.__HATCH_CALLS) return globalThis.__HATCH_CALLS[m];
      if (m === 'status' || m === 'groupStatus') return { online: 1 };
      if (!a || typeof a !== 'object' || !('c' in a)) return null;
      const k = key(a, ns ?? appId);
      if (!store.has(k)) store.set(k, new Map());
      const col = store.get(k);
      const changed = () => emit({ type: 'change', scope: a.scope ?? 'personal', ns: a.scope && a.scope !== 'personal' ? '_' : ns ?? appId, collection: a.c });
      switch (m) {
        case 'put': col.set(a.id, { v: a.v, at: a.at, by: a.by || globalThis.__HATCH_BY || 'me' }); changed(); return shape(a.id, col.get(a.id));
        case 'update': { const o = col.get(a.id); if (!o) return null; col.set(a.id, { ...o, v: { ...o.v, ...a.v } }); changed(); return shape(a.id, col.get(a.id)); }
        case 'del': { const ok = col.delete(a.id); if (ok) changed(); return ok; }
        case 'get': return col.has(a.id) ? shape(a.id, col.get(a.id)) : null;
        case 'records': {
          const order = a.order ?? 'newest';
          const all = [...col.entries()].map(([id, x]) => shape(id, x)).filter((x) => !a.prefix || x.id.startsWith(a.prefix));
          all.sort((x, y) => (order === 'id' ? (x.id < y.id ? -1 : 1) : (x.at - y.at || (x.id < y.id ? -1 : 1)) * (order === 'newest' ? -1 : 1)));
          const limit = a.limit ?? 50;
          return { items: all.slice(0, limit), next: all.length > limit ? 'more' : null };
        }
        case 'totals': {
          const rows = [...col.values()].filter((x) => (a.since == null || x.at >= a.since) && (a.until == null || x.at <= a.until));
          const sum = {};
          for (const x of rows) for (const [f, n] of Object.entries(x.v)) if (typeof n === 'number') sum[f] = (sum[f] ?? 0) + n;
          return { count: rows.length, sum, capped: false };
        }
      }
      return null;
    },
    onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async requestAccess() { return false; },
  };
})();
setBackend(mem);
const kv = new Map();
const store = { get: (k) => kv.get(k), set: (k, v) => kv.set(k, v), delete: (k) => kv.delete(k) };
const hatch = {
  app: { id: APP, reload: nop, close: nop, log: (...a) => console.log('[app]', ...a), openApp: nop, broadcast: nop, onMessage: () => nop },
  device: { info: async () => ({ model: 'Phone', os: 'Android 16' }), notify: async () => {}, keepAwake: nop, openUrl: nop, share: async () => {}, startIntent: async () => {}, launchApp: async () => {} },
  store: { get: async (k) => store.get?.(k), set: async (k, v) => store.set?.(k, v), delete: async (k) => store.delete?.(k), all: async () => ({}) },
  data: (scope) => dataOf(APP, scope),
  groups: groupsOf(APP),
  calendar: { events: async ({ from, to } = {}) => EVENTS.filter((e) => (!from || e.end >= +from) && (!to || e.start <= +to)), addEvent: async () => 'new', updateEvent: async () => {}, deleteEvent: async () => {}, calendars: async () => [{ id: 'c', name: 'Personal' }] },
  health: { status: () => 'available', hasStepData: async () => true, stepsToday: async () => 6240, steps: async ({ from }) => Array.from({ length: 7 }, (_, i) => ({ start: at(i - 6, 0), end: at(i - 5, 0), count: [8200, 5400, 10400, 7600, 3900, 9100, 6240][i] })), sleep: async () => [{ start: at(-1, 23, 20), end: at(0, 7, 5), stages: [] }], heartRate: async () => [], exercise: async () => [], openSettings: nop },
  contacts: { list: async () => [{ id: '1', name: 'Sam Rivera', phones: [], emails: [], birthday: '--12-14' }, { id: '2', name: 'Alex Chen', phones: [], emails: [], birthday: '1990-01-03' }] },
  photos: { pick: async () => [], read: async () => new Uint8Array() },
  notifications: { on: () => nop, list: async () => [], hasAccess: () => false },
  net: quiet, ble: quiet, nearby: quiet, launcher: quiet,
};
export default hatch;
