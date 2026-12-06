// The bar's "working away" line (app/src/bar/awayLine.ts).
import { expect, test } from 'bun:test';
import { awayLine } from '../../bar/awayLine';
import type { AppStatusItem } from '../../../../packages/kit/src/appStatus';

const item = (appId: string, name: string, state: AppStatusItem['state'], t: number, extra: Partial<AppStatusItem> = {}): AppStatusItem => ({
  appId,
  name,
  state,
  isNew: false,
  why: null,
  removed: false,
  text: '',
  t,
  ...extra,
});
const none = () => false;

test('one app working, by name: making a new one or changing one', () => {
  expect(awayLine([item('tip', 'Tip Splitter', 'working', 1, { isNew: true })], none)).toMatchObject({ text: 'Making Tip Splitter…', more: null, tone: 'working', actionLabel: null });
  expect(awayLine([item('tip', 'Tip Splitter', 'working', 1)], none)?.text).toBe('Changing Tip Splitter…');
});

test('several working: a count', () => {
  expect(awayLine([item('a', 'A', 'working', 1), item('b', 'B', 'working', 2)], none)).toMatchObject({ text: '2 changes working…', more: null });
});

test('ready beats working, with Open and a count of the rest', () => {
  const l = awayLine([item('a', 'A', 'working', 1), item('tip', 'Tip Splitter', 'ready', 2)], none);
  expect(l).toMatchObject({ appId: 'tip', text: 'Tip Splitter is ready', more: '+1', tone: 'ready', action: 'open', actionLabel: 'Open' });
});

test('needs you, calm words for each reason; a removed new app offers Try again with the old words', () => {
  const failed = awayLine([item('a', 'A', 'needs', 1, { why: 'failed' })], none);
  expect(failed).toMatchObject({ text: "A: that change didn't work", tone: 'needs', action: 'open' });
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'interrupted' })], none)?.text).toBe('A stopped halfway');
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'signin' })], none)?.text).toBe('Sign in to finish A');
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'limit' })], none)?.text).toBe('A is waiting for Claude');
  const gone = awayLine([item('w', 'Water', 'needs', 1, { why: 'failed', removed: true, text: 'make me a water counter' })], none);
  expect(gone).toMatchObject({ text: "Water didn't work out", action: 'retry', actionLabel: 'Try again', retryText: 'make me a water counter' });
});

test('the app on screen is skipped; nothing left is null', () => {
  const items = [item('tip', 'Tip Splitter', 'ready', 1)];
  expect(awayLine(items, (e) => e.appId === 'tip')).toBeNull();
});

test('the key changes when something new arrives', () => {
  const a = awayLine([item('a', 'A', 'working', 1)], none)!.key;
  const b = awayLine([item('a', 'A', 'ready', 2)], none)!.key;
  expect(a).not.toBe(b);
});
