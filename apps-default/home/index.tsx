// The home screen (SPEC 3.1, design/DESIGN.md 7): a Pixel-like grid over the
// wallpaper. At a Glance, pages of icons, folders and widgets, a dock, and an
// A-Z drawer (swipe up, or type in the Hatch bar; drawer.tsx). Long-press for menus, drag
// to move. Where things sit lives in layout.json (see layout.ts).
//
// Rules (miniapp-CLAUDE.md): never remove the drawer or the ability to open
// apps; after any change, make sure it still renders.
import React from 'react';
import { Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import hatch, { type InstalledApp, type MiniApp } from 'hatch';
import {
  AppGrid,
  AppIcon,
  Dock,
  Folder,
  FolderIcon,
  Text,
  Toast,
  WaveMark,
  WidgetSlot,
  dotKey,
  launchItem,
  matchesQuery,
  searchSuggestion,
  useHatchBarAside,
  useHatchBarInset,
  bootCache,
  iconsPending,
  sinceProcessStartMs,
  useHaptics,
  useInstalledApps,
  whenIconsSettled,
  useNotificationCounts,
  useSwipeArea,
  tokens,
  useTheme,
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
import { HomeDrawer } from './drawer';
import { dragDistance, dragProgress, progressVelocity, settleAfterDrag } from './drawerMotion';
import { ItemMenu, EditMenu, type MenuTarget } from './menus';
import { AppCopy, startCopyChange } from './appCopy';
import { appCopyIntent, canEditCopy, type CopyTarget } from './appCopyIntent';
import { moveShortcuts, shortcutPackages } from './copyShortcuts';
import { WidgetPicker } from './widgets';
import { HomeSettings } from './settings';

const L = hatch.launcher;
/** Home stays hidden until its icons are drawn, but never longer than this after it mounts. */
const FIRST_FRAME_CAP_MS = 500;
/** The drawer's spring (`spatial`). */
const DRAWER_SPRING = tokens.motion.spring.spatial;
/** The small Hatch mark on your mini-apps' icons: always in the drawer; true shows it on home too. */
const MARK_ON_HOME = false;
type Rect = { x: number; y: number; width: number; height: number };

const T = {
  noMatch: (q: string) => `No apps called “${q}”`, // drawer.noMatch
  make: (q: string) => `Make: ${q}`, // drawer.make
  ask: (q: string) => `Ask: ${q}`, // drawer.ask
  search: 'Search apps or ask Hatch', // drawer.search
  clearSearch: 'Clear search', // drawer.search.clear
  folder: 'Folder', // home.folder.default
  noRoom: 'No room here. Try another page.', // home.widgets.noRoom
  hidden: (n: string) => `${n} is hidden. Find it in Settings, Hidden apps.`, // home.hidden
  remove: 'Remove', // PLACEHOLDER (drop target while dragging)
};

/** A question or an automation is asked, not made (the kit decides, so the host can update it). */
const isAsk = (q: string) => searchSuggestion(q).kind === 'ask';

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
  const t = useTheme();
  const h = useHaptics();
  const insets = useSafeAreaInsets();
  const barInset = useHatchBarInset();
  const { width, height, fontScale } = useWindowDimensions();
  const ink = useWallpaperInk();
  const apps = useInstalledApps();
  const minis = useMiniApps();
  const counts = useNotificationCounts();
  const { layout, setLayout } = useLayout(apps, minis);
  const grid = React.useRef<AppGridHandle>(null);

  // Two places to type: the Hatch bar (barQuery) and the drawer's own field at
  // the top (typed), which opens focused. One search at a time: the drawer
  // filters by whichever is in use.
  const [barQuery, setQuery] = React.useState('');
  const [typed, setTyped] = React.useState('');
  const query = typed || barQuery;
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [drawerPrepared, setDrawerPrepared] = React.useState(false);
  // One search on screen: while the drawer is open its field is the search, so
  // the Hatch bar's idle pill fades away (typing in the bar still shows the bar).
  // Drawer progress, 0 closed to 1 open. The drawer and home's scale-back both
  // read it on the UI thread.
  const drawerP = useSharedValue(0);
  // It leaves with the drawer's first dp and comes back once the drawer is below it (2 % is under the
  // pill), whichever way a finger throws it, so the two never overlap.
  const [raised, setRaised] = React.useState(false);
  useAnimatedReaction(
    () => drawerP.value,
    (p, was) => {
      if (p > 0.02 !== (was ?? 0) > 0.02 || (p > 0 && !was)) scheduleOnRN(setRaised, p > 0.02 || p > (was ?? 0));
    }
  );
  useHatchBarAside(raised);
  const openedByQuery = React.useRef(false);
  const [folder, setFolder] = React.useState<{ id: string; from: Rect } | null>(null);
  const [menu, setMenu] = React.useState<MenuTarget | null>(null);
  const [copyTarget, setCopyTarget] = React.useState<CopyTarget | null>(null);
  const [editAt, setEditAt] = React.useState<Point | null>(null);
  const [picker, setPicker] = React.useState(false);
  const [settings, setSettings] = React.useState(false);
  const [resizing, setResizing] = React.useState<number | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);
  const [drag, setDrag] = React.useState<{ key: string; item: Resolved; from: 'grid' | 'dock' | 'drawer' | 'folder'; at: Point } | null>(null);
  const dockRect = React.useRef<Rect | null>(null);
  const flipAt = React.useRef(0);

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
  const dotOf = (i: Resolved) => {
    const k = dotKey(i);
    return k ? counts[k] ?? 0 : 0;
  };

  // Everything for the drawer and search: Android apps (not hidden) and mini-apps.
  const drawerItems = React.useMemo<Resolved[]>(() => {
    const hidden = new Set(layout?.hidden ?? []);
    const out: Resolved[] = [];
    for (const a of apps ?? []) if (!hidden.has(a.key)) out.push({ type: 'app', key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label, suspended: a.suspended, work: a.work, edited: a.edited, copyOf: a.copyOf });
    for (const m of minis ?? []) out.push({ type: 'mini', key: miniKey(m.id), id: m.id, label: m.name, color: m.color, ready: m.ready, iconStamp: m.iconStamp ?? undefined });
    return out;
  }, [apps, minis, layout?.hidden]);

  // ---- drawer -----------------------------------------------------------

  /** What else changes when the drawer starts to open or close. */
  const drawerSet = React.useCallback((open: boolean) => {
    if (open) setDrawerPrepared(true);
    setDrawerOpen(open);
    if (!open) {
      openedByQuery.current = false;
      setTyped('');
    }
  }, []);
  const animateDrawer = React.useCallback(
    (open: boolean) => {
      drawerSet(open);
      drawerP.value = withSpring(open ? 1 : 0, { ...DRAWER_SPRING, overshootClamping: true });
    },
    [drawerP, drawerSet]
  );

  // Where the drawer was when the finger took it (as a drag distance), so a drawer caught
  // while it moves carries on from there, either way. `slop`: what the finger had moved by then.
  const grip = useSharedValue<{ at: number; slop: number } | null>(null);

  /**
   * The finger moved `dist` dp toward open (up) or closed (down): the drawer follows it on the
   * curve. With a release speed `vy` it settles instead, by flick first, then by position.
   */
  const follow = React.useCallback(
    (dist: number, opening: boolean, vy?: number) => {
      scheduleOnUI(() => {
        'worklet';
        const g = (grip.value ??= { at: dragDistance(opening ? drawerP.value : 1 - drawerP.value, height), slop: dist });
        if (vy === undefined) {
          const p = dragProgress(g.at + dist - g.slop, height);
          drawerP.value = opening ? p : 1 - p;
          return;
        }
        grip.value = null;
        const d = Math.max(0, g.at + dist);
        const open = settleAfterDrag(opening, dragProgress(d, height), vy);
        drawerP.value = withSpring(open ? 1 : 0, { ...DRAWER_SPRING, velocity: progressVelocity(d, vy, height), overshootClamping: true });
        scheduleOnRN(drawerSet, open);
      });
    },
    [drawerP, drawerSet, grip, height]
  );

  // While a vertical swipe is under way the pages do not scroll sideways: a
  // thumb's arc would otherwise hand the touch to the page scroll halfway up.
  const [swiping, setSwiping] = React.useState(false);
  const swipingRef = React.useRef(false);
  const onSwipeUp = React.useCallback(
    (phase: 'move' | 'end', dy: number, vy: number) => {
      if (swipingRef.current !== (phase === 'move')) {
        swipingRef.current = phase === 'move';
        setSwiping(phase === 'move');
      }
      if (phase === 'move') {
        follow(-dy, true);
        return;
      }
      // Swipe down on home: the notification shade (Pixel).
      if (dy > 0 && (dy > 80 || vy > 800) && drawerP.value < 0.02) {
        grip.value = null;
        drawerP.value = 0;
        if (!L.system.expandNotifications()) setToast(null);
        return;
      }
      follow(-dy, true, vy);
    },
    [follow, drawerP, grip]
  );

  const swipeArea = useSwipeArea(onSwipeUp);

  // The grab handle: drag down to close, from any scroll position.
  const onHandleDrag = React.useCallback((phase: 'move' | 'end', dy: number, vy: number) => follow(dy, false, phase === 'end' ? vy : undefined), [follow]);

  // The list pulled down at its top (drawer.tsx moved the drawer with the finger): settle.
  const onPullEnd = React.useCallback((dist: number, vy: number) => follow(dist, false, vy), [follow]);

  // The Hatch bar is the search box: typing filters the drawer live.
  React.useEffect(
    () =>
      L.on('query', (q: string) => {
        const text = typeof q === 'string' ? q : '';
        setQuery(text);
        if (text.trim() && !drawerOpen) {
          openedByQuery.current = true;
          animateDrawer(true);
        } else if (!text.trim() && openedByQuery.current) animateDrawer(false);
      }),
    [animateDrawer, drawerOpen]
  );

  const results = React.useMemo(() => (query.trim() ? drawerItems.filter((i) => matchesQuery(i.label, query)) : []), [drawerItems, query]);

  // Edits of installed Android apps have their own review flow. A bare typed
  // app name opens the app.
  React.useEffect(
    () =>
      L.search.onSubmit((text, input) => {
        const copy = appCopyIntent(text, apps ?? [], (minis ?? []).map((app) => app.name));
        if (copy) {
          // The words are there: the change starts as a turn in the bar at once (no sheet to wait on).
          void startCopyChange(copy).then((r) => r === 'ask' && setCopyTarget(copy));
          animateDrawer(false);
          return true;
        }
        if (input === 'voice') return false;
        const q = text.trim().toLocaleLowerCase();
        if (!q) return false;
        const exact = drawerItems.find((i) => i.label.toLocaleLowerCase() === q);
        const one = drawerItems.filter((i) => matchesQuery(i.label, q));
        const pick = exact ?? (one.length === 1 && one[0].label.toLocaleLowerCase().startsWith(q) ? one[0] : null);
        if (!pick) return false;
        launchItem(pick, null);
        animateDrawer(false);
        return true;
      }),
    [apps, minis, drawerItems, animateDrawer]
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
    if (menu) return setMenu(null), true;
    if (editAt) return setEditAt(null), true;
    if (picker) return setPicker(false), true;
    if (settings) return setSettings(false), true;
    if (resizing !== null) return setResizing(null), true;
    if (folder) return setFolder(null), true;
    if (drawerOpen) return animateDrawer(false), true;
    return false;
  }, [menu, editAt, picker, settings, resizing, folder, drawerOpen, animateDrawer]);

  React.useEffect(() => {
    const offs = [
      L.on('homeBack', () => closeTop()),
      L.on('homePressed', (e: { alreadyOnHome?: boolean }) => {
        const closed = closeTop();
        // Like Pixel: Home while on home goes back to page one.
        if (!closed && e?.alreadyOnHome) grid.current?.goTo(0);
        setMenu(null);
        setEditAt(null);
        setPicker(false);
        setSettings(false);
        setFolder(null);
        if (drawerOpen) animateDrawer(false);
      }),
    ];
    return () => offs.forEach((o) => o());
  }, [closeTop, drawerOpen, animateDrawer]);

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
  // Let Home paint before filling the drawer's list and requesting its icons.
  // Opening the drawer fills it immediately if the owner gets there first.
  React.useEffect(() => {
    if (!shown || drawerPrepared) return;
    let idle: number | undefined;
    const frame = requestAnimationFrame(() => {
      idle = requestIdleCallback(() => React.startTransition(() => setDrawerPrepared(true)));
    });
    return () => {
      cancelAnimationFrame(frame);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [shown, drawerPrepared]);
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
  const cellW = layout ? gridBox.width / layout.grid.columns : 0;
  const cellH = layout ? Math.max(0, (gridBox.height - 20) / layout.grid.rows) : 0;

  function cellsFor(info: { targetCellWidth: number; targetCellHeight: number; minWidth: number; minHeight: number }, l: Layout) {
    const cw = cellW || width / l.grid.columns;
    const ch = cellH || cw * 1.2;
    const w = info.targetCellWidth > 0 ? info.targetCellWidth : Math.ceil((info.minWidth + 16) / cw);
    const hh = info.targetCellHeight > 0 ? info.targetCellHeight : Math.ceil((info.minHeight + 16) / ch);
    return { w: Math.max(1, Math.min(l.grid.columns, w)), h: Math.max(1, Math.min(l.grid.rows, hh)) };
  }

  type Cell = PageItem & { key: string };
  const pages = React.useMemo<Cell[][]>(() => (layout ? layout.pages.map((p) => p.items.map((i) => ({ ...i, key: itemKey(i) }) as Cell)) : []), [layout]);

  const findItem = (key: string): { page: number; item: PageItem } | null => {
    if (!layout) return null;
    for (let p = 0; p < layout.pages.length; p++) {
      const item = layout.pages[p].items.find((i) => itemKey(i) === key);
      if (item) return { page: p, item };
    }
    return null;
  };

  // ---- drag and drop ----------------------------------------------------

  const dropOn = (at: Point, key: string, dragged: Resolved, from: 'grid' | 'dock' | 'drawer' | 'folder') => {
    if (!layout) return;
    // Remove target at the top.
    if (at.y < insets.top + 72 && from !== 'drawer') {
      setLayout((l) => removeKey(l, key));
      h.tap();
      return;
    }
    const ref = toRef(dragged);
    // Onto the dock.
    const d = dockRect.current;
    if (d && at.y >= d.y && at.y <= d.y + d.height) {
      const slots = layout.dock.length || layout.grid.columns;
      const slot = Math.max(0, Math.min(slots - 1, Math.floor(((at.x - d.x) / d.width) * slots)));
      setLayout((l) => {
        const existing = l.dock[slot];
        let next = from === 'drawer' ? l : removeKey(l, key);
        const dock = [...next.dock];
        while (dock.length < slots) dock.push(null);
        dock[slot] = ref;
        next = { ...next, dock };
        // The icon that was there goes back to the grid.
        if (existing && refKey(existing) !== key) next = place(next, existing, grid.current?.page() ?? 0);
        return next;
      });
      return;
    }
    const cell = grid.current?.cellAt(at);
    if (!cell) return;
    setLayout((l) => {
      const page = l.pages[cell.page] ?? { items: [] };
      const target = page.items.find((i) => cell.x >= i.x && cell.x < i.x + (i.w ?? 1) && cell.y >= i.y && cell.y < i.y + (i.h ?? 1));
      if (target && itemKey(target) === key) return l;
      const movingItem = from === 'grid' ? findItemIn(l, key) : null;
      const movingIsBlock = movingItem?.type === 'folder' || movingItem?.type === 'widget';
      // Onto another icon: a folder. Onto a folder: into it.
      if (target && target.type !== 'widget' && !movingIsBlock) {
        let next = from === 'drawer' ? l : removeKey(l, key);
        const pagesN = next.pages.map((p, pi) => {
          if (pi !== cell.page) return p;
          return {
            items: p.items.map((i) => {
              if (itemKey(i) !== itemKey(target)) return i;
              if (i.type === 'folder') return { ...i, items: [...i.items.filter((r) => refKey(r) !== key), ref] };
              const f: PageItem = { type: 'folder', id: Date.now().toString(36), name: T.folder, items: [i as IconRef, ref], x: i.x, y: i.y };
              return f;
            }),
          };
        });
        next = { ...next, pages: pagesN };
        return next;
      }
      if (target) return l; // onto a widget: no room
      const moving = movingItem;
      const w = moving?.w ?? 1;
      const hh = moving?.h ?? 1;
      if (!fits(l, cell.page, cell.x, cell.y, w, hh, key)) return l;
      let next = from === 'drawer' ? l : removeKey(l, key);
      const pagesN = next.pages.map((p) => ({ items: [...p.items] }));
      while (pagesN.length <= cell.page) pagesN.push({ items: [] });
      const base: PageItem = moving ? { ...moving } : ({ ...ref } as PageItem);
      pagesN[cell.page].items.push({ ...base, x: cell.x, y: cell.y } as PageItem);
      next = { ...next, pages: pagesN };
      return next;
    });
  };

  const findItemIn = (l: Layout, key: string): PageItem | null => {
    for (const p of l.pages) {
      const i = p.items.find((x) => itemKey(x) === key);
      if (i) return i;
    }
    return null;
  };

  const dragHandlers = (from: 'grid' | 'dock' | 'drawer' | 'folder', keyOf: (x: any) => string, itemOf: (x: any) => Resolved | null) => ({
    onDragStart: (x: any, at: Point) => {
      const item = itemOf(x);
      if (!item) return;
      setMenu(null);
      if (from === 'drawer') animateDrawer(false);
      if (from === 'folder') setFolder(null);
      setDrag({ key: keyOf(x), item, from, at });
    },
    onDragMove: (_x: any, at: Point) => {
      setDrag((d) => (d ? { ...d, at } : d));
      // Hold at the screen edge: flip pages, adding one at the end.
      const now = Date.now();
      if (now - flipAt.current < 700) return;
      const p = grid.current?.page() ?? 0;
      if (at.x > width - 24) {
        flipAt.current = now;
        if (layout && p >= layout.pages.length - 1) setLayout((l) => ({ ...l, pages: [...l.pages, { items: [] }] }));
        setTimeout(() => grid.current?.goTo(p + 1), 30);
      } else if (at.x < 24 && p > 0) {
        flipAt.current = now;
        grid.current?.goTo(p - 1);
      }
    },
    onDragEnd: (x: any, at: Point) => {
      const item = itemOf(x);
      setDrag(null);
      if (item) dropOn(at, keyOf(x), item, from);
    },
    onDragCancel: () => setDrag(null),
  });

  // ---- handlers per surface ---------------------------------------------

  const openFolderOrLaunch = (cell: Cell, rect: Rect) => {
    if (cell.type === 'folder') return setFolder({ id: cell.id, from: rect });
    if (cell.type === 'widget') return;
    const r = resolve(cell);
    if (r) launchItem(r, rect);
  };

  const gridHandlers: ItemHandlers<Cell> = {
    onPress: (cell, rect) => openFolderOrLaunch(cell, rect),
    onLongPress: (cell, rect) => {
      if (cell.type === 'widget') return setMenu({ kind: 'widget', widgetId: cell.widgetId, key: cell.key, rect });
      if (cell.type === 'folder') return setMenu({ kind: 'folder', key: cell.key, name: cell.name, rect });
      const r = resolve(cell);
      if (r) setMenu({ kind: 'item', item: r, key: cell.key, rect, onHome: true, from: fromOf(r), noUpdates: noUpdatesOf(r) });
    },
    onSwipe: onSwipeUp,
    ...dragHandlers(
      'grid',
      (c: Cell) => c.key,
      (c: Cell) => (c.type === 'folder' ? null : c.type === 'widget' ? null : resolve(c))
    ),
  };
  // Widgets and folders move too: they keep their own data on drop.
  const gridDrag = gridHandlers.onDragStart!;
  gridHandlers.onDragStart = (cell, at, rect) => {
    if (cell.type === 'widget' || cell.type === 'folder') {
      setMenu(null);
      setDrag({ key: cell.key, item: { type: 'mini', key: cell.key, id: cell.key, label: cell.type === 'folder' ? cell.name : '' }, from: 'grid', at });
      return;
    }
    gridDrag(cell, at, rect);
  };
  gridHandlers.onDragEnd = (cell, at) => {
    setDrag(null);
    const r = cell.type === 'folder' || cell.type === 'widget' ? ({ type: 'mini', key: cell.key, id: cell.key, label: '' } as Resolved) : resolve(cell);
    if (r) dropOn(at, cell.key, r, 'grid');
  };

  type DockCell = { key: string; ref: IconRef | null; slot: number };
  const dockCells: DockCell[] = (layout?.dock ?? []).map((ref, slot) => ({ key: ref ? refKey(ref) : `empty-${slot}`, ref, slot }));
  while (layout && dockCells.length < layout.grid.columns) dockCells.push({ key: `empty-${dockCells.length}`, ref: null, slot: dockCells.length });
  const dockHandlers: ItemHandlers<DockCell> = {
    onPress: (c, rect) => {
      const r = c.ref && resolve(c.ref);
      if (r) launchItem(r, rect);
    },
    onLongPress: (c, rect) => {
      const r = c.ref && resolve(c.ref);
      if (r) setMenu({ kind: 'item', item: r, key: c.key, rect, onHome: true, from: fromOf(r), noUpdates: noUpdatesOf(r) });
    },
    onSwipe: onSwipeUp,
    ...dragHandlers(
      'dock',
      (c: DockCell) => c.key,
      (c: DockCell) => (c.ref ? resolve(c.ref) : null)
    ),
  };

  const drawerHandlers: ItemHandlers<Resolved> = {
    onPress: (i, rect) => {
      launchItem(i, rect);
      if (query) animateDrawer(false);
    },
    onLongPress: (i, rect) => setMenu({ kind: 'item', item: i, key: i.key, rect, onHome: false, from: fromOf(i), noUpdates: noUpdatesOf(i) }),
    ...dragHandlers(
      'drawer',
      (i: Resolved) => i.key,
      (i: Resolved) => i
    ),
  };

  const openFolder = folder && layout ? (findItem(`folder:${folder.id}`)?.item as (PageItem & FolderItem) | undefined) : undefined;
  const folderItems = (openFolder?.items ?? []).map(resolve).filter((x): x is Resolved => !!x);
  const folderHandlers: ItemHandlers<Resolved> = {
    onPress: (i, rect) => {
      launchItem(i, rect);
      setFolder(null);
    },
    onLongPress: (i, rect) => setMenu({ kind: 'item', item: i, key: i.key, rect, onHome: true, inFolder: openFolder?.id, from: fromOf(i), noUpdates: noUpdatesOf(i) }),
  };

  // ---- menus ------------------------------------------------------------

  const hideApp = (key: string, label: string) => {
    setLayout((l) => ({ ...removeKey(l, key), hidden: [...new Set([...l.hidden, key])] }));
    setToast(T.hidden(label));
  };

  const addToHome = (i: Resolved) => {
    setLayout((l) => (allRefs(l).some((r) => refKey(r) === i.key) ? l : place(l, toRef(i), grid.current?.page() ?? 0)));
  };

  const moveOutOfFolder = (folderId: string, key: string) => {
    setLayout((l) => {
      const ref = allRefs(l).find((r) => refKey(r) === key);
      if (!ref) return l;
      const next = removeKey(l, key);
      void folderId;
      return place(next, ref, grid.current?.page() ?? 0);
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
    const found = findItem(key);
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

  // Home fades and scales back a little as the drawer comes up (LAUNCHER_FEATURES 7),
  // from the same progress value as the drawer.
  // The clock and battery change colour when the drawer reaches them, not before.
  const [covered, setCovered] = React.useState(false);
  useAnimatedReaction(
    () => drawerP.value * height > height - insets.top / 2,
    (now, was) => {
      if (now !== (was ?? false)) scheduleOnRN(setCovered, now);
    },
    [height, insets.top]
  );
  const homeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(drawerP.value, [0, 1], [1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(drawerP.value, [0, 1], [1, 0.94], Extrapolation.CLAMP) }],
  }));
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(drawerP.value, [0, 1], [height, 0], Extrapolation.CLAMP) }],
  }));

  if (!layout) return <View style={styles.fill} />;

  // Large text: names take two lines where the cell has room for them.
  const labelLines = fontScale > 1.15 && cellH >= layout.grid.iconSize + tokens.home.labelGap + 2 * t.type.small.lineHeight * fontScale + t.space.sm ? 2 : 1;
  const renderIcon = (i: Resolved, state: { pressed: boolean; lifted: boolean }, label = layout.grid.labels) => (
    <AppIcon item={i} look={look} label={label} badge={MARK_ON_HOME ? undefined : false} labelLines={labelLines} dot={dotOf(i)} pressed={state.pressed} lifted={state.lifted} />
  );

  const renderCell = (cell: Cell, size: { width: number; height: number }, state: { pressed: boolean; lifted: boolean }) => {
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
      return <FolderIcon items={items} name={cell.name} look={look} label={layout.grid.labels} labelLines={labelLines} dot={dots} pressed={state.pressed} />;
    }
    const r = resolve(cell);
    return r ? renderIcon(r, state) : null;
  };

  const menuOpen = !!menu;

  return (
    <View collapsable={false} style={[styles.fill, { opacity: shown ? 1 : 0 }]}>
      {/* The clock and battery: dark on the light drawer or a pale wallpaper, light otherwise. */}
      <StatusBar barStyle={(covered || settings ? !t.dark : ink.dark) ? 'dark-content' : 'light-content'} />
      {/* Top and bottom scrims: keep the status bar, dock and Hatch bar crisp. Dark ink needs none. */}
      {ink.dark ? null : (
        <>
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0,0,0,0.34)', 'rgba(0,0,0,0)']}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 64 }}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.38)']}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: barInset + 132 }}
          />
        </>
      )}
      {/* The drawer opens from anywhere on home: gaps, the dock, page dots, At a Glance, icons. */}
      <Animated.View style={[styles.fill, { paddingTop: insets.top }, homeStyle]} {...swipeArea}>
        {layout.glance ? <Glance inset={(width / layout.grid.columns - layout.grid.iconSize) / 2} /> : <View style={{ height: t.space.xl }} />}
        <View style={styles.fill} onLayout={(e) => setGridBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
          <AppGrid
            ref={grid}
            pages={pages}
            columns={layout.grid.columns}
            rows={layout.grid.rows}
            renderItem={renderCell}
            handlers={gridHandlers}
            scrollEnabled={!drag && resizing === null && !swiping}
            draggingKey={drag?.key ?? null}
            onScrollProgress={(x, n) => L.wallpaper.setOffsets(x, n > 1 ? 1 / (n - 1) : 0)}
            onEmptyLongPress={(at) => setEditAt(at)}
            onEmptyDoubleTap={() => L.system.lockScreen()}
            onSwipe={onSwipeUp}
          />
        </View>
        <Dock
          items={dockCells}
          slots={layout.grid.columns}
          handlers={dockHandlers}
          onLayoutRect={(r) => (dockRect.current = r)}
          // No panel: the four icons keep the grid's columns, with room above the open bar.
          style={{ marginBottom: barInset, paddingVertical: t.space.md }}
          renderItem={(c, state) => {
            const r = c.ref && resolve(c.ref);
            return r ? renderIcon(r, state, false) : <View style={{ height: layout.grid.iconSize }} />;
          }}
        />
      </Animated.View>

      {/* The drawer: a full, solid surface (see-through, its icons and words greyed too). */}
      <Animated.View
        pointerEvents={drawerOpen ? 'auto' : 'none'}
        style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.surface, paddingTop: insets.top }, drawerStyle]}
      >
        <HomeDrawer
          prepared={drawerPrepared}
          items={drawerItems}
          query={query}
          columns={layout.grid.columns}
          handlers={drawerHandlers}
          renderItem={(i, state) => <AppIcon item={i} look={look} dot={dotOf(i)} pressed={state.pressed} labelColor={t.colors.onSurface} labelLines={fontScale > 1.15 ? 2 : 1} holdsFirstFrame={false} />}
          bottomInset={barInset}
          progress={drawerP}
          height={height}
          onHandleDrag={onHandleDrag}
          onPullEnd={onPullEnd}
          // The field at the top works like the Hatch bar. It focuses when the drawer opens, but not
          // when typing in the Hatch bar opened it, and it steps aside while the person types there.
          search={
            barQuery.trim() && !typed
              ? undefined
              : {
                  open: drawerOpen && !openedByQuery.current,
                  value: typed,
                  onChange: setTyped,
                  placeholder: T.search,
                  clearLabel: T.clearSearch,
                  onSubmit: () => {
                    const text = typed.trim();
                    const q = text.toLocaleLowerCase();
                    if (!q) return;
                    const pick =
                      results.find((i) => i.label.toLocaleLowerCase() === q) ??
                      results.find((i) => i.label.toLocaleLowerCase().startsWith(q)) ??
                      results[0];
                    // An app by that name opens; otherwise the words go to Hatch, as Enter in the bar does.
                    if (pick) launchItem(pick, null);
                    else if (isAsk(text)) L.ask(text);
                    else L.make(text);
                    animateDrawer(false);
                  },
                }
          }
          emptyText={query.trim() && results.length === 0 ? T.noMatch(query.trim()) : undefined}
          footer={
            query.trim() ? (
              <Pressable
                onPress={() => {
                  if (isAsk(query.trim())) L.ask(query.trim());
                  else L.make(query.trim());
                  animateDrawer(false);
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.make,
                  { marginHorizontal: t.space.lg, gap: t.space.md, borderRadius: t.radius.md, backgroundColor: pressed ? t.colors.surfaceContainerHighest : t.colors.surfaceContainerHigh },
                ]}
              >
                <WaveMark width={28} height={20} />
                <Text numberOfLines={2} style={{ flex: 1 }}>
                  {isAsk(query.trim()) ? T.ask(query.trim()) : T.make(query.trim())}
                </Text>
              </Pressable>
            ) : null
          }
        />
      </Animated.View>

      <Folder
        open={!!openFolder}
        name={openFolder?.name ?? ''}
        items={folderItems}
        from={folder?.from}
        onClose={() => setFolder(null)}
        onRename={(name) => {
          const id = openFolder?.id;
          if (!id) return;
          setLayout((l) => ({ ...l, pages: l.pages.map((p) => ({ items: p.items.map((i) => (i.type === 'folder' && i.id === id ? { ...i, name } : i)) })) }));
        }}
        renderItem={(i, state) => <AppIcon item={i} look={look} badge={MARK_ON_HOME ? undefined : false} dot={dotOf(i)} pressed={state.pressed} labelColor={t.colors.onSurface} />}
        handlers={folderHandlers}
      />

      {/* While dragging: the remove target and the icon under the finger. */}
      {drag ? (
        <>
          {drag.from !== 'drawer' ? (
            <View pointerEvents="none" style={[styles.remove, { top: insets.top + t.space.md, backgroundColor: drag.at.y < insets.top + 72 ? t.colors.errorContainer : t.colors.surfaceContainerHigh, borderRadius: t.radius.full }]}>
              <Text variant="label">{T.remove}</Text>
            </View>
          ) : null}
          <View pointerEvents="none" style={{ position: 'absolute', left: drag.at.x - 40, top: drag.at.y - 48, width: 80, alignItems: 'center' }}>
            {drag.item.type === 'mini' && drag.item.id === drag.key ? (
              <View style={{ width: 56, height: 56, borderRadius: t.radius.md, backgroundColor: t.colors.primaryContainer, opacity: 0.8 }} />
            ) : (
              <AppIcon item={drag.item} look={look} label={false} lifted />
            )}
          </View>
        </>
      ) : null}

      <ItemMenu
        target={menu}
        onClose={() => setMenu(null)}
        onHide={hideApp}
        onAddToHome={addToHome}
        onRemoveFromHome={(key) => setLayout((l) => removeKey(l, key))}
        onMoveOutOfFolder={moveOutOfFolder}
        onResizeWidget={(id) => setResizing(id)}
        onRemoveWidget={(id) => {
          setLayout((l) => removeKey(l, `widget:${id}`));
          L.widgets.remove(id).catch(() => {});
        }}
        onDeleted={(id) => setLayout((l) => removeKey(l, miniKey(id)))}
        onToast={setToast}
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
      <EditMenu
        at={editAt}
        open={!!editAt && !menuOpen}
        onClose={() => setEditAt(null)}
        onWidgets={() => {
          setEditAt(null);
          setPicker(true);
        }}
        onWallpaper={() => {
          setEditAt(null);
          L.wallpaper.openPicker();
        }}
        onSettings={() => {
          setEditAt(null);
          setSettings(true);
        }}
      />
      <WidgetPicker open={picker} onClose={() => setPicker(false)} onPick={addWidget} />
      <HomeSettings open={settings} onClose={() => setSettings(false)} layout={layout} setLayout={setLayout} apps={apps ?? []} />
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  make: { paddingHorizontal: 16, paddingVertical: 16, marginTop: 8, minHeight: 56, flexDirection: 'row', alignItems: 'center' },
  remove: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 24, paddingVertical: 12 },
});
