// The bar's "working away" line (app/src/bar/awayLine.ts): what it says, and
// when it shows as a line, a dot, or not at all (design/READY_PILL_AUDIT.md).
import { expect, test } from 'bun:test';
import { ANNOUNCE_MS, awayLine, awayShow, isDismissFling } from '../../bar/awayLine';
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

test('one app working, by name: making a new one or changing one; no action', () => {
  expect(awayLine([item('tip', 'Tip Splitter', 'working', 1, { isNew: true })], none)).toMatchObject({ text: 'Making Tip Splitter…', tone: 'working', actionLabel: null });
  expect(awayLine([item('tip', 'Tip Splitter', 'working', 1)], none)?.text).toBe('Changing Tip Splitter…');
});

test('several working: a count', () => {
  expect(awayLine([item('a', 'A', 'working', 1), item('b', 'B', 'working', 2)], none)).toMatchObject({ text: '2 changes working…', appIds: ['b', 'a'] });
});

test('several ready collapse into one honest line, newest named first; Open opens that one', () => {
  const one = awayLine([item('a', 'A', 'working', 1), item('tip', 'Tip Splitter', 'ready', 2)], none);
  expect(one).toMatchObject({ appId: 'tip', appIds: ['tip'], text: 'Tip Splitter is ready', tone: 'ready', action: 'open', actionLabel: 'Open' });
  const two = awayLine([item('m', 'Movies', 'ready', 5), item('c', 'Nearby Chat', 'ready', 3)], none);
  expect(two).toMatchObject({ appId: 'm', appIds: ['m', 'c'], text: 'Movies and Nearby Chat are ready' });
  const three = awayLine([item('m', 'Movies', 'ready', 5), item('c', 'Nearby Chat', 'ready', 3), item('n', 'Notes', 'ready', 4)], none);
  expect(three).toMatchObject({ appId: 'm', text: 'Movies and 2 more are ready' });
});

test('needs you, calm words for each reason; several as one line; a removed new app offers Try again', () => {
  const failed = awayLine([item('a', 'A', 'needs', 1, { why: 'failed' }), item('r', 'R', 'ready', 9)], none);
  expect(failed).toMatchObject({ text: "A: that change didn't work", tone: 'needs', action: 'open', appIds: ['a'] });
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'interrupted' })], none)?.text).toBe('A stopped halfway');
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'signin' })], none)?.text).toBe('Sign in to finish A');
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'limit' })], none)?.text).toBe('A is waiting for Claude');
  expect(awayLine([item('a', 'A', 'needs', 1, { why: 'failed' }), item('b', 'B', 'needs', 2, { why: 'limit' })], none)?.text).toBe('B and 1 more need you');
  const gone = awayLine([item('w', 'Water', 'needs', 1, { why: 'failed', removed: true, text: 'make me a water counter' })], none);
  expect(gone).toMatchObject({ text: "Water didn't work out", action: 'retry', actionLabel: 'Try again', retryText: 'make me a water counter' });
});

test('work nobody asked for (the after-update fix) is never in the line', () => {
  expect(awayLine([item('c', 'Nearby Chat', 'working', 1, { unasked: true })], none)).toBeNull();
  expect(awayLine([item('c', 'Nearby Chat', 'working', 1, { unasked: true }), item('m', 'Movies', 'working', 2)], none)?.text).toBe('Changing Movies…');
});

test('the app on screen is skipped; nothing left is null', () => {
  expect(awayLine([item('tip', 'Tip Splitter', 'ready', 1)], (e) => e.appId === 'tip')).toBeNull();
});

test('the key changes only when something new arrives', () => {
  const a = awayLine([item('a', 'A', 'working', 1)], none)!.key;
  const b = awayLine([item('a', 'A', 'ready', 2)], none)!.key;
  const b2 = awayLine([item('a', 'A', 'ready', 2), item('w', 'W', 'working', 3)], none)!.key;
  const c = awayLine([item('a', 'A', 'ready', 2), item('m', 'M', 'ready', 4)], none)!.key;
  expect(a).not.toBe(b);
  expect(b2).toBe(b); // other groups do not re-announce the line
  expect(c).not.toBe(b);
});

test('ready: a line for ANNOUNCE_MS from the first time its window is in front, then a dot; once per instance', () => {
  const seen = new Map<string, number>();
  const line = awayLine([item('m', 'Movies', 'ready', 1)], none);
  // Not in front: only the dot, and nothing is used up.
  expect(awayShow(line, seen, false, 100)).toEqual({ show: 'dot', until: null });
  expect(awayShow(line, seen, true, 1000)).toEqual({ show: 'line', until: 1000 + ANNOUNCE_MS });
  // Another bar (another window) in the same instance shares the same start.
  expect(awayShow(line, seen, true, 1000 + ANNOUNCE_MS - 1).show).toBe('line');
  expect(awayShow(line, seen, true, 1000 + ANNOUNCE_MS)).toEqual({ show: 'dot', until: null });
  expect(awayShow(line, seen, true, 10 ** 9).show).toBe('dot');
  // A swiped working line settles at once.
  const w = awayLine([item('x', 'X', 'working', 1)], none)!;
  seen.set(w.key, -Infinity);
  expect(awayShow(w, seen, true, 5).show).toBe('dot');
  expect(awayShow(null, seen, true, 5).show).toBe('none');
});

test('needs you stays a line until seen or dismissed', () => {
  const line = awayLine([item('a', 'A', 'needs', 1, { why: 'failed' })], none);
  expect(awayShow(line, new Map(), false, 10 ** 9)).toEqual({ show: 'line', until: null });
});

test('a sideways or downward slide past the cancel distance dismisses; up or short does not', () => {
  expect(isDismissFling(70, 5, 64)).toBe(true);
  expect(isDismissFling(-70, 10, 64)).toBe(true);
  expect(isDismissFling(5, 70, 64)).toBe(true);
  expect(isDismissFling(40, 0, 64)).toBe(false);
  expect(isDismissFling(70, 70, 64)).toBe(false);
  expect(isDismissFling(0, -70, 64)).toBe(false);
});

test('an Android app whose first copy failed: Try again (no copy to open), with the words and name to run again', () => {
  const line = awayLine([item('android:de.danoeh.antennapod', 'AntennaPod', 'needs', 1, { why: 'failed', retry: true, text: 'make play bigger' })], none);
  expect(line).toMatchObject({ text: "AntennaPod: that change didn't work", action: 'retry', actionLabel: 'Try again', retryText: 'make play bigger', name: 'AntennaPod' });
});
