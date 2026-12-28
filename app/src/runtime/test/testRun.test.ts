import { describe, expect, test } from 'bun:test';
import { isTestRunBlocked, sampleEvents, testRunApi, TEST_RUN_BLOCKED } from '../testRun';

// A stand-in for the real `hatch` facade: every call that would reach the
// phone records itself, so a test can prove the test run never made it.
function realApi() {
  const reached: string[] = [];
  const act = (what: string, value: unknown = true) => (..._a: unknown[]) => (reached.push(what), value);
  const api = {
    app: { id: 'home.selftest', log: () => {}, onMessage: () => () => {}, reload: act('app.reload'), close: act('app.close'), openApp: act('app.openApp'), broadcast: act('app.broadcast'), ask: () => { throw new Error('not yet'); } },
    device: { info: () => ({ model: 'S23' }), notify: act('device.notify'), keepAwake: act('device.keepAwake'), openUrl: act('device.openUrl'), share: act('device.share'), startIntent: act('device.startIntent'), launchApp: act('device.launchApp') },
    store: { get: () => undefined },
    launcher: {
      bubble: { status: () => ({ on: true }), setOn: act('bubble.setOn', { on: true }), showEverywhere: act('bubble.showEverywhere'), overlaySettings: act('bubble.overlaySettings'), usageSettings: act('bubble.usageSettings') },
      apps: { list: async () => [{ package: 'com.example', label: 'Example' }], icon: async () => 'icon', shortcuts: async () => [], launch: act('apps.launch'), launchShortcut: act('apps.launchShortcut'), pinShortcut: act('apps.pinShortcut'), info: act('apps.info'), uninstall: act('apps.uninstall') },
      miniApps: { list: async () => [], icon: async () => null, open: act('miniApps.open'), delete: act('miniApps.delete'), history: act('miniApps.history', []), restore: act('miniApps.restore'), changeIt: act('miniApps.changeIt'), showHistory: act('miniApps.showHistory'), improveOvernight: act('improveOvernight'), setImproveOvernight: act('setImproveOvernight'), automations: act('automations', []), setAutomationOn: act('setAutomationOn'), permissions: act('permissions') },
      make: act('make'),
      ask: act('ask'),
      engine: { info: () => ({ engine: 'v2' }), licences: () => ({ notice: '', components: [] }) },
      widgets: { providers: async () => [], preview: async () => null, add: act('widgets.add'), remove: act('widgets.remove'), reconfigure: act('widgets.reconfigure'), info: () => null, ids: () => [7], takeRestoredIds: act('widgets.takeRestoredIds', { a: 1 }) },
      notifications: { counts: () => ({ 'com.example': 2 }), hasAccess: () => true, openAccess: act('notifications.openAccess'), openHatchAppInfo: act('openHatchAppInfo') },
      media: { current: () => null, open: act('media.open'), playPause: act('media.playPause') },
      wallpaper: { colors: () => ({ primary: '#000' }), setOffsets: act('wallpaper.setOffsets'), openPicker: act('wallpaper.openPicker') },
      system: { isDefaultHome: () => true, openHomePicker: act('openHomePicker'), expandNotifications: act('expandNotifications'), expandQuickSettings: act('expandQuickSettings'), lockScreen: act('lockScreen'), hasAccessibility: () => true, openAccessibilitySettings: act('openAccessibilitySettings'), openSettings: act('openSettings'), nextAlarm: () => null, battery: () => ({ level: 0.5, charging: false }), hasUsageAccess: () => false, openUsageAccess: act('openUsageAccess'), recentUsage: async () => [], profiles: () => [], setProfilePaused: act('setProfilePaused'), restartHome: act('restartHome'), showTour: act('showTour') },
      iconPacks: { list: async () => [], icons: async () => [], drawable: async () => null },
      layout: { read: async () => ({ pages: [] }), write: act('layout.write'), readFile: async () => null },
      takePinRequests: act('takePinRequests', [{ id: 1 }]),
      search: { onSubmit: act('search.onSubmit', () => {}) },
      on: act('launcher.on', () => {}),
      somethingNew: act('launcher.somethingNew'),
    },
    calendar: { calendars: act('calendar.calendars', []), events: act('calendar.events', []), addEvent: act('calendar.addEvent'), updateEvent: act('calendar.updateEvent'), deleteEvent: act('calendar.deleteEvent') },
    health: { status: () => 'available', stepsToday: act('health.stepsToday', 1) },
    contacts: { list: act('contacts.list', []), get: act('contacts.get', null) },
    photos: { pick: act('photos.pick', []) },
    notifications: { hasAccess: () => true, list: act('notifications.list', []), on: act('notifications.on', () => {}) },
    net: { http: act('net.http'), text: (b: Uint8Array) => `text ${b.length}`, bytes: () => new Uint8Array(1), on: act('net.on', () => {}) },
    ble: { scan: act('ble.scan'), on: act('ble.on', () => {}) },
    nearby: { advertise: act('nearby.advertise') },
    share: { shareLink: act('share.shareLink') },
  };
  return { api, reached };
}

/**
 * What home's day strip did on the owner's phone (build 101/102): subscribe to
 * launcher events while it opens, read today's calendar, then react to a tap.
 * Written as plain calls: the same order a component's effects run them.
 */
async function homeWithDayStrip(hatch: any) {
  const L = hatch.launcher;
  const offs = [L.on('homeShown', () => {}), L.on('miniAppsChanged', () => {}), L.on('battery', () => {}), L.on('query', () => {})];
  const unSubmit = L.search.onSubmit(() => false);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const events = await hatch.calendar.events({ from: start, to: start.getTime() + 86400000 });
  const cals = await hatch.calendar.calendars();
  const installed = await L.apps.list();
  const layout = await L.layout.read();
  const counts = L.notifications.counts();
  const battery = L.system.battery();
  const pins = L.takePinRequests();
  const bubble = L.bubble.setOn(true);
  const restored = L.widgets.takeRestoredIds();
  // Taps in the test run: open an app, a mini-app, write the layout.
  const launched = L.apps.launch('com.example');
  L.miniApps.open('notes');
  await L.layout.write({ pages: [1] });
  await L.wallpaper.setOffsets(0.5, 0.5);
  L.system.lockScreen();
  L.make('a timer');
  await hatch.device.notify({ title: 'Meeting soon' });
  hatch.app.broadcast('x', 1);
  const steps = await hatch.health.stepsToday();
  const people = await hatch.contacts.list();
  const nOff = hatch.notifications.on('com.whatsapp', () => {});
  offs.forEach((off: () => void) => off());
  unSubmit();
  nOff();
  return { events, cals, installed, layout, counts, battery, pins, bubble, restored, launched, steps, people };
}

describe('test run (self-test) API', () => {
  test('a home that subscribes to launcher events and reads the calendar runs without errors', async () => {
    const { api, reached } = realApi();
    const lines: string[] = [];
    const hatch = testRunApi(api as any, (l) => lines.push(l));
    const r = await homeWithDayStrip(hatch);
    // Nothing that acts on the phone or reads personal data was reached.
    expect(reached).toEqual([]);
    // Sample events, so the strip has something to draw; never the real calendar.
    expect(r.events.length).toBeGreaterThan(0);
    expect(r.events.every((e: any) => e.id.startsWith('test-'))).toBe(true);
    expect(r.cals[0].id).toBe('test');
    // Harmless launcher reads go through.
    expect(r.installed).toEqual([{ package: 'com.example', label: 'Example' }]);
    expect(r.layout).toEqual({ pages: [] });
    expect(r.counts).toEqual({ 'com.example': 2 });
    expect(r.battery).toEqual({ level: 0.5, charging: false });
    // Taking pins or restored widgets would steal them from the real home.
    expect(r.pins).toEqual([]);
    // Turning the bubble on would change the real phone.
    expect(r.bubble.on).toBe(false);
    expect(r.restored).toEqual({});
    expect(r.launched).toBe(false);
    expect(lines.some((l) => l.includes('launcher.layout.write did nothing'))).toBe(true);
    expect(lines.some((l) => l.includes('launcher.apps.launch did nothing'))).toBe(true);
  });

  test('launcher APIs added later refuse instead of running for real', async () => {
    const { api, reached } = realApi();
    const hatch = testRunApi(api as any) as any;
    await expect(hatch.launcher.somethingNew()).rejects.toThrow(TEST_RUN_BLOCKED);
    expect(reached).toEqual([]);
  });

  test('hardware refuses asynchronously, subscriptions are no-ops, pure helpers pass', async () => {
    const { api, reached } = realApi();
    const hatch = testRunApi(api as any) as any;
    let threw = false;
    let p: Promise<unknown> | null = null;
    try {
      p = hatch.net.http({ url: 'https://example.com' });
    } catch {
      threw = true;
    }
    expect(threw).toBe(false);
    await expect(p!).rejects.toThrow(`${TEST_RUN_BLOCKED}: net.http`);
    expect(typeof hatch.net.on('message', () => {})).toBe('function');
    expect(typeof hatch.ble.on('device', () => {})).toBe('function');
    expect(hatch.net.text(new Uint8Array(3))).toBe('text 3');
    await expect(hatch.share.shareLink('x')).rejects.toThrow(TEST_RUN_BLOCKED);
    expect(reached).toEqual([]);
  });

  test('isTestRunBlocked knows a refusal, also inside a stack trace', () => {
    expect(isTestRunBlocked(new Error(`${TEST_RUN_BLOCKED}: launcher.on`))).toBe(true);
    expect(isTestRunBlocked(`Error: ${TEST_RUN_BLOCKED}: launcher.on\n    at hatch-app/home.selftest/app.js:375:19`)).toBe(true);
    expect(isTestRunBlocked(new Error('undefined is not a function'))).toBe(false);
  });

  test('sample events fall inside the asked range', () => {
    const day = new Date(2026, 11, 6).getTime();
    const all = sampleEvents({ from: day, to: day + 86400000 });
    expect(all.length).toBe(4);
    const afternoon = sampleEvents({ from: day + 14 * 3600000, to: day + 86400000 });
    expect(afternoon.map((e) => e.title)).toEqual(['Design review', 'Gym']);
    expect(afternoon.every((e) => e.end > day + 14 * 3600000)).toBe(true);
  });
});
