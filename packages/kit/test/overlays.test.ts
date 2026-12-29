import { expect, test } from 'bun:test';
import { footerHeight, holdFooter, onOverlay } from '../src/overlays';

test('a message stands above what a screen keeps at its bottom, per app', () => {
  let calls = 0;
  const off = onOverlay(() => calls++);
  expect(footerHeight('list')).toBe(0);
  const kept = holdFooter('list', 90);
  const front = holdFooter('list', 132);
  expect(footerHeight('list')).toBe(132);
  expect(footerHeight('other')).toBe(0);
  front();
  expect(footerHeight('list')).toBe(90);
  kept();
  expect(footerHeight('list')).toBe(0);
  expect(calls).toBe(4);
  off();
});
