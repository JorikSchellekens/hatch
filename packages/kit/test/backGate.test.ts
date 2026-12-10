// Back goes to the app in front only, and a kit dialog closes before the app's own handler.
import { expect, test } from 'bun:test';
import { takesBack } from '../src/backGate';

const none = () => false;

test('only the app whose window is in front takes Back', () => {
  expect(takesBack('swapshop', (id) => id === 'swapshop', none)).toBe(true);
  expect(takesBack('swapshop', (id) => id === 'chores', none)).toBe(false);
});

test('an open kit dialog of that app gets Back first', () => {
  expect(takesBack('swapshop', () => true, (id) => id === 'swapshop')).toBe(false);
  expect(takesBack('swapshop', () => true, (id) => id === 'chores')).toBe(true);
});

test('older shells, received instances and host chrome: treated as in front', () => {
  expect(takesBack('swapshop', undefined, none)).toBe(true);
  expect(takesBack('swapshop', () => { throw new Error('locked'); }, none)).toBe(true);
  expect(takesBack(null, () => false, () => true)).toBe(true);
});
