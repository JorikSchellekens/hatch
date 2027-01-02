// layout.json: everything about where things sit on the home screen. The home
// app reads it at start and whenever it changes on disk, and writes it after
// every change the person makes. Claude edits it for "move", "pin", "put X in
// the dock" requests (miniapp-CLAUDE.md, "The home screen app").
import type { InstalledApp, MiniApp } from 'hatch';

/** An Android app by its stable key "pkg/.Activity#user" (see hatch.launcher.apps.list). */
export type AppRef = { type: 'app'; key: string };
/** A mini-app by id. */
export type MiniRef = { type: 'mini'; id: string };
/** A pinned app shortcut. */
export type ShortcutRef = { type: 'shortcut'; package: string; shortcutId: string; user: number; label: string };
export type IconRef = AppRef | MiniRef | ShortcutRef;

export type Placed<T> = T & { x: number; y: number; w?: number; h?: number };
export type FolderItem = { type: 'folder'; id: string; name: string; items: IconRef[] };
export type WidgetItem = { type: 'widget'; widgetId: number; provider: string; w: number; h: number };
export type PageItem = Placed<IconRef> | Placed<FolderItem> | Placed<WidgetItem>;

export type Layout = {
  version: 1;
  grid: {
    columns: number;
    rows: number;
    /** dp */
    iconSize: number;
    labels: boolean;
    /** Android app icon shape: system, circle, squircle, rounded, square, teardrop. */
    shape: string;
    themedIcons: boolean;
    iconPack: string | null;
  };
  /** Favourites row, left to right. Empty slots are null. */
  dock: (IconRef | null)[];
  pages: { items: PageItem[] }[];
  /** At a Glance: the date and the next alarm, at the top of every page. */
  glance: boolean;
  /** The next thing in the calendar may be the line under the date. Only the person turns this on, in settings. */
  nextEvent?: boolean;
  /** New installs get an icon on the home screen (like Pixel). */
  addNewApps: boolean;
  /** App keys left out of the drawer and search. */
  hidden: string[];
  /** Every app and mini-app seen so far, so only new ones get added. */
  known: string[];
  /**
   * After a restore (SPEC 13): Android apps that may still be on their way from
   * the Play Store. Their places are kept, empty, until they arrive or `until` (ms).
   */
  waiting?: { keys: string[]; until: number };
};

export const DEFAULT_GRID: Layout['grid'] = {
  columns: 4,
  rows: 5,
  iconSize: 60,
  labels: true,
  shape: 'system',
  themedIcons: false,
  iconPack: null,
};

// Dock defaults: the first installed match in each list (Samsung, Google, others).
const DOCK_PICKS: string[][] = [
  ['com.samsung.android.dialer', 'com.google.android.dialer', 'com.android.dialer'],
  ['com.samsung.android.messaging', 'com.google.android.apps.messaging', 'com.android.mms'],
  ['com.android.chrome', 'com.sec.android.app.sbrowser', 'org.mozilla.firefox'],
  ['com.sec.android.app.camera', 'com.google.android.GoogleCamera', 'com.android.camera2'],
];
// Second row of page one, when installed.
const PAGE_PICKS = ['com.google.android.gm', 'com.google.android.apps.maps', 'com.google.android.apps.photos', 'com.android.vending'];

export function miniKey(id: string) {
  return `mini:${id}`;
}

export function refKey(r: IconRef): string {
  switch (r.type) {
    case 'app':
      return r.key;
    case 'mini':
      return miniKey(r.id);
    case 'shortcut':
      return `sc:${r.package}:${r.shortcutId}:${r.user}`;
  }
}

export function itemKey(i: PageItem): string {
  if (i.type === 'folder') return `folder:${i.id}`;
  if (i.type === 'widget') return `widget:${i.widgetId}`;
  return refKey(i);
}

function firstApp(apps: InstalledApp[], pkgs: string[]) {
  for (const p of pkgs) {
    const a = apps.find((x) => x.package === p && !x.work);
    if (a) return a;
  }
  return null;
}

/** A first home screen: the dock, the person's mini-apps, then a few common apps. */
export function defaultLayout(apps: InstalledApp[], minis: MiniApp[]): Layout {
  const dock: (IconRef | null)[] = DOCK_PICKS.map((pkgs) => {
    const a = firstApp(apps, pkgs);
    return a ? { type: 'app', key: a.key } : null;
  });
  const items: PageItem[] = [];
  const grid = DEFAULT_GRID;
  // Bottom rows of page one, Pixel style: the top stays clear for At a Glance.
  let x = 0;
  let y = grid.rows - 2;
  for (const m of minis.slice(0, grid.columns)) {
    items.push({ type: 'mini', id: m.id, x: x++, y });
  }
  x = 0;
  y = grid.rows - 1;
  for (const p of PAGE_PICKS) {
    const a = firstApp(apps, [p]);
    if (a && x < grid.columns) items.push({ type: 'app', key: a.key, x: x++, y });
  }
  return {
    version: 1,
    grid,
    dock,
    pages: [{ items }],
    glance: true,
    addNewApps: true,
    hidden: [],
    known: [...apps.map((a) => a.key), ...minis.map((m) => miniKey(m.id))],
  };
}

/** Fills in anything missing or broken, so a hand-edited layout.json still works. */
export function sanitize(raw: unknown): Layout | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Layout>;
  const grid = { ...DEFAULT_GRID, ...(r.grid ?? {}) };
  grid.columns = clampInt(grid.columns, 3, 7);
  grid.rows = clampInt(grid.rows, 3, 9);
  grid.iconSize = clampInt(grid.iconSize, 40, 72);
  const okRef = (i: any): i is IconRef =>
    i && ((i.type === 'app' && typeof i.key === 'string') || (i.type === 'mini' && typeof i.id === 'string') || (i.type === 'shortcut' && typeof i.package === 'string' && typeof i.shortcutId === 'string'));
  const okItem = (i: any): i is PageItem =>
    i &&
    Number.isFinite(i.x) &&
    Number.isFinite(i.y) &&
    (okRef(i) || (i.type === 'folder' && Array.isArray(i.items)) || (i.type === 'widget' && Number.isFinite(i.widgetId)));
  const pages = (Array.isArray(r.pages) ? r.pages : [])
    .map((p) => ({
      items: (Array.isArray(p?.items) ? p.items : []).filter(okItem).map((i: any) => {
        const w = i.type === 'widget' ? clampInt(i.w ?? 2, 1, grid.columns) : 1;
        const h = i.type === 'widget' ? clampInt(i.h ?? 1, 1, grid.rows) : 1;
        const out = { ...i, x: clampInt(i.x, 0, grid.columns - w), y: clampInt(i.y, 0, grid.rows - h) };
        if (i.type === 'widget') Object.assign(out, { w, h });
        if (i.type === 'folder') out.items = i.items.filter(okRef);
        return out as PageItem;
      }),
    }));
  const dock = (Array.isArray(r.dock) ? r.dock : []).slice(0, grid.columns).map((d) => (okRef(d) ? d : null));
  return {
    version: 1,
    grid,
    dock,
    pages: pages.length ? pages : [{ items: [] }],
    glance: r.glance !== false,
    ...(r.nextEvent === true ? { nextEvent: true } : {}),
    addNewApps: r.addNewApps !== false,
    hidden: Array.isArray(r.hidden) ? r.hidden.filter((h) => typeof h === 'string') : [],
    known: Array.isArray(r.known) ? r.known.filter((h) => typeof h === 'string') : [],
    ...(Array.isArray(r.waiting?.keys) && Number.isFinite(r.waiting.until) ? { waiting: { keys: r.waiting.keys.filter((k) => typeof k === 'string'), until: r.waiting.until } } : {}),
  };
}

function clampInt(v: unknown, lo: number, hi: number) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
}

/** Cells taken on a page, as "x,y". */
export function taken(page: { items: PageItem[] }, except?: string): Set<string> {
  const s = new Set<string>();
  for (const i of page.items) {
    if (except && itemKey(i) === except) continue;
    const w = i.w ?? 1;
    const h = i.h ?? 1;
    for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) s.add(`${i.x + dx},${i.y + dy}`);
  }
  return s;
}

export function fits(layout: Layout, page: number, x: number, y: number, w: number, h: number, except?: string) {
  const { columns, rows } = layout.grid;
  if (x < 0 || y < 0 || x + w > columns || y + h > rows) return false;
  const p = layout.pages[page];
  if (!p) return true;
  const t = taken(p, except);
  for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) if (t.has(`${x + dx},${y + dy}`)) return false;
  return true;
}

/** The first free spot for a w x h item, from `startPage` on, or null. Rows fill top to bottom. */
export function findFree(layout: Layout, w: number, h: number, startPage = 0): { page: number; x: number; y: number } | null {
  for (let p = startPage; p < layout.pages.length; p++) {
    for (let y = 0; y + h <= layout.grid.rows; y++) for (let x = 0; x + w <= layout.grid.columns; x++) if (fits(layout, p, x, y, w, h)) return { page: p, x, y };
  }
  return null;
}

/** Adds an item at the first free spot, adding a page if every page is full. */
export function place(layout: Layout, item: IconRef | FolderItem | WidgetItem, startPage = 0): Layout {
  const w = item.type === 'widget' ? item.w : 1;
  const h = item.type === 'widget' ? item.h : 1;
  const spot = findFree(layout, w, h, startPage);
  const pages = layout.pages.map((p) => ({ items: [...p.items] }));
  if (spot) pages[spot.page].items.push({ ...item, x: spot.x, y: spot.y } as PageItem);
  else pages.push({ items: [{ ...item, x: 0, y: 0 } as PageItem] });
  return { ...layout, pages };
}

/** Every place a ref sits (grid, folders, dock), for "is it on the home screen?". */
export function allRefs(layout: Layout): IconRef[] {
  const out: IconRef[] = [];
  for (const d of layout.dock) if (d) out.push(d);
  for (const p of layout.pages)
    for (const i of p.items) {
      if (i.type === 'folder') out.push(...i.items);
      else if (i.type !== 'widget') out.push(i);
    }
  return out;
}

/**
 * Brings the layout up to date with what is installed: removes apps that are
 * gone, adds new installs and new mini-apps (when addNewApps is on), and drops
 * empty trailing pages. Returns the same object when nothing changed.
 */
export function reconcile(layout: Layout, apps: InstalledApp[], minis: MiniApp[], now = Date.now()): Layout {
  const appKeys = new Set(apps.map((a) => a.key));
  const miniIds = new Set(minis.map((m) => m.id));
  // A shortcut of an original stays while its copy stands in for it (the original is still installed).
  const here = (r: IconRef) => (r.type === 'app' ? appKeys.has(r.key) : r.type === 'mini' ? miniIds.has(r.id) : appKeys.size === 0 || apps.some((a) => a.package === r.package || a.copyOf === r.package));
  // Apps a restore is waiting for. One that has arrived is an app like any other from then on.
  const packages = new Set(apps.map((a) => a.package));
  const waits = layout.waiting && now < layout.waiting.until ? layout.waiting.keys.filter((k) => !appKeys.has(k) && !packages.has(k)) : [];
  const waiting = new Set(waits);
  const alive = (r: IconRef) => here(r) || (r.type !== 'mini' && waiting.has(r.type === 'app' ? r.key : r.package));
  let changed = false;
  if (layout.waiting && waits.length !== layout.waiting.keys.length) {
    const { waiting: old, ...rest } = layout;
    layout = waits.length ? { ...rest, waiting: { ...old, keys: waits } } : rest;
  }
  const dock = layout.dock.map((d) => {
    if (d && !alive(d)) {
      changed = true;
      return null;
    }
    return d;
  });
  let pages = layout.pages.map((p) => ({
    items: p.items.flatMap((i): PageItem[] => {
      if (i.type === 'widget') return [i];
      if (i.type === 'folder') {
        const items = i.items.filter(alive);
        if (items.length !== i.items.length) changed = true;
        if (items.length === 0) return [];
        if (items.length === 1) return [{ ...items[0], x: i.x, y: i.y }];
        return [{ ...i, items }];
      }
      if (!alive(i)) {
        changed = true;
        return [];
      }
      return [i];
    }),
  }));
  let next: Layout = changed ? { ...layout, dock, pages } : layout;

  // New apps and mini-apps.
  const known = new Set(layout.known);
  const fresh: IconRef[] = [];
  for (const m of minis) if (!known.has(miniKey(m.id))) fresh.push({ type: 'mini', id: m.id });
  for (const a of apps) if (!known.has(a.key) && !a.hatch) fresh.push({ type: 'app', key: a.key });
  if (fresh.length) {
    const onHome = new Set(allRefs(next).map(refKey));
    for (const r of fresh) {
      // Mini-apps always get an icon; Android apps when the setting is on.
      if (onHome.has(refKey(r))) continue;
      if (r.type === 'mini' || next.addNewApps) next = place(next, r);
    }
    next = { ...next, known: [...layout.known, ...fresh.map(refKey)] };
  }

  // Trailing empty pages go (page one always stays).
  pages = next.pages;
  let end = pages.length;
  while (end > 1 && pages[end - 1].items.length === 0) end--;
  if (end !== pages.length) next = { ...next, pages: pages.slice(0, end) };
  return next;
}

/** Removes the item with `key` from wherever it is (grid, folder or dock). */
export function removeKey(layout: Layout, key: string): Layout {
  const dock = layout.dock.map((d) => (d && refKey(d) === key ? null : d));
  const pages = layout.pages.map((p) => ({
    items: p.items.flatMap((i): PageItem[] => {
      if (itemKey(i) === key) return [];
      if (i.type === 'folder') {
        const items = i.items.filter((r) => refKey(r) !== key);
        if (items.length === i.items.length) return [i];
        if (items.length === 1) return [{ ...items[0], x: i.x, y: i.y }];
        return items.length ? [{ ...i, items }] : [];
      }
      return [i];
    }),
  }));
  return { ...layout, dock, pages };
}
