// Point-at and afterglow helpers (SPEC 4.0, INTERACTION 3.6).
import { expect, test, mock } from 'bun:test';

mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
mock.module('react-native', () => ({ StyleSheet: { flatten: (s: unknown) => s }, Appearance: { addChangeListener: () => ({ remove() {} }) }, useColorScheme: () => 'light' }));
const { changedTags, outermost, keyProps } = await import('../src/registry');

const r = (id: string, x: number, y: number, w: number, h: number, styleHash = 's') => ({
  hatchId: id, kind: 'button' as const, component: 'Button', props: {}, source: null, x, y, width: w, height: h, radius: 0, styleHash,
});

test('new, moved and restyled elements count as changed; still ones do not', () => {
  const before = [r('a', 0, 0, 100, 40), r('b', 0, 50, 100, 40), r('c', 0, 100, 100, 40)];
  const after = [r('a', 0, 0, 100, 40), r('b', 0, 60, 100, 40), r('c', 0, 100, 100, 40, 'other'), r('d', 0, 150, 100, 40)];
  expect(changedTags(before, after).map((x) => x.hatchId)).toEqual(['b', 'c', 'd']);
  expect(changedTags(before, [r('a', 1, 1, 100, 40)])).toEqual([]);
});

test('one change glows once: elements inside a changed card are dropped', () => {
  const card = r('card', 0, 0, 300, 200);
  const inner = r('btn', 10, 10, 100, 40);
  expect(outermost([card, inner]).map((x) => x.hatchId)).toEqual(['card']);
});

test('key props keep plain values and drop handlers and styles', () => {
  expect(keyProps({ title: 'Add', onPress: () => {}, style: { color: 'red' }, size: 2, children: 'Hi' })).toEqual({ title: 'Add', size: 2, text: 'Hi' });
});
