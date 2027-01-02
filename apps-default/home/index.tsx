// The home screen (SPEC 3.1, design/DESIGN.md 7): a Pixel-like grid over the
// wallpaper. At a Glance, pages of icons, folders and widgets, a dock, and every
// app on Hatch's sheet (swipe up, or type; appList.tsx). Long-press for menus, drag
// to move. Where things sit lives in layout.json (see layout.ts).
//
// Rules (miniapp-CLAUDE.md): never remove the app list or the ability to open
// apps; after any change, make sure it still renders.
import React from 'react';
import { StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import hatch, { type InstalledApp, type MiniApp } from 'hatch';
import {
  AppGrid,
  AppIcon,
  Dock,
  FolderIcon,
  HoldDrag,
  HomeFolder,
  HomeLook,
  Toast,
  WidgetPreview,
  WidgetSlot,
  appSheet,
  homeLook,
  homeOver,
  dotKey,
  launchItem,
  useHatchBarInset,
  bootCache,
  iconsPending,
  sinceProcessStartMs,
  useHaptics,
  useInstalledApps,
  whenIconsSettled,
  useNotificationCounts,
  useWallpaperInk,
  type AppGridHandle,
  type IconLook,
  type ItemHandlers,
  type LauncherItem,
  type Point,
} from '@hatch/kit';
import {
  allRefs,
  defaultLayout,
  fits,
  itemKey,
  miniKey,
  place,
  reconcile,
  refKey,
  removeKey,
  sanitize,
  type FolderItem,
  type IconRef,
  type Layout,
  type PageItem,
  type WidgetItem,
} from './layout';
import { Glance } from './glance';
import { AppList } from './appList';
import { ItemMenu, type MenuTarget } from './menus';
import { INTO, WAIT, WIDE_COLUMNS, WIDE_TEXT, at as itemAt, guessName, makeDrag, onHome, rewrap, takeApart, takeOut, settleFolders, prune, unwrap, whereIs, type DragView, type Goal, type Moving } from './moves';
import { AppCopy, startCopyChange } from './appCopy';
import { appCopyIntent, canEditCopy, type CopyTarget } from './appCopyIntent';
import { moveShortcuts, shortcutPackages } from './copyShortcuts';
import { WidgetPicker } from './widgets';

const L = hatch.launcher;
/** Home stays hidden until its icons are drawn, but never longer than this after it mounts. */
const FIRST_FRAME_CAP_MS = 500;
/** The small Hatch mark on the icons of apps you made. */
const MARK_ON_HOME = false;
type Rect = { x: number; y: number; width: number; height: number };
/** Where things stand on home, dp (design/next/tokens.json): free at the sides, a row, the dock, a finger at the edge. */
const SIDE = 8.67;
const ROW = 98;
const EDGE = 20;
/** The dock's icons: this far below its top, and this much from their middle to the field. Closer with large text. */
const DOCK = { top: 44, foot: 56, topLarge: 32, footLarge: 50 } as const;
const SLOTS = 4;

const T = {
  change: 'Change', // drawer.change
  changeTitle: (n: string) => `Change ${n}`, // drawer.change.title
  changeDetail: 'You can always undo it', // drawer.change.detail
  folder: 'Folder', // home.folder.default
  rename: 'Change the name', // home.menu.changeName
  apart: 'Folder taken apart', // home.done.apart
  asItWas: 'It is as it was.', // home.done.asItWas
  off: (n: string) => `${n} is off your home screen`, // home.done.off
  removed: (n: string) => `${n} removed`, // home.done.removed
  back: (n: string) => `${n} is back`, // home.done.back
  noRoom: 'No room here. Try another page.', // home.widgets.noRoom
  hidden: (n: string) => `${n} is hidden. Find it in Settings, Hidden apps.`, // home.hidden
};

/** The grid's cell for page items, the dock and folders, resolved to something AppIcon can draw. */
type Resolved = LauncherItem;

function useMiniApps(): MiniApp[] | null {
  // Last run's list first, so the first frame has the mini-app tiles; the live list replaces it.
  const [minis, setMinis] = React.useState<MiniApp[] | null>(() => bootCache.get<MiniApp[]>('home.minis'));
  React.useEffect(() => {
    let live = true;
    let saved = JSON.stringify(bootCache.get<MiniApp[]>('home.minis'));
    const load = () =>
      L.miniApps.list().then(
        (m) => {
          if (!live) return;
          const snapshot = JSON.stringify(m);
          if (snapshot === saved) return;
          saved = snapshot;
          bootCache.set('home.minis', m);
          setMinis(m);
        },
        () => live && setMinis((prev) => prev ?? [])
      );
    load();
    const offs = [L.on('miniAppsChanged', load), L.on('homeShown', load)];
    return () => {
      live = false;
      offs.forEach((o) => o());
    };
  }, []);
  return minis;
}

/** layout.json, kept in step with the disk: saved after changes, re-read when someone else changed it. */
function useLayout(apps: InstalledApp[] | null, minis: MiniApp[] | null) {
  // Last run's layout first (bootCache), so home draws complete at once. layout.json
  // is still read and wins; nothing is written to it until that read is done.
  const [layout, setLayoutState] = React.useState<Layout | null>(() => sanitize(bootCache.get('home.layout')));
  const [diskRead, setDiskRead] = React.useState(false);
  const saved = React.useRef<string>('');
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const ready = apps !== null && minis !== null;

  const save = React.useCallback((next: Layout) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const text = JSON.stringify(next);
      if (text === saved.current) return;
      saved.current = text;
      L.layout.write(next).catch(() => {});
    }, 300);
  }, []);

  const setLayout = React.useCallback(
    (fn: (l: Layout) => Layout) => {
      setLayoutState((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        if (next !== prev) save(next);
        return next;
      });
    },
    [save]
  );

  const read = React.useCallback(async () => {
    const raw = await L.layout.read().catch(() => null);
    return sanitize(raw);
  }, []);

  // First load, once apps and mini-apps are known.
  React.useEffect(() => {
    if (!ready || diskRead) return;
    let live = true;
    read().then((fromDisk) => {
      if (!live) return;
      const base = fromDisk ?? defaultLayout(apps!, minis!);
      const next = reconcile(base, apps!, minis!);
      saved.current = fromDisk ? JSON.stringify(fromDisk) : '';
      // Same as the cached layout already on screen: keep it, so nothing redraws.
      setLayoutState((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      setDiskRead(true);
      if (!fromDisk || next !== base) save(next);
    });
    return () => {
      live = false;
    };
  }, [ready, diskRead, apps, minis, read, save]);

  // Saved for the next cold start.
  React.useEffect(() => {
    if (layout) bootCache.set('home.layout', layout);
  }, [layout]);

  // Installs, uninstalls, new mini-apps.
  React.useEffect(() => {
    if (!ready || !layout || !diskRead) return;
    setLayout((l) => reconcile(l, apps!, minis!));
  }, [apps, minis]); // eslint-disable-line react-hooks/exhaustive-deps

  // Someone else changed layout.json (Claude, Undo): read it again.
  React.useEffect(
    () =>
      L.on('layoutChanged', () => {
        read().then((fromDisk) => {
          if (!fromDisk) return;
          const text = JSON.stringify(fromDisk);
          if (text === saved.current) return;
          saved.current = text;
          setLayoutState(apps && minis ? reconcile(fromDisk, apps, minis) : fromDisk);
        });
      }),
    [read, apps, minis]
  );

  return { layout, setLayout };
}

export default function Home() {
  const h = useHaptics();
  const insets = useSafeAreaInsets();
  const barInset = useHatchBarInset();
  const { width, height, fontScale } = useWindowDimensions();
  const clock = useWallpaperInk({ x: 0, y: 0, width, height: insets.top });
  const apps = useInstalledApps();
  const minis = useMiniApps();
  const counts = useNotificationCounts();
  const { layout, setLayout } = useLayout(apps, minis);
  // Names do not fit four to a row when text is large: home shows the same things three to a row. layout.json keeps the real places.
  const wide = fontScale >= WIDE_TEXT;
  const look3 = React.useCallback((l: Layout) => (wide ? rewrap(l, WIDE_COLUMNS, l.grid.rows) : l), [wide]);
  const view = React.useMemo(() => layout && look3(layout), [layout, look3]);
  /** A change made to home as it is shown. */
  const setView = React.useCallback((fn: (l: Layout) => Layout) => setLayout((l) => unwrap(l, fn(look3(l)))), [setLayout, look3]);
  const grid = React.useRef<AppGridHandle>(null);

  /** The open folder, and the middle of its icon. */
  const [folder, setFolder] = React.useState<{ id: string; at: Point } | null>(null);
  const [menu, setMenu] = React.useState<MenuTarget | null>(null);
  const [copyTarget, setCopyTarget] = React.useState<CopyTarget | null>(null);
  const [picker, setPicker] = React.useState(false);
  const [resizing, setResizing] = React.useState<number | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);
  /** While something is dragged: home as it would be if it were let go now. */
  const [moved, setMoved] = React.useState<DragView | null>(null);
  const dockRect = React.useRef<Rect | null>(null);

  // ---- lookups ----------------------------------------------------------

  const appByKey = React.useMemo(() => new Map((apps ?? []).map((a) => [a.key, a])), [apps]);
  const miniById = React.useMemo(() => new Map((minis ?? []).map((m) => [m.id, m])), [minis]);

  const resolve = React.useCallback(
    (r: IconRef): Resolved | null => {
      if (r.type === 'app') {
        const a = appByKey.get(r.key);
        return a ? { type: 'app', key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label, suspended: a.suspended, work: a.work, edited: a.edited, copyOf: a.copyOf } : null;
      }
      if (r.type === 'mini') {
        const m = miniById.get(r.id);
        return m ? { type: 'mini', key: miniKey(m.id), id: m.id, label: m.name, color: m.color, ready: m.ready, iconStamp: m.iconStamp ?? undefined } : null;
      }
      return { type: 'shortcut', key: refKey(r), package: r.package, shortcutId: r.shortcutId, user: r.user, label: r.label };
    },
    [appByKey, miniById]
  );

  /** Sender of a received mini-app ("From {sender}" in its menu). */
  const noUpdatesOf = (i: Resolved) => (i.type === 'mini' ? miniById.get(i.id)?.noUpdates === true : false);
  const fromOf = (i: Resolved) => (i.type === 'mini' ? (miniById.get(i.id)?.origin === 'received' ? miniById.get(i.id)?.from ?? null : null) : null);

  const toRef = (i: Resolved): IconRef =>
    i.type === 'app' ? { type: 'app', key: i.key } : i.type === 'mini' ? { type: 'mini', id: i.id } : { type: 'shortcut', package: i.package, shortcutId: i.shortcutId, user: i.user ?? 0, label: i.label };

  const iconGrid = layout?.grid;
  const look = React.useMemo<IconLook>(() => iconGrid ? {
    size: iconGrid.iconSize, shape: iconGrid.shape, themed: iconGrid.themedIcons, pack: iconGrid.iconPack,
  } : {}, [iconGrid]);
  const dotOf = React.useCallback((i: Resolved) => {
    const k = dotKey(i);
    return k ? counts[k] ?? 0 : 0;
  }, [counts]);

  // Every app for the list and search: Android apps (not hidden) and mini-apps.
  const listItems = React.useMemo<Resolved[]>(() => {
    const hidden = new Set(layout?.hidden ?? []);
    const out: Resolved[] = [];
    for (const a of apps ?? []) if (!hidden.has(a.key)) out.push({ type: 'app', key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label, suspended: a.suspended, work: a.work, edited: a.edited, copyOf: a.copyOf });
    for (const m of minis ?? []) out.push({ type: 'mini', key: miniKey(m.id), id: m.id, label: m.name, color: m.color, ready: m.ready, iconStamp: m.iconStamp ?? undefined });
    return out;
  }, [apps, minis, layout?.hidden]);

  // ---- typing ------------------------------------------------------------
  // Hatch finds apps and takes wishes by itself (the sheet). One thing is home's: "change WhatsApp"
  // changes an installed Android app, which has its own review flow.
  const copyIntent = React.useCallback((text: string) => appCopyIntent(text, apps ?? [], (minis ?? []).map((m) => m.name)), [apps, minis]);
  React.useEffect(
    () =>
      L.search.onSubmit((text) => {
        const copy = copyIntent(text);
        if (!copy) return false;
        // The words are there: the change starts as a turn in the bar at once (no sheet to wait on).
        void startCopyChange(copy).then((r) => r === 'ask' && setCopyTarget(copy));
        return true;
      }),
    [copyIntent]
  );

  // An app copy stands in for its original: pinned shortcuts of the original move to the
  // copy when it has the same shortcut, and back when the copy steps aside.
  const copyPairs = React.useRef(new Map<string, string>()); // copy package -> original
  React.useEffect(() => {
    if (!apps || !layout) return;
    const now = new Map<string, string>();
    for (const a of apps) if (a.copyOf && a.active !== false) now.set(a.package, a.copyOf);
    const pinned = shortcutPackages(layout);
    const moves: { from: string; to: string }[] = [];
    for (const [copy, original] of now) if (pinned.has(original)) moves.push({ from: original, to: copy });
    for (const [copy, original] of copyPairs.current) if (!now.has(copy) && pinned.has(copy)) moves.push({ from: copy, to: original });
    copyPairs.current = now;
    if (!moves.length) return;
    let live = true;
    (async () => {
      for (const { from, to } of moves) {
        const theirs = await L.apps.shortcuts(to).catch(() => []);
        const ids = new Set(theirs.map((x) => x.id));
        if (!live || !ids.size) continue;
        setLayout((l) => {
          const { layout: next, moved } = moveShortcuts(l, from, to, (id) => ids.has(id));
          for (const m of moved) {
            L.apps.pinShortcut(to, m.shortcutId, true, m.user);
            L.apps.pinShortcut(from, m.shortcutId, false, m.user);
          }
          return next;
        });
      }
    })();
    return () => { live = false; };
  }, [apps]); // eslint-disable-line react-hooks/exhaustive-deps

  /** "Back to the original": the copy steps aside, then Android offers to uninstall it. */
  const revertCopy = React.useCallback(async (original: string, name: string, user?: number) => {
    try {
      const copy = await L.appCopies.revert(original);
      setToast(`Back to the original ${name}. Android asks whether to remove your copy.`); // home.copy.reverted
      L.apps.uninstall(copy, user);
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Couldn’t go back to the original.');
    }
  }, []);

  /** The original was updated: make the copy again from it, with the same requests for the person to review. */
  const redoCopy = React.useCallback(async (original: string, name: string, user?: number) => {
    try {
      const asked = await L.appCopies.redo(original);
      const prompt = asked.length
        ? `${name} was updated. Make these changes again:\n${asked.map((a) => `- ${a}`).join('\n')}` // home.copy.redo
        : '';
      setCopyTarget({ pkg: original, name, user, prompt });
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Couldn’t update your copy.');
    }
  }, []);

  // ---- home button and back ---------------------------------------------

  const closeTop = React.useCallback((): boolean => {
    if (menu) return closeMenu(), true;
    if (picker) return setPicker(false), true;
    if (resizing !== null) return setResizing(null), true;
    if (folder) return setFolder(null), true;
    if (appSheet.isOpen()) return appSheet.close(), true;
    return false;
  }, [menu, picker, resizing, folder]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const offs = [
      L.on('homeBack', () => closeTop()),
      L.on('homePressed', (e: { alreadyOnHome?: boolean }) => {
        const closed = closeTop();
        // Like Pixel: Home while on home goes back to page one.
        if (!closed && e?.alreadyOnHome) grid.current?.goTo(0);
        setMenu(null);
        cancelDrag();
        setPicker(false);
        setFolder(null);
        appSheet.close();
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [closeTop]);

  // ---- pins and restored widgets ----------------------------------------

  React.useEffect(() => {
    const takePins = () => {
      const pins = L.takePinRequests();
      if (!pins.length) return;
      setLayout((l) => {
        let next = l;
        for (const p of pins) {
          if (p.type === 'shortcut') next = place(next, { type: 'shortcut', package: p.package, shortcutId: p.shortcutId, user: p.user, label: p.label });
          else next = place(next, { type: 'widget', widgetId: p.widgetId, provider: p.info.provider, ...cellsFor(p.info, l) });
        }
        return next;
      });
      h.done();
    };
    if (layout) takePins();
    const offs = [
      L.on('pinRequest', takePins),
      L.on('widgetsRestored', () => {
        const map = L.widgets.takeRestoredIds();
        if (!Object.keys(map).length) return;
        setLayout((l) => ({
          ...l,
          pages: l.pages.map((p) => ({
            items: p.items.map((i) => (i.type === 'widget' && map[String(i.widgetId)] != null ? { ...i, widgetId: map[String(i.widgetId)] } : i)),
          })),
        }));
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [!!layout]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- grid cells -------------------------------------------------------

  const [gridBox, setGridBox] = React.useState({ width, height: 0 });

  // ---- first full frame ---------------------------------------------------
  // Home stays invisible (wallpaper and bar only) until the layout, the grid
  // size and every icon image are ready, then appears in one frame. Capped at
  // FIRST_FRAME_CAP_MS so a slow icon never hides home. The log line
  // "home first full frame N ms" is for timing with adb (N = ms since the
  // Hatch process started; "since home mounted" when the build lacks it).
  const [shown, setShown] = React.useState(false);
  const mountedAt = React.useRef(Date.now()).current;
  const firstFrameLogged = React.useRef(false);
  React.useEffect(() => {
    if (shown) return;
    const cap = setTimeout(() => setShown(true), FIRST_FRAME_CAP_MS);
    return () => clearTimeout(cap);
  }, [shown]);
  React.useEffect(() => {
    if (shown || !layout || gridBox.height <= 0) return;
    return whenIconsSettled(() => setShown(true));
  }, [shown, !!layout, gridBox.height]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!shown || firstFrameLogged.current) return;
    firstFrameLogged.current = true;
    const waiting = iconsPending();
    requestAnimationFrame(() => {
      const fromStart = sinceProcessStartMs();
      const sinceMount = Date.now() - mountedAt;
      const what = waiting ? `capped at ${FIRST_FRAME_CAP_MS} ms, ${waiting} icons still loading` : 'complete';
      console.info(
        fromStart != null
          ? `home first full frame ${Math.round(fromStart)} ms (${what}; ${sinceMount} ms after home mounted)`
          : `home first full frame ${sinceMount} ms since home mounted (${what})`
      );
    });
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const cellW = view ? (gridBox.width - 2 * SIDE) / view.grid.columns : 0;
  const cellH = view ? Math.max(0, Math.min(ROW, (gridBox.height - 39) / view.grid.rows)) : 0;

  function cellsFor(info: { targetCellWidth: number; targetCellHeight: number; minWidth: number; minHeight: number }, l: Layout) {
    const cw = cellW || width / l.grid.columns;
    const ch = cellH || cw * 1.2;
    const w = info.targetCellWidth > 0 ? info.targetCellWidth : Math.ceil((info.minWidth + 16) / cw);
    const hh = info.targetCellHeight > 0 ? info.targetCellHeight : Math.ceil((info.minHeight + 16) / ch);
    return { w: Math.max(1, Math.min(l.grid.columns, w)), h: Math.max(1, Math.min(l.grid.rows, hh)) };
  }

  type Cell = PageItem & { key: string };
  const shownLayout = moved?.layout ?? view;
  const pages = React.useMemo<Cell[][]>(() => (shownLayout ? shownLayout.pages.map((p) => p.items.map((i) => ({ ...i, key: itemKey(i) }) as Cell)) : []), [shownLayout]);

  const findItem = (key: string): { page: number; item: PageItem } | null => {
    if (!view) return null;
    for (let p = 0; p < view.pages.length; p++) {
      const item = view.pages[p].items.find((i) => itemKey(i) === key);
      if (item) return { page: p, item };
    }
    return null;
  };

  // ---- where things are on the screen ------------------------------------

  const iconSize = layout?.grid.iconSize ?? 60;
  const large = Math.max(0, Math.min(1, fontScale - 1));
  const dockTop = DOCK.top + (DOCK.topLarge - DOCK.top) * large;
  const dockFoot = DOCK.foot + (DOCK.footLarge - DOCK.foot) * large;
  const slots = Math.max(SLOTS, layout?.dock.length ?? 0);
  const slotMiddle = (slot: number): Point => {
    const d = dockRect.current ?? { x: 0, y: height - barInset - dockTop - dockFoot, width, height: 0 };
    return { x: d.x + SIDE + ((slot + 0.5) * (d.width - 2 * SIDE)) / slots, y: d.y + dockTop };
  };
  /** The middle of a thing on home as `l` has it, and its page (null: the dock). */
  const middleIn = (l: Layout, key: string): { at: Point; page: number | null } | null => {
    const spot = whereIs(l, key);
    if (!spot || 'folder' in spot) return null;
    if ('dock' in spot) return { at: slotMiddle(spot.dock), page: null };
    const i = itemAt(l, spot);
    const a = grid.current?.middleOf(spot);
    if (!a || !i) return null;
    const { w = 1, h: tall = 1 } = i as { w?: number; h?: number };
    return { at: { x: a.x + ((w - 1) * cellW) / 2, y: a.y + ((tall - 1) * cellH) / 2 }, page: spot.page };
  };

  // ---- one press: hold, the menu, drag (moves.ts) -------------------------

  const drag = React.useRef<{ run: ReturnType<typeof makeDrag>; key: string; moving: Moving; side: number; turn: ReturnType<typeof setTimeout> | null } | null>(null);
  /** Where what is held came from; it goes back there. */
  const heldAt = React.useRef<Point | null>(null);

  const bare = (r: Resolved) => <AppIcon item={r} look={look} label={false} badge={MARK_ON_HOME ? undefined : false} />;
  const hold = (key: string, at: Point, target: MenuTarget, draw: () => React.ReactNode, box?: { width: number; height: number }) => {
    heldAt.current = at;
    homeOver.hush();
    homeOver.lift({ key, ...at, size: iconSize, ...box, draw });
    setMenu(target);
  };
  const closeMenu = () => {
    setMenu(null);
    if (!drag.current && heldAt.current) homeOver.land({ ...heldAt.current, scale: 1 });
  };
  const stopTurning = () => {
    const d = drag.current;
    if (d?.turn) clearTimeout(d.turn);
    if (d) d.turn = null;
  };
  const cancelDrag = () => {
    if (!drag.current) return homeOver.vanish();
    stopTurning();
    drag.current.run.cancel();
    drag.current = null;
    setMoved(null);
    homeOver.vanish();
  };

  /** What a finger points at when the middle of what it holds is at `p`. */
  const goalAt = (p: Point): Goal => {
    const d = drag.current;
    const l = d?.run.bare;
    if (!d || !l) return null;
    const dockY = slotMiddle(0).y;
    const icon = d.moving.type !== 'folder' && d.moving.type !== 'widget';
    if (p.y > dockY - 50) {
      if (p.y > height - barInset + EDGE) return null;
      const slot = Math.max(0, Math.min(slots - 1, Math.round(((p.x - slotMiddle(0).x) / Math.max(1, slotMiddle(slots - 1).x - slotMiddle(0).x)) * (slots - 1))));
      return icon ? { spot: { dock: slot }, busy: !!l.dock[slot], into: null } : null;
    }
    const { w = 1, h: tall = 1 } = d.moving as { w?: number; h?: number };
    const cell = grid.current?.cellAt({ x: p.x - ((w - 1) * cellW) / 2, y: p.y - ((tall - 1) * cellH) / 2 });
    if (!cell) return null;
    const spot = { page: cell.page, x: Math.min(cell.x, l.grid.columns - w), y: Math.min(cell.y, l.grid.rows - tall) };
    const there = itemAt(l, spot) as PageItem | null;
    const m = grid.current?.middleOf(spot);
    const near = !!m && Math.hypot(m.x - p.x, m.y - p.y) < INTO;
    return { spot, busy: !!there, into: icon && near && there && there.type !== 'widget' ? itemKey(there) : null };
  };
  const turnAt = (x: number) => {
    const d = drag.current;
    if (!d) return false;
    const side = x < EDGE ? -1 : x > width - EDGE ? 1 : 0;
    if (side !== d.side) {
      stopTurning();
      d.side = side;
      const turn = () => {
        const n = Math.max(0, Math.min(d.run.bare.pages.length - 1, (grid.current?.page() ?? 0) + side));
        if (n !== grid.current?.page()) {
          grid.current?.goTo(n);
          h.toggle();
        }
        d.turn = setTimeout(turn, WAIT.edgeAgain * 1000);
      };
      if (side) d.turn = setTimeout(turn, WAIT.edge * 1000);
    }
    return side !== 0;
  };

  const startDrag = (key: string, moving: Moving) => {
    if (!view) return;
    setMenu(null);
    if (appSheet.isOpen()) appSheet.close();
    let was: DragView | null = null;
    const run = makeDrag({
      layout: view,
      key,
      moving,
      show: (next) => {
        homeOver.small(!!next.into);
        if (was && (next.into || next.layout !== was.layout)) next.into ? h.tap() : h.toggle();
        was = next;
        setMoved(next);
      },
      later: (seconds, fn) => {
        const id = setTimeout(fn, seconds * 1000);
        return () => clearTimeout(id);
      },
    });
    drag.current = { run, key, moving, side: 0, turn: null };
    homeOver.drag();
  };
  const moveDrag = (finger: Point) => {
    const d = drag.current;
    if (!d) return;
    if (turnAt(finger.x)) return d.run.over(null);
    d.run.over(goalAt(homeOver.middle(finger)));
  };
  const endDrag = () => {
    const d = drag.current;
    if (!d) return;
    stopTurning();
    const there = moved?.into && view ? itemAt(view, whereIs(view, moved.into) as { page: number; x: number; y: number }) : null;
    const pair = there && there.type !== 'folder' && there.type !== 'widget' && d.moving.type !== 'folder' && d.moving.type !== 'widget' ? [there as IconRef, d.moving] : [];
    const { layout: next, landed, into, changed } = d.run.end({ id: Date.now().toString(36), name: guessName(pair, T.folder) });
    drag.current = null;
    if (changed) setView(() => next);
    setMoved(null);
    // Let go inside its folder: back to its seat there.
    if (folder && heldAt.current && !changed) return homeOver.land({ ...heldAt.current, scale: 1 });
    const to = middleIn(next, landed);
    if (!to) return homeOver.vanish();
    if (to.page !== null && to.page !== grid.current?.page()) grid.current?.goTo(Math.min(to.page, next.pages.length - 1));
    if (!into) return homeOver.land({ ...to.at, scale: 1 });
    const f = findIn(next, landed);
    const n = Math.min(3, Math.max(0, f ? f.items.findIndex((x) => refKey(x) === d.key) : 0));
    const off = (10.5 * iconSize) / 60;
    homeOver.land({ x: to.at.x + (n % 2 ? off : -off), y: to.at.y + (n < 2 ? -off : off), scale: 17.5 / 60 });
  };
  const findIn = (l: Layout, key: string) => l.pages.flatMap((p) => p.items).find((i): i is PageItem & FolderItem => i.type === 'folder' && itemKey(i) === key);
  const dragging = {
    onDragMove: (_: unknown, at: Point) => moveDrag(at),
    onDragEnd: () => endDrag(),
    onDragCancel: () => {
      stopTurning();
      drag.current?.run.cancel();
      drag.current = null;
      setMoved(null);
      if (heldAt.current) homeOver.land({ ...heldAt.current, scale: 1 });
    },
  };

  // ---- handlers per surface ---------------------------------------------

  const itemTarget = (r: Resolved, key: string, rect: Rect, at: Point, more: { onHome: boolean; inFolder?: string }): MenuTarget => ({ kind: 'item', item: r, key, rect, at, from: fromOf(r), noUpdates: noUpdatesOf(r), ...more });
  const foldersItems = (f: FolderItem) => f.items.map(resolve).filter((x): x is Resolved => !!x);

  const gridHandlers: ItemHandlers<Cell> = {
    onPress: (cell, rect) => {
      if (cell.type === 'widget') return;
      if (cell.type === 'folder') {
        const m = middleIn(shownLayout ?? layout!, cell.key);
        if (m) setFolder({ id: cell.id, at: m.at });
        h.tap();
        return;
      }
      const r = resolve(cell);
      if (r) launchItem(r, rect);
    },
    onLongPress: (cell, rect) => {
      const at = middleIn(view!, cell.key)?.at;
      if (!at) return;
      if (cell.type === 'widget') {
        const box = { width: cell.w * cellW - 8, height: cell.h * cellH - 8 };
        return hold(cell.key, at, { kind: 'widget', widgetId: cell.widgetId, key: cell.key, rect, at }, () => <WidgetPreview provider={cell.provider} style={box} />, box);
      }
      if (cell.type === 'folder') return hold(cell.key, at, { kind: 'folder', key: cell.key, id: cell.id, name: cell.name, rect, at }, () => <FolderIcon items={foldersItems(cell)} name={cell.name} look={look} label={false} clear />);
      const r = resolve(cell);
      if (r) hold(cell.key, at, itemTarget(r, cell.key, rect, at, { onHome: true }), () => bare(r));
    },
    onDragStart: (cell) => {
      const item = findItem(cell.key)?.item;
      if (!item) return;
      const { x: _x, y: _y, ...moving } = item;
      startDrag(cell.key, moving as Moving);
    },
    ...dragging,
  };

  type DockCell = { key: string; ref: IconRef | null; slot: number };
  const dockCells: DockCell[] = Array.from({ length: slots }, (_, slot) => {
    const ref = shownLayout?.dock[slot] ?? null;
    return { key: ref ? refKey(ref) : `empty-${slot}`, ref, slot };
  });
  const dockHandlers: ItemHandlers<DockCell> = {
    onPress: (c, rect) => {
      const r = c.ref && resolve(c.ref);
      if (r) launchItem(r, rect);
    },
    onLongPress: (c, rect) => {
      const r = c.ref && resolve(c.ref);
      if (!r) return homeLook.open();
      const at = slotMiddle(c.slot);
      hold(c.key, at, itemTarget(r, c.key, rect, at, { onHome: true }), () => bare(r));
    },
    onDragStart: (c) => c.ref && startDrag(c.key, c.ref),
    ...dragging,
  };

  const listHandlers: ItemHandlers<Resolved> = {
    onPress: (i, rect) => launchItem(i, rect),
    onLongPress: (i, rect) => {
      // With one app to a row its icon stands at the left, before its name.
      const at = rect.width > rect.height * 2 ? { x: rect.x + 58 - SIDE, y: rect.y + rect.height / 2 } : { x: rect.x + rect.width / 2, y: rect.y + iconSize / 2 };
      hold(i.key, at, itemTarget(i, i.key, rect, at, { onHome: !!layout && onHome(layout, i.key) }), () => bare(i));
    },
    onDragStart: (i) => startDrag(i.key, toRef(i)),
    ...dragging,
  };

  const openFolder = folder && view ? (findItem(`folder:${folder.id}`)?.item as (PageItem & FolderItem) | undefined) : undefined;

  // ---- menus ------------------------------------------------------------

  const hideApp = (key: string, label: string) => {
    setLayout((l) => ({ ...removeKey(l, key), hidden: [...new Set([...l.hidden, key])] }));
    setToast(T.hidden(label));
  };

  const putOnHome = (i: Resolved) => {
    if (!view) return;
    appSheet.close();
    const next = onHome(view, i.key) ? view : place(view, toRef(i), grid.current?.page() ?? 0);
    setView(() => next);
    const to = middleIn(next, i.key);
    if (to?.page != null) grid.current?.goTo(to.page);
    if (to) homeOver.land({ ...to.at, scale: 1 });
  };
  /** Takes something off home, says so, and can put all of home back as it was. */
  const change = (fn: (l: Layout) => Layout, said: string, undone: string) => {
    if (!layout) return;
    const before = layout;
    homeOver.vanish();
    setFolder(null);
    setView(fn);
    homeOver.note(said, () => {
      setLayout((l) => ({ ...l, pages: before.pages, dock: before.dock }));
      homeOver.note(undone);
    });
  };
  const without = (l: Layout, key: string) => prune(settleFolders(takeOut(l, key)));
  const removeApp = (id: string, name: string, back: boolean) => {
    const before = layout;
    homeOver.vanish();
    setFolder(null);
    L.miniApps.delete(id).then(
      () => {
        setView((l) => without(l, miniKey(id)));
        homeOver.note(
          T.removed(name),
          back
            ? () => {
                homeOver.bringBack(id, name);
                if (before) setLayout((l) => ({ ...l, pages: before.pages, dock: before.dock }));
              }
            : undefined
        );
      },
      () => h.error()
    );
  };
  const rename = (id: string, name: string) =>
    homeOver.askName({
      title: T.rename,
      name,
      onName: (next) => setLayout((l) => ({ ...l, pages: l.pages.map((p) => ({ items: p.items.map((i) => (i.type === 'folder' && i.id === id ? { ...i, name: next } : i)) })) })),
    });

  const moveOut = (key: string) => {
    setFolder(null);
    setView((l) => {
      const ref = allRefs(l).find((r) => refKey(r) === key);
      return ref ? place(settleFolders(takeOut(l, key)), ref, grid.current?.page() ?? 0) : l;
    });
  };

  const addWidget = async (provider: string, user: number) => {
    setPicker(false);
    const r = await L.widgets.add(provider, user).catch(() => null);
    if (!r) return;
    const info = r.info ?? L.widgets.info(r.widgetId);
    if (!info || !layout) return;
    const size = cellsFor(info, layout);
    const p = grid.current?.page() ?? 0;
    const pageL = layout.pages[p];
    let spot: { x: number; y: number } | null = null;
    for (let y = 0; y + size.h <= layout.grid.rows && !spot; y++) for (let x = 0; x + size.w <= layout.grid.columns && !spot; x++) if (fits(layout, p, x, y, size.w, size.h)) spot = { x, y };
    if (!spot || !pageL) {
      await L.widgets.remove(r.widgetId);
      setToast(T.noRoom);
      return;
    }
    const w: WidgetItem = { type: 'widget', widgetId: r.widgetId, provider: info.provider, ...size };
    setLayout((l) => ({ ...l, pages: l.pages.map((pg, i) => (i === p ? { items: [...pg.items, { ...w, ...spot! }] } : pg)) }));
  };

  const resizeWidget = (widgetId: number, size: { width: number; height: number }, phase: 'move' | 'end') => {
    if (phase !== 'end' || !layout) return;
    const key = `widget:${widgetId}`;
    const page = layout.pages.findIndex((p) => p.items.some((i) => itemKey(i) === key));
    const found = page < 0 ? null : { page, item: layout.pages[page].items.find((i) => itemKey(i) === key)! };
    if (!found || found.item.type !== 'widget') return;
    const info = L.widgets.info(widgetId);
    const minW = info && info.minResizeWidth > 0 ? Math.ceil(info.minResizeWidth / cellW) : 1;
    const minH = info && info.minResizeHeight > 0 ? Math.ceil(info.minResizeHeight / cellH) : 1;
    let w = Math.max(minW, Math.round(size.width / cellW));
    let hh = Math.max(minH, Math.round(size.height / cellH));
    if (info && !info.resizeHorizontal) w = found.item.w;
    if (info && !info.resizeVertical) hh = found.item.h;
    if (!fits(layout, found.page, found.item.x, found.item.y, w, hh, key)) return;
    setLayout((l) => ({
      ...l,
      pages: l.pages.map((pg, i) => (i === found.page ? { items: pg.items.map((it) => (itemKey(it) === key ? ({ ...it, w, h: hh } as PageItem) : it)) } : pg)),
    }));
  };

  // ---- render -----------------------------------------------------------

  if (!layout || !view) return <View style={styles.fill} />;
  const wish = (text: string) => {
    const copy = copyIntent(text);
    return copy ? { verb: T.change, title: T.changeTitle(copy.name), detail: T.changeDetail } : null;
  };
  /** A swipe down on home: the notifications, as on a Pixel. */
  const swipeDown = () => void L.system.expandNotifications();

  /** Under an icon's middle: half of it, a little air, the name. */
  const names = { labelGap: 6, labelWidth: Math.max(iconSize + 16, Math.min(cellW - 6, wide ? 126 : 92)) };
  const renderIcon = (i: Resolved, state: { pressed: boolean; lifted: boolean; into?: boolean }, label = layout.grid.labels) => (
    <AppIcon item={i} look={look} label={label && !state.into} badge={MARK_ON_HOME ? undefined : false} {...names} dot={dotOf(i)} pressed={state.pressed} />
  );
  /** The icon's middle is its cell's; the name hangs below. */
  const inCell = (icon: React.ReactNode, tall: number) => <View style={{ paddingTop: Math.max(0, (tall - iconSize) / 2), alignItems: 'center' }}>{icon}</View>;

  const renderCell = (cell: Cell, size: { width: number; height: number }, state: { pressed: boolean; lifted: boolean; into?: boolean }) => {
    if (cell.type === 'widget') {
      return (
        <WidgetSlot
          widgetId={cell.widgetId}
          width={size.width - 8}
          height={size.height - 8}
          editing={resizing === cell.widgetId}
          onResize={(s, phase) => resizeWidget(cell.widgetId, s, phase)}
          onDone={() => setResizing(null)}
        />
      );
    }
    if (cell.type === 'folder') {
      const items = cell.items.map(resolve).filter((x): x is Resolved => !!x);
      const dots = items.reduce((n, i) => n + dotOf(i), 0);
      return inCell(<FolderIcon items={items} name={cell.name} look={look} label={layout.grid.labels} {...names} clear dot={dots} pressed={state.pressed} />, size.height);
    }
    const r = resolve(cell);
    return r ? inCell(renderIcon(r, state), size.height) : null;
  };

  return (
    <View collapsable={false} style={[styles.fill, { opacity: shown ? 1 : 0 }]}>
      {/* The clock and battery: dark where the wallpaper behind them is pale, light otherwise, also over the sheet: it never reaches them. */}
      <StatusBar barStyle={clock.dark ? 'dark-content' : 'light-content'} />
      {/* A breath of shade behind the clock and battery. Names on home are measured one by one (kit useWallpaperInk). */}
      {clock.dark ? null : <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.26)', 'rgba(0,0,0,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 24 }} />}
      <HoldDrag>
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        {/* As high with a line as without, so icons never move because of it. */}
        <View style={{ height: 88 + 32 * large }}>{layout.glance ? <Glance top={insets.top + 25} nextEvent={layout.nextEvent === true} /> : null}</View>
        <View style={styles.fill} onLayout={(e) => setGridBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
          <AppGrid
            ref={grid}
            pages={pages}
            columns={view.grid.columns}
            rows={view.grid.rows}
            side={SIDE}
            rowHeight={ROW}
            renderItem={renderCell}
            handlers={gridHandlers}
            scrollEnabled={!menu && !moved && resizing === null}
            intoKey={moved?.into ?? null}
            onScrollProgress={(x, n) => L.wallpaper.setOffsets(x, n > 1 ? 1 / (n - 1) : 0)}
            onEmptyLongPress={() => homeLook.open()}
            onEmptyDoubleTap={() => L.system.lockScreen()}
          />
        </View>
        <Dock
          items={dockCells}
          slots={slots}
          handlers={dockHandlers}
          onLayoutRect={(r) => (dockRect.current = r)}
          // No panel: the four icons keep the grid's columns, with room above the open bar.
          style={{ marginBottom: barInset, height: dockTop + dockFoot, paddingVertical: 0, paddingTop: dockTop - iconSize / 2, alignItems: 'flex-start', paddingHorizontal: SIDE }}
          renderItem={(c, state) => {
            const r = c.ref && resolve(c.ref);
            return r ? renderIcon(r, state, false) : <View style={{ height: layout.grid.iconSize }} />;
          }}
        />
      </View>
      </HoldDrag>

      <AppList
        items={listItems}
        columns={layout.grid.columns}
        look={look}
        names={layout.grid.labels}
        dotOf={dotOf}
        largeText={fontScale > 1.15}
        handlers={listHandlers}
        suggested={dockCells.flatMap((c) => (c.ref ? [c.key] : []))}
        wish={wish}
        isOnHome={(i) => !!layout && onHome(layout, i.key)}
        onAddToHome={(i) => putOnHome(i as Resolved)}
        onSwipeDown={swipeDown}
      />

      {openFolder && folder ? (
        <HomeFolder
          id={openFolder.id}
          name={openFolder.name}
          x={folder.at.x}
          y={folder.at.y}
          size={iconSize}
          items={foldersItems(openFolder)}
          draw={(i) => <AppIcon item={i} look={look} label={false} badge={MARK_ON_HOME ? undefined : false} dot={dotOf(i)} />}
          onPress={(i) => {
            launchItem(i, null);
            setFolder(null);
          }}
          onHold={(i, at) => hold(i.key, at, itemTarget(i, i.key, { x: at.x, y: at.y, width: 1, height: 1 }, at, { onHome: true, inFolder: openFolder.id }), () => bare(i))}
          onDragStart={(i) => startDrag(i.key, toRef(i))}
          onDragMove={(_i, at) => moveDrag(at)}
          onDragEnd={endDrag}
          onDragCancel={dragging.onDragCancel}
          onClose={() => setFolder(null)}
          onRename={() => {
            setFolder(null);
            rename(openFolder.id, openFolder.name);
          }}
        />
      ) : null}

      <ItemMenu
        target={menu}
        onClose={closeMenu}
        onHide={hideApp}
        onPutOnHome={putOnHome}
        onOffHome={(key, label) => change((l) => without(l, key), T.off(label), T.back(label))}
        onMoveOut={moveOut}
        onRename={rename}
        onTakeApart={(id) => change((l) => takeApart(l, id), T.apart, T.asItWas)}
        onResizeWidget={(id) => setResizing(id)}
        onRemoveWidget={(id) => {
          setLayout((l) => removeKey(l, `widget:${id}`));
          L.widgets.remove(id).catch(() => {});
        }}
        onRemoveApp={removeApp}
        canEditCopy={(key) => {
          const app = appByKey.get(key);
          return !!app && canEditCopy(app);
        }}
        onEditCopy={setCopyTarget}
        copyOf={(key) => {
          const app = appByKey.get(key);
          return app?.copyOf ? { original: app.copyOf, originalUpdated: app.originalUpdated === true } : null;
        }}
        onRedoCopy={(original, name, user) => void redoCopy(original, name, user)}
        onRevertCopy={(original, name, user) => void revertCopy(original, name, user)}
      />
      {copyTarget ? <AppCopy key={copyTarget.pkg} target={copyTarget} onClose={() => setCopyTarget(null)} /> : null}
      <WidgetPicker open={picker} onClose={() => setPicker(false)} onPick={addWidget} />
      {/* What Hatch's settings can change here (kit HomeLook); its pages are Hatch's, on the sheet. */}
      <HomeLook
        values={{ iconSize, names: layout.grid.labels, columns: layout.grid.columns, rows: layout.grid.rows, shape: layout.grid.shape, themedIcons: layout.grid.themedIcons, iconPack: layout.grid.iconPack, date: layout.glance, nextEvent: layout.nextEvent === true, addNewApps: layout.addNewApps }}
        onChange={({ names: labels, date, nextEvent, addNewApps, ...g }) =>
          setLayout((l) => ({
            ...l,
            glance: date ?? l.glance,
            nextEvent: nextEvent ?? l.nextEvent,
            addNewApps: addNewApps ?? l.addNewApps,
            grid: { ...l.grid, ...g, labels: labels ?? l.grid.labels },
          }))
        }
        hidden={layout.hidden.flatMap((key) => (appByKey.get(key) ? [{ key, label: appByKey.get(key)!.label }] : []))}
        onShow={(key) => setLayout((l) => ({ ...l, hidden: l.hidden.filter((k) => k !== key) }))}
        onWidgets={() => setPicker(true)}
      />
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
