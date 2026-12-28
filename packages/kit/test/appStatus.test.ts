// Which app the bar's small status line talks about (packages/kit/src/appStatus.ts).
import { expect, test } from 'bun:test';
import { getAppStatus, setAppStatus, setStatusOpened, statusOpened, statusSummary, type AppStatusItem } from '../src/appStatus';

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

test('statusIdOf: mini-apps by id; Android apps by their original package, copy or not, so the ring stays on one tile', async () => {
  const { statusIdOf } = await import('../src/appStatus');
  expect(statusIdOf({ type: 'mini', id: 'tip' })).toBe('tip');
  // Before the copy exists: the original's row.
  expect(statusIdOf({ type: 'app', package: 'de.danoeh.antennapod' })).toBe('android:de.danoeh.antennapod');
  // After install the copy's row stands in for it (CopyCatalog): the same id.
  expect(statusIdOf({ type: 'app', package: 'dev.hatch.copy.c0123', copyOf: 'de.danoeh.antennapod' })).toBe('android:de.danoeh.antennapod');
  expect(statusIdOf({ type: 'shortcut', package: 'x.y' })).toBe(null);
});

test('opening an Android app from its icon clears ready and needs, never working or a failed first copy', () => {
  const seen: string[] = [];
  setStatusOpened((id) => seen.push(id));
  setAppStatus([
    item('android:a', 'ready', 1),
    item('android:b', 'needs', 2, { why: 'failed' }),
    item('android:c', 'working', 3),
    item('android:d', 'needs', 4, { why: 'failed', retry: true }),
  ]);
  for (const id of ['android:a', 'android:b', 'android:c', 'android:d', 'android:x', null]) statusOpened(id);
  expect(seen).toEqual(['android:a', 'android:b']);
  setStatusOpened(null);
  setAppStatus([]);
});
