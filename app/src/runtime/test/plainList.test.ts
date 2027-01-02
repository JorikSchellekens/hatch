import { expect, test } from 'bun:test';
import { appSheetStore, homeSwipe } from '../../../../packages/kit/src/appSheet';
import { keptOf, plainItems } from '../../sheet/plain';

test('a layout.json that is anything gives a list that works', () => {
  const plain = { columns: 4, size: 60, hidden: [], dock: [] };
  for (const l of [null, 1, 'x', [], {}, { grid: null, hidden: 'no', dock: {} }, { grid: { columns: 'five' } }]) expect(keptOf(l)).toEqual(plain);
  expect(keptOf({ grid: { columns: 5, iconSize: 500 }, hidden: ['a', 3], dock: [null, { type: 'app', key: 'b' }, { type: 'mini', id: 'c' }] })).toEqual({ columns: 5, size: 84, hidden: ['a'], dock: ['b', 'mini:c'] });
});
test('every app by name, without the hidden ones', () => {
  const app = (key: string, label: string) => ({ key, package: key, label });
  const items = plainItems([app('z', 'zebra'), app('h', 'Hidden'), app('a', 'Apple')], [{ id: 'm', name: 'Mine', color: null, ready: true, iconStamp: null }], ['h']);
  expect(items.map((i) => i.key)).toEqual(['a', 'mini:m', 'z']);
});
test('a home without a list on the sheet does not open its own drawer', () => {
  const fn = () => {};
  expect(homeSwipe(fn)).toBe(fn);
  appSheetStore.fill(true);
  expect(homeSwipe(fn)).toBe(undefined);
  appSheetStore.fill(false);
});
