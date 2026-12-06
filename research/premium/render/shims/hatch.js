// Web stand-in for the 'hatch' module (app/src/runtime/hatch.ts). Data is the kit's
// in-memory store; phone data returns a small fixed sample so screens are not empty
// only because there is no phone. Nothing here leaves the page.
import { appData } from '../../../../packages/kit/src/data';
import { appStore, appDoc } from '../../../../packages/kit/src/shared';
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
const store = appStore(APP);
const hatch = {
  app: { id: APP, reload: nop, close: nop, log: (...a) => console.log('[app]', ...a), openApp: nop, broadcast: nop, onMessage: () => nop },
  device: { info: async () => ({ model: 'Phone', os: 'Android 16' }), notify: async () => {}, keepAwake: nop, openUrl: nop, share: async () => {}, startIntent: async () => {}, launchApp: async () => {} },
  store: { get: async (k) => store.get?.(k), set: async (k, v) => store.set?.(k, v), delete: async (k) => store.delete?.(k), all: async () => ({}) },
  shared: { doc: () => appDoc(APP) },
  data: appData(APP),
  calendar: { events: async ({ from, to } = {}) => EVENTS.filter((e) => (!from || e.end >= +from) && (!to || e.start <= +to)), addEvent: async () => 'new', updateEvent: async () => {}, deleteEvent: async () => {}, calendars: async () => [{ id: 'c', name: 'Personal' }] },
  health: { status: () => 'available', hasStepData: async () => true, stepsToday: async () => 6240, steps: async ({ from }) => Array.from({ length: 7 }, (_, i) => ({ start: at(i - 6, 0), end: at(i - 5, 0), count: [8200, 5400, 10400, 7600, 3900, 9100, 6240][i] })), sleep: async () => [{ start: at(-1, 23, 20), end: at(0, 7, 5), stages: [] }], heartRate: async () => [], exercise: async () => [], openSettings: nop },
  contacts: { list: async () => [{ id: '1', name: 'Sam Rivera', phones: [], emails: [], birthday: '--12-14' }, { id: '2', name: 'Alex Chen', phones: [], emails: [], birthday: '1990-01-03' }] },
  photos: { pick: async () => [], read: async () => new Uint8Array() },
  notifications: { on: () => nop, list: async () => [], hasAccess: () => false },
  net: quiet, ble: quiet, nearby: quiet, launcher: quiet,
};
export default hatch;
