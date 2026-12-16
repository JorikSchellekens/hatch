// Unit tests for hatchd/src/rules/core.mjs (SPEC 6.9): validation, capabilities,
// words, time, sun, notification matching. `bun test hatchd/test/rules.test.mjs`.
import { expect, test } from 'bun:test';
import * as R from '../src/rules/core.mjs';

const ctx = {
  app: 'water',
  action: (app, id) => (app === 'water' && id === 'addGlass' ? { params: { count: { type: 'number', default: 1 } } } : app === 'agenda' && id === 'readAgenda' ? {} : null),
  isLocalApp: (id) => ['water', 'agenda', 'home', 'automations'].includes(id),
};

const nudge = {
  id: 'waterNudge',
  name: 'Water nudge',
  when: { type: 'time', at: '9:00', days: [1, 2, 3, 4, 5, 9] },
  if: [{ type: 'data', collection: 'glasses', since: 'today', measure: 'count', op: '<', value: '6', where: { kind: 'tap', 'bad key': 1 } }],
  do: [{ type: 'notify', body: 'Time for water', buttons: [{ label: 'Add a glass', action: 'addGlass', params: { count: '2' } }] }],
};

test('a good rule is cleaned: times padded, bad days and keys dropped, params typed', () => {
  const { rule, errors } = R.validateRule(nudge, ctx);
  expect(errors).toBeUndefined();
  expect(rule.when).toEqual({ type: 'time', at: '09:00', days: [1, 2, 3, 4, 5] });
  expect(rule.if[0]).toEqual({ type: 'data', collection: 'glasses', app: 'water', since: 'today', where: { kind: 'tap' }, measure: 'count', op: '<', value: 6 });
  expect(rule.do[0].buttons[0]).toEqual({ label: 'Add a glass', action: 'addGlass', params: { count: 2 } });
  expect(rule.on).toBeUndefined();
});

test('refused: unknown actions, other people\'s apps, short intervals, loops, bad ids', () => {
  const v = (r, c = ctx) => R.validateRule({ id: 'x', name: 'X', ...r }, c).errors?.[0] ?? '';
  expect(v({ when: { type: 'time', at: '08:00' }, do: [{ type: 'action', action: 'nope' }] })).toMatch(/not declared/);
  expect(v({ when: { type: 'time', at: '08:00' }, do: [{ type: 'action', app: 'gift', action: 'zap' }] })).toMatch(/not one of the owner's own apps/);
  expect(v({ when: { type: 'interval', minutes: 5 }, do: [{ type: 'notify', body: 'hi' }] })).toMatch(/15/);
  expect(v({ when: { type: 'data', collection: 'glasses' }, do: [{ type: 'write', collection: 'glasses' }] })).toMatch(/same collection/);
  // Another app's collection of the same name is not a loop; other people's apps are refused.
  expect(v({ when: { type: 'data', collection: 'glasses', app: 'agenda' }, do: [{ type: 'write', collection: 'glasses' }] })).toBe('');
  expect(v({ when: { type: 'data', collection: 'glasses', app: 'gift' }, do: [{ type: 'speak', text: 'x' }] })).toMatch(/owner's apps/);
  expect(v({ when: { type: 'manual' }, do: [{ type: 'write', app: 'agenda', collection: 'glasses' }] })).toMatch(/own app/);
  expect(v({ when: { type: 'data', collection: 'my glasses' }, do: [{ type: 'speak', text: 'x' }] })).toMatch(/collection/);
  expect(v({ when: { type: 'event', name: 'ping' }, do: [{ type: 'emit', name: 'ping' }] })).toMatch(/emit the event/);
  expect(v({ when: { type: 'time', at: '08:00' }, do: [{ type: 'notify', body: 'x' }] }, { ...ctx, received: true })).toBe('');
  expect(v({ when: { type: 'time', at: '08:00' }, do: [{ type: 'action', action: 'addGlass' }] }, { ...ctx, received: true })).toMatch(/cannot run actions/);
  expect(v({ when: { type: 'time', at: '08:00' }, do: [{ type: 'claude', prompt: 'tidy up' }] }, { ...ctx, received: true })).toMatch(/cannot start Claude/);
  expect(R.validateRule({ id: '1bad', name: 'X', when: { type: 'manual' }, do: [{ type: 'speak', text: 'hi' }] }).errors[0]).toMatch(/id/);
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, do: [] }).errors[0]).toMatch(/at least one step/);
});

test('every trigger, state and step kind validates', () => {
  const triggers = [
    { type: 'once', at: '2030-01-02T09:30' },
    { type: 'sun', event: 'sunset', offset: -30 },
    { type: 'place', place: 'Gym', on: 'arrive' },
    { type: 'wifi', on: 'disconnect', ssid: 'Home' },
    { type: 'bluetooth', device: 'Car' },
    { type: 'charging', on: false },
    { type: 'battery', below: 15 },
    { type: 'screen', on: 'unlock' },
    { type: 'headphones', on: 'connect' },
    { type: 'appOpened', package: 'com.spotify.music' },
    { type: 'notification', package: 'com.ubercab', match: '(\\d+) min', number: { op: '<=', value: 2 } },
    { type: 'calendar', on: 'start', before: 10 },
    { type: 'data', collection: 'glasses' },
    { type: 'event', name: 'goalReached', app: 'agenda' },
    { type: 'manual' },
  ];
  for (const when of triggers) expect(R.validateRule({ id: 'a', name: 'A', when, do: [{ type: 'speak', text: 'hi' }] }, ctx).errors).toBeUndefined();
  expect(R.validateRule({ id: 'a', name: 'A', when: triggers[2], do: [{ type: 'speak', text: 'hi' }] }, ctx).rule.when.place).toBe('gym');
  const states = [
    { type: 'time', from: '22:00', to: '07:00' },
    { type: 'day', days: [6, 7] },
    { type: 'place', place: 'home', at: false },
    { type: 'wifi', ssid: 'Home' },
    { type: 'bluetooth', on: false },
    { type: 'charging' },
    { type: 'battery', op: '<', value: 30 },
    { type: 'screen', on: false },
    { type: 'dnd', on: false },
    { type: 'headphones' },
  ];
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, if: states.slice(0, 5), do: [{ type: 'speak', text: 'x' }] }, ctx).errors).toBeUndefined();
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, if: states.slice(5), do: [{ type: 'speak', text: 'x' }] }, ctx).errors).toBeUndefined();
  const steps = [
    { type: 'action', app: 'agenda', action: 'readAgenda' },
    { type: 'write', collection: 'glasses', fields: { ml: 250 } },
    { type: 'open', package: 'com.spotify.music' },
    { type: 'speak', text: 'Hello', volume: 80 },
    { type: 'play', query: 'get out of bed', package: 'com.spotify.music', volume: 90 },
    { type: 'dnd', mode: 'priority' },
    { type: 'ringer', mode: 'vibrate' },
    { type: 'volume', stream: 'media', percent: 40 },
  ];
  const steps2 = [{ type: 'torch', on: true }, { type: 'timer', minutes: 10 }, { type: 'alarm', at: '7:30' }, { type: 'emit', name: 'done', data: { n: 1 } }, { type: 'claude', prompt: 'Tidy up the list' }, { type: 'open', app: 'water' }];
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, do: steps }, ctx).errors).toBeUndefined();
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, do: steps2 }, ctx).errors).toBeUndefined();
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, do: [{ type: 'play' }] }, ctx).errors[0]).toMatch(/query/);
});

test('validateRules: ids once, errors named by rule', () => {
  const r = R.validateRules({ rules: [nudge, nudge, { id: 'bad', name: 'Bad', when: { type: 'time', at: '25:00' }, do: [{ type: 'speak', text: 'x' }] }] }, ctx);
  expect(r.rules.length).toBe(1);
  expect(r.errors.some((e) => /rule "waterNudge": the id is used twice/.test(e))).toBe(true);
  expect(r.errors.some((e) => /rule "bad": time needs/.test(e))).toBe(true);
  expect(R.validateRules('nope').errors[0]).toMatch(/rules.json/);
});

test('capabilities: personal ones for own apps, everything for apps from someone else', () => {
  const place = { when: { type: 'place', place: 'gym', on: 'arrive' }, do: [{ type: 'notify', body: 'x' }] };
  expect(R.capsOf(place)).toEqual(['auto:place']);
  expect(R.capsOf(place, { received: true })).toEqual(['auto', 'auto:place']);
  expect(R.capsOf({ when: { type: 'notification', package: 'com.ubercab' }, do: [{ type: 'play', query: 'x' }] })).toEqual(['notifications:com.ubercab']);
  expect(R.capsOf({ when: { type: 'time', at: '08:00' }, do: [{ type: 'torch' }, { type: 'timer', minutes: 1 }] }, { received: true })).toEqual(['auto', 'auto:phone', 'openApps']);
  expect(R.capsOf({ when: { type: 'calendar', on: 'start' }, if: [{ type: 'place', place: 'x' }], do: [{ type: 'claude', prompt: 'x' }] })).toEqual(['auto:claude', 'auto:place', 'calendar']);
  expect(R.capsOf({ when: { type: 'appOpened', package: 'a.b' }, do: [] })).toEqual(['auto:apps']);
});

test('the switch: newest of the rule and the override wins', () => {
  expect(R.effectiveOn({}, null)).toBe(true);
  expect(R.effectiveOn({ on: false }, null)).toBe(false);
  expect(R.effectiveOn({ on: true, onAt: 100 }, { on: false, t: 200 })).toBe(false);
  expect(R.effectiveOn({ on: true, onAt: 300 }, { on: false, t: 200 })).toBe(true);
  expect(R.effectiveOn({}, { on: false, t: 1 })).toBe(false);
});

test('when lines', () => {
  expect(R.whenLine({ type: 'time', at: '21:00' })).toBe('every day at 21:00');
  expect(R.whenLine({ type: 'time', at: '08:00', days: [1, 2, 3, 4, 5] })).toBe('weekdays at 08:00');
  expect(R.whenLine({ type: 'once', at: '2030-01-02T09:30' })).toBe('2 Jan at 09:30');
  expect(R.whenLine({ type: 'once', at: '2030-01-02T09:30' }, { today: '2030-01-02' })).toBe('today at 09:30');
  expect(R.whenLine({ type: 'interval', minutes: 120 })).toBe('every 2 hours');
  expect(R.whenLine({ type: 'sun', event: 'sunset', offset: -30 })).toBe('30 min before sunset');
  expect(R.whenLine({ type: 'place', place: 'gym', on: 'arrive' })).toBe('when you get to gym');
  expect(R.whenLine({ type: 'wifi', on: 'connect' })).toBe('when you join Wi-Fi');
  expect(R.whenLine({ type: 'notification', package: 'com.ubercab', label: 'Uber', number: { op: '<=', value: 2 } })).toBe('when Uber says <= 2');
  expect(R.ruleLine({ name: 'Water nudge', when: { type: 'time', at: '21:00' } })).toBe('Water nudge: every day at 21:00');
});

test('fill', () => {
  expect(R.fill('{result} and {n} min, {nope}', { result: '6 glasses', n: '2' })).toBe('6 glasses and 2 min,');
});

test('nextFire: days, once, interval, DST-free fixed zone', () => {
  const tz = () => 60; // UTC+1
  const after = Date.UTC(2026, 11, 7, 20, 0); // Mon 21:00 local
  expect(R.nextFire({ type: 'time', at: '21:30' }, after, { tz })).toBe(Date.UTC(2026, 11, 7, 20, 30));
  expect(R.nextFire({ type: 'time', at: '20:00' }, after, { tz })).toBe(Date.UTC(2026, 11, 8, 19, 0));
  expect(R.nextFire({ type: 'time', at: '09:00', days: [6] }, after, { tz })).toBe(Date.UTC(2026, 11, 12, 8, 0));
  expect(R.nextFire({ type: 'once', at: '2026-12-07T20:00' }, after, { tz })).toBe(null);
  expect(R.nextFire({ type: 'interval', minutes: 30 }, after, { tz })).toBe(after + 30 * 60000);
});

test('sun times within 5 minutes of published tables', () => {
  const near = (a, b) => Math.abs(a - b) <= 5 * 60000;
  // London, 21 June 2026: sunrise 03:43 UTC, sunset 20:21 UTC.
  const lon = R.sunTimes(Date.UTC(2026, 5, 21, 12), 51.5074, -0.1278, 60);
  expect(near(lon.sunrise, Date.UTC(2026, 5, 21, 3, 43))).toBe(true);
  expect(near(lon.sunset, Date.UTC(2026, 5, 21, 20, 21))).toBe(true);
  // Amsterdam, 21 December 2026: sunrise 07:48 UTC, sunset 15:29 UTC.
  const ams = R.sunTimes(Date.UTC(2026, 11, 21, 12), 52.3676, 4.9041, 60);
  expect(near(ams.sunrise, Date.UTC(2026, 11, 21, 7, 48))).toBe(true);
  expect(near(ams.sunset, Date.UTC(2026, 11, 21, 15, 29))).toBe(true);
  // Tokyo, 21 December 2026 local: sunrise 06:47 JST = 21:47 UTC the day before.
  const tok = R.sunTimes(Date.UTC(2026, 11, 21, 3), 35.6762, 139.6503, 540);
  expect(near(tok.sunrise, Date.UTC(2026, 11, 20, 21, 47))).toBe(true);
  // Polar night: none.
  expect(R.sunTimes(Date.UTC(2026, 11, 21, 12), 78.22, 15.65, 60)).toBe(null);
  const s = R.nextFire({ type: 'sun', event: 'sunrise' }, Date.UTC(2026, 11, 21, 12), { tz: () => 60, where: { lat: 52.3676, lon: 4.9041 } });
  expect(near(s, Date.UTC(2026, 11, 22, 7, 48))).toBe(true);
});

test('time windows and comparisons', () => {
  expect(R.inWindow('23:00', '22:00', '07:00')).toBe(true);
  expect(R.inWindow('06:59', '22:00', '07:00')).toBe(true);
  expect(R.inWindow('12:00', '22:00', '07:00')).toBe(false);
  expect(R.inWindow('12:00', '09:00', '17:00')).toBe(true);
  expect(R.compare(2, '<=', 2)).toBe(true);
  expect(R.compare(3, '<=', 2)).toBe(false);
});

// The owner's example (2026-12-07): "start playing 'get out of bed bitch go' when the uber is 2 minutes away".
test('acceptance: the Uber notification, a number pulled from the text', () => {
  const t = R.validateRule(
    {
      id: 'uberWake',
      name: 'Uber wake-up',
      when: { type: 'notification', package: 'com.ubercab', label: 'Uber', match: '(\\d+)\\s*min', number: { op: '<=', value: 2 } },
      do: [{ type: 'play', query: 'get out of bed bitch go', package: 'com.spotify.music', volume: 80 }],
    },
    ctx
  ).rule.when;
  expect(R.matchNotification(t, 'Your driver is 6 min away', 'Toyota Prius ABC123')).toBe(null);
  expect(R.matchNotification(t, 'Your driver is 2 min away', 'Toyota Prius ABC123')).toEqual({ title: 'Your driver is 2 min away', text: 'Toyota Prius ABC123', n: '2' });
  expect(R.matchNotification(t, 'Arriving in 1 min', '')?.n).toBe('1');
  expect(R.matchNotification(t, 'Your driver has arrived', '')).toBe(null);
  expect(R.matchNotification({ type: 'notification', package: 'a.b', contains: 'driver' }, 'Driver is here', '')).toEqual({ title: 'Driver is here', text: '' });
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'notification', package: 'a.b', match: '([' }, do: [{ type: 'speak', text: 'x' }] }).errors[0]).toMatch(/regular expression/);
  expect(R.validateRule({ id: 'a', name: 'A', when: { type: 'notification', package: 'a.b', number: { op: '<', value: 1 } }, do: [{ type: 'speak', text: 'x' }] }).errors[0]).toMatch(/needs "match"/);
});

test('media trigger: new screenshots or photos, asked per app, needs photos access', () => {
  const shot = R.validateRule({ id: 'gig', name: 'Gig poster', when: { type: 'media' }, do: [{ type: 'claude', prompt: 'Read {path}', answer: ['title', 'start', 'title'] }, { type: 'action', action: 'addGlass', params: { count: '{start}' } }] }, ctx);
  expect(shot.errors).toBeUndefined();
  expect(shot.rule.when).toEqual({ type: 'media', kind: 'screenshot' });
  expect(shot.rule.do[0]).toEqual({ type: 'claude', prompt: 'Read {path}', answer: ['title', 'start'] });
  expect(R.validateRule({ id: 'p', name: 'P', when: { type: 'media', kind: 'photo' }, do: [{ type: 'notify', body: 'x' }] }).rule.when.kind).toBe('photo');
  expect(R.validateRule({ id: 'p', name: 'P', when: { type: 'media', kind: 'video' }, do: [{ type: 'notify', body: 'x' }] }).errors[0]).toMatch(/media "kind"/);
  expect(R.capsOf(shot.rule)).toEqual(['auto:claude', 'auto:media']);
  expect(R.accessOf(shot.rule)).toEqual(['notifications', 'photos']);
  expect(R.whenLine(shot.rule.when)).toBe('when you take a screenshot');
  expect(R.whenLine({ type: 'media', kind: 'photo' })).toBe('when you take a photo');
});

test('claude "answer": 1 to 6 value names, nothing else', () => {
  const v = (answer) => R.validateRule({ id: 'a', name: 'A', when: { type: 'manual' }, do: [{ type: 'claude', prompt: 'x', answer }] }, ctx);
  expect(v([]).errors[0]).toMatch(/answer/);
  expect(v(['a', 'b', 'c', 'd', 'e', 'f', 'g']).errors[0]).toMatch(/answer/);
  expect(v(['bad name']).errors[0]).toMatch(/answer/);
  expect(v('title').errors[0]).toMatch(/answer/);
  expect(v(['title']).rule.do[0].answer).toEqual(['title']);
});

test('claude "with": the last day\'s notifications, asked once, needs notification access; home can be the target', () => {
  const brief = R.validateRule({ id: 'brief', name: 'Morning brief', when: { type: 'time', at: '7:30' }, do: [{ type: 'claude', app: 'home', with: ['notifications', 'notifications'], prompt: 'Put what needs me on my home screen' }] }, ctx);
  expect(brief.errors).toBeUndefined();
  expect(brief.rule.do[0]).toEqual({ type: 'claude', prompt: 'Put what needs me on my home screen', app: 'home', with: ['notifications'] });
  expect(R.capsOf(brief.rule)).toEqual(['auto:claude', 'notificationLog']);
  expect(R.accessOf(brief.rule)).toEqual(['notifications', 'notificationAccess', 'exactAlarm']);
  const v = (w) => R.validateRule({ id: 'b', name: 'B', when: { type: 'manual' }, do: [{ type: 'claude', prompt: 'x', with: w }] }, ctx).errors?.[0] ?? '';
  expect(v(['contacts'])).toMatch(/"with"/);
  expect(v([])).toMatch(/"with"/);
  expect(v('notifications')).toMatch(/"with"/);
});

test('place "kind": near any pharmacy, its own grant, background location', () => {
  const pills = R.validateRule(
    { id: 'pills', name: 'Pills', when: { type: 'place', kind: 'pharmacy' }, if: [{ type: 'data', app: 'agenda', collection: 'pills', since: '7d', measure: 'sum:left', op: '<', value: 5 }], do: [{ type: 'notify', body: 'Pick up pills at {place}' }] },
    ctx
  );
  expect(pills.errors).toBeUndefined();
  expect(pills.rule.when).toEqual({ type: 'place', kind: 'pharmacy', on: 'arrive' });
  expect(R.capsOf(pills.rule)).toEqual(['auto:nearby']);
  expect(R.accessOf(pills.rule)).toEqual(['notifications', 'backgroundLocation']);
  expect(R.whenLine(pills.rule.when)).toBe("when you're near a pharmacy");
  expect(R.whenLine({ type: 'place', kind: 'atm', on: 'leave' })).toBe('when you leave a cash machine');
  expect(R.validateRule({ id: 'x', name: 'X', when: { type: 'place', kind: 'casino' }, do: [{ type: 'notify', body: 'x' }] }).errors[0]).toMatch(/kind/);
});

test('PLACE_KINDS mirror Nearby.kt KINDS', async () => {
  const fs = await import('node:fs');
  const kt = fs.readFileSync(new URL('../../modules/hatch-engine/android/src/main/java/dev/hatch/engine/Nearby.kt', import.meta.url), 'utf8');
  const kinds = [...kt.matchAll(/^\s+"([a-z]+)" to listOf\(/gm)].map((m) => m[1]);
  expect(kinds).toEqual(R.PLACE_KINDS);
});

test('Tasker triggers: battery above, appClosed, orientation, shake, call, network', () => {
  const bat = R.validateRule({ id: 'unplug', name: 'Unplug', when: { type: 'battery', above: 80 }, do: [{ type: 'notify', body: 'At {level}%' }] }, ctx);
  expect(bat.errors).toBeUndefined();
  expect(bat.rule.when).toEqual({ type: 'battery', above: 80 });
  expect(R.whenLine(bat.rule.when)).toBe('when battery reaches 80%');

  const closed = R.validateRule({ id: 'leave', name: 'Reset', when: { type: 'appClosed', package: 'com.google.android.apps.photos', label: 'Photos' }, do: [{ type: 'dnd', mode: 'off' }] }, ctx);
  expect(closed.errors).toBeUndefined();
  expect(R.capsOf(closed.rule)).toEqual(['auto:apps']);
  expect(R.accessOf(closed.rule)).toEqual(['usageAccess', 'dndAccess']);
  expect(R.whenLine(closed.rule.when)).toBe('when you leave Photos');

  const flip = R.validateRule({ id: 'flip', name: 'Mute', when: { type: 'orientation', on: 'faceDown' }, do: [{ type: 'dnd', mode: 'priority' }] }, ctx);
  expect(flip.errors).toBeUndefined();
  expect(R.whenLine(flip.rule.when)).toBe('when you put the phone face down');

  const shake = R.validateRule({ id: 'torch', name: 'Torch', when: { type: 'shake' }, do: [{ type: 'torch', on: true }] }, ctx);
  expect(shake.errors).toBeUndefined();
  expect(R.whenLine(shake.rule.when)).toBe('when you shake the phone');

  const missed = R.validateRule({ id: 'missed', name: 'Call back', when: { type: 'call', on: 'missed' }, do: [{ type: 'notify', body: 'Missed call' }] }, ctx);
  expect(missed.errors).toBeUndefined();
  expect(R.accessOf(missed.rule)).toEqual(['notifications', 'phone']);
  expect(R.whenLine(missed.rule.when)).toBe('when you miss a call');

  const roam = R.validateRule({ id: 'roam', name: 'Travel', when: { type: 'network', on: 'roaming' }, do: [{ type: 'notify', body: 'Roaming' }] }, ctx);
  expect(roam.errors).toBeUndefined();
  expect(R.whenLine(roam.rule.when)).toBe('when roaming starts');

  expect(R.validateRule({ id: 'badCall', name: 'Bad', when: { type: 'call', on: 'voicemail' }, do: [{ type: 'notify', body: 'x' }] }).errors[0]).toMatch(/call/);
  expect(R.validateRule({ id: 'badNet', name: 'Bad', when: { type: 'network', on: '5g' }, do: [{ type: 'notify', body: 'x' }] }).errors[0]).toMatch(/network/);
  expect(R.validateRule({ id: 'badOri', name: 'Bad', when: { type: 'orientation', on: 'sideways' }, do: [{ type: 'notify', body: 'x' }] }).errors[0]).toMatch(/orientation/);
});
