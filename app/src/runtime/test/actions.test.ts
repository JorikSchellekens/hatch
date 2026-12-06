// The headless action runner (SPEC 6.8): cache per build, time limit, results, refusals.
import { expect, test } from 'bun:test';
import { createActionRunner, normalizeResult } from '../actions';

function deps(bundles: Record<string, string>, received: string[] = []) {
  const evaluated: string[] = [];
  const logs: string[] = [];
  return {
    evaluated,
    logs,
    d: {
      readBundle: async (id: string) => {
        if (!(id in bundles)) throw new Error(`no bundle for ${id}`);
        return bundles[id];
      },
      // The bundle text is a JS expression for its exports, enough for these tests.
      evaluate: (id: string, code: string) => {
        evaluated.push(id);
        // eslint-disable-next-line no-new-func
        return { exports: new Function(`return (${code})`)() };
      },
      isReceived: (id: string) => received.includes(id),
      log: (id: string, line: string) => logs.push(`${id}: ${line}`),
    },
  };
}

test('runs an action with params, evaluating the bundle once per build', async () => {
  const bundles = { water: `{ actions: { addGlass: async ({ count = 1 }) => 'added ' + count } }` };
  const { d, evaluated } = deps(bundles);
  const r = createActionRunner(d);
  const a = await r.run('water', 'addGlass', { count: 2 });
  expect(a.ok && a.text).toBe('added 2');
  await r.run('water', 'addGlass', {});
  expect(evaluated).toEqual(['water']);
  bundles.water = `{ actions: { addGlass: () => ({ text: 'v2', undo: () => {} }) } }`;
  const b = await r.run('water', 'addGlass');
  expect(b.ok && b.text).toBe('v2');
  expect(b.ok && typeof b.undo).toBe('function');
  expect(evaluated).toEqual(['water', 'water']);
});

test('refuses apps from other people without loading them', async () => {
  const { d, evaluated } = deps({ gift: `{ actions: { zap: () => 'zapped' } }` }, ['gift']);
  const r = await createActionRunner(d).run('gift', 'zap');
  expect(r).toMatchObject({ ok: false, error: 'received' });
  expect(evaluated).toEqual([]);
});

test('missing action, thrown error and time limit', async () => {
  const { d, logs } = deps({
    a: `{ actions: { boom: () => { throw new Error('kaput'); }, slow: () => new Promise(() => {}) } }`,
    b: `{ default: 1 }`,
  });
  const r = createActionRunner(d, 50);
  expect(await r.run('a', 'nope')).toMatchObject({ ok: false, error: 'missing' });
  expect(await r.run('b', 'any')).toMatchObject({ ok: false, error: 'missing' });
  expect(await r.run('a', 'boom')).toMatchObject({ ok: false, error: 'failed', detail: 'kaput' });
  const t0 = Date.now();
  expect(await r.run('a', 'slow')).toMatchObject({ ok: false, error: 'timeout' });
  expect(Date.now() - t0).toBeLessThan(1000);
  expect(await r.run('none', 'x')).toMatchObject({ ok: false, error: 'failed' });
  expect(logs.some((l) => l.includes('kaput')) && logs.some((l) => l.includes('longer than 50 ms'))).toBe(true);
});

test('results: strings, {text, undo}, long text clipped to one line', () => {
  expect(normalizeResult('6 glasses today')).toEqual({ text: '6 glasses today', undo: null });
  expect(normalizeResult(undefined)).toEqual({ text: '', undo: null });
  expect(normalizeResult(7).text).toBe('7');
  const long = normalizeResult({ text: 'a\nb ' + 'x'.repeat(200) });
  expect(long.text.length).toBe(80);
  expect(long.text.startsWith('a b')).toBe(true);
});
