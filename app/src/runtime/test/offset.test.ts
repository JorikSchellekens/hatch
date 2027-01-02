// The wallpaper's position on home (glass/offset.ts): the glass believes Android, not the wish.
import { expect, mock, test } from 'bun:test';
mock.module('../../../../modules/hatch-launcher', () => ({ default: null }));
const { makeOffset } = await import('../../glass/offset');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('home that never scrolls still says where it stands, and says it again when shown', async () => {
  const said: number[][] = [];
  const o = makeOffset(async (...a) => (said.push(a), true));
  expect(o.at()).toBe(null);
  await o.again();
  expect(said).toEqual([[0, 0]]);
  expect(o.at()).toBe(0);
  await o.move(0.5, 0.5);
  await o.again();
  expect(said).toEqual([[0, 0], [0.5, 0.5], [0.5, 0.5]]);
});

test('without a window Android takes nothing: the glass stays, and it is said until it is taken', async () => {
  let window = false;
  const o = makeOffset(async () => window);
  const moved: number[] = [];
  o.onMoved((x) => moved.push(x));
  expect(await o.move(1, 1)).toBe(false);
  expect(o.at()).toBe(null);
  window = true;
  await wait(200);
  expect(o.at()).toBe(1);
  expect(moved).toEqual([1]);
});

test('only the newest wish is tried again', async () => {
  const said: number[] = [];
  let window = false;
  const o = makeOffset(async (x) => (said.push(x), window));
  void o.move(0.2, 0.1);
  void o.move(0.4, 0.1);
  window = true;
  await wait(300);
  expect(o.at()).toBe(0.4);
  expect(said).toEqual([0.2, 0.4, 0.4]);
});
