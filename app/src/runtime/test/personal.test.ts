import { describe, expect, test } from 'bun:test';
import { createPersonal, dedupeEvents } from '../personal';
import { toBase64 } from '../bytes';

// Fake natives that record calls. The grant check itself is native (Kotlin)
// and is not reachable from here: these tests cover the facade only.
function fakes() {
  const calls: string[] = [];
  const listeners = new Map<string, Set<(e: any) => void>>();
  let refuse = false;
  const natives: any = {
    health: {
      status: () => 'available',
      isAllowed: async (a: string) => (calls.push(`health.isAllowed ${a}`), true),
      openSettings: () => true,
      steps: async (a: string, f: number, t: number, b: string) => {
        calls.push(`steps ${a} ${f} ${t} ${b}`);
        return [{ start: f, end: t, count: 1234 }];
      },
      sleep: async (a: string, f: number, t: number) => (calls.push(`sleep ${a} ${f} ${t}`), []),
      heartRate: async (a: string, f: number, t: number) => (calls.push(`heartRate ${a} ${f} ${t}`), []),
      exercise: async (a: string, f: number, t: number) => (calls.push(`exercise ${a} ${f} ${t}`), []),
    },
    calendar: {
      calendars: async (a: string) => (calls.push(`calendars ${a}`), []),
      events: async (a: string, f: number, t: number, ids: string[] | null) => (calls.push(`events ${a} ${f} ${t} ${JSON.stringify(ids)}`), []),
      addEvent: async (a: string, e: Record<string, unknown>) => (calls.push(`addEvent ${a} ${JSON.stringify(e)}`), '42'),
      updateEvent: async (a: string, id: string, p: Record<string, unknown>) => (calls.push(`updateEvent ${a} ${id} ${JSON.stringify(p)}`), true),
      deleteEvent: async (a: string, id: string) => (calls.push(`deleteEvent ${a} ${id}`), true),
    },
    contacts: {
      list: async (a: string, q: string | null, l: number) => (calls.push(`contacts.list ${a} ${q} ${l}`), []),
      get: async (a: string, id: string) => (calls.push(`contacts.get ${a} ${id}`), null),
    },
    photos: {
      pick: async (a: string, m: number) => (calls.push(`pick ${a} ${m}`), []),
      read: async (a: string, u: string) => (calls.push(`read ${a} ${u}`), toBase64(new Uint8Array([1, 2, 3]))),
      forget: async (a: string, u: string) => (calls.push(`forget ${a} ${u}`), true),
    },
    notifications: {
      hasAccess: () => true,
      isAllowed: () => false,
      list: async (a: string, p: string) => (calls.push(`list ${a} ${p}`), []),
      watch: async (a: string, p: string) => {
        calls.push(`watch ${a} ${p}`);
        if (refuse) throw Object.assign(new Error('no'), { code: 'ERR_HATCH_NOT_ALLOWED' });
        return true;
      },
      unwatch: (a: string, p: string) => (calls.push(`unwatch ${a} ${p}`), true),
      addListener(name: string, fn: (e: any) => void) {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name)!.add(fn);
        return { remove: () => void listeners.get(name)!.delete(fn) };
      },
    },
  };
  const fire = (name: string, e: any) => listeners.get(name)?.forEach((fn) => fn(e));
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { natives, calls, fire, count, refuseWatch: () => (refuse = true) };
}

function make(appId = 'habits') {
  const f = fakes();
  const releasers: (() => void)[] = [];
  const data = createPersonal(f.natives, appId, (_id, fn) => {
    releasers.push(fn);
    return () => {};
  });
  return { data, release: () => releasers.splice(0).forEach((fn) => fn()), ...f };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('hatch.health facade', () => {
  test('passes the app id and ms times, day buckets by default', async () => {
    const { data, calls } = make();
    await data.health.steps({ from: new Date(1000), to: 5000 });
    await data.health.steps({ from: 0, to: 10, by: 'hour' });
    expect(calls).toEqual(['steps habits 1000 5000 day', 'steps habits 0 10 hour']);
  });

  test('swapped from/to are put in order; to defaults to now', async () => {
    const { data, calls } = make();
    await data.health.sleep({ from: 9000, to: 1000 });
    const before = Date.now();
    await data.health.heartRate({ from: 0 });
    expect(calls[0]).toBe('sleep habits 1000 9000');
    const to = Number(calls[1].split(' ')[3]);
    expect(to).toBeGreaterThanOrEqual(before);
  });

  test('bad times throw ERR_BAD_TIME', () => {
    const { data } = make();
    expect(() => data.health.exercise({ from: 'x' as any })).toThrow();
    expect(() => data.health.exercise({} as any)).toThrow();
  });

  test('stepsToday asks for a total since local midnight', async () => {
    const { data, calls } = make();
    expect(await data.health.stepsToday()).toBe(1234);
    const [, , from, , bucket] = calls[0].split(' ');
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    expect(Number(from)).toBe(midnight.getTime());
    expect(bucket).toBe('total');
  });

  test('hasStepData: a 30-day total, true only when something recorded steps', async () => {
    const { data, calls, natives } = make();
    expect(await data.health.hasStepData()).toBe(true);
    const [, , from, to, bucket] = calls[0].split(' ');
    expect(Number(to) - Number(from)).toBe(30 * 86400000);
    expect(bucket).toBe('total');
    natives.health.steps = async (_a: string, f: number, t: number) => [{ start: f, end: t, count: 0 }];
    expect(await data.health.hasStepData()).toBe(false);
    natives.health.steps = async () => [];
    expect(await data.health.hasStepData()).toBe(false);
  });

  test('a missing native module says so with ERR_NOT_AVAILABLE', () => {
    const data = createPersonal({ health: null, calendar: null, contacts: null, photos: null, notifications: null }, 'a');
    expect(data.health.status()).toBe('unavailable');
    let code = '';
    try {
      data.health.steps({ from: 0 });
    } catch (e: any) {
      code = e.code;
    }
    expect(code).toBe('ERR_NOT_AVAILABLE');
    expect(data.notifications.hasAccess()).toBe(false);
  });
});

describe('hatch.calendar facade', () => {
  test('addEvent turns Dates into ms and leaves out empty fields', async () => {
    const { data, calls } = make();
    const id = await data.calendar.addEvent({ title: 'Run', start: new Date(60000), location: undefined, notes: null as any });
    expect(id).toBe('42');
    expect(calls[0]).toBe('addEvent habits {"title":"Run","start":60000}');
  });

  test('addEvent without title or start rejects before native', async () => {
    const { data, calls } = make();
    await expect(data.calendar.addEvent({ start: 1 } as any)).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  test('events, update and delete pass ids as strings', async () => {
    const { data, calls } = make();
    await data.calendar.events({ from: 1, to: 2, calendarIds: ['3'] });
    await data.calendar.updateEvent(7 as any, { title: 'x', end: new Date(5) });
    await data.calendar.deleteEvent('7');
    expect(calls).toEqual(['events habits 1 2 ["3"]', 'updateEvent habits 7 {"title":"x","end":5}', 'deleteEvent habits 7']);
  });
});

describe('calendar events dedupe', () => {
  const ev = (id: string, title: string, start: number, end: number, calendar: string) => ({
    id, title, start, end, allDay: false, location: null, notes: null, calendarId: calendar, calendar, repeats: false,
  });

  test('the same event in two calendars shows once (owner S22: "Team Dashboard Review" twice)', async () => {
    const { data, natives } = make();
    const t = Date.UTC(2026, 11, 8, 9, 0);
    natives.calendar.events = async () => [
      ev('1', 'Team Dashboard Review', t, t + 3600000, 'me@gmail.com'),
      ev('88', 'Team Dashboard Review', t, t + 3600000, 'My calendar'),
      ev('2', 'Lunch', t + 7200000, t + 10800000, 'me@gmail.com'),
    ];
    const list = await data.calendar.events({ from: t - 1, to: t + 86400000 });
    expect(list.map((e) => `${e.id} ${e.title}`)).toEqual(['1 Team Dashboard Review', '2 Lunch']);
  });

  test('same title at another time, or another end, stays', () => {
    const list = dedupeEvents([
      ev('1', 'Standup', 0, 900000, 'a'),
      ev('1', 'Standup', 86400000, 86400000 + 900000, 'a'), // next occurrence of a repeating event
      ev('3', 'Standup', 0, 1800000, 'b'),
      ev('4', 'Standup ', 0, 900000, 'b'), // trailing space: still the same event
      ev('5', 'Retro', 0, 900000, 'a'),
    ]);
    expect(list.map((e) => e.id)).toEqual(['1', '1', '3', '5']);
  });
});

describe('hatch.contacts and hatch.photos facades', () => {
  test('defaults: 500 contacts, one photo', async () => {
    const { data, calls } = make();
    await data.contacts.list();
    await data.contacts.list({ query: 'An', limit: 3.7 });
    await data.photos.pick();
    await data.photos.pick({ max: 0 });
    expect(calls).toEqual(['contacts.list habits null 500', 'contacts.list habits An 3', 'pick habits 1', 'pick habits 1']);
  });

  test('read gives bytes', async () => {
    const { data } = make();
    expect([...(await data.photos.read('content://x'))]).toEqual([1, 2, 3]);
  });
});

describe('hatch.notifications facade', () => {
  test('only this app, only this source', async () => {
    const { data, fire, calls } = make('habits');
    const got: any[] = [];
    data.notifications.on('com.whatsapp', (n) => got.push(n));
    await flush();
    expect(calls).toEqual(['watch habits com.whatsapp']);
    fire('notification', { appId: 'other', package: 'com.whatsapp', key: '1' });
    fire('notification', { appId: 'habits', package: 'com.signal', key: '2' });
    fire('notification', { appId: 'habits', package: 'com.whatsapp', key: '3', title: 'Hi' });
    expect(got).toEqual([{ package: 'com.whatsapp', key: '3', title: 'Hi' }]);
  });

  test('unwatch only after the last subscription stops', async () => {
    const { data, calls, count } = make();
    const a = data.notifications.on('com.whatsapp', () => {});
    const b = data.notifications.on('com.whatsapp', () => {});
    await flush();
    a();
    expect(calls.filter((c) => c.startsWith('unwatch'))).toEqual([]);
    b();
    expect(calls.filter((c) => c.startsWith('unwatch'))).toEqual(['unwatch habits com.whatsapp']);
    expect(count()).toBe(0);
  });

  test('closing the app stops it', async () => {
    const { data, release, count, calls } = make();
    data.notifications.on('com.whatsapp', () => {});
    await flush();
    release();
    expect(count()).toBe(0);
    expect(calls).toContain('unwatch habits com.whatsapp');
  });

  test('a refused watch calls onError and removes the listeners', async () => {
    const { data, count, refuseWatch } = make();
    refuseWatch();
    let code = '';
    data.notifications.on('com.whatsapp', () => {}, { onError: (e: any) => (code = e.code) });
    await flush();
    expect(code).toBe('ERR_HATCH_NOT_ALLOWED');
    expect(count()).toBe(0);
  });

  test('removed notifications reach onRemoved', async () => {
    const { data, fire } = make();
    const removed: string[] = [];
    data.notifications.on('com.whatsapp', () => {}, { onRemoved: (k) => removed.push(k) });
    await flush();
    fire('notificationRemoved', { appId: 'habits', package: 'com.whatsapp', key: 'k1' });
    expect(removed).toEqual(['k1']);
  });
});
