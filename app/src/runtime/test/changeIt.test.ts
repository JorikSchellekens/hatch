import { expect, test } from 'bun:test';
import { changeIt } from '../changeIt';

const run = async (received: boolean, answer: Promise<boolean>) => {
  const did: string[] = [];
  changeIt('chores', {
    received: () => received,
    unlock: (id) => (did.push(`ask ${id}`), answer),
    open: (id) => (did.push(`open ${id}`), true),
  });
  const atOnce = [...did];
  await answer.catch(() => {});
  await Promise.resolve();
  return { atOnce, did };
};

test('Change it on your own app opens it at once, with no question', async () => {
  expect((await run(false, Promise.resolve(false))).did).toEqual(['open chores']);
});

test('Change it on an app from someone else asks, and opens it only after a yes', async () => {
  const yes = await run(true, Promise.resolve(true));
  expect(yes.atOnce).toEqual(['ask chores']);
  expect(yes.did).toEqual(['ask chores', 'open chores']);
  expect((await run(true, Promise.resolve(false))).did).toEqual(['ask chores']);
  expect((await run(true, Promise.reject(new Error('gone')))).did).toEqual(['ask chores']);
});
