// Which app the bar's small status line talks about (packages/kit/src/appStatus.ts).
import { expect, test } from 'bun:test';
import { getAppStatus, setAppStatus, statusSummary, type AppStatusItem } from '../src/appStatus';

const item = (appId: string, state: AppStatusItem['state'], t: number, extra: Partial<AppStatusItem> = {}): AppStatusItem => ({
  appId,
  name: appId.toUpperCase(),
  state,
  isNew: false,
  why: null,
  removed: false,
  text: '',
  t,
  ...extra,
});

test('needs you first, then ready, then working; newest first within each', () => {
  const items = [item('a', 'working', 1), item('b', 'ready', 2), item('c', 'ready', 3), item('d', 'working', 4)];
  expect(statusSummary(items)).toEqual({ top: items[2], others: 3, working: 2 });
  const withNeeds = [...items, item('e', 'needs', 0, { why: 'failed' })];
  expect(statusSummary(withNeeds)?.top.appId).toBe('e');
});

test('the app on screen is never mentioned; nothing left is null', () => {
  const items = [item('a', 'working', 1), item('b', 'ready', 2)];
  expect(statusSummary(items, (e) => e.appId === 'b')).toEqual({ top: items[0], others: 0, working: 1 });
  expect(statusSummary(items, () => true)).toBeNull();
  expect(statusSummary([])).toBeNull();
});

test('the store finds an app by id and forgets it when it clears', () => {
  setAppStatus([item('a', 'ready', 1)]);
  expect(getAppStatus('a')?.state).toBe('ready');
  setAppStatus([]);
  expect(getAppStatus('a')).toBeNull();
});

test('work nobody asked for is never the line', () => {
  const items = [item('a', 'ready', 1), item('b', 'working', 2, { unasked: true })];
  expect(statusSummary(items)).toEqual({ top: items[0], others: 0, working: 0 });
  expect(statusSummary([items[1]])).toBeNull();
});
