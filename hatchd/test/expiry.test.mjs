// Apps that expire (hatchd/src/expiry.mjs). `bun test hatchd/test/expiry.test.mjs`.
import { expect, test } from 'bun:test';
import * as X from '../src/expiry.mjs';

test('expires: local date and time, a date alone, or ms; nonsense is refused', () => {
  expect(X.parseExpiry('2026-12-14T09:30')).toBe(new Date(2026, 11, 14, 9, 30).getTime());
  expect(X.parseExpiry('2026-12-14')).toBe(new Date(2026, 11, 14).getTime());
  expect(X.parseExpiry(1765700000000)).toBe(1765700000000);
  expect(X.parseExpiry('2026-02-31')).toBeNull();
  expect(X.parseExpiry('Sunday')).toBeNull();
  expect(X.parseExpiry(-1)).toBeNull();
  expect(X.formatExpiry(new Date(2026, 11, 14, 9, 5).getTime())).toBe('2026-12-14T09:05');
  expect(X.expiryProblem({ expires: 'next week' })).toMatch(/expires/);
  expect(X.expiryProblem({ expires: '2026-12-14' })).toBeNull();
  expect(X.expiryProblem({})).toBeNull();
});

test('plan: what is due now and when to look next; never home', () => {
  const now = new Date(2026, 11, 13, 12, 0).getTime();
  const list = [
    { appId: 'crawl', manifest: { expires: '2026-12-13T00:00' } },
    { appId: 'party', manifest: { expires: '2026-12-20T18:00' } },
    { appId: 'soon', manifest: { expires: '2026-12-14' } },
    { appId: 'home', manifest: { expires: '2020-01-01' } },
    { appId: 'water', manifest: {} },
  ];
  expect(X.plan(list, now)).toEqual({ due: ['crawl'], next: new Date(2026, 11, 14).getTime() });
});

test('checkSet: future, at most a year, null clears', () => {
  const now = new Date(2026, 11, 10, 12, 0).getTime();
  expect(X.checkSet(null, now)).toEqual({ expires: null });
  expect(X.checkSet(now + 3600000, now)).toEqual({ expires: '2026-12-10T13:00' });
  expect(X.checkSet(now + 30000, now)).toEqual({ expires: '2026-12-10T12:01' });
  expect(X.checkSet('2026-12-14T00:00', now)).toEqual({ expires: '2026-12-14T00:00' });
  expect(X.checkSet(now - 1, now).error).toMatch(/passed/);
  expect(X.checkSet(now + 400 * 86400000, now).error).toMatch(/year/);
  expect(X.checkSet('soon', now).error).toBeTruthy();
});

test('the clock puts due apps away and keeps going when one fails', async () => {
  let now = new Date(2026, 11, 13, 12, 0).getTime();
  const manifests = { crawl: { expires: '2026-12-13T00:00' }, broken: { expires: '2026-12-12' }, later: { expires: '2026-12-20' } };
  const gone = [];
  const clock = new X.ExpiryClock({
    list: () => Object.entries(manifests).map(([appId, manifest]) => ({ appId, manifest })),
    putAway: async (id) => {
      if (id === 'broken') throw new Error('busy');
      gone.push(id);
      delete manifests[id];
    },
    now: () => now,
  });
  await clock.run();
  clock.stop();
  expect(gone).toEqual(['crawl']);
  expect(Object.keys(manifests).sort()).toEqual(['broken', 'later']);
});
