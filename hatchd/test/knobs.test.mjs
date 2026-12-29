// Words that turn a knob (hatchd/src/knobs.mjs), and, more important, words that do not.
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-knobs-'));
process.env.HATCH_ROOT = root;
const { matchKnob, readKnobs, turned } = await import('../src/knobs.mjs');
const { lookKnobs } = await import('../src/theme.mjs');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const home = path.join(root, 'home');
fs.cpSync(path.join(import.meta.dir, '../../apps-default/home'), home, { recursive: true, filter: (p) => !/node_modules|dist/.test(p) });
fs.writeFileSync(path.join(home, 'layout.json'), JSON.stringify({ version: 1, grid: { columns: 4, iconSize: 56, labels: true }, dock: [null], glance: true }));
const app = path.join(root, 'app');
fs.mkdirSync(app);
const KNOBS = {
  tileSize: { label: 'Tile size', say: ['tiles'], type: 'number', min: 40, max: 80, step: 8, value: 64 },
  title: { label: 'Title', say: ['title'], type: 'text', max: 12, value: 'Water' },
  goalColor: { label: 'Goal colour', say: ['goal colour', 'goal'], type: 'color', value: '#2B8CB5' },
  goal: { label: 'Goal', say: ['goal'], type: 'number', min: 1, max: 20, step: 1, value: 8 },
  layout: { label: 'Layout', say: ['layout'], type: 'choice', options: ['compact', 'roomy'], value: 'roomy' },
};
const put = (k) => fs.writeFileSync(path.join(app, 'knobs.json'), JSON.stringify(k));
put(KNOBS);
const inHome = (t) => ((h) => h && [h.knob.id, h.value])(matchKnob(t, [...readKnobs(home).knobs, ...lookKnobs({})]));
const inApp = (t) => ((h) => h && [h.knob.id, h.value])(matchKnob(t, [...readKnobs(app).knobs, ...lookKnobs({})]));

test("home's own knobs are valid", () => expect(readKnobs(home).errors).toEqual([]));

test("what the person's own files hold is never an error: the knob is just not there", () => {
  const own = path.join(root, 'own');
  fs.cpSync(home, own, { recursive: true });
  const has = () => readKnobs(own).knobs.map((k) => k.id);
  for (const layout of [null, '{ half', '{"version":1,"grid":{"iconSize":90}}']) {
    if (layout === null) fs.rmSync(path.join(own, 'layout.json'));
    else fs.writeFileSync(path.join(own, 'layout.json'), layout);
    expect(readKnobs(own).errors).toEqual([]);
    expect(has()).not.toContain('iconSize');
    expect(has()).not.toContain('names');
  }
  fs.rmSync(path.join(own, 'ui.json'));
  expect(readKnobs(own)).toEqual({ knobs: [], errors: [] });
});

test('plain words turn one knob, typed or spoken', () => {
  for (const [said, want] of [
    ['bigger icons', ['iconSize', 64]],
    ['Make the icons bigger.', ['iconSize', 64]],
    ['hey hatch, can you make the icons a bit smaller please', ['iconSize', 48]],
    ['Can you make the icons bigger?', ['iconSize', 64]],
    ['make my icons much bigger', ['iconSize', 72]],
    ['Hide the names under the icons', ['names', false]],
    ['turn off app names', ['names', false]],
    ['turn the date off', ['date', false]],
    ['move the bar to the left', ['barPlace', 'left']],
    ['make the bar smaller', ['barSize', 0.85]],
    ['change the words in the bar to "Ask me"', ['barWords', 'Ask me']],
    ['dark mode', ['mode', 'dark']],
    ['turn on dark mode', ['mode', 'dark']],
    ['make everything dark', ['mode', 'dark']],
    ['make everything rounder', ['roundness', 1.4]],
    ['make all text bigger', ['textScale', 1.1]],
    ['make everything blue', ['seed', '#2563C9']],
  ])
    expect([said, inHome(said)]).toEqual([said, want]);
  for (const [said, want] of [
    ['make the tiles bigger', ['tileSize', 72]],
    ['set the tiles to 48', ['tileSize', 48]],
    ['set the goal to 10', ['goal', 10]],
    ['make the goal red', ['goalColor', '#C62F2F']],
    ['make the goal colour #112233', ['goalColor', '#112233']],
    ['change the title to “My Water”', ['title', 'My Water']],
    ['compact layout', ['layout', 'compact']],
    ['switch to compact layout', ['layout', 'compact']],
  ])
    expect([said, inApp(said)]).toEqual([said, want]);
});

test('anything that could mean something else is for Claude', () => {
  for (const said of [
    '', 'icons', 'bigger', 'make it bigger', 'make it dark', 'make the text bigger',
    'how do I make the icons bigger?', 'why are the icons bigger', 'are the icons bigger?',
    "don't make the icons bigger", 'make the icons bigger and hide the date', 'make the icons bigger. Hide the date',
    'make the icons bigger than the labels', 'bigger icons in the dock', 'make the phone icon bigger',
    'hide the date on page two', 'remove the date', 'make the icons 200', 'set the icons to 400', 'show the names under the icons',
    'remind me to make the icons bigger', 'make the icons nicer', 'make everything bigger', 'make everything a nicer blue',
    'change the words in the bar to something shorter', 'maak de iconen groter', 'mache die Icons größer', 'turn off dark mode', 'make everything dark at night',
  ])
    expect([said, inHome(said)]).toEqual([said, null]);
  for (const said of ['change the title to something shorter', 'change the title to bold', 'make the title bigger', 'change the title to "A title far too long"', 'make the goal bigger and red', 'roomy layout', 'make the tiles 41.5 wide'])
    expect([said, inApp(said)]).toEqual([said, null]);
  // As big as it goes: they want something else.
  put({ ...KNOBS, tileSize: { ...KNOBS.tileSize, value: 80 } });
  expect(inApp('make the tiles bigger')).toBeNull();
  // Two knobs fit: no guess.
  put({ a: KNOBS.tileSize, b: { ...KNOBS.tileSize, label: 'Other' } });
  expect(inApp('make the tiles bigger')).toBeNull();
  // An app cannot take the words that mean every app for itself.
  put({ a: { label: 'Mine', say: ['mode'], type: 'choice', options: ['dark', 'light'], value: 'light' } });
  expect(inApp('dark mode')).toBeNull();
  put(KNOBS);
});

test('turning one changes that value and nothing else', () => {
  const { knobs } = readKnobs(home);
  const { file, text } = turned(home, knobs.find((k) => k.id === 'names'), false);
  expect(file).toBe('layout.json');
  const before = JSON.parse(fs.readFileSync(path.join(home, 'layout.json'), 'utf8'));
  expect(JSON.parse(text)).toEqual({ ...before, grid: { ...before.grid, labels: false } });
  expect(() => turned(home, knobs.find((k) => k.id === 'iconSize'), 500)).toThrow();
});

test('what an app declares wrongly is said, and never turned', () => {
  fs.writeFileSync(path.join(app, 'app.json'), '{"id":"app","background":false}');
  fs.writeFileSync(path.join(root, 'secret.json'), '{"on":false}');
  fs.symlinkSync(path.join(root, 'secret.json'), path.join(app, 'link.json'));
  const sw = { label: 'X', say: ['thing'], type: 'switch' };
  for (const d of [
    { ...sw, at: 'app.json#background' }, { ...sw, at: '../secret.json#on' }, { ...sw, at: 'knobs.json#k.value' },
    { ...sw, value: 1 }, { ...sw }, { ...sw, say: [], value: true }, { ...sw, label: '', value: true }, { ...sw, type: 'script', value: true },
    { ...KNOBS.tileSize, value: 400 }, { ...KNOBS.tileSize, step: 0 }, { ...KNOBS.title, value: 'far too long for this' }, { ...KNOBS.layout, value: '__proto__' }, { ...KNOBS.goalColor, value: 'red' }, null, 'x',
  ]) {
    put({ k: d });
    const r = readKnobs(app);
    expect([d, r.knobs.length, r.errors.length]).toEqual([d, 0, 1]);
  }
  // Not there, or a link out of the app: no knob, whatever the file at the other end says.
  for (const at of ['gone.json#on', 'link.json#on']) {
    put({ k: { ...sw, at } });
    expect(readKnobs(app)).toEqual({ knobs: [], errors: [] });
  }
  fs.writeFileSync(path.join(app, 'knobs.json'), '{');
  expect(readKnobs(app).errors.length).toBe(1);
  fs.rmSync(path.join(app, 'knobs.json'));
  expect(readKnobs(app)).toEqual({ knobs: [], errors: [] });
});
