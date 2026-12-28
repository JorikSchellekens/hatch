// What `hatch` looks like inside a self-test (SPEC 4.4). The test run shows the
// app for real on a hidden screen, so it must never reach outside it, but it
// must also never fail because of that: an app that subscribes to launcher
// events or reads the calendar while it opens is working code (owner's home,
// build 101: a calendar strip failed its test run on launcher.on and was
// thrown away).
//
// The rule:
//   - reads and subscriptions answer with inert stand-ins: on() returns a
//     no-op unsubscribe, reads of the person's data return fixed sample data
//     (never the real calendar, contacts or health: test pictures go to
//     Claude), harmless launcher reads (installed apps, icons, battery) go
//     through;
//   - calls that do something (launch an app, write the layout, notify, send,
//     open settings) do nothing and resolve with a neutral value;
//   - only the hardware APIs (net, ble, nearby, share), group changes and the worker still refuse, and they
//     refuse with a rejected promise, never a synchronous throw, so a render
//     cannot crash on them. The refusal starts with TEST_RUN_BLOCKED, which
//     the report and hatchd treat as "not the app's fault".
// Pure (no react-native imports) so bun tests can run it.

/** What a refused call says in a self-test; the report lists these apart from real errors. */
export const TEST_RUN_BLOCKED = 'Not used in a test run';

export function isTestRunBlocked(e: unknown): boolean {
  const text = String((e as Error)?.message ?? e);
  return text.startsWith(TEST_RUN_BLOCKED) || text.includes(`Error: ${TEST_RUN_BLOCKED}`);
}

type AnyFn = (...a: any[]) => any;
type Log = (line: string) => void;

const noop = () => {};
const unsubscribe = () => noop;
const isSubscription = (k: string) => /^on([A-Z]|$)|^add\w*Listener$|^subscribe$/.test(k);

/** A call that does nothing in a test run and returns `value` (sync or as a promise, like the real one). */
function skip(log: Log, what: string, value: unknown, async: boolean): AnyFn {
  return () => {
    log(`test run: ${what} did nothing`);
    return async ? Promise.resolve(value) : value;
  };
}

function refuse(what: string): AnyFn {
  return (...args: any[]) => {
    // A listener-style call gets a no-op unsubscribe, the rest a rejection.
    if (/^on([A-Z]|$)/.test(what.split('.').pop() ?? '') && args.some((a) => typeof a === 'function')) return noop;
    return Promise.reject(new Error(`${TEST_RUN_BLOCKED}: ${what}`));
  };
}

/** Every function of `obj` (deeply) refuses asynchronously; subscriptions are no-ops. `pure` names pass through. */
export function refuseAll<T>(name: string, obj: T, pure: string[] = []): T {
  const wrap = (path: string, o: any): any =>
    new Proxy(
      {},
      {
        get: (_t, k) => {
          const v = o?.[k];
          if (typeof k !== 'string') return v;
          if (typeof v === 'function') {
            if (pure.includes(k)) return v.bind(o);
            if (isSubscription(k)) return unsubscribe;
            return refuse(`${path}.${k}`);
          }
          return v && typeof v === 'object' ? wrap(`${path}.${k}`, v) : v;
        },
      }
    );
  return wrap(name, obj) as T;
}

// ---- sample data -------------------------------------------------------------

const HOUR = 3600000;

function startOfDay(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function toMs(t: unknown, fallback: number) {
  if (t == null) return fallback;
  const v = t instanceof Date ? t.getTime() : Number(t);
  return Number.isFinite(v) ? v : fallback;
}

/** A plain day of sample events, repeated for every day in the range (no real calendar data). */
export function sampleEvents(range: { from?: unknown; to?: unknown } | undefined, now = Date.now()) {
  const to = toMs(range?.to, now);
  const from = toMs(range?.from, to);
  const [a, b] = from <= to ? [from, to] : [to, from];
  const day = [
    { h: 9.5, len: 0.5, title: 'Stand-up', location: null },
    { h: 12.5, len: 1, title: 'Lunch with Sam', location: 'Cafe' },
    { h: 15, len: 1, title: 'Design review', location: null },
    { h: 18.5, len: 1.5, title: 'Gym', location: null },
  ];
  const out: any[] = [];
  for (let d = startOfDay(a); d <= b && out.length < 200; d += 24 * HOUR) {
    for (const e of day) {
      const start = d + e.h * HOUR;
      const end = start + e.len * HOUR;
      if (end <= a || start >= b) continue;
      out.push({
        id: `test-${start}`,
        start,
        end,
        title: e.title,
        allDay: false,
        location: e.location,
        notes: null,
        calendarId: 'test',
        calendar: 'Calendar',
        repeats: false,
      });
    }
  }
  return out;
}

const SAMPLE_CALENDAR = { id: 'test', name: 'Calendar', account: 'test run', color: '#4285F4', writable: true, primary: true, visible: true };
const SAMPLE_CONTACTS = [
  { id: 'test-1', name: 'Alex Sample', starred: true, phones: [{ number: '+10000000001', label: 'mobile' }], emails: [], birthday: null },
  { id: 'test-2', name: 'Sam Example', starred: false, phones: [], emails: [{ address: 'sam@example.com', label: 'home' }], birthday: '--04-12' },
];

function sampleHealth(log: Log) {
  return {
    status: () => 'available',
    isAllowed: async () => true,
    openSettings: skip(log, 'health.openSettings', false, false),
    steps: async (r: any) => {
      const to = toMs(r?.to, Date.now());
      const from = toMs(r?.from, to);
      return [{ start: Math.min(from, to), end: Math.max(from, to), count: 5000 }];
    },
    stepsToday: async () => 5000,
    hasStepData: async () => true,
    sleep: async () => [],
    heartRate: async () => [],
    exercise: async () => [],
  };
}

function sampleCalendar(log: Log) {
  return {
    calendars: async () => [SAMPLE_CALENDAR],
    events: async (r: any) => sampleEvents(r),
    addEvent: skip(log, 'calendar.addEvent', 'test-event', true),
    updateEvent: skip(log, 'calendar.updateEvent', undefined, true),
    deleteEvent: skip(log, 'calendar.deleteEvent', undefined, true),
  };
}

function sampleContacts() {
  return {
    list: async (o?: { query?: string; limit?: number }) =>
      SAMPLE_CONTACTS.filter((c) => !o?.query || c.name.toLowerCase().includes(o.query.toLowerCase())).slice(0, o?.limit ?? 500),
    get: async (id: string) => SAMPLE_CONTACTS.find((c) => c.id === id) ?? null,
  };
}

function samplePhotos(log: Log) {
  return {
    pick: skip(log, 'photos.pick', [], true),
    read: async () => new Uint8Array(0),
    forget: skip(log, 'photos.forget', undefined, true),
  };
}

function sampleNotifications() {
  return {
    hasAccess: () => true,
    isAllowed: () => true,
    list: async () => [],
    on: unsubscribe,
  };
}

// ---- launcher ----------------------------------------------------------------

const BUBBLE_OFF = { on: false, explained: false, canDraw: false, usage: false, hidden: [] as string[], why: 'off' };

/**
 * The launcher API in a test run. Reads go to the real one (installed apps,
 * icons, battery, widgets: nothing personal and nothing changes); anything
 * that acts on the phone does nothing. Events never arrive.
 */
export function testLauncher<L extends Record<string, any>>(real: L, log: Log): L {
  const r = real as any;
  const s = (what: string, value: unknown, async = false) => skip(log, `launcher.${what}`, value, async);
  // A read that fails in a test run answers like an empty phone, never with an error.
  const read = (fn: AnyFn | undefined, fallback: unknown) =>
    (...a: any[]) => {
      try {
        const v = fn ? fn(...a) : fallback;
        return v instanceof Promise ? v.catch(() => fallback) : v;
      } catch {
        return fallback;
      }
    };
  const stub: Record<string, any> = {
    // The bubble reads as off; turning it on or opening Android Settings does nothing.
    bubble: {
      status: () => ({ ...BUBBLE_OFF }),
      setOn: s('bubble.setOn', BUBBLE_OFF),
      showEverywhere: s('bubble.showEverywhere', undefined),
      overlaySettings: s('bubble.overlaySettings', false),
      usageSettings: s('bubble.usageSettings', false),
    },
    apps: {
      list: read(r.apps?.list, Promise.resolve([])),
      icon: read(r.apps?.icon, Promise.resolve(null)),
      shortcuts: read(r.apps?.shortcuts, Promise.resolve([])),
      launch: s('apps.launch', false),
      launchShortcut: s('apps.launchShortcut', false),
      pinShortcut: s('apps.pinShortcut', false),
      info: s('apps.info', false),
      uninstall: s('apps.uninstall', false),
    },
    miniApps: {
      list: read(r.miniApps?.list, Promise.resolve([])),
      icon: read(r.miniApps?.icon, Promise.resolve(null)),
      open: s('miniApps.open', true),
      delete: s('miniApps.delete', false, true),
      history: async () => [],
      restore: s('miniApps.restore', undefined),
      changeIt: s('miniApps.changeIt', true),
      showHistory: s('miniApps.showHistory', undefined),
      improveOvernight: async () => true,
      setImproveOvernight: async (on: boolean) => on,
      automations: async () => [],
      setAutomationOn: async () => [],
      permissions: s('miniApps.permissions', undefined, true),
    },
    make: s('make', 'test-run'),
    ask: s('ask', 'test-run'),
    engine: {
      info: read(r.engine?.info, { engine: null, phase: null, fellBack: false, fallback: null, claudeVersion: null }),
      licences: read(r.engine?.licences, { notice: '', components: [] }),
    },
    widgets: {
      providers: read(r.widgets?.providers, Promise.resolve([])),
      preview: read(r.widgets?.preview, Promise.resolve(null)),
      add: s('widgets.add', null, true),
      remove: s('widgets.remove', undefined, true),
      reconfigure: s('widgets.reconfigure', false),
      info: read(r.widgets?.info, null),
      ids: read(r.widgets?.ids, []),
      // Taking is a write: the real home must still get them.
      takeRestoredIds: () => ({}),
    },
    notifications: {
      counts: read(r.notifications?.counts, {}),
      hasAccess: read(r.notifications?.hasAccess, false),
      openAccess: s('notifications.openAccess', false),
      openHatchAppInfo: s('notifications.openHatchAppInfo', false),
    },
    media: {
      current: read(r.media?.current, null),
      open: s('media.open', false),
      playPause: s('media.playPause', false),
    },
    wallpaper: {
      colors: read(r.wallpaper?.colors, null),
      setOffsets: s('wallpaper.setOffsets', false, true),
      openPicker: s('wallpaper.openPicker', false),
    },
    system: {
      isDefaultHome: read(r.system?.isDefaultHome, true),
      openHomePicker: s('system.openHomePicker', false),
      expandNotifications: s('system.expandNotifications', false),
      expandQuickSettings: s('system.expandQuickSettings', false),
      lockScreen: s('system.lockScreen', false),
      hasAccessibility: read(r.system?.hasAccessibility, false),
      openAccessibilitySettings: s('system.openAccessibilitySettings', false),
      openSettings: s('system.openSettings', false),
      nextAlarm: read(r.system?.nextAlarm, null),
      battery: read(r.system?.battery, null),
      hasUsageAccess: read(r.system?.hasUsageAccess, false),
      openUsageAccess: s('system.openUsageAccess', false),
      recentUsage: read(r.system?.recentUsage, Promise.resolve([])),
      profiles: read(r.system?.profiles, []),
      setProfilePaused: s('system.setProfilePaused', false),
      restartHome: s('system.restartHome', undefined),
      showSetup: s('system.showSetup', false),
    },
    iconPacks: {
      list: read(r.iconPacks?.list, Promise.resolve([])),
      icons: read(r.iconPacks?.icons, Promise.resolve([])),
      drawable: read(r.iconPacks?.drawable, Promise.resolve(null)),
    },
    layout: {
      // The owner's real layout, read only: the test must look like home does.
      read: read(r.layout?.read, Promise.resolve(null)),
      write: s('layout.write', true, true),
      readFile: read(r.layout?.readFile, Promise.resolve(null)),
    },
    takePinRequests: () => [],
    // Installing it would replace the real home's Enter handler in the bar.
    search: { onSubmit: unsubscribe },
    on: unsubscribe,
  };
  return fill('launcher', stub, real) as L;
}

/** Anything in `real` the stub does not name (added to the API later) refuses instead of running for real. */
function fill(name: string, stub: Record<string, any>, real: Record<string, any> | null | undefined): Record<string, any> {
  for (const k of Object.keys(real ?? {})) {
    const v = (real as any)[k];
    if (k in stub) {
      if (v && typeof v === 'object' && stub[k] && typeof stub[k] === 'object') fill(`${name}.${k}`, stub[k], v);
      continue;
    }
    if (typeof v === 'function') stub[k] = isSubscription(k) ? unsubscribe : refuse(`${name}.${k}`);
    else stub[k] = v && typeof v === 'object' ? refuseAll(`${name}.${k}`, v) : v;
  }
  return stub;
}

// ---- the whole facade --------------------------------------------------------

/**
 * The test-run version of a `hatch` facade. `log` gets one line per call that
 * did nothing, so the app log shows what the test left out.
 */
export function testRunApi<T extends Record<string, any>>(api: T, log: Log = noop): T {
  const keep = (name: string, obj: Record<string, any>, pass: string[], values: Record<string, [unknown, boolean]> = {}) => {
    const out: Record<string, any> = {};
    for (const k of Object.keys(obj)) {
      if (typeof obj[k] !== 'function' || pass.includes(k)) out[k] = obj[k];
      else if (isSubscription(k)) out[k] = unsubscribe;
      else {
        const [value, async] = values[k] ?? [undefined, false];
        out[k] = skip(log, `${name}.${k}`, value, async);
      }
    }
    return out;
  };
  return {
    ...api,
    // onMessage stays: messages come from this test copy only (other apps do not run in a test).
    app: keep('app', api.app, ['log', 'onMessage', 'ask']),
    // Another app's action would change the person's real data: a test tap does nothing.
    ...(api.apps ? { apps: keep('apps', api.apps, [], { action: [{ ok: true, text: '', undo: null }, true] }) } : {}),
    device: keep('device', api.device, ['info'], {
      notify: [false, true],
      keepAwake: [undefined, true],
      openUrl: [undefined, true],
      share: [{ action: 'dismissedAction' }, true],
      startIntent: [undefined, false],
      launchApp: [false, false],
    }),
    launcher: testLauncher(api.launcher, log),
    // Phone data would ask the person for grants from a hidden screen, and the
    // pictures go to Claude: sample data instead.
    health: sampleHealth(log),
    calendar: sampleCalendar(log),
    contacts: sampleContacts(),
    photos: samplePhotos(log),
    notifications: sampleNotifications(),
    // Rules (SPEC 6.9) would change what runs on the real phone: reads answer empty,
    // set/switch/run do nothing, live triggers never fire.
    ...(api.automations
      ? {
          automations: keep('automations', api.automations, ['describe'], {
            set: [undefined, true],
            list: [[], true],
            listAll: [[], true],
            setEnabled: [undefined, true],
            runNow: [undefined, true],
            runs: [[], true],
            emit: [undefined, false],
            state: [{ charging: false, battery: 80, wifi: null, bluetooth: [], headphones: false, screen: true, dnd: false, time: '12:00' }, true],
            places: [[], true],
            placesFull: [[], true],
            savePlace: [undefined, true],
            removePlace: [undefined, true],
            askPending: [[], true],
            needs: [[], false],
            openSettings: [false, false],
          }),
        }
      : {}),
    // Hardware and other phones: refused, asynchronously.
    ble: refuseAll('ble', api.ble),
    nearby: refuseAll('nearby', api.nearby),
    share: refuseAll('share', api.share),
    net: refuseAll('net', api.net, ['text', 'bytes']),
    // Friends' phones and the app's own sockets (SPEC 6.6, 6.10). The test copy
    // sees the app's real groups (list, info); making, joining or leaving refuses.
    groups: refuseAll('groups', api.groups, ['list', 'info', 'members']),
    worker: refuseAll('worker', api.worker),
  } as T;
}
