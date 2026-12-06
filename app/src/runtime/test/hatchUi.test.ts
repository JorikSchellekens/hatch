// ui.json (SPEC 3.4): what the owner's Hatch may change about the bar and
// sheets, and that nothing in it can hide the bar.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { UI_DEFAULTS, idleCenterX, parseUi, validUi } from '../../ui/hatchUi';

test('the shipped home/ui.json is exactly the defaults', () => {
  const shipped = JSON.parse(fs.readFileSync(path.join(import.meta.dir, '../../../../apps-default/home/ui.json'), 'utf8'));
  expect(validUi(shipped)).toEqual(UI_DEFAULTS);
  const { version, ...rest } = shipped;
  expect(version).toBe(1);
  expect(rest).toEqual(UI_DEFAULTS);
});

test('"make the bar smaller and left-aligned"', () => {
  const ui = validUi({ bar: { align: 'left', size: 0.8 } });
  expect(ui.bar).toEqual({ ...UI_DEFAULTS.bar, align: 'left', size: 0.8 });
  expect(ui.changes).toEqual(UI_DEFAULTS.changes);
});

test('"show the Changes cards as a grid"', () => {
  expect(validUi({ changes: { layout: 'grid' } }).changes.layout).toBe('grid');
});

test('the bar cannot be hidden or made untouchable', () => {
  const ui = validUi({ bar: { size: 0, idleOpacity: 0, align: 'offscreen' } });
  expect(ui.bar.size).toBe(0.7);
  expect(ui.bar.idleOpacity).toBe(0.15);
  expect(ui.bar.align).toBe('center');
  expect(validUi({ bar: { size: 99 } }).bar.size).toBe(1.3);
});

test('"no fade behind the line" and the backdrop strength is clamped', () => {
  expect(validUi({ bar: { restScrim: 0 } }).bar.restScrim).toBe(0);
  expect(validUi({ bar: { restScrim: 3 } }).bar.restScrim).toBe(1);
  expect(validUi({ bar: { restScrim: 'lots' } }).bar.restScrim).toBe(UI_DEFAULTS.bar.restScrim);
});

test('unknown keys and wrong types fall back to defaults', () => {
  expect(validUi({ grants: { skip: true }, bar: { size: '1.2', idleLabel: 7 }, changes: { pictures: 'no' } })).toEqual(UI_DEFAULTS);
  expect(validUi(null)).toEqual(UI_DEFAULTS);
  expect(validUi([1, 2])).toEqual(UI_DEFAULTS);
});

test('the idle label is trimmed to 24 characters, and may be empty', () => {
  expect(validUi({ bar: { idleLabel: '   Talk   to  me  ' } }).bar.idleLabel).toBe('Talk to me');
  expect(validUi({ bar: { idleLabel: 'x'.repeat(40) } }).bar.idleLabel.length).toBe(24);
  expect(validUi({ bar: { idleLabel: '' } }).bar.idleLabel).toBe('');
});

test('"stop telling me when apps are ready" and "make the ready dot a ring"', () => {
  expect(validUi({ status: { notify: false } }).status).toEqual({ ...UI_DEFAULTS.status, notify: false });
  expect(validUi({ status: { ready: 'ring', working: 'none', bar: false } }).status).toEqual({ working: 'none', ready: 'ring', bar: false, notify: true });
  expect(validUi({ status: { ready: 'sparkles', notify: 'no' } }).status).toEqual(UI_DEFAULTS.status);
});

test('a broken file keeps the last good look; a missing one is the defaults', () => {
  expect(parseUi('{"bar": ')).toBeNull();
  expect(parseUi(null)).toEqual(UI_DEFAULTS);
  expect(parseUi('')).toEqual(UI_DEFAULTS);
});

test('the idle pill centre follows the alignment', () => {
  expect(idleCenterX('center', 400, 168, 16)).toBe(200);
  expect(idleCenterX('left', 400, 168, 16)).toBe(100);
  expect(idleCenterX('right', 400, 168, 16)).toBe(300);
});

test('icons: the house tile by default, values clamped, flat on request', () => {
  expect(validUi({}).icons).toEqual({ style: 'tile', gradient: 0.6, depth: 0.5, glyphs: true });
  expect(validUi({ icons: { style: 'flat', gradient: 3, depth: -1, glyphs: false } }).icons).toEqual({ style: 'flat', gradient: 1, depth: 0, glyphs: false });
  expect(validUi({ icons: { style: 'neon' } }).icons.style).toBe('tile');
});
