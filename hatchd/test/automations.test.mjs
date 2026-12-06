// Unit tests for hatchd/src/automations.mjs (SPEC 6.9): validation, the bar's
// words, routing rules and the revision history. `bun test hatchd/test`.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-auto-unit-'));
process.env.HATCH_ROOT = root;
process.env.HATCH_PRIVATE = path.join(root, 'private');
fs.mkdirSync(path.join(root, 'apps', 'water'), { recursive: true });
fs.writeFileSync(
  path.join(root, 'apps', 'water', 'app.json'),
  JSON.stringify({ id: 'water', name: 'Water', entry: 'index.tsx', actions: [{ id: 'addGlass', title: 'Add a glass', phrases: ['add a glass'], params: { count: { type: 'number', default: 1 } } }] })
);
fs.writeFileSync(path.join(root, 'apps', 'water', 'index.tsx'), 'export default () => null;');
fs.mkdirSync(path.join(root, 'apps', 'gift'), { recursive: true });
fs.writeFileSync(path.join(root, 'apps', 'gift', 'app.json'), JSON.stringify({ id: 'gift', name: 'Gift', entry: 'index.tsx', origin: 'received', actions: [{ id: 'zap', title: 'Zap' }] }));
fs.writeFileSync(path.join(root, 'apps', 'gift', 'index.tsx'), 'export default () => null;');

const A = await import('../src/automations.mjs');

const nudge = {
  name: 'Water nudge',
  trigger: { type: 'time', at: '9:00', days: [1, 2, 3, 4, 5, 9] },
  condition: { collection: 'water.glasses', since: 'today', measure: 'count', op: '<', value: '6', where: { kind: 'tap', 'bad key': 1 } },
  steps: [{ type: 'notify', body: 'Time for water', buttons: [{ label: 'Add a glass', appId: 'water', action: 'addGlass', params: { count: '2' } }] }],
};

test('a good automation is cleaned: times padded, bad days and keys dropped, params typed', () => {
  const { automation: a, errors } = A.validate(nudge);
  expect(errors).toBeUndefined();
  expect(a.id).toMatch(/^[0-9a-f]{8}$/);
  expect(a.on).toBe(true);
  expect(a.trigger).toEqual({ type: 'time', at: '09:00', days: [1, 2, 3, 4, 5] });
  expect(a.condition).toEqual({ collection: 'water.glasses', since: 'today', where: { kind: 'tap' }, measure: 'count', op: '<', value: 6 });
  expect(a.steps[0].buttons[0].params).toEqual({ count: 2 });
});

test('refused: apps from someone else, unknown actions, too-short intervals, data loops', () => {
  expect(A.validate({ name: 'x', trigger: { type: 'time', at: '08:00' }, steps: [{ type: 'action', appId: 'gift', action: 'zap' }] }).errors[0]).toMatch(/not one of the owner's own apps/);
  expect(A.validate({ name: 'x', trigger: { type: 'time', at: '08:00' }, steps: [{ type: 'action', appId: 'water', action: 'nope' }] }).errors[0]).toMatch(/not a declared action/);
  expect(A.validate({ name: 'x', trigger: { type: 'interval', minutes: 5 }, steps: [{ type: 'notify', body: 'hi' }] }).errors[0]).toMatch(/15/);
  expect(A.validate({ name: 'x', trigger: { type: 'time', at: '25:00' }, steps: [{ type: 'notify', body: 'hi' }] }).errors[0]).toMatch(/HH|21:00/);
  expect(A.validate({ name: 'x', trigger: { type: 'data', collection: 'water.glasses' }, steps: [{ type: 'write', collection: 'water.glasses', app: 'water', fields: {} }] }).errors[0]).toMatch(/same collection/);
  expect(A.validate({ name: 'x', trigger: { type: 'data', collection: 'water.glasses' }, steps: [{ type: 'action', appId: 'water', action: 'addGlass' }] }).errors[0]).toMatch(/cannot run actions/);
  expect(A.validate({ name: 'x', trigger: { type: 'notification', package: 'dev.hatch' }, steps: [{ type: 'notify', body: 'hi' }] }).errors[0]).toMatch(/package/);
  expect(A.validate({ name: '', trigger: { type: 'time', at: '08:00' }, steps: [] }).errors.length).toBeGreaterThan(0);
});

test('when lines for Settings and the bar', () => {
  expect(A.whenLine({ type: 'time', at: '21:00' })).toBe('every day at 21:00');
  expect(A.whenLine({ type: 'time', at: '08:00', days: [1, 2, 3, 4, 5] })).toBe('weekdays at 08:00');
  expect(A.whenLine({ type: 'time', at: '08:00', days: [1, 3] })).toBe('Mon, Wed at 08:00');
  expect(A.whenLine({ type: 'interval', minutes: 120 })).toBe('every 2 hours');
  expect(A.whenLine({ type: 'interval', minutes: 45 })).toBe('every 45 minutes');
  expect(A.whenLine({ type: 'battery', below: 15 })).toBe('when battery is under 15%');
  expect(A.whenLine({ type: 'wifi', ssid: 'Home' })).toBe('when you join Home');
  expect(A.whenLine({ type: 'charging', on: false })).toBe('when you unplug');
  expect(A.whenLine({ type: 'once', at: '2030-01-02T09:30' })).toBe('2 Jan at 09:30');
  const at = (h) => ({ type: 'time', at: h });
  expect(A.LINES.list([{ name: 'Water count', trigger: at('05:17') }])).toBe('Water count, every day at 05:17');
  expect(A.LINES.list([{ name: 'A', trigger: at('08:00') }, { name: 'B', on: false, trigger: at('21:00') }])).toBe('A, every day at 08:00; B (off), every day at 21:00');
  expect(A.LINES.list(Array.from({ length: 4 }, (_, i) => ({ name: `N${i}`, trigger: at('08:00') })))).toBe('4 automations: N0, N1, N2 and N3');
  expect(A.LINES.list(Array.from({ length: 9 }, (_, i) => ({ name: `Automation number ${i}`, trigger: at('08:00') })))).toBe('9 automations, see Settings');
});

test('routing rules: automation words yes, ordinary changes no', () => {
  for (const t of ["at 9pm if I've had fewer than 6 glasses, nudge me", 'every morning at 8 tell me today\'s calendar', 'when I get home, log it', 'when my battery is under 15%, tell me', 'what automations do I have?', 'remind me to stretch', 'every 30 minutes check in']) {
    expect(A.looksLikeAutomation(t)).toBe(true);
  }
  for (const t of ['make the buttons bigger', 'add a glass', 'make me a tip splitter', 'change the colour to green']) {
    expect(A.looksLikeAutomation(t)).toBe(false);
  }
});

test('questions say Checking, not Setting that up', () => {
  expect(A.isQuestion('what automations do I have')).toBe(true);
  expect(A.isQuestion('do I have any reminders?')).toBe(true);
  expect(A.isQuestion('stop the water nudge')).toBe(false);
});

test('strong words: an automation even inside "make me a ..."', () => {
  expect(A.strongAutomation('make me a reminder that nudges me')).toBe(false);
  expect(A.strongAutomation('every evening remind me to stretch')).toBe(true);
  expect(A.strongAutomation('make me a timer that beeps at 5')).toBe(false);
});

test('revisions: save, Undo by "<rev>^", the first change undoes to nothing', () => {
  const v = A.validate(nudge).automation;
  const r1 = A.save([v], 'first');
  expect(A.read().items.length).toBe(1);
  expect(A.looksLikeAutomation('stop the water nudge')).toBe(true); // by its name
  const r2 = A.save([], 'removed');
  expect(A.read().items.length).toBe(0);
  A.restore(`${r2}^`);
  expect(A.read().items[0].name).toBe('Water nudge');
  A.restore(`${r1}^`);
  expect(A.read().items.length).toBe(0);
  expect(A.restore('zzzz^')).toBeNull();
});

test('AUTOMATION: lines in an app turn', () => {
  const answer = 'Added a button.\nAUTOMATION: every day at 9pm, nudge me\n';
  expect(A.requestsIn(answer)).toEqual(['every day at 9pm, nudge me']);
  expect(A.withoutRequests(answer)).toBe('Added a button.');
});
