// Never lose what was said (app/src/bar/keptWords.ts).
import { expect, test } from 'bun:test';
import { AFTER_LOGIN_MS, KEEP_WORDS_MS, keepWords, prefillFrom, retryKind } from '../../bar/keptWords';

const base = { kind: 'ask' as const, text: 'make it blue', needs: null, stopped: false };

test('a failed request keeps its words for the next tap', () => {
  const k = keepWords({ ...base, phase: 'error' }, 1000);
  expect(k).toEqual({ text: 'make it blue', until: 1000 + KEEP_WORDS_MS });
  expect(prefillFrom(k, 2000, '')).toBe('make it blue');
});

test('after a usage limit the words wait until it lifts, then a while longer', () => {
  const k = keepWords({ ...base, phase: 'needs', needs: { kind: 'limit', resetsAt: 50_000 } }, 1000);
  expect(k?.until).toBe(50_000 + KEEP_WORDS_MS);
  expect(keepWords({ ...base, phase: 'needs', needs: { kind: 'login' } }, 1000)?.until).toBe(1000 + KEEP_WORDS_MS);
});

test('kept words never overwrite what is typed, and run out', () => {
  const k = { text: 'make it blue', until: 5000 };
  expect(prefillFrom(k, 1000, 'something else')).toBeNull();
  expect(prefillFrom(k, 6000, '')).toBeNull();
  expect(prefillFrom(null, 1000, '')).toBeNull();
});

test('only the person\'s own requests are kept: not Undo, Go back or a finished turn', () => {
  expect(keepWords({ ...base, kind: 'undo', phase: 'error' }, 0)).toBeNull();
  expect(keepWords({ ...base, kind: 'goBack', phase: 'error' }, 0)).toBeNull();
  expect(keepWords({ ...base, phase: 'done' }, 0)).toBeNull();
  expect(keepWords({ ...base, text: '  ', phase: 'error' }, 0)).toBeNull();
});

test('Try again sends the same words, unless the change kept failing its checks', () => {
  expect(retryKind({ kind: 'ask', why: 'reach', text: 'x' })).toBe('again');
  expect(retryKind({ kind: 'ask', why: null, text: 'x' })).toBe('again');
  expect(retryKind({ kind: 'ask', why: 'checks', text: 'x' })).toBe('reword');
  expect(retryKind({ kind: 'action', why: 'reach', text: 'x' })).toBeNull();
  expect(AFTER_LOGIN_MS).toBeGreaterThan(0);
});
