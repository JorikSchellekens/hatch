// Per-app error attribution (SPEC 6.4): errors in a mini-app's event handlers
// and timers reach crashApp with that app's id, and never escape.
import { expect, test, mock } from 'bun:test';
import { createResourceScope } from '../resources';

const crashes: { appId: string; message: string }[] = [];
mock.module('../errors', () => ({
  crashApp: (appId: string, e: unknown) => {
    crashes.push({ appId, message: e instanceof Error ? e.message : String(e) });
    return true;
  },
}));
const { makeGuards } = await import('../guard');

const logs: unknown[][] = [];
const g = makeGuards('tip-splitter', (_level, args) => logs.push(args));

test('disposing a headless scope cancels its timers and queued callbacks', async () => {
  const scope = createResourceScope();
  const { timers, clearTimers } = makeGuards('tip-splitter', () => {}, scope.onRelease);
  const runs: string[] = [];
  const canceled = timers.setTimeout(() => runs.push('canceled'), 0);
  clearTimers.clearTimeout(canceled);
  timers.setTimeout(() => runs.push('timeout'), 0);
  timers.setInterval(() => runs.push('interval'), 0);
  timers.queueMicrotask(() => runs.push('microtask'));
  scope.release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(runs).toEqual([]);
});

test('an error thrown in an on* handler is attributed and swallowed', () => {
  crashes.length = 0;
  const React = {
    createElement: (_type: unknown, props: any) => props,
  };
  const R = g.wrapReact(React);
  const props = R.createElement('View', { onPress: () => { throw new Error('tap boom'); }, title: 'x' });
  expect(() => props.onPress()).not.toThrow();
  expect(crashes).toEqual([{ appId: 'tip-splitter', message: 'tap boom' }]);
});

test('jsx-runtime handlers are wrapped once per function (stable identity)', () => {
  const rt = { jsx: (_t: unknown, p: any) => p, jsxs: (_t: unknown, p: any) => p, Fragment: 'F' };
  const W = g.wrapJsxRuntime(rt);
  const handler = () => 1;
  const a = W.jsx('View', { onPress: handler });
  const b = W.jsxs('View', { onPress: handler });
  expect(a.onPress).toBe(b.onPress);
  expect(a.onPress()).toBe(1);
  expect(W.Fragment).toBe('F');
});

test('props without handlers are passed through untouched', () => {
  const W = g.wrapJsxRuntime({ jsx: (_t: unknown, p: any) => p });
  const p = { title: 'x', renderItem: () => null };
  expect(W.jsx('View', p)).toBe(p);
});

test('worklets and functions with properties are left alone', () => {
  const W = g.wrapJsxRuntime({ jsx: (_t: unknown, p: any) => p });
  const worklet = Object.assign(() => 1, { __workletHash: 123 });
  expect(W.jsx('View', { onScroll: worklet }).onScroll).toBe(worklet);
});

test('timer callbacks are attributed', async () => {
  crashes.length = 0;
  g.timers.setTimeout(() => {
    throw new Error('timer boom');
  }, 1);
  await new Promise((r) => setTimeout(r, 20));
  expect(crashes).toEqual([{ appId: 'tip-splitter', message: 'timer boom' }]);
  crashes.length = 0;
  g.timers.queueMicrotask(() => {
    throw new Error('micro boom');
  });
  await new Promise((r) => setTimeout(r, 5));
  expect(crashes.map((c) => c.message)).toEqual(['micro boom']);
});

test('a rejected async handler is logged, not a crash', async () => {
  crashes.length = 0;
  logs.length = 0;
  const W = g.wrapJsxRuntime({ jsx: (_t: unknown, p: any) => p });
  const p = W.jsx('View', { onPress: async () => { throw new Error('async boom'); } });
  p.onPress();
  await new Promise((r) => setTimeout(r, 5));
  expect(crashes).toEqual([]);
  expect(String((logs[0]?.[1] as Error)?.message)).toBe('async boom');
});
