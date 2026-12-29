import { describe, expect, test } from 'bun:test';
import { amount, failure, when, without, WORDS } from '../src/backupWords';
import { reconcile, sanitize, type Layout } from '../../../apps-default/home/layout';

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).getTime();

describe('what backup says', () => {
  test('when: today, yesterday, a date, another year', () => {
    const now = at(2026, 0, 2, 9, 0);
    expect(when(at(2026, 0, 2, 3, 10), now)).toBe('today, 03:10');
    expect(when(at(2026, 0, 1, 23, 59), now)).toBe('yesterday, 23:59');
    expect(when(at(2025, 11, 31, 3, 5), now)).toBe('31 Dec 2025, 03:05');
    expect(when(at(2026, 0, 2, 3, 5), at(2026, 5, 1, 0, 0))).toBe('2 Jan, 03:05');
  });
  test('a restore that failed always says nothing was changed', () => {
    for (const c of ['NO_ROOM', 'DAMAGED', 'MISSING', 'ERROR', 'STOPPED']) expect(failure(c, 'restore')).toContain('Nothing was changed');
    expect(failure('ERROR')).not.toContain('Nothing was changed');
  });
  test('what the last backup is without is said, and nothing when it has everything', () => {
    expect(without({ missing: 0, older: 0, apart: [] })).toEqual([]);
    expect(without({ missing: 1, older: 2, apart: ['Films'] })).toEqual([
      "1 file couldn't be read. It isn't in the backup.",
      '2 files were in use. The backup has older versions of them.',
      "Films: some of what it keeps can't be copied to another phone. It isn't in the backup.",
    ]);
  });
  test('no new backup: the ones there are are still there', () => {
    for (const c of ['UNREADABLE', 'EMPTY']) expect(failure(c)).toContain('still there');
  });
  test('two files start over when stopped, and a folder is offered', () => {
    expect(failure('UNFINISHED', 'backup', 'file')).toContain('starts over');
    expect(failure('UNFINISHED', 'backup', 'file')).toContain('choose a folder');
    expect(failure('UNFINISHED', 'backup', 'folder')).not.toContain('starts over');
  });
  test('what something else deleted is told by name', () => {
    expect(WORDS.lost(['Shopping', 'Notes'])).toContain('Shopping, Notes');
    expect(WORDS.copiesOnly(['Shopping', 'Notes'])).toContain('Shopping, Notes');
    expect([amount(300), amount(25.3e6), amount(1.44e9)]).toEqual(['1 KB', '25 MB', '1.4 GB']);
  });
  test('counts read well', () => {
    expect(WORDS.apps(1, 0)).toBe('1 app');
    expect(WORDS.apps(14, 3)).toBe('14 apps, 3 from other people');
    for (const n of [0, 1, 7]) expect(WORDS.replaces(n)).toContain('the ones that came with Hatch too');
    expect(WORDS.replaces(0)).not.toContain('already has');
    expect(WORDS.replaces(1)).toContain('an app of yours');
  });
});

describe('home after a restore', () => {
  const app = (p: string) => ({ key: `${p}/.Main#0`, package: p, label: p, user: 0 }) as any;
  const until = 1000;
  const base = sanitize({
    version: 1,
    dock: [{ type: 'app', key: 'mail/.Main#0' }],
    pages: [{ items: [{ type: 'app', key: 'maps/.Main#0', x: 2, y: 3 }, { type: 'app', key: 'gone/.Main#0', x: 0, y: 0 }, { type: 'folder', id: 'f', name: 'F', x: 1, y: 1, items: [{ type: 'app', key: 'a/.Main#0' }, { type: 'app', key: 'b/.Main#0' }] }] }],
    known: [],
    waiting: { keys: ['mail/.Main#0', 'maps/.Main#0', 'a/.Main#0', 'b/.Main#0'], until },
  }) as Layout;

  test('places are kept for apps that are on their way, not for others', () => {
    const l = reconcile(base, [app('a')], [], 1);
    expect(l.dock[0]).toEqual({ type: 'app', key: 'mail/.Main#0' });
    expect(l.pages[0].items.map((i: any) => i.key ?? i.id)).toEqual(['maps/.Main#0', 'f']);
    expect(l.waiting?.keys).toEqual(['mail/.Main#0', 'maps/.Main#0', 'b/.Main#0']);
    // It arrives where it was, once.
    const m = reconcile(l, [app('a'), app('maps')], [], 2);
    expect(m.pages[0].items.filter((i: any) => i.key === 'maps/.Main#0')).toEqual([{ type: 'app', key: 'maps/.Main#0', x: 2, y: 3 }] as any);
    // Uninstalled after it came: gone, like any app.
    expect(reconcile(m, [app('a')], [], 3).pages[0].items.some((i: any) => i.key === 'maps/.Main#0')).toBe(false);
  });
  test('when the wait is over they go, and nothing is left behind', () => {
    const l = reconcile(base, [app('a')], [], until);
    expect(l.waiting).toBeUndefined();
    expect(l.dock[0]).toBeNull();
    expect(l.pages[0].items).toEqual([{ type: 'app', key: 'a/.Main#0', x: 1, y: 1 }] as any);
  });
});
