import { describe, expect, test } from 'bun:test';
import { DEFAULT_GRID, type IconRef, type Layout } from '../../../apps-default/home/layout';
import { guessName, makeDrag, prune, put, rewrap, takeApart, takeOut, unwrap, whereIs, type DragView } from '../../../apps-default/home/moves';

const app = (key: string): IconRef => ({ type: 'app', key });
/** A page as rows of letters; '.' is empty. */
function home(pages: string[][], dock = 'wxyz', columns = 4): Layout {
  return {
    version: 1, grid: { ...DEFAULT_GRID, columns, rows: pages[0].length }, glance: true, addNewApps: true, hidden: [], known: [],
    dock: [...dock].map((c) => (c === '.' ? null : app(c))),
    pages: pages.map((rows) => ({ items: rows.flatMap((r, y) => [...r].flatMap((c, x) => (c === '.' ? [] : [{ ...app(c), x, y }]))) as Layout['pages'][0]['items'] })),
  };
}
const draw = (l: Layout) =>
  l.pages.map((p) => Array.from({ length: l.grid.rows }, (_, y) => Array.from({ length: l.grid.columns }, (_, x) => {
    const i = p.items.find((q) => q.x === x && q.y === y);
    return !i ? '.' : i.type === 'folder' ? 'F' : i.type === 'widget' ? 'W' : (i as { key: string }).key;
  }).join('')));
const dockOf = (l: Layout) => l.dock.map((d) => (d ? (d as { key: string }).key : '.')).join('');

describe('making room', () => {
  test('a taken place gives way towards the nearest free one', () => {
    expect(draw(put(home([['abc.', '....']]), { page: 0, x: 1, y: 0 }, app('n'), null))).toEqual([['anbc', '....']]);
    expect(draw(put(home([['.abc', 'def.']]), { page: 0, x: 1, y: 0 }, app('n'), null))).toEqual([['anbc', 'def.']]);
  });
  test('a full page hands its last one on', () => {
    expect(draw(put(home([['abcd', 'efgh'], ['i...', '....']]), { page: 0, x: 3, y: 1 }, app('n'), null))).toEqual([['abcd', 'efgn'], ['hi..', '....']]);
  });
  test('widgets stand still and icons walk around them', () => {
    const l = home([['a..b', 'c...']]);
    l.pages[0].items.push({ type: 'widget', widgetId: 1, provider: 'p', x: 1, y: 0, w: 2, h: 1 });
    expect(draw(put(l, { page: 0, x: 0, y: 0 }, app('n'), null))).toEqual([['nW.a', 'bc..']]);
  });
  test('the one in the dock goes where the new one came from', () => {
    const l = home([['ab..', '....']]);
    const out = put(takeOut(l, 'a'), { dock: 2 }, app('a'), { page: 0, x: 0, y: 0 });
    expect(dockOf(out)).toBe('wxaz');
    expect(draw(out)).toEqual([['yb..', '....']]);
    expect(dockOf(put(takeOut(l, 'w'), { dock: 3 }, app('w'), { dock: 0 }))).toBe('zxyw');
  });
});

/** A drag with a clock of its own. */
function hand(layout: Layout, key: string) {
  let now = 0;
  let due: { t: number; fn: () => void } | null = null;
  const seen: DragView[] = [];
  const d = makeDrag({ layout, key, moving: app(key), show: (v) => seen.push(v), later: (s, fn) => ((due = { t: now + s, fn }), () => (due = null)) });
  return { d, seen, pass: (s: number) => { now += s; if (due && due.t <= now + 1e-9) { const { fn } = due; due = null; fn(); } } };
}
const F = { id: 'n1', name: 'Folder' };
describe('a drag', () => {
  test('home answers after a moment and nothing is lost on the way', () => {
    const { d, seen, pass } = hand(home([['abc.', '....']]), 'a');
    expect(draw(seen[0].layout)).toEqual([['.bc.', '....'], ['....', '....']]);
    d.over({ spot: { page: 0, x: 2, y: 0 }, busy: true, into: null });
    pass(0.1);
    expect(seen).toHaveLength(1);
    pass(0.05);
    expect(draw(seen[1].layout)[0]).toEqual(['.bac', '....']);
    const end = d.end(F);
    expect(end).toMatchObject({ landed: 'a', into: false, changed: true });
    expect(draw(end.layout)).toEqual([['.bac', '....']]);
  });
  test('held on the middle of another it becomes a folder, and moving off closes it', () => {
    const { d, seen, pass } = hand(home([['abc.', '....']]), 'a');
    const on = { spot: { page: 0, x: 1, y: 0 }, busy: true, into: 'b' };
    d.over(on);
    pass(0.2);
    expect(seen.at(-1)!.into).toBe('b');
    d.over(null);
    expect(seen.at(-1)!.into).toBeNull();
    d.over(on);
    pass(0.2);
    const end = d.end(F);
    expect(end).toMatchObject({ landed: 'folder:n1', into: true });
    expect(draw(end.layout)).toEqual([['.Fc.', '....']]);
  });
  test('dropped nowhere it goes back; from the list it finds a place', () => {
    const l = home([['ab..', '....']]);
    expect(hand(l, 'a').d.end(F)).toMatchObject({ layout: l, landed: 'a', changed: false });
    expect(draw(hand(l, 'n').d.end(F).layout)).toEqual([['abn.', '....']]);
  });
  test('the last but one out of a folder leaves an icon', () => {
    const l = home([['....', '....']]);
    l.pages[0].items.push({ type: 'folder', id: 'f', name: 'x', items: [app('a'), app('b')], x: 0, y: 0 });
    const { d, pass } = hand(l, 'a');
    d.over({ spot: { page: 0, x: 3, y: 1 }, busy: false, into: null });
    pass(0.03);
    expect(draw(d.end(F).layout)).toEqual([['b...', '...a']]);
    expect(hand(l, 'a').d.end(F)).toMatchObject({ layout: l, landed: 'folder:f', into: true });
  });
  test('taken apart, all of it is on home', () => {
    const l = home([['a...', '....']]);
    l.pages[0].items.push({ type: 'folder', id: 'f', name: 'x', items: [app('b'), app('c'), app('d')], x: 1, y: 0 });
    expect(draw(takeApart(l, 'f'))).toEqual([['abcd', '....']]);
  });
});

describe('large text', () => {
  const l = home([['....', 'abcd', 'efgh'], ['i...', '....', '....']]);
  test('three to a row, everything there, the dock as it was', () => {
    const w = rewrap(l, 3, 3);
    expect(draw(w)).toEqual([['abc', 'def', 'ghi']]);
    expect(dockOf(w)).toBe('wxyz');
  });
  test('back with nothing changed is what it was', () => expect(draw(unwrap(l, rewrap(l, 3, 3)))).toEqual(draw(l)));
  test('a move there is a new order here', () => {
    const w = rewrap(l, 3, 3);
    const moved = put(takeOut(w, 'i'), { page: 0, x: 0, y: 0 }, app('i'), whereIs(w, 'i') as never);
    expect(draw(unwrap(l, prune(moved)))).toEqual([['....', 'iabc', 'defg'], ['h...', '....', '....']]);
  });
});

test('a folder is named after what is in it', () => {
  expect(guessName([app('com.spotify.music/.Main#0'), app('com.soundcloud.android/.L#0')], 'Folder')).toBe('Music');
  expect(guessName([app('com.spotify.music/.Main#0'), app('com.whatsapp/.Main#0')], 'Folder')).toBe('Folder');
});
