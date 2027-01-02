import { expect, test } from 'bun:test';
import { homeLine } from '../../../apps-default/home/line';

const none = { now: 1000, apps: [], event: null, alarm: null, media: null, battery: null, time: (t: number) => `t${t}` };
const app = (state: 'working' | 'needs' | 'ready', more = {}) => ({ appId: 'carpool', name: 'Carpool', state, isNew: false, ...more });
const all = { ...none, apps: [app('needs'), app('working', { isNew: true })], event: { title: 'Lunch with Ana', start: 2000 }, alarm: 3000, media: { title: 'Song', artist: 'Band', playing: true }, battery: { charging: true, level: 40 } };

test('nothing to say: no line', () => expect(homeLine(none)).toBe(null));
test('what needs you comes first, then what is being made, then the day', () => {
  expect(homeLine(all)?.text).toBe('Carpool needs you');
  expect(homeLine({ ...all, apps: all.apps.slice(1) })?.text).toBe('Carpool is being made');
  expect(homeLine({ ...all, apps: [] })?.text).toBe('Lunch with Ana at t2000');
  expect(homeLine({ ...all, apps: [], event: null })?.text).toBe('Alarm at t3000');
  expect(homeLine({ ...all, apps: [], event: null, alarm: null })?.text).toBe('Song, Band');
  expect(homeLine({ ...all, apps: [], event: null, alarm: null, media: null })?.text).toBe('Charging, 40%');
});
test('only what is true now', () => {
  expect(homeLine({ ...none, event: { title: 'Over', start: 900 } })).toBe(null);
  expect(homeLine({ ...none, alarm: 1000 + 13 * 3600_000 })).toBe(null);
  expect(homeLine({ ...none, media: { title: 'Song', playing: false } })).toBe(null);
  expect(homeLine({ ...none, battery: { charging: false, level: 100 } })).toBe(null);
  // Hatch's own small repairs are nobody's news.
  expect(homeLine({ ...none, apps: [app('working', { unasked: true })] })).toBe(null);
});
