// "open gym" in the bar opens the app with no Claude turn; anything unsure goes to the agent.
import { expect, test } from 'bun:test';
import { openName, openTarget, pickApp, type OpenTarget } from '../openIntent';

const hatch = (id: string, label: string): OpenTarget => ({ kind: 'hatch', id, label });
const android = (pkg: string, label: string): OpenTarget => ({ kind: 'android', key: `${pkg}/.Main#0`, package: pkg, activity: '.Main', user: 0, label });

const apps = [
  hatch('gym', 'Gym'),
  hatch('plants', 'Plants'),
  hatch('pomodoro', 'Pomodoro'),
  hatch('budget', 'Budget'),
  android('com.google.android.apps.maps', 'Maps'),
  android('com.spotify.music', 'Spotify'),
  android('com.google.android.gm', 'Gmail'),
  android('com.google.android.apps.photos', 'Photos'),
  android('com.example.photoscan', 'PhotoScan'),
  android('com.example.notes', 'Notes'),
  hatch('notes', 'Notes'),
];

test('the words: open, launch, start, go to, show me; "the", "my" and "app" are optional', () => {
  expect(openName('open gym')).toBe('gym');
  expect(openName('Open the gym app.')).toBe('gym');
  expect(openName('open my gym app')).toBe('gym');
  expect(openName('launch Spotify!')).toBe('Spotify');
  expect(openName('go to   maps')).toBe('maps');
  expect(openName('show me the budget')).toBe('budget');
  expect(openName('start pomodoro')).toBe('pomodoro');
});

test('not an open: other words, or "a", "an", "some" (asking for something new)', () => {
  expect(openName('make me a pomodoro timer')).toBeNull();
  expect(openName('start a pomodoro')).toBeNull();
  expect(openName('show me some ideas for dinner')).toBeNull();
  expect(openName('open')).toBeNull();
  expect(openName('which of my apps do I use the most')).toBeNull();
});

test('exact name or Hatch id, case ignored; a Hatch app wins a tie with an Android app', () => {
  expect(pickApp('gym', apps)).toMatchObject({ kind: 'hatch', id: 'gym' });
  expect(pickApp('GMAIL', apps)).toMatchObject({ kind: 'android', package: 'com.google.android.gm' });
  expect(pickApp('notes', apps)).toMatchObject({ kind: 'hatch', id: 'notes' });
  // Exact beats a longer name that starts the same.
  expect(pickApp('photos', apps)).toMatchObject({ package: 'com.google.android.apps.photos' });
});

test('a unique start or a unique part of 3 letters or more; ambiguous or short goes to the agent', () => {
  expect(pickApp('spot', apps)).toMatchObject({ package: 'com.spotify.music' });
  expect(pickApp('odoro', apps)).toMatchObject({ id: 'pomodoro' });
  expect(pickApp('pho', apps)).toBeNull(); // Photos and PhotoScan
  expect(pickApp('pl', apps)).toBeNull(); // too short
  expect(pickApp('weather tomorrow', apps)).toBeNull();
  expect(pickApp('budget tracker', apps)).toBeNull();
});

test('openTarget lists apps only for an open, and falls through when the list fails', async () => {
  let listed = 0;
  const list = async () => {
    listed++;
    return apps;
  };
  expect(await openTarget('whats the weather tomorrow', list)).toBeNull();
  expect(listed).toBe(0);
  expect(await openTarget('open the gym app', list)).toMatchObject({ id: 'gym' });
  expect(await openTarget('start a pomodoro', list)).toBeNull();
  expect(await openTarget('open gym', async () => Promise.reject(new Error('no launcher')))).toBeNull();
});
