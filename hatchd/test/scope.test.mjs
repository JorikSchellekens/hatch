// Which parts a turn may change (hatchd/src/scope.mjs), and the tools that ask for more.
//   bun test hatchd/test/scope.test.mjs
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-scope-'));
process.env.HATCH_ROOT = root;
process.env.HATCH_PRIVATE = path.join(root, 'private');
fs.mkdirSync(process.env.HATCH_PRIVATE, { recursive: true });
fs.writeFileSync(path.join(process.env.HATCH_PRIVATE, 'received.json'), JSON.stringify({ gift: { name: 'Gift', from: 'Sam', at: 1 } }));
const part = (id, name) => {
  fs.mkdirSync(path.join(root, 'apps', id), { recursive: true });
  fs.writeFileSync(path.join(root, 'apps', id, 'app.json'), JSON.stringify({ id, name }));
};
for (const [id, name] of [['home', 'Home'], ['automations', 'Automations'], ['water', 'Water'], ['gym-log', 'Gym Log'], ['cafe', 'Café'], ['gift', 'Gift'], ['sushi', '寿司'], ['x1', 'x']]) part(id, name);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const { startingScope, partCalled, namedIn, parts } = await import('../src/scope.mjs');
const { answerShared } = await import('../src/turnTools.mjs');
const { cleanPreference, changeLines, readPreferences } = await import('../src/preferences.mjs');
const { lookChange, withChange } = await import('../src/theme.mjs');
const open = (appId, text, o = {}) => startingScope({ appId, text, ...o }).open.sort();

test('the person\'s own words open the parts they name', () => {
  expect(open('water', 'make the buttons bigger')).toEqual([]);
  expect(open('water', 'show it on my home screen')).toEqual(['home']);
  expect(open('water', 'use the same colours as Gym Log, please')).toEqual(['gym-log']);
  expect(open('water', 'like gym-log')).toEqual(['gym-log']);
  expect(open('water', 'the cafe one')).toEqual(['cafe']);
  expect(open('water', '寿司みたいに')).toEqual(['sushi']);
});

test('a word that only looks like a name does not', () => {
  expect(open('water', 'when I get home remind me')).toEqual([]);
  expect(open('cafe', 'a waterfall picture')).toEqual([]);
  expect(open('water', 'set x to 3')).toEqual([]); // one letter is no name
  expect(namedIn('the water app', parts())).toEqual(['water']);
});

test('never a part from someone else, never from one, never when nobody asked', () => {
  expect(open('water', 'change Gift too')).toEqual([]);
  expect(open('gift', 'put it on my home screen')).toEqual([]);
  expect(open('water', 'put it on my home screen', { asked: false })).toEqual([]);
});

test('rules said on home may go into Automations', () => {
  expect(open('home', 'remind me at nine')).toEqual(['automations']);
});

test('one setting relaxes it', () => {
  const file = path.join(root, 'engine.json');
  fs.writeFileSync(file, '{"otherParts":"home"}');
  expect(open('water', 'bigger')).toEqual(['home']);
  fs.writeFileSync(file, '{"otherParts":"open"}');
  expect(open('water', 'bigger')).toEqual(['automations', 'cafe', 'gym-log', 'home', 'sushi', 'x1']);
  expect(open('gift', 'bigger')).toEqual([]);
  fs.writeFileSync(file, '{"otherParts":"anything"}');
  expect(open('water', 'bigger')).toEqual([]);
  fs.rmSync(file);
});

test('change_part names a real part of the person', () => {
  expect(partCalled('../gym-log/')?.id).toBe('gym-log');
  expect(partCalled('Gym Log')?.id).toBe('gym-log');
  expect(partCalled('../../etc')).toBe(null);
  expect(answerShared('change_part', { part: 'home' }).isError).toBeFalsy();
  expect(answerShared('change_part', { part: 'gift' }).isError).toBe(true);
  expect(answerShared('change_part', { part: 'nothing' }).isError).toBe(true);
  expect(answerShared('change_part', { part: 'home' }, { alone: true }).isError).toBe(true);
});

test('a preference is one plain line', () => {
  expect(cleanPreference('- Always\ndark\u202e').line).toBe('Always dark');
  expect(cleanPreference('x'.repeat(121)).error).toBeTruthy();
  expect(cleanPreference('  ').error).toBeTruthy();
  expect(cleanPreference(undefined).error).toBeTruthy();
  fs.writeFileSync(path.join(root, 'apps', 'PREFERENCES.md'), '# Mine\n\ntyped by hand');
  expect(changeLines({ add: ['- Always dark'] })).toBe(true);
  expect(changeLines({ add: ['- Always dark'] })).toBe(false);
  expect(readPreferences()).toBe('# Mine\n\ntyped by hand\n- Always dark\n');
  changeLines({ remove: ['- Always dark'] });
  expect(readPreferences()).toBe('# Mine\n\ntyped by hand\n');
});

test('the look takes only its own keys and ranges', () => {
  expect(lookChange({ roundness: 1.5 }).change).toEqual({ set: { roundness: 1.5 }, reset: [] });
  expect(lookChange({ roundness: 'round' }).error).toBeTruthy();
  expect(lookChange({ evil: 1 }).error).toBeTruthy();
  expect(lookChange({}).error).toBeTruthy();
  expect(withChange({ roundness: 2, mode: 'dark' }, { set: { seed: '#112233' }, reset: ['mode'] })).toEqual({ roundness: 2, seed: '#112233' });
});
