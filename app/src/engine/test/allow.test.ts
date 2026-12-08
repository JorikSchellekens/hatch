// The Done card's Allow (app/src/bar/allow.ts): the first need the phone still
// lacks, settings checked now, grants always offered (asked on tap).
import { expect, test } from 'bun:test';
import { allowNow, nextAllow, type AllowItem } from '../../bar/allow';

const usage: AllowItem = { kind: 'usageAccess', line: 'Works from anywhere once you allow usage access' };
const listener: AllowItem = { kind: 'notificationAccess', line: 'Works once Hatch can read notifications' };
const grant: AllowItem = { kind: 'grant', cap: 'auto:apps', app: 'automations', key: 'automations/insta', line: 'Starts once you allow it to see which apps you open' };

test('nothing to allow: no card', () => {
  expect(nextAllow(undefined, () => false)).toBeNull();
  expect(nextAllow([], () => false)).toBeNull();
  expect(nextAllow([usage, listener], () => true)).toBeNull();
});

test('the first setting still missing comes first; one allowed meanwhile is skipped', () => {
  expect(nextAllow([listener, usage, grant], () => false)).toEqual(listener);
  expect(nextAllow([listener, usage, grant], (k) => k === 'notificationAccess')).toEqual(usage);
  expect(nextAllow([listener, usage, grant], () => true)).toEqual(grant);
});

test('a native check that throws counts as missing (never claim it is allowed)', () => {
  expect(
    nextAllow([usage], () => {
      throw new Error('gone');
    })
  ).toEqual(usage);
  expect(nextAllow([{ kind: 'usageAccess', line: '' }], () => false)).toBeNull();
});

test('Allow opens the setting, or asks for the grant as home', async () => {
  const calls: string[] = [];
  const native = {
    has: () => false,
    openSettings: (k: string) => (calls.push(`open:${k}`), true),
    askPending: async (app: string, key: string | null) => (calls.push(`ask:${app}:${key}`), '[]'),
  };
  allowNow(native, usage);
  allowNow(native, grant);
  allowNow(null, usage);
  await Promise.resolve();
  expect(calls).toEqual(['open:usageAccess', 'ask:home:automations/insta']);
});
