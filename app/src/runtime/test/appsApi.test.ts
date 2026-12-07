// hatch.apps (owner 2026-12-07): a home screen button runs another app's action headless.
import { expect, test } from 'bun:test';
import { createApps } from '../appsApi';
import { testRunApi } from '../testRun';

function deps(received: string[] = []) {
  const runs: string[] = [];
  let undone = 0;
  return {
    runs,
    undone: () => undone,
    d: {
      run: async (appId: string, action: string, params: Record<string, unknown>) => {
        runs.push(`${appId}/${action} ${JSON.stringify(params)}`);
        if (action === 'gone') return { ok: false as const, error: 'missing' as const };
        return { ok: true as const, text: '3 puffs today', undo: () => void undone++ };
      },
      isReceived: (id: string) => received.includes(id),
    },
  };
}

test('runs the other app\'s action with params and hands back its line and undo', async () => {
  const { d, runs, undone } = deps();
  const r = await createApps('home', d).action('vape', 'logPuff', { count: 2 });
  expect(runs).toEqual(['vape/logPuff {"count":2}']);
  expect(r.ok && r.text).toBe('3 puffs today');
  if (r.ok && r.undo) await r.undo();
  expect(undone()).toBe(1);
  expect(await createApps('home', d).action('vape', 'gone')).toEqual({ ok: false, error: 'missing' });
});

test('apps from someone else: they cannot call it, and their actions are never run', async () => {
  const { d, runs } = deps(['gift']);
  expect(await createApps('gift', d).action('vape', 'logPuff')).toEqual({ ok: false, error: 'notAllowed' });
  expect(await createApps('home', d).action('gift', 'zap')).toEqual({ ok: false, error: 'received' });
  expect(await createApps('home', d).action('../etc', 'x')).toEqual({ ok: false, error: 'missing' });
  expect(runs).toEqual([]);
});

test('no runner in this instance: a calm failure, not a crash', async () => {
  const r = await createApps('home').action('vape', 'logPuff');
  expect(r.ok).toBe(false);
});

test('a test run never runs another app\'s action (it would change real data)', async () => {
  const { d, runs } = deps();
  const api = { app: { log() {}, onMessage() {}, ask() {} }, apps: createApps('home', d), device: { info() {} }, launcher: {} } as any;
  const hatch = testRunApi(api) as any;
  expect(await hatch.apps.action('vape', 'logPuff')).toEqual({ ok: true, text: '', undo: null });
  expect(runs).toEqual([]);
});
