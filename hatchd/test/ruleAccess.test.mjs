// Missing grants are never silent (2026-12-08): what a turn's new rules need
// that the phone or Hatch does not allow (the Done card's Allow), the note that
// tells Claude, and the play step's link form. `bun test hatchd/test/ruleAccess.test.mjs`.
import { expect, test, beforeAll } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-access-'));
process.env.HATCH_ROOT = path.join(tmp, 'Hatch');
process.env.HATCH_PRIVATE = path.join(tmp, 'private');
let R;
let core;

const appsDir = () => path.join(tmp, 'Hatch', 'apps');
function app(id, rules, manifest = {}) {
  const d = path.join(appsDir(), id);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'app.json'), JSON.stringify({ name: id, ...manifest }));
  if (rules) fs.writeFileSync(path.join(d, 'rules.json'), JSON.stringify({ rules }));
}
function access(o) {
  const d = path.join(tmp, 'private', 'rules');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'access.json'), JSON.stringify({ t: 1, ...o }));
}
function grants(appId, o) {
  const d = path.join(tmp, 'private', 'grants');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${appId}.json`), JSON.stringify(o));
}

const ALL_ON = { notifications: true, notificationAccess: true, usageAccess: true, backgroundLocation: true, location: true, exactAlarm: true, dndAccess: true, calendar: true, bluetooth: true };
const insta = { id: 'insta', name: 'Instagram nudge', when: { type: 'appOpened', package: 'com.instagram.android' }, do: [{ type: 'notify', body: 'Breathe first' }] };
const song = { id: 'song', name: 'Song at 13:25', when: { type: 'once', at: '2026-12-08T13:25' }, do: [{ type: 'play', query: 'Mr. Brightside The Killers', package: 'com.spotify.music' }] };
const charge = { id: 'charge', name: 'Charging', when: { type: 'charging', on: true }, do: [{ type: 'speak', text: 'Charging' }] };

beforeAll(async () => {
  fs.mkdirSync(appsDir(), { recursive: true });
  R = await import('../src/rules.mjs');
  core = R.core;
});

test('accessOf: the Android settings each kind of rule needs', () => {
  expect(core.accessOf(insta)).toEqual(['notifications', 'usageAccess']);
  expect(core.accessOf(song)).toEqual(['notifications', 'notificationAccess', 'exactAlarm']);
  expect(core.accessOf(charge)).toEqual([]);
  expect(core.accessOf({ when: { type: 'appOpened', app: 'water' }, do: [{ type: 'speak', text: 'x' }] })).toEqual([]);
  expect(core.accessOf({ when: { type: 'notification', package: 'com.whatsapp' }, if: [{ type: 'place', place: 'home', at: true }], do: [{ type: 'dnd', mode: 'off' }] })).toEqual([
    'notificationAccess',
    'backgroundLocation',
    'dndAccess',
  ]);
});

test('a Spotify web link becomes the link Spotify plays; other uris stay', () => {
  expect(core.musicUri('https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B?si=12ab')).toBe('spotify:track:003vvx7Niy0yvhvHt4a68B');
  expect(core.musicUri('https://open.spotify.com/intl-de/playlist/37i9dQZF1DX0XUsuxWHRQd')).toBe('spotify:playlist:37i9dQZF1DX0XUsuxWHRQd');
  expect(core.musicUri('spotify:album:1')).toBe('spotify:album:1');
  const v = core.validateRule({ id: 'p', name: 'P', when: { type: 'manual' }, do: [{ type: 'play', uri: 'https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B' }] });
  expect(v.rule.do[0].uri).toBe('spotify:track:003vvx7Niy0yvhvHt4a68B');
});

test('turnNeeds: only what the new rules need and the phone lacks, settings first, then grants', () => {
  app('automations', [charge]);
  const before = R.snapshot();
  app('automations', [charge, insta, song]);
  // Measured S22 (build 227): no notification access, no usage access.
  const needs = R.turnNeeds(before, { access: { ...ALL_ON, notificationAccess: false, usageAccess: false } });
  expect(needs).toEqual([
    { kind: 'notificationAccess', line: R.ALLOW_LINES.notificationAccess },
    { kind: 'usageAccess', line: R.ALLOW_LINES.usageAccess },
    { kind: 'grant', cap: 'auto:apps', app: 'automations', key: 'automations/insta', line: R.ALLOW_LINES.apps },
  ]);
  // The charging rule was there before: nothing about it, even if it lacked something.
  expect(needs.some((n) => n.key === 'automations/charge')).toBe(false);
});

test('turnNeeds: nothing when it is all allowed, when the rule is off, or when Android never said', () => {
  app('automations', []);
  grants('automations', { 'auto:apps': true });
  const before = R.snapshot();
  app('automations', [insta]);
  expect(R.turnNeeds(before, { access: ALL_ON })).toEqual([]);
  // Unknown phone state: claim nothing about settings (grants are Hatch's own files, still known).
  expect(R.turnNeeds(before, { access: null })).toEqual([]);
  app('automations', [{ ...insta, on: false }]);
  expect(R.turnNeeds(before, { access: { ...ALL_ON, usageAccess: false } })).toEqual([]);
  expect(R.turnNeeds(null)).toEqual([]);
});

test('turnNeeds: a notification card rule asks for that app by name', () => {
  app('chats', []);
  const before = R.snapshot();
  app('chats', [{ id: 'wa', name: 'WhatsApp', when: { type: 'notification', package: 'com.whatsapp' }, do: [{ type: 'write', collection: 'chats.messages', fields: { text: '{text}' } }] }]);
  const needs = R.turnNeeds(before, { access: { ...ALL_ON, notificationAccess: false } });
  expect(needs.map((n) => n.line)).toEqual([R.ALLOW_LINES.notificationAccess, 'Starts once you allow it to read WhatsApp notifications']);
});

test('the phone state comes from access.json; the prompt note names only what is missing', () => {
  expect(R.accessNote(null)).toBe('');
  expect(R.accessNote(ALL_ON)).toBe('');
  access({ ...ALL_ON, notificationAccess: false, usageAccess: false, bogus: false });
  expect(R.phoneAccess()).toEqual({ ...ALL_ON, notificationAccess: false, usageAccess: false });
  const note = R.accessNote();
  expect(note).toContain('notification access');
  expect(note).toContain('usage access');
  expect(note).not.toContain('Do Not Disturb');
  expect(note).toContain('Never say it works already');
});

test('packageLabel: known names, else the last part of the package', () => {
  expect(R.packageLabel('com.whatsapp')).toBe('WhatsApp');
  expect(R.packageLabel('com.ubercab')).toBe('Uber');
  expect(R.packageLabel('nl.ns.android.mobile')).toBe('Ns');
});
