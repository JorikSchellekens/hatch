// Moving things on home: what gives way, what becomes a folder, and what a drop leaves behind. Pure: every
// function takes a layout and returns another. Tested in packages/kit/test/homeMoves.test.ts.
import { allRefs, findFree, fits, itemKey, place, refKey, taken, type FolderItem, type IconRef, type Layout, type PageItem } from './layout';

/** A place: a cell on a page, or one of the dock's. */
export type Spot = { page: number; x: number; y: number } | { dock: number };
/** Where a finger points: a place, who has it now, and whether it is close enough to the middle to go into it. */
export type Goal = { spot: Spot; busy: boolean; into: string | null } | null;

/** Seconds a finger waits over a place before home answers (design/next/tokens.json touch). */
export const WAIT = { free: 0.03, shift: 0.14, into: 0.2, edge: 0.38, edgeAgain: 0.75 } as const;
/** How near the middle of an icon a dragged one is for a folder, dp. */
export const INTO = 24;

type Block = Extract<PageItem, { type: 'folder' | 'widget' }>;
export type Moving = IconRef | Block;
const strip = (i: PageItem): Moving => {
  const { x: _x, y: _y, ...rest } = i;
  return rest as Moving;
};
const keyOf = (m: Moving) => itemKey(m as PageItem);
const isIcon = (i: PageItem) => i.type !== 'widget';
const copy = (l: Layout): Layout => ({ ...l, dock: [...l.dock], pages: l.pages.map((p) => ({ items: [...p.items] })) });
const reading = (a: { x: number; y: number }, b: { x: number; y: number }) => a.y - b.y || a.x - b.x;

/** Where `key` is: a place, or the folder it is in. */
export function whereIs(l: Layout, key: string): Spot | { folder: string } | null {
  const dock = l.dock.findIndex((d) => d && refKey(d) === key);
  if (dock >= 0) return { dock };
  for (let page = 0; page < l.pages.length; page++)
    for (const i of l.pages[page].items) {
      if (itemKey(i) === key) return { page, x: i.x, y: i.y };
      if (i.type === 'folder' && i.items.some((r) => refKey(r) === key)) return { folder: i.id };
    }
  return null;
}

export function at(l: Layout, spot: Spot): PageItem | IconRef | null {
  if ('dock' in spot) return l.dock[spot.dock] ?? null;
  return l.pages[spot.page]?.items.find((i) => spot.x >= i.x && spot.x < i.x + (i.w ?? 1) && spot.y >= i.y && spot.y < i.y + (i.h ?? 1)) ?? null;
}

/** The layout without `key`, a place left empty. A folder of two keeps standing until the drop (settleFolders). */
export function takeOut(l: Layout, key: string): Layout {
  return {
    ...l,
    dock: l.dock.map((d) => (d && refKey(d) === key ? null : d)),
    pages: l.pages.map((p) => ({ items: p.items.filter((i) => itemKey(i) !== key).map((i) => (i.type === 'folder' ? { ...i, items: i.items.filter((r) => refKey(r) !== key) } : i)) })),
  };
}
/** A folder with one thing left is that thing; an empty one goes. */
export const settleFolders = (l: Layout): Layout => ({
  ...l,
  pages: l.pages.map((p) => ({ items: p.items.flatMap((i): PageItem[] => (i.type !== 'folder' || i.items.length > 1 ? [i] : i.items.length ? [{ ...i.items[0], x: i.x, y: i.y }] : [])) })),
});
/** Pages at the end with nothing on them go; the first stays. */
export function prune(l: Layout): Layout {
  let n = l.pages.length;
  while (n > 1 && !l.pages[n - 1].items.length) n--;
  return n === l.pages.length ? l : { ...l, pages: l.pages.slice(0, n) };
}

/** Puts an icon or a folder in a cell. A taken one gives way towards the nearest free one; a full page hands its last to the next. */
export function putInCell(l: Layout, spot: { page: number; x: number; y: number }, moving: Moving): Layout {
  const next = copy(l);
  const { columns, rows } = l.grid;
  let push = { page: spot.page, x: spot.x, y: spot.y, moving };
  for (let guard = 0; guard < 99; guard++) {
    while (next.pages.length <= push.page) next.pages.push({ items: [] });
    const page = next.pages[push.page];
    const blocked = new Set<string>();
    for (const i of page.items) if (!isIcon(i)) for (const c of taken({ items: [i] })) blocked.add(c);
    const cells: { x: number; y: number }[] = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) if (!blocked.has(`${x},${y}`)) cells.push({ x, y });
    if (!cells.length) {
      push = { ...push, page: push.page + 1, x: 0, y: 0 };
      continue;
    }
    const here = cells.map((c) => page.items.find((i) => isIcon(i) && i.x === c.x && i.y === c.y) ?? null);
    let i = cells.findIndex((c) => c.x === push.x && c.y === push.y);
    if (i < 0) i = 0;
    let right = i;
    while (right < cells.length && here[right]) right++;
    let left = i;
    while (left >= 0 && here[left]) left--;
    const row: (Moving | null)[] = here.map((x) => (x ? strip(x) : null));
    const widgets = page.items.filter((x) => !isIcon(x));
    const write = () => (next.pages[push.page] = { items: [...widgets, ...row.flatMap((m, j): PageItem[] => (m ? [{ ...m, ...cells[j] } as PageItem] : []))] });
    if (right < cells.length && (left < 0 || right - i <= i - left)) {
      for (let j = right; j > i; j--) row[j] = row[j - 1];
      row[i] = push.moving;
      write();
      return next;
    }
    if (left >= 0) {
      for (let j = left; j < i; j++) row[j] = row[j + 1];
      row[i] = push.moving;
      write();
      return next;
    }
    const last = row[row.length - 1] as Moving;
    for (let j = row.length - 1; j > i; j--) row[j] = row[j - 1];
    row[i] = push.moving;
    write();
    push = { page: push.page + 1, x: 0, y: 0, moving: last };
  }
  return next;
}

/** `l` is without the moving thing; `from` is where it came from, for whoever has to make room in the dock. */
export function put(l: Layout, spot: Spot, moving: Moving, from: Spot | null): Layout {
  if ('dock' in spot) {
    if (moving.type === 'widget' || moving.type === 'folder') return l;
    const was = l.dock[spot.dock] ?? null;
    const dock = [...l.dock];
    while (dock.length <= spot.dock) dock.push(null);
    dock[spot.dock] = moving;
    if (!was) return { ...l, dock };
    if (from && 'dock' in from) {
      dock[from.dock] = was;
      return { ...l, dock };
    }
    return from ? putInCell({ ...l, dock }, from, was) : place({ ...l, dock }, was);
  }
  if (moving.type === 'widget') {
    if (!fits(l, spot.page, spot.x, spot.y, moving.w, moving.h)) return l;
    const next = copy(l);
    while (next.pages.length <= spot.page) next.pages.push({ items: [] });
    next.pages[spot.page].items.push({ ...moving, x: spot.x, y: spot.y } as PageItem);
    return next;
  }
  return putInCell(l, spot, moving);
}

/** Two icons become a folder where the first one was; a folder takes the icon in. The dock has no folders: there it is a place. */
export function putInto(l: Layout, target: string, ref: IconRef, folder: { id: string; name: string }): Layout {
  return {
    ...l,
    pages: l.pages.map((p) => ({
      items: p.items.map((i): PageItem => {
        if (itemKey(i) !== target || i.type === 'widget') return i;
        if (i.type === 'folder') return { ...i, items: [...i.items, ref] };
        return { type: 'folder', ...folder, items: [strip(i) as IconRef, ref], x: i.x, y: i.y };
      }),
    })),
  };
}

export function takeApart(l: Layout, id: string): Layout {
  for (let page = 0; page < l.pages.length; page++) {
    const f = l.pages[page].items.find((i) => i.type === 'folder' && i.id === id) as (PageItem & FolderItem) | undefined;
    if (!f) continue;
    const rest = takeOut(l, itemKey(f));
    const [first, ...others] = f.items;
    if (!first) return rest;
    return others.reduce((acc, r) => place(acc, r, page), putInCell(rest, { page, x: f.x, y: f.y }, first));
  }
  return l;
}

// ---- one drag ---------------------------------------------------------------------------------------

export type DragView = { layout: Layout; into: string | null };
/**
 * From lifting to letting go. `show` hears every new arrangement while the finger is still down; nothing is saved
 * until `end`. `later` is setTimeout in seconds and returns what takes it back.
 */
export function makeDrag(o: { layout: Layout; key: string; moving: Moving; show(v: DragView): void; later(s: number, fn: () => void): () => void }) {
  const base = o.layout;
  const was = whereIs(base, o.key);
  const from = was && 'folder' in was ? null : was;
  const without = takeOut(base, o.key);
  // A page to drop on; it goes again when nobody used it.
  const bare = without.pages[without.pages.length - 1].items.length ? { ...without, pages: [...without.pages, { items: [] }] } : without;
  let view: DragView = { layout: bare, into: null };
  let over: Goal = null;
  let asked = '';
  let undo: (() => void) | null = null;
  const say = (g: Goal) => (g ? JSON.stringify([g.spot, g.into]) : '-');
  const show = (next: DragView) => o.show((view = next));
  show(view);
  return {
    /** Everything but the thing itself, as it stood when it was lifted: what a finger's goal is read from. */
    bare,
    over(goal: Goal) {
      const key = say(goal);
      if (key === asked) return;
      asked = key;
      undo?.();
      // Out of an icon again: it closes at once.
      if (view.into && goal?.into !== view.into) show({ ...view, into: null });
      if (over?.into && goal?.into !== over.into) over = null;
      undo = o.later(!goal || !goal.busy ? WAIT.free : goal.into ? WAIT.into : WAIT.shift, () => {
        over = goal;
        if (goal?.into) show({ layout: bare, into: goal.into });
        else show({ layout: goal ? put(bare, goal.spot, o.moving, from) : bare, into: null });
      });
    },
    /** Let go. `folder` names a new one. `landed` is where it is now: its own key, or the folder's. */
    end(folder: { id: string; name: string }): { layout: Layout; landed: string; into: boolean; changed: boolean } {
      undo?.();
      if (over?.into && o.moving.type !== 'widget' && o.moving.type !== 'folder') {
        const target = over.into;
        const layout = prune(settleFolders(putInto(bare, target, o.moving, folder)));
        return { layout, landed: target.startsWith('folder:') ? target : `folder:${folder.id}`, into: true, changed: true };
      }
      const there = whereIs(view.layout, o.key);
      if (over && there) return { layout: prune(settleFolders(view.layout)), landed: o.key, into: false, changed: true };
      if (was) return { layout: base, landed: 'folder' in was ? `folder:${was.folder}` : o.key, into: 'folder' in was, changed: false };
      return { layout: place(base, o.moving as IconRef), landed: o.key, into: false, changed: true };
    },
    cancel() {
      undo?.();
    },
  };
}

// ---- large text: three to a row ---------------------------------------------------------------------

/** Above this text size names do not fit four to a row (design/next/SYSTEM.md). */
export const WIDE_TEXT = 1.6;
export const WIDE_COLUMNS = 3;

/** The same things in the same order, `columns` to a row. layout.json is not touched: with smaller text everything is back in its place. */
export function rewrap(l: Layout, columns: number, rows: number): Layout {
  if (l.grid.columns <= columns) return l;
  let next: Layout = { ...l, grid: { ...l.grid, columns, rows }, pages: [{ items: [] }] };
  let page = 0;
  for (const p of l.pages)
    for (const i of [...p.items].sort(reading)) {
      const block = i.type === 'widget';
      const w = block ? Math.min(columns, i.w) : 1;
      const h = block ? Math.min(rows, i.h) : 1;
      const spot = findFree(next, w, h, page) ?? { page: next.pages.length, x: 0, y: 0 };
      page = Math.max(page, spot.page);
      next = copy(next);
      while (next.pages.length <= spot.page) next.pages.push({ items: [] });
      next.pages[spot.page].items.push({ ...i, x: spot.x, y: spot.y, ...(block ? { w, h } : {}) } as PageItem);
    }
  // Near the thumb, as home itself: what is free is at the top.
  return {
    ...next,
    pages: next.pages.map((p) => {
      const free = rows - Math.max(0, ...p.items.map((i) => i.y + (i.h ?? 1)));
      return free > 0 && p.items.length ? { items: p.items.map((i) => ({ ...i, y: i.y + free })) } : p;
    }),
  };
}
/** What was changed in that view, on the real places: their order is the view's, the places stay. */
export function unwrap(base: Layout, shown: Layout): Layout {
  if (base.grid.columns === shown.grid.columns) return shown;
  const icons = shown.pages.flatMap((p) => p.items.filter(isIcon).sort(reading).map(strip));
  const widgets = new Set(shown.pages.flatMap((p) => p.items.filter((i) => !isIcon(i)).map(itemKey)));
  let n = 0;
  let next: Layout = {
    ...shown,
    grid: base.grid,
    pages: base.pages.map((p) => ({
      items: [...p.items].sort(reading).flatMap((i): PageItem[] => {
        if (!isIcon(i)) return widgets.has(itemKey(i)) ? [i] : [];
        const m = icons[n++];
        return m ? [{ ...m, x: i.x, y: i.y } as PageItem] : [];
      }),
    })),
  };
  for (; n < icons.length; n++) next = place(next, icons[n] as IconRef);
  return prune(next);
}

/** A name for a new folder, from what is in it. */
const KINDS: [string, RegExp][] = [
  ['Music', /spotify|soundcloud|podcast|music|deezer|tidal|audible|radio/],
  ['Social', /instagram|facebook|twitter|threads|snapchat|tiktok|musically|reddit|pinterest|linkedin|bluesky|mastodon/],
  ['Chat', /whatsapp|messag|mms|telegram|messenger|orca|discord|slack|signal|teams/],
  ['Travel', /maps|waze|uber|bolt|train|transit|citymapper|airbnb|booking|flight/],
  ['Watch', /netflix|youtube|twitch|disney|primevideo|vlc|plex/],
  ['Money', /wallet|walletnfcrel|bank|paypal|revolut|monzo|wise|split/],
  ['Google', /^com\.google\./],
];
export function guessName(refs: IconRef[], fallback: string): string {
  const words = refs.map((r) => (r.type === 'mini' ? r.id : r.type === 'app' ? r.key.split('/')[0] : r.package).toLowerCase());
  return KINDS.find(([, is]) => words.every((w) => is.test(w)))?.[0] ?? fallback;
}
export const onHome = (l: Layout, key: string) => allRefs(l).some((r) => refKey(r) === key);
