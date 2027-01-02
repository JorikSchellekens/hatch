import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { atGlass, atSize, glassAt, sizeAt, slideTo, withUi, wordOf, ICON, GLASS } from '../../sheet/settings/values';
import { UI_DEFAULTS, parseUi } from '../../ui/hatchUi';
import { W } from '../../sheet/settings/words';

const root = path.join(import.meta.dir, '../../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

test('sizes: the middle of the slider is home as designed, and the ends are whole dp', () => {
  expect(atSize(1)).toBeCloseTo(0.5);
  for (const k of [0, 0.3, 0.5, 1]) expect(atSize(sizeAt(k))).toBeCloseTo(k);
  expect([0, 0.5, 1].map((k) => Math.round(ICON.size * sizeAt(k)))).toEqual([50, 60, 70]);
  expect([0, 0.5, 1].map((k) => wordOf(sizeAt(k), ICON.words))).toEqual([0, 1, 2]);
});
test('a finger moves the thumb, stops at the ends and rests in the middle', () => {
  expect(slideTo(0.5, 111, 222, null, 0)).toBe(1);
  expect(slideTo(0.5, -500, 222, null, 0)).toBe(0);
  expect(slideTo(0.4, 20, 222, 0.5, 0.06)).toBe(0.5);
  expect(slideTo(0.2, 20, 222, 0.5, 0.06)).toBeCloseTo(0.29);
});
test('glass: what is written is what the slider shows next time', () => {
  for (const v of [0, 0.1, 0.5, 0.84]) {
    const ui = parseUi(withUi(null, glassAt(v)))!;
    expect(ui.bar.material).toBe('frost');
    expect(Math.abs(atGlass(ui.bar) - v)).toBeLessThan(0.01);
  }
  expect(parseUi(withUi(null, glassAt(1)))!.bar.material).toBe('solid');
  expect(wordOf(atGlass({ material: 'solid', frosting: 0 }), GLASS.words)).toBe(2);
  expect(atGlass(UI_DEFAULTS.bar)).toBe(0);
});
test('ui.json: only what was chosen changes, and a file that cannot be read is left alone', () => {
  const mine = JSON.stringify({ bar: { size: 1.2, idleLabel: 'Hey' }, icons: { style: 'flat' }, own: 1 });
  expect(JSON.parse(withUi(mine, { vibration: false })!)).toEqual({ ...JSON.parse(mine), vibration: false });
  expect(JSON.parse(withUi(mine, glassAt(1))!).bar).toEqual({ size: 1.2, idleLabel: 'Hey', material: 'solid', frosting: 0 });
  expect(withUi('{ not json', { vibration: false })).toBe(null);
  expect(withUi('[]', { vibration: false })).toBe(null);
});
test('the same words by the same keys in design/COPY.md', () => {
  const copy = read('design/COPY.md');
  const missing = [...read('app/src/sheet/settings/words.ts').matchAll(/ \/\/ (set\.[\w.]+)$/gm)].filter((m) => !copy.includes(`\`${m[1]}\``)).map((m) => m[1]);
  expect(missing).toEqual([]);
  expect(Object.keys(W).length).toBeGreaterThan(100);
});
