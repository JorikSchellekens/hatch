// Launcher components (SPEC 6.3, design/KIT.md "Launcher components"): used by
// the `home` mini-app and available to any app. AppIcon, AppGrid, Dock,
// Folder, Drawer, WidgetSlot, NotificationDot, plus the hooks they share.
//
// Touch: grids, the dock, folders and the drawer own the touches on their
// items (tap, long-press, drag) through one small responder per cell, so a
// long-press can open a menu and then turn into a drag without a second
// gesture. The screen that uses them decides what a drop means.
import React from 'react';
import { relabelLegacyMake } from './searchSuggestion';
import {
  Animated,
  Dimensions,
  Image,
  PixelRatio,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Reanimated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Canvas, Points } from '@shopify/react-native-skia';
import { requireOptionalNativeModule } from 'expo';
import HatchLauncher, {
  getHatchWidget,
  getHatchWidgetPreview,
  type InstalledApp,
  type Rect,
} from '../../../modules/hatch-launcher';
import { tokens } from './tokens';
import { toneOf, useTheme } from './theme';
import { Text } from './components';
import { useHaptics } from './extra';
import { homeSwipe, useHomeSwipe } from './appSheet';
import { homeQuiet, homeUp, iconSizing } from './homeLook';
import { DRAG_SLOP, fingerAt, holdBegan, holdOver, holdTaken, useIsOut } from './homeOver';
import { Modal } from './modal';
import { velocityTracker } from './velocity';
import { scrubTouch } from './letterScrub';
import { swipeArea, type SwipeHandler } from './swipeArea';
import { bootCache, fileStillThere } from './bootCache';
import { iconFace, iconRetry } from './iconRetry';
import { getMaking, iconRect, onRemeasure, registerIconRect, requestRemeasure, setMaking, useBorn, useMaking } from './making';
import { noteUsed } from './used';
import { statusIdOf, statusOpened, useAppStatus, useAppStatuses } from './appStatus';

type Runtime = { appIconAsync(id: string, size: number): Promise<string | null> };
const runtime = requireOptionalNativeModule<Runtime>('HatchRuntime');
type ViewRef = React.ComponentRef<typeof View>;

export type Point = { x: number; y: number };
export type { Rect };

/** Anything that can sit in a grid cell, the dock, a folder or the drawer. */
export type LauncherItem =
  | { type: 'app'; key: string; package: string; activity?: string; user?: number; label: string; suspended?: boolean; work?: boolean; /** An app copy changed with Hatch: shows the Hatch dot. */ edited?: boolean; /** An app copy: the original it stands in for (its ring and status follow the original). */ copyOf?: string }
  | { type: 'mini'; key: string; id: string; label: string; color?: string | null; ready?: boolean; /** Changes when the generated icon would (app.json, icon.svg, ui.json icons). */ iconStamp?: string }
  | { type: 'shortcut'; key: string; package: string; shortcutId: string; user?: number; label: string; icon?: string | null };

export type IconLook = {
  /** dp, default 56. */
  size?: number;
  /** Adaptive icon shape for Android apps (see hatch.launcher IconOptions). */
  shape?: string;
  /** Themed (monochrome) icons in the kit's primaryContainer colours. */
  themed?: boolean;
  /** Icon pack package. */
  pack?: string | null;
};

/** Touch callbacks shared by AppGrid, Dock, Folder and Drawer. */
export type ItemHandlers<T> = {
  onPress?: (item: T, rect: Rect) => void;
  onLongPress?: (item: T, rect: Rect) => void;
  /** The finger moved after a long-press: the item is being dragged. */
  onDragStart?: (item: T, at: Point, rect: Rect) => void;
  onDragMove?: (item: T, at: Point) => void;
  onDragEnd?: (item: T, at: Point) => void;
  onDragCancel?: (item: T) => void;
  /**
   * A vertical swipe that started on an item (swipe up for the drawer works
   * everywhere). dy in dp from the start; vy in dp/s over the last
   * VELOCITY_WINDOW ms, so a flick at the end of a slow drag still reads fast.
   */
  onSwipe?: (phase: 'move' | 'end', dy: number, vy: number) => void;
};

const LONG_PRESS_MS = 360;
/** On the wallpaper a little longer, so a slow swipe is not a hold. */
const HOLD_WALLPAPER_MS = 500;
const SLOP = 8;


// ---- icons --------------------------------------------------------------

type IconEntry = { uri?: string | null; saved?: boolean; checked?: boolean; loading?: boolean };
const iconEntries = new Map<string, IconEntry>();
const iconListeners = new Map<string, Set<() => void>>();
let iconEventsHooked = false;

function invalidateIcons(matches: (key: string) => boolean) {
  for (const key of [...iconEntries.keys()]) {
    if (!matches(key)) continue;
    iconEntries.delete(key);
    saveIcon(key, null);
    iconListeners.get(key)?.forEach((listener) => listener());
  }
}

function hookIconEvents() {
  if (iconEventsHooked || !HatchLauncher) return;
  iconEventsHooked = true;
  HatchLauncher.addListener('onAppsChanged', (e) => {
    // Updated or removed apps: drop their cached URIs so icons reload.
    invalidateIcons((key) => e.packages.some((p) => key.startsWith(`app|${p}|`)));
  });
  HatchLauncher.addListener('onColorsChanged', () => {
    // Themed icons follow the palette.
    invalidateIcons((key) => key.includes('|themed:'));
  });
}

function itemIconKey(item: LauncherItem, look: Required<Omit<IconLook, 'pack'>> & { pack: string | null }, themed: string): string {
  switch (item.type) {
    case 'app':
      // A copy draws the original's icon (IconCache): the same key, so the tile never reloads when the copy takes over.
      return `app|${item.copyOf ?? item.package}|${item.activity ?? ''}|${item.user ?? ''}|${look.size}|${look.shape}|${look.pack ?? ''}|${themed}`;
    case 'mini':
      return `mini|${item.id}|${look.size}|${item.label}|${item.color ?? ''}|${item.iconStamp ?? ''}`;
    case 'shortcut':
      return `sc|${item.package}|${item.shortcutId}|${item.icon ?? ''}`;
  }
}

// ---- start-up: icons from last time, and the first full frame ------------
//
// Icon URIs are saved (bootCache 'icons') so the first render after a cold
// start already has them. A saved URI is used at once (if its file is still
// there) and checked against native in the background; it only changes on
// screen if native gives a different file (an app update).

const ICONS_KEY = 'icons';
let savedIcons: Record<string, string> | undefined;

function seedIcons() {
  if (!savedIcons) {
    savedIcons = {};
    for (const [key, uri] of Object.entries(bootCache.get<Record<string, string>>(ICONS_KEY) ?? {})) {
      if (typeof uri !== 'string') continue;
      savedIcons[key] = uri;
      iconEntries.set(key, { uri, saved: true });
    }
  }
  return savedIcons;
}

function saveIcon(key: string, uri: string | null) {
  const saved = seedIcons();
  const fileUri = uri?.startsWith('file://') ? uri : undefined;
  if (saved[key] === fileUri) return;
  if (fileUri) {
    // One picture per app and size: the newest.
    if (key.startsWith('mini|')) for (const k of Object.keys(saved)) if (k.startsWith(key.split('|', 3).join('|') + '|')) delete saved[k];
    saved[key] = fileUri;
  }
  else delete saved[key];
  // bootCache serializes the updated index once for a burst of icon loads.
  bootCache.set(ICONS_KEY, saved);
}

/** A made app's picture from before its name, colour or drawing changed: it stands until native has the new one. */
function lastPicture(key: string): string | undefined {
  if (!key.startsWith('mini|')) return;
  const same = key.split('|', 3).join('|') + '|';
  let uri: string | undefined;
  for (const [k, e] of iconEntries) if (k !== key && e.uri && k.startsWith(same)) uri = e.uri;
  return uri && fileStillThere(uri) ? uri : undefined;
}

function getIconEntry(key: string): IconEntry {
  seedIcons();
  let entry = iconEntries.get(key);
  if (entry?.saved && !entry.checked) {
    entry.checked = true;
    if (entry.uri && !fileStillThere(entry.uri)) entry = undefined;
  }
  if (!entry) {
    const before = lastPicture(key);
    entry = before ? { uri: before, saved: true, checked: true } : {};
    iconEntries.set(key, entry);
  }
  return entry;
}

/** Icon images that have been drawn once this run (Fresco has them in memory). */
const loadedUris = new Set<string>();
/** Icon images that failed to load (they stop holding the first frame). */
const failedUris = new Set<string>();
/** Icons whose image failed to load ask native again (a few times per key). */
const retries = iconRetry();
/** Icons on screen still waiting for their URI or their image. */
const pendingIcons = new Set<object>();
const settledWaiters = new Set<() => void>();

function setIconPending(token: object, pending: boolean) {
  if (pending) pendingIcons.add(token);
  else if (pendingIcons.delete(token) && pendingIcons.size === 0) {
    for (const w of [...settledWaiters]) w();
  }
}

/**
 * Calls `cb` once every icon on screen that holds the first frame has its
 * image (checked after the next frame, so icons that just mounted count).
 * Returns a cancel function.
 */
export function whenIconsSettled(cb: () => void): () => void {
  let done = false;
  const fire = () => {
    if (done) return;
    done = true;
    settledWaiters.delete(fire);
    cb();
  };
  const raf = requestAnimationFrame(() => {
    if (pendingIcons.size === 0) fire();
    else settledWaiters.add(fire);
  });
  return () => {
    done = true;
    cancelAnimationFrame(raf);
    settledWaiters.delete(fire);
  };
}

/** How many icons on screen are still loading (for the first-frame log line). */
export function iconsPending(): number {
  return pendingIcons.size;
}

/** Milliseconds since this process started, or null on builds without it. */
export function sinceProcessStartMs(): number | null {
  try {
    const ms = HatchLauncher?.sinceProcessStart?.();
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

/** The icon image for a launcher item: a cached file URI, or null while loading or when there is none. */
export function useIconUri(item: LauncherItem, look: IconLook = {}): string | null {
  return useIconState(item, look).uri;
}

/**
 * The icon URI, whether the lookup has finished (false while native is still
 * making it), and `retry(uri)` for an image that failed to load: forgets that
 * URI and asks native again, which makes the file again if it is gone.
 */
function useIconState(item: LauncherItem, look: IconLook = {}): { uri: string | null; fetched: boolean; retry: (bad: string) => void } {
  const t = useTheme();
  const size = look.size ?? tokens.home.iconSize;
  const shape = look.shape ?? 'system';
  const pack = look.pack ?? null;
  const themed = look.themed ? `themed:${t.colors.primaryContainer}:${t.colors.onPrimaryContainer}` : 'plain';
  const key = itemIconKey(item, { size, shape, themed: !!look.themed, pack }, themed);
  const retry = React.useCallback(
    (bad: string) => {
      if (iconEntries.get(key)?.uri !== bad || !retries.take(key)) return;
      // A fresh entry: the lookup effect below runs again for it.
      iconEntries.set(key, {});
      iconListeners.get(key)?.forEach((listener) => listener());
    },
    [key]
  );
  const subscribe = React.useCallback((listener: () => void) => {
    hookIconEvents();
    const listeners = iconListeners.get(key) ?? new Set<() => void>();
    listeners.add(listener);
    iconListeners.set(key, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) iconListeners.delete(key);
    };
  }, [key]);
  const getSnapshot = React.useCallback(() => getIconEntry(key), [key]);
  const entry = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  React.useEffect(() => {
    // Known this run: nothing to do. Known from last run: check it quietly.
    if ((!entry.saved && entry.uri !== undefined) || entry.loading || iconEntries.get(key) !== entry) return;
    entry.loading = true;
    const done = (uri: string | null) => {
      // An app or palette change may have invalidated this request.
      if (iconEntries.get(key) !== entry) return;
      entry.saved = false;
      entry.loading = false;
      saveIcon(key, uri);
      if (entry.uri === uri) return;
      iconEntries.set(key, { uri });
      iconListeners.get(key)?.forEach((listener) => listener());
    };
    if (item.type === 'mini') {
      // The same generated icon Recents shows (DESIGN 8).
      try {
        if (runtime) runtime.appIconAsync(item.id, PixelRatio.getPixelSizeForLayoutSize(size)).then(done, () => done(null));
        else done(null);
      } catch {
        done(null);
      }
    } else if (item.type === 'shortcut') {
      done(item.icon ?? null);
    } else if (HatchLauncher) {
      HatchLauncher.icon(item.package, {
        activity: item.activity,
        user: item.user,
        size,
        shape,
        pack,
        themed: look.themed ? { background: t.colors.primaryContainer, foreground: t.colors.onPrimaryContainer } : null,
      }).then(done, () => done(null));
    } else done(null);
  }, [key, entry]); // eslint-disable-line react-hooks/exhaustive-deps

  return { uri: entry.uri ?? null, fetched: entry.uri !== undefined, retry };
}

/** The icon under the finger, measured when it went down: an app opens out of it, not out of its cell. */
let touchedIcon: { key: string; rect: Rect } | null = null;

/** Launches an item the standard way, growing it out of its icon (or `rect`, where the icon is not known). */
export function launchItem(item: LauncherItem, cell?: Rect | null): boolean {
  if (!HatchLauncher) return false;
  noteUsed(item.key);
  const rect = touchedIcon?.key === item.key ? touchedIcon.rect : cell;
  switch (item.type) {
    case 'app':
      // A changed Android app (its copy) opened: its ready or needs mark goes, as for Hatch apps.
      statusOpened(statusIdOf(item));
      return HatchLauncher.launch(item.package, { activity: item.activity, user: item.user, rect: rect ?? null });
    case 'mini':
      return HatchLauncher.launchMiniApp(item.id, { name: item.label, color: item.color ?? undefined, rect: rect ?? null });
    case 'shortcut':
      return HatchLauncher.launchShortcut(item.package, item.shortcutId, { user: item.user, rect: rect ?? null });
  }
}

/** Notification count for an Android app item ("pkg", or "pkg@user" for work apps). */
export function dotKey(item: LauncherItem): string | null {
  if (item.type !== 'app') return null;
  return item.work && item.user != null ? `${item.package}@${item.user}` : item.package;
}

/** 8 dp `tertiary` dot on the icon's top right edge, ringed in `surface` so it shows on any icon; a small count when `count` is shown. */
export function NotificationDot({ count, showCount = false, style }: { count?: number; showCount?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  if (!count) return null;
  const size = tokens.home.dotSize;
  if (showCount) {
    return (
      <View style={[styles.dotCount, { backgroundColor: t.colors.tertiary, borderRadius: t.radius.full }, style]}>
        <Text variant="small" style={{ color: t.colors.onTertiary, fontSize: 10, lineHeight: 14 }}>
          {count > 99 ? '99+' : String(count)}
        </Text>
      </View>
    );
  }
  const box = size + 2 * DOT_RING;
  return <View style={[{ width: box, height: box, borderRadius: box / 2, borderWidth: DOT_RING, borderColor: t.colors.surface, backgroundColor: t.colors.tertiary }, style]} />;
}

/** The dot's ring, dp. */
const DOT_RING = 2;

function MadeBadge({ size }: { size: number }) {
  const t = useTheme();
  const b = tokens.home.badgeSize;
  return (
    <View
      accessibilityLabel="Made with Hatch"
      style={{
        position: 'absolute',
        right: -2,
        bottom: -2,
        width: b,
        height: b,
        borderRadius: b / 2,
        backgroundColor: t.colors.primaryContainer,
        borderWidth: 2,
        borderColor: t.colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: t.colors.onPrimaryContainer }} />
    </View>
  );
}

/** How to draw straight on the wallpaper. `dark`: the wallpaper is pale, so ink is dark. */
export type WallpaperInk = { dark: boolean; color: string; /** For text: the colour, and a soft shadow under white. */ text: TextStyle };
const LIGHT_INK: WallpaperInk = { dark: false, color: '#FFFFFF', text: { color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.65)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 } };
const DARK_INK: WallpaperInk = { dark: true, color: '#0B0B0D', text: { color: '#0B0B0D' } };
let ink: WallpaperInk | null = null;
const inkListeners = new Set<() => void>();
function readInk(): WallpaperInk {
  try {
    return HatchLauncher?.wallpaperColors()?.supportsDarkText ? DARK_INK : LIGHT_INK;
  } catch {
    return LIGHT_INK;
  }
}
const inkNow = () => (ink ??= readInk());
function onInk(listener: () => void) {
  if (inkListeners.size === 0 && !inkHooked) {
    inkHooked = true;
    HatchLauncher?.addListener('onColorsChanged', () => {
      const next = readInk();
      if (next === ink) return;
      ink = next;
      inkListeners.forEach((l) => l());
    });
  }
  inkListeners.add(listener);
  return () => void inkListeners.delete(listener);
}
let inkHooked = false;
/** Host side: what is inside does not stand on the wallpaper but on the sheet, in this ink. */
export const InkContext = React.createContext<WallpaperInk | null>(null);
/**
 * Ink for text and marks on the wallpaper: white, or dark when Android says the wallpaper is pale enough. Live. On the sheet: the sheet's ink.
 * `part`: where the words stand on the screen, dp. Then it is measured on the picture behind them, with just enough
 * shade under the words for 4.5:1.
 */
export function useWallpaperInk(part?: Rect): WallpaperInk {
  const wall = React.useSyncExternalStore(onInk, inkNow, inkNow);
  const measured = useMeasuredInk();
  const here = React.useMemo(() => (part && measured ? measured([part])[0] : null), [measured, part?.x, part?.y, part?.width, part?.height]); // eslint-disable-line react-hooks/exhaustive-deps
  return React.useContext(InkContext) ?? here ?? wall;
}
/** One ink for a row of names, so neighbours match, and the shade each of them needs. */
export type InkOf = (names: Rect[]) => WallpaperInk[];
let inkOf: InkOf | null = null;
const inkOfListeners = new Set<() => void>();
/** Host side: who can measure the wallpaper (app/src/sheet/over/ink.ts). Null: nobody, and Android's word counts. */
export function setInkOf(next: InkOf | null) {
  inkOf = next;
  inkOfListeners.forEach((l) => l());
}
const useMeasuredInk = () => React.useSyncExternalStore((l) => (inkOfListeners.add(l), () => void inkOfListeners.delete(l)), () => inkOf);

/** Icon names: tight, since they sit in a narrow column, and the colour of where they are. */
function labelStyle(labelColor: string | undefined, on: WallpaperInk, lines: number): TextStyle {
  return {
    letterSpacing: 0,
    // Names of one and two lines keep their icons level.
    ...(lines > 1 ? { minHeight: lines * tokens.type.small.lineHeight * PixelRatio.getFontScale() } : null),
    ...(labelColor ? { color: labelColor } : on.text),
  };
}
/** A name wraps between words, never inside one: a single long word is cut instead. */
/** With larger text a single long word shrinks back a little before it is cut. */
const fitWord = (name: string) => (PixelRatio.getFontScale() > 1 && !/\s/.test(name.trim()) ? { adjustsFontSizeToFit: true, minimumFontScale: 0.75 } : null);
const linesFor = (name: string, lines: number) => (/\s/.test(name.trim()) ? lines : 1);

export type AppIconProps = {
  item: LauncherItem;
  look?: IconLook;
  /** Show the name under the icon (default true). */
  label?: boolean;
  /** Label colour; default is the wallpaper's ink (useWallpaperInk). */
  labelColor?: string;
  /** Lines the name may take (default 1; 2 suits large text where there is room). */
  labelLines?: 1 | 2;
  /** dp between the icon and its name (default 4), and how wide the name may be. */
  labelGap?: number;
  labelWidth?: number;
  /** Notification count: a dot when > 0. */
  dot?: number;
  showDotCount?: boolean;
  /** Mini-app badge (default: on for mini-apps). */
  badge?: boolean;
  /** Pressed look (scale 0.96), set by the cell that owns the touch. */
  pressed?: boolean;
  /** Lifted look while dragging (scale 1.1). */
  lifted?: boolean;
  /** Home waits for this icon's image before its first frame (default true; off for the hidden drawer). */
  holdsFirstFrame?: boolean;
  /** When set, AppIcon handles its own taps (standalone use). */
  onPress?: (rect: Rect) => void;
  onLongPress?: (rect: Rect) => void;
  style?: ViewStyle;
};

/** A 56 dp icon in the system shape with a one-line label, a dot and the mini-app badge. */
export const AppIcon = React.memo(function AppIcon(props: AppIconProps) {
  const { onPress, onLongPress } = props;
  const ref = React.useRef<ViewRef>(null);
  const [down, setDown] = React.useState(false);
  if (!onPress && !onLongPress) return <IconBody {...props} innerRef={ref} />;
  const rectThen = (fn?: (r: Rect) => void) => () => measure(ref.current, (r) => fn?.(r));
  return (
    <Pressable
      onPress={rectThen(onPress)}
      onLongPress={rectThen(onLongPress)}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      delayLongPress={LONG_PRESS_MS}
    >
      <IconBody {...props} pressed={down || props.pressed} innerRef={ref} />
    </Pressable>
  );
});

/**
 * The "being made" ring (INTERACTION 4.8 step 3): about 29 dots of 2.5 dp
 * `primary`, 7 dp outside the icon, turning once every 14 s. On 'ready' they
 * close into a solid ring over `long`, which then fades over `medium`. The
 * dots are drawn once; only the rotation and opacities animate, on the UI thread.
 */
function MakingRing({ id, size }: { id: string; size: number }) {
  const t = useTheme();
  const made = useMaking(id);
  // home/ui.json status.working "none": no ring while Claude works.
  const state = useAppStatuses().look.working === 'none' ? null : made;
  const D = tokens.motion.duration;
  const emph = Easing.bezier(...tokens.motion.easing.emphasized);
  const r = size / 2 + 7;
  const box = 2 * (r + 3);
  const n = Math.max(12, Math.round((2 * Math.PI * r) / 7.6));
  const turn = useSharedValue(0);
  const dots = useSharedValue(0);
  const solid = useSharedValue(0);
  const shown = useSharedValue(0);
  const [mounted, setMounted] = React.useState(state !== null);

  React.useEffect(() => {
    if (state === 'making') {
      setMounted(true);
      cancelAnimation(turn);
      turn.value = 0;
      turn.value = withRepeat(withTiming(360, { duration: 14000, easing: Easing.linear }), -1, false);
      dots.value = withTiming(1, { duration: D.short });
      solid.value = 0;
      shown.value = withTiming(1, { duration: D.short });
    } else if (state === 'ready') {
      setMounted(true);
      shown.value = 1;
      dots.value = withTiming(0, { duration: D.long, easing: emph });
      solid.value = withTiming(1, { duration: D.long, easing: emph });
      // Then the solid ring fades out, and the state clears.
      shown.value = withDelay(D.long, withTiming(0, { duration: D.medium, easing: emph }));
      const id2 = setTimeout(() => {
        cancelAnimation(turn);
        if (getMaking(id) === 'ready') setMaking(id, null);
      }, D.long + D.medium + 50);
      return () => clearTimeout(id2);
    } else {
      cancelAnimation(turn);
      setMounted(false);
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const rot = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ rotate: `${turn.value}deg` }] }));
  const dotsStyle = useAnimatedStyle(() => ({ opacity: dots.value }));
  const solidStyle = useAnimatedStyle(() => ({ opacity: solid.value }));
  const points = React.useMemo(
    () => Array.from({ length: n }, (_, i) => ({ x: box / 2 + r * Math.cos((2 * Math.PI * i) / n), y: box / 2 + r * Math.sin((2 * Math.PI * i) / n) })),
    [n, r, box]
  );
  if (!mounted) return null;
  const at = { position: 'absolute' as const, left: size / 2 - box / 2, top: size / 2 - box / 2, width: box, height: box };
  return (
    <Reanimated.View pointerEvents="none" style={[at, rot]}>
      <Reanimated.View style={[StyleSheet.absoluteFill, dotsStyle]}>
        <Canvas style={{ width: box, height: box }}>
          <Points points={points} mode="points" color={t.colors.primary} style="stroke" strokeWidth={2.5} strokeCap="round" />
        </Canvas>
      </Reanimated.View>
      <Reanimated.View style={[StyleSheet.absoluteFill, solidStyle]}>
        <View style={{ position: 'absolute', left: 3 - 1.25, top: 3 - 1.25, width: 2 * r + 2.5, height: 2 * r + 2.5, borderRadius: r + 1.25, borderWidth: 2.5, borderColor: t.colors.primary }} />
      </Reanimated.View>
    </Reanimated.View>
  );
}

/**
 * Ready, or needs you, until the app is opened once (home/ui.json status.ready):
 * "dot" a 10 dp dot at the icon's top left (`primary`, or `attention` for
 * needs you) with a 2 dp `surface` ring, like the mini-app badge; "ring" a
 * 2 dp ring 5 dp outside the icon. It fades in after the "being made" ring
 * has closed (`long`), over `medium`. Never red.
 */
function StatusMark({ id, size }: { id: string; size: number }) {
  const t = useTheme();
  const st = useAppStatus(id);
  const { look } = useAppStatuses();
  const D = tokens.motion.duration;
  const on = !!st && st.state !== 'working' && look.ready !== 'none';
  const shown = useSharedValue(0);
  React.useEffect(() => {
    shown.value = on ? withDelay(D.long, withTiming(1, { duration: D.medium, easing: Easing.bezier(...tokens.motion.easing.emphasized) })) : 0;
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const fade = useAnimatedStyle(() => ({ opacity: shown.value }));
  if (!on) return null;
  const color = st!.state === 'needs' ? t.colors.attention : t.colors.primary;
  if (look.ready === 'ring') {
    const box = size + 10;
    return (
      <Reanimated.View
        pointerEvents="none"
        style={[{ position: 'absolute', left: -5, top: -5, width: box, height: box, borderRadius: box / 2, borderWidth: 2, borderColor: color }, fade]}
      />
    );
  }
  const d = tokens.home.readyDotSize;
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: (56 - size) / 2 - 1, top: -1, width: d, height: d, borderRadius: d / 2, backgroundColor: color, borderWidth: 2, borderColor: t.colors.surface }, fade]}
    />
  );
}

const BORN_FRESH_MS = 2000;

/** Icons on home (its pages and its dock) follow the size being chosen in settings. */
const OnHome = React.createContext(false);
const useSizing = () => {
  const one = useSharedValue(1);
  return React.useContext(OnHome) ? iconSizing() : one;
};

function IconBody({ item, look, label = true, labelColor, labelLines = 1, labelGap = tokens.home.labelGap, labelWidth, dot, showDotCount, badge, pressed, lifted, holdsFirstFrame = true, style, innerRef }: AppIconProps & { innerRef: React.RefObject<ViewRef | null> }) {
  const t = useTheme();
  const size = look?.size ?? tokens.home.iconSize;
  const on = useWallpaperInk();
  const { uri, fetched, retry } = useIconState(item, look);

  // First full frame: this icon is pending until its URI is known and its image is drawn.
  const [, imageDrawn] = React.useReducer((x: number) => x + 1, 0);
  const token = React.useRef({}).current;
  const pending = holdsFirstFrame && (!fetched || (uri != null && !loadedUris.has(uri) && !failedUris.has(uri)));
  React.useEffect(() => setIconPending(token, pending), [token, pending]);
  React.useEffect(() => () => setIconPending(token, false), [token]);
  const onImage = React.useCallback(() => {
    if (!uri || loadedUris.has(uri)) return;
    loadedUris.add(uri);
    imageDrawn();
  }, [uri]);
  // The file behind the URI is gone or unreadable: no longer holds the first
  // frame, and is fetched again; the fallback stays under it meanwhile.
  const [, imageFailed] = React.useReducer((x: number) => x + 1, 0);
  const onImageError = React.useCallback(() => {
    if (uri) failedUris.add(uri);
    imageFailed();
    if (uri) retry(uri);
  }, [uri, retry]);
  const ref = innerRef;
  const imageRef = React.useRef<ViewRef>(null);
  // The Hatch dot: mini-apps, and app copies changed with Hatch.
  const showBadge = badge ?? (item.type === 'mini' || (item.type === 'app' && item.edited === true));
  const dim = (item.type === 'app' && item.suspended) || (item.type === 'mini' && item.ready === false);
  const miniId = item.type === 'mini' ? item.id : null;
  // Mini-apps by id; Android apps by "android:<original>" while Hatch changes them (hatchd androidTurns.mjs).
  const statusId = statusIdOf(item);
  const makingState = useMaking(statusId);
  const status = useAppStatus(statusId);
  const bornAt = useBorn(miniId);

  // Press feedback and drag lift (1.1) on the spatialFast spring, on the UI thread.
  const press = useSharedValue(1);
  const scale = lifted ? 1.1 : pressed ? tokens.motion.press.icon : 1;
  const lastScale = React.useRef(1);
  React.useEffect(() => {
    if (scale === lastScale.current) return;
    lastScale.current = scale;
    press.value = withSpring(scale, tokens.motion.spring.spatialFast);
    if (pressed) measure(imageRef.current, (r) => r.width > 0 && (touchedIcon = { key: item.key, rect: r }));
  }, [scale, press]); // eslint-disable-line react-hooks/exhaustive-deps

  // Born (INTERACTION 4.8 step 2): grows out of the landed drop.
  const grow = useSharedValue(1);
  const fade = useSharedValue(1);
  const labelFade = useSharedValue(1);
  React.useEffect(() => {
    if (!bornAt || Date.now() - bornAt > BORN_FRESH_MS) return;
    grow.value = 0;
    fade.value = 0;
    labelFade.value = 0;
    grow.value = withSpring(1, tokens.motion.spring.spatial);
    fade.value = withTiming(1, { duration: tokens.motion.duration.short });
    labelFade.value = withTiming(1, { duration: tokens.motion.duration.medium, easing: Easing.bezier(...tokens.motion.easing.emphasized) });
  }, [bornAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const bodyStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const sizing = useSizing();
  const imageStyle = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ scale: grow.value * sizing.value }] }));
  const labelAnim = useAnimatedStyle(() => ({ opacity: labelFade.value, transform: [{ translateY: ((sizing.value - 1) * size) / 2 }] }), [size]);

  // Where a mini-app's icon is, for the bar's drop flight (only while on screen).
  const measureRect = React.useCallback(() => {
    if (!miniId || !imageRef.current) return;
    imageRef.current.measureInWindow((x, y, w, h) => {
      const { width, height } = Dimensions.get('window');
      const on = w > 0 && x >= 0 && x + w <= width + 1 && y >= 0 && y + h <= height + 1;
      registerIconRect(miniId, on ? { x, y, width: w, height: h } : null);
    });
  }, [miniId]);
  React.useEffect(() => {
    if (!miniId) return;
    const off = onRemeasure(measureRect);
    return () => {
      off();
      if (iconRect(miniId)) registerIconRect(miniId, null);
    };
  }, [miniId, measureRect]);

  // Never blank (phone 2026-12-11): the fallback is drawn until the picture has
  // loaded, and stays when it cannot load, so a slow or missing file shows the tile.
  let fallback: React.ReactNode;
  if (item.type === 'mini') {
    // Until the generated icon arrives: the same letter tile (DESIGN 8).
    const base = item.color ?? tokens.seed;
    const bg = toneOf(base, t.dark ? tokens.icon.darkBgTone : tokens.icon.lightBgTone);
    const fg = toneOf(base, t.dark ? tokens.icon.darkFgTone : tokens.icon.lightFgTone);
    fallback = (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: fg, fontSize: size * tokens.icon.letterScale * 1.4, fontWeight: tokens.icon.letterWeight }}>
          {item.label.trim().charAt(0).toUpperCase()}
        </Text>
      </View>
    );
  } else fallback = <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.colors.surfaceContainerHigh, opacity: 0.6 }} />;
  const face = iconFace(uri, uri != null && loadedUris.has(uri));
  const image = (
    <>
      {face.fallback ? fallback : null}
      {face.image ? (
        <Image source={{ uri: uri! }} style={[{ width: size, height: size }, face.fallback && styles.over]} fadeDuration={0} onLoad={onImage} onError={onImageError} />
      ) : null}
    </>
  );

  return (
    <Reanimated.View
      ref={ref}
      collapsable={false}
      style={[styles.icon, { opacity: dim && makingState !== 'making' ? 0.5 : 1 }, style, bodyStyle]}
      accessibilityRole="button"
      accessibilityLabel={
        makingState === 'making' || status?.state === 'working'
          ? `${item.label}, ${status && !status.isNew ? 'being changed' /* home.a11y.changing */ : 'being made' /* home.a11y.making */}`
          : status?.state === 'ready'
            ? `${item.label}, ready` /* home.a11y.ready */
            : status?.state === 'needs'
              ? `${item.label}, needs you` /* home.a11y.needs */
              : item.label
      }
    >
      <View ref={imageRef} collapsable={false} style={{ width: size, height: size }} onLayout={measureRect}>
        {statusId ? <MakingRing id={statusId} size={size} /> : null}
        <Reanimated.View style={imageStyle}>
          {image}
          <NotificationDot count={dot} showCount={showDotCount} style={{ position: 'absolute', top: 0, right: 0 }} />
          {showBadge ? <MadeBadge size={size} /> : null}
          {statusId ? <StatusMark id={statusId} size={size} /> : null}
        </Reanimated.View>
      </View>
      {label ? (
        <Reanimated.Text
          numberOfLines={linesFor(item.label, labelLines)}
          {...fitWord(item.label)}
          style={[t.type.small as TextStyle, styles.label, { marginTop: labelGap, maxWidth: labelWidth ?? size + tokens.home.labelOverhang }, labelStyle(labelColor, on, labelLines), labelAnim]}
        >
          {item.label}
        </Reanimated.Text>
      ) : null}
    </Reanimated.View>
  );
}

function measure(v: ViewRef | null, cb: (r: Rect) => void) {
  if (!v) return cb({ x: 0, y: 0, width: 0, height: 0 });
  v.measureInWindow((x, y, width, height) => cb({ x, y, width, height }));
}

// ---- the touch cell -----------------------------------------------------

/**
 * Owns tap, long-press and drag for one item. A long-press calls onLongPress
 * (menus); moving after it starts a drag. Vertical swipes that are not drags
 * go to onSwipe, so swiping up on an icon opens the drawer too.
 */
export function ItemCell<T>({
  item,
  handlers,
  children,
  style,
  onLifted,
}: {
  item: T;
  handlers: ItemHandlers<T>;
  children: (state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  onLifted?: (lifted: boolean) => void;
}) {
  const h = useHaptics();
  const ref = React.useRef<ViewRef>(null);
  const [pressed, setPressed] = React.useState(false);
  const [lifted, setLifted] = React.useState(false);
  const s = React.useRef({ x0: 0, y0: 0, t0: 0, dx: 0, dy: 0, long: false, drag: false, swipe: false, moved: false, rect: null as Rect | null, timer: null as ReturnType<typeof setTimeout> | null });
  const hRef = React.useRef(handlers);
  hRef.current = handlers;
  const vel = React.useRef(velocityTracker()).current;

  const clear = () => {
    if (s.current.timer) clearTimeout(s.current.timer);
    s.current.timer = null;
  };
  const lift = (v: boolean) => {
    setLifted(v);
    onLifted?.(v);
  };

  return (
    <View
      ref={ref}
      collapsable={false}
      style={style}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => !s.current.long && !s.current.swipe}
      onResponderGrant={(e: GestureResponderEvent) => {
        const st = s.current;
        st.x0 = e.nativeEvent.pageX;
        st.y0 = e.nativeEvent.pageY;
        st.t0 = Date.now();
        st.long = st.drag = st.swipe = st.moved = false;
        st.dx = st.dy = 0;
        vel.reset(e);
        setPressed(true);
        measure(ref.current, (r) => (st.rect = r));
        clear();
        st.timer = setTimeout(() => {
          st.long = true;
          setPressed(false);
          h.hold();
          const rect = st.rect ?? { x: st.x0, y: st.y0, width: 0, height: 0 };
          const { onDragStart } = hRef.current;
          // The press goes on: moved, it drags. HoldDrag follows it on the UI thread where there is one.
          if (onDragStart)
            holdBegan({ x: st.x0 + st.dx, y: st.y0 + st.dy }, {
              // HoldDrag has the finger now: this press is over, and it is not a tap.
              start: (at) => ((st.long = false), (st.moved = true), lift(true), hRef.current.onDragStart?.(item, at, rect)),
              move: (at) => hRef.current.onDragMove?.(item, at),
              end: (at) => (lift(false), h.drop(), hRef.current.onDragEnd?.(item, at)),
              cancel: () => (lift(false), hRef.current.onDragCancel?.(item)),
            });
          hRef.current.onLongPress?.(item, rect);
        }, LONG_PRESS_MS);
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        const st = s.current;
        const x = e.nativeEvent.pageX;
        const y = e.nativeEvent.pageY;
        const dx = x - st.x0;
        const dy = y - st.y0;
        const far = Math.abs(dx) > SLOP || Math.abs(dy) > SLOP;
        vel.add(e);
        if (holdTaken()) return;
        if (st.drag) {
          fingerAt({ x, y });
          return hRef.current.onDragMove?.(item, { x, y });
        }
        if (!st.long) {
          st.dx = dx;
          st.dy = dy;
        }
        if (st.long && Math.hypot(dx - st.dx, dy - st.dy) > DRAG_SLOP && hRef.current.onDragStart) {
          fingerAt({ x, y });
          st.drag = true;
          lift(true);
          hRef.current.onDragStart(item, { x, y }, st.rect ?? { x: st.x0, y: st.y0, width: 0, height: 0 });
          return;
        }
        if (!st.long && far) {
          st.moved = true;
          clear();
          setPressed(false);
          if (Math.abs(dy) > Math.abs(dx) && homeSwipe(hRef.current.onSwipe)) st.swipe = true;
        }
        if (st.swipe) {
          st.dy = dy;
          hRef.current.onSwipe?.('move', dy, vel.velocity());
        }
      }}
      onResponderRelease={(e: GestureResponderEvent) => {
        const st = s.current;
        clear();
        setPressed(false);
        const x = e.nativeEvent.pageX;
        const y = e.nativeEvent.pageY;
        // A release far from the press is never a tap, even when no move reached JS
        // (S23 build 248: fast swipes right after home restarted opened the icon they started on).
        if (!st.long && !st.moved && (Math.abs(x - st.x0) > SLOP || Math.abs(y - st.y0) > SLOP)) {
          st.moved = true;
          if (Math.abs(y - st.y0) > Math.abs(x - st.x0) && homeSwipe(hRef.current.onSwipe)) st.swipe = true;
        }
        if (st.long && !holdTaken()) holdOver();
        if (st.drag) {
          lift(false);
          h.drop();
          hRef.current.onDragEnd?.(item, { x, y });
        } else if (st.swipe) {
          vel.add(e);
          hRef.current.onSwipe?.('end', y - st.y0, vel.velocity());
        } else if (!st.long && !st.moved) {
          hRef.current.onPress?.(item, st.rect ?? { x, y, width: 0, height: 0 });
        }
        st.long = st.drag = st.swipe = false;
      }}
      onResponderTerminate={() => {
        const st = s.current;
        clear();
        setPressed(false);
        if (st.drag) {
          holdOver();
          lift(false);
          hRef.current.onDragCancel?.(item);
        } else if (st.swipe) hRef.current.onSwipe?.('end', st.dy, vel.velocity());
        st.long = st.drag = st.swipe = false;
      }}
    >
      {children({ pressed, lifted })}
    </View>
  );
}

// ---- grid ---------------------------------------------------------------

export type GridEntry = { key: string; x: number; y: number; w?: number; h?: number };

export type AppGridHandle = {
  /** Scrolls to a page. */
  goTo(page: number, animated?: boolean): void;
  /** The cell under a screen point, or null when outside the grid. */
  cellAt(at: Point): { page: number; x: number; y: number } | null;
  /** The middle of the icon in a cell, on the screen while its page is shown. */
  middleOf(cell: { x: number; y: number }): Point;
  page(): number;
};

export type AppGridProps<T extends GridEntry> = {
  pages: T[][];
  columns?: number;
  rows?: number;
  renderItem: (item: T, cell: { width: number; height: number }, state: { pressed: boolean; lifted: boolean; into?: boolean }) => React.ReactNode;
  handlers?: ItemHandlers<T>;
  /** Drawn above the cells on the first page (At a Glance). Height in dp. */
  header?: React.ReactNode;
  headerHeight?: number;
  /** Swiping pages; turn off while dragging. */
  scrollEnabled?: boolean;
  onPageChange?: (page: number) => void;
  /** 0..1 across all pages, for wallpaper scrolling. */
  onScrollProgress?: (x: number, pages: number) => void;
  /** Empty space. */
  onEmptyLongPress?: (at: Point) => void;
  onEmptyDoubleTap?: () => void;
  onSwipe?: (phase: 'move' | 'end', dy: number, vy: number) => void;
  /** Item key being dragged: drawn faded in place. */
  draggingKey?: string | null;
  /** The icon another one is held over: it opens to take it in. */
  intoKey?: string | null;
  /** dp free at both sides, and the height of a row: rows then stand at the bottom, near the thumb. Without them the grid fills its place. */
  side?: number;
  rowHeight?: number;
  showDots?: boolean;
  style?: ViewStyle;
};

/** Background touch on empty space: long-press, double tap, vertical swipes. */
function useEmptySpace(props: { onLongPress?: (at: Point) => void; onDoubleTap?: () => void; onSwipe?: (phase: 'move' | 'end', dy: number, vy: number) => void }) {
  const p = React.useRef(props);
  p.current = props;
  const st = React.useRef({ x0: 0, y0: 0, t0: 0, dy: 0, swipe: false, moved: false, lastTap: 0, timer: null as ReturnType<typeof setTimeout> | null });
  const vel = React.useRef(velocityTracker()).current;
  const clear = () => {
    if (st.current.timer) clearTimeout(st.current.timer);
    st.current.timer = null;
  };
  return {
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => !st.current.swipe,
    onResponderGrant: (e: GestureResponderEvent) => {
      const s = st.current;
      s.x0 = e.nativeEvent.pageX;
      s.y0 = e.nativeEvent.pageY;
      s.t0 = Date.now();
      s.swipe = s.moved = false;
      s.dy = 0;
      vel.reset(e);
      clear();
      const at = { x: s.x0, y: s.y0 };
      s.timer = setTimeout(() => {
        s.moved = true; // a long-press is not a tap
        p.current.onLongPress?.(at);
      }, HOLD_WALLPAPER_MS);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const s = st.current;
      const dx = e.nativeEvent.pageX - s.x0;
      const dy = e.nativeEvent.pageY - s.y0;
      vel.add(e);
      if (!s.moved && (Math.abs(dx) > SLOP || Math.abs(dy) > SLOP)) {
        s.moved = true;
        clear();
        if (Math.abs(dy) > Math.abs(dx)) s.swipe = true;
      }
      if (s.swipe) {
        s.dy = dy;
        p.current.onSwipe?.('move', dy, vel.velocity());
      }
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const s = st.current;
      clear();
      if (s.swipe) {
        const dy = e.nativeEvent.pageY - s.y0;
        vel.add(e);
        p.current.onSwipe?.('end', dy, vel.velocity());
      } else if (!s.moved) {
        const now = Date.now();
        if (now - s.lastTap < 300) {
          s.lastTap = 0;
          p.current.onDoubleTap?.();
        } else s.lastTap = now;
      }
      s.swipe = false;
    },
    onResponderTerminate: () => {
      const s = st.current;
      clear();
      if (s.swipe) p.current.onSwipe?.('end', s.dy, vel.velocity());
      s.swipe = false;
    },
  };
}

/**
 * Vertical swipes from anywhere inside a View (spread the result on it): gaps,
 * page dots, the dock, buttons and icons that are not being long-pressed
 * (swipeArea.ts). Home puts it on its whole surface for the drawer.
 */
export function useSwipeArea(onSwipe?: SwipeHandler) {
  const ref = React.useRef(onSwipe);
  ref.current = onSwipe;
  useHomeSwipe(ref);
  return React.useMemo(() => {
    const { swiping: _swiping, ...props } = swipeArea(() => homeSwipe(ref.current));
    return props;
  }, []);
}

function AppGridInner<T extends GridEntry>(props: AppGridProps<T>, ref: React.Ref<AppGridHandle>) {
  const t = useTheme();
  const columns = props.columns ?? tokens.home.columns;
  const rows = props.rows ?? tokens.home.rows;
  const { width: winW } = useWindowDimensions();
  const [size, setSize] = React.useState({ width: winW, height: 0 });
  const [page, setPage] = React.useState(0);
  const pageRef = React.useRef(0);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const origin = React.useRef({ x: 0, y: 0 });
  const box = React.useRef<ViewRef>(null);
  const headerH = props.header ? props.headerHeight ?? 0 : 0;
  const near = props.rowHeight !== undefined;
  const side = props.side ?? 0;
  // Standing at the bottom: the dots have more room around them, and a row is never higher than asked.
  const dotsH = props.showDots === false ? 0 : near ? 24 : 20;
  const foot = near ? 15 : 0;
  const cellW = (size.width - 2 * side) / columns;
  const cellH = Math.max(0, near ? Math.min(props.rowHeight as number, (size.height - dotsH - foot) / rows) : (size.height - dotsH) / rows);
  const top0 = near ? size.height - dotsH - foot - rows * cellH : 0;
  const pageCount = Math.max(1, props.pages.length);
  const empty = useEmptySpace({ onLongPress: props.onEmptyLongPress, onDoubleTap: props.onEmptyDoubleTap, onSwipe: (phase, dy, vy) => homeSwipe(props.onSwipe)?.(phase, dy, vy) });
  const swiped = React.useRef(props.onSwipe);
  swiped.current = props.onSwipe;
  useHomeSwipe(swiped);
  const haptics = useHaptics();

  const quiet = homeQuiet();
  const dotsStyle = useAnimatedStyle(() => ({ opacity: 1 - quiet.value }));
  const onLayout = (e: LayoutChangeEvent) => {
    setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height });
    box.current?.measureInWindow((x, y) => {
      // Where it stands, also when it is measured under settings, which move home up.
      origin.current = { x, y: y + homeUp() };
      setWhere(y + homeUp());
    });
  };

  React.useImperativeHandle(ref, () => ({
    goTo(p: number, animated = true) {
      const target = Math.max(0, Math.min(pageCount - 1, p));
      scroll.current?.scrollTo({ x: target * size.width, y: 0, animated });
      pageRef.current = target;
      setPage(target);
      props.onPageChange?.(target);
    },
    cellAt(at: Point) {
      const lx = at.x - origin.current.x;
      const ly = at.y - origin.current.y;
      if (lx < 0 || ly < 0 || lx > size.width || ly > size.height - dotsH) return null;
      const top = pageRef.current === 0 ? headerH : 0;
      if (ly < top) return null;
      if (ly < top0 - cellH / 2) return null;
      const x = Math.max(0, Math.min(columns - 1, Math.floor((lx - side) / cellW)));
      const y = Math.max(0, Math.min(rows - 1, Math.floor((ly - top0) / cellH)));
      // The header takes the top rows of page 1.
      return { page: pageRef.current, x, y };
    },
    middleOf: (cell) => ({ x: origin.current.x + side + (cell.x + 0.5) * cellW, y: origin.current.y + top0 + (cell.y + 0.5) * cellH }),
    page: () => pageRef.current,
  }));

  // Also said without a scroll: at the start, and when a page comes or goes.
  const progress = (x: number) => {
    if (props.onScrollProgress && size.width > 0) props.onScrollProgress(pageCount > 1 ? x / (size.width * (pageCount - 1)) : 0, pageCount);
  };
  React.useEffect(() => progress(Math.min(pageRef.current, pageCount - 1) * size.width), [pageCount, size.width]); // eslint-disable-line react-hooks/exhaustive-deps
  // The ink of every name, measured on the picture behind its row.
  const measured = useMeasuredInk();
  const [where, setWhere] = React.useState(0);
  const inks = React.useMemo(() => {
    if (!measured || !near || cellH <= 0) return null;
    return props.pages.map((items) => {
      const out = new Map<string, WallpaperInk>();
      for (let r = 0; r < rows; r++) {
        const row = items.filter((i) => i.y === r && (i.h ?? 1) === 1 && (i.w ?? 1) === 1);
        if (!row.length) continue;
        const y = where + top0 + (r + 0.5) * cellH;
        const got = measured(row.map((i) => ({ x: side + i.x * cellW, y: y + 34, width: cellW, height: 24 })));
        row.forEach((i, n) => out.set(i.key, got[n]));
      }
      return out;
    });
  }, [measured, near, props.pages, rows, cellW, cellH, top0, side, where]);
  const dotInk = useWallpaperInk(near ? { x: size.width / 2 - 16, y: where + size.height - 20, width: 32, height: 16 } : undefined);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    progress(x);
    const p = Math.round(x / Math.max(1, size.width));
    if (p !== pageRef.current) {
      pageRef.current = p;
      setPage(p);
      props.onPageChange?.(p);
      // Page snap: a light tick (LAUNCHER_FEATURES 7, Haptics).
      haptics.toggle();
    }
  };

  return (
    <View ref={box} collapsable={false} style={[styles.fill, props.style]} onLayout={onLayout}>
      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        scrollEnabled={props.scrollEnabled !== false}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        onMomentumScrollEnd={requestRemeasure}
        onLayout={() => setTimeout(requestRemeasure, 0)}
        scrollEventThrottle={16}
        style={styles.fill}
      >
        {Array.from({ length: pageCount }, (_, pi) => {
          const items = props.pages[pi] ?? [];
          return (
            <View key={pi} style={{ width: size.width, height: size.height - dotsH }} {...empty}>
              {pi === 0 && props.header ? <View style={{ height: headerH }}>{props.header}</View> : null}
              {/* No cells until the grid has its size: a zero height would stack every row at the top. */}
              {cellH <= 0 ? null : items.map((item) => {
                const w = item.w ?? 1;
                const h = item.h ?? 1;
                const cell = { width: cellW * w, height: cellH * h };
                return (
                  <GridCell key={item.key} id={item.key} x={side + item.x * cellW} y={top0 + item.y * cellH} cell={cell} faded={props.draggingKey === item.key} into={props.intoKey === item.key} ink={inks?.[pi]?.get(item.key) ?? null}>
                    <ItemCell item={item} handlers={props.handlers ?? {}} style={{ width: cell.width, height: cell.height, alignItems: 'center', justifyContent: near && h === 1 && w === 1 ? 'flex-start' : 'center' }}>
                      {(state) => props.renderItem(item, cell, props.intoKey === item.key ? { ...state, into: true } : state)}
                    </ItemCell>
                  </GridCell>
                );
              })}
            </View>
          );
        })}
      </ScrollView>
      {props.showDots === false ? null : (
        <Reanimated.View style={[styles.dots, { height: dotsH }, dotsStyle]} pointerEvents="none">
          {pageCount > 1
            ? Array.from({ length: pageCount }, (_, i) => (
                <View key={i} style={{ width: 6, height: 6, borderRadius: 3, marginHorizontal: near ? 3.5 : 4, backgroundColor: dotInk.color, opacity: i === page ? 1 : 0.42 }} />
              ))
            : null}
        </Reanimated.View>
      )}
    </View>
  );
}

/** One place of the grid. When its icon belongs somewhere else it goes there by itself; taken from home it stays empty. */
function GridCell({ id, x, y, cell, faded, into, ink, children }: { id: string; x: number; y: number; cell: { width: number; height: number }; faded: boolean; into: boolean; ink: WallpaperInk | null; children: React.ReactNode }) {
  const out = useIsOut(id);
  const px = useSharedValue(x);
  const py = useSharedValue(y);
  const open = useSharedValue(0);
  const was = React.useRef({ x, y, width: cell.width, height: cell.height, out });
  React.useLayoutEffect(() => {
    const w = was.current;
    // A new size of the grid, or an icon still in the hand: simply there.
    const jump = w.width !== cell.width || w.height !== cell.height || out;
    if (w.x !== x) px.value = jump ? x : withSpring(x, ROOM);
    if (w.y !== y) py.value = jump ? y : withSpring(y, ROOM);
    was.current = { x, y, width: cell.width, height: cell.height, out };
  }, [x, y, cell.width, cell.height, out]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (into || open.value) open.value = withSpring(into ? 1 : 0, OPENS);
  }, [into]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = useAnimatedStyle(() => ({ transform: [{ translateX: px.value }, { translateY: py.value }] }));
  const inside = useAnimatedStyle(() => {
    const i = Math.max(0, open.value);
    return { transform: [{ translateX: -14 * i }, { translateY: -14 * i }, { scale: 1 - 0.6 * i }] };
  });
  const ring = useAnimatedStyle(() => ({ opacity: Math.min(1, 2 * open.value), transform: [{ scale: 0.9 + 0.38 * open.value }] }));
  const body = <OnHome.Provider value>{id.startsWith('folder:') ? children : <Reanimated.View style={inside}>{children}</Reanimated.View>}</OnHome.Provider>;
  return (
    <Reanimated.View style={[{ position: 'absolute', left: 0, top: 0, width: cell.width, height: cell.height, opacity: out ? 0 : faded ? 0.25 : 1 }, at]}>
      <Reanimated.View pointerEvents="none" style={[styles.ring, { left: cell.width / 2 - 30, top: cell.height / 2 - 30 }, ring]} />
      {ink ? <InkContext.Provider value={ink}>{body}</InkContext.Provider> : body}
    </Reanimated.View>
  );
}
/** Others make room, and an icon opens to take one in (design/next/tokens.json motion). */
const ROOM = { mass: 1, stiffness: 273, damping: 26.5 };
const OPENS = { mass: 1, stiffness: 584, damping: 35.8 };

/** Pages of icons and widgets on a columns x rows grid, swiped left and right, with page dots. */
export const AppGrid = React.forwardRef(AppGridInner) as <T extends GridEntry>(
  props: AppGridProps<T> & { ref?: React.Ref<AppGridHandle> }
) => React.ReactElement;

// ---- dock ---------------------------------------------------------------

/** One row of favourite apps, no labels, no panel (Pixel style). Sits above the Hatch bar. */
export function Dock<T extends { key: string }>({
  items,
  slots = tokens.home.dockSlots,
  renderItem,
  handlers,
  background = false,
  style,
  onLayoutRect,
}: {
  items: T[];
  slots?: number;
  renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
  handlers?: ItemHandlers<T>;
  background?: boolean;
  style?: ViewStyle;
  /** The dock's window rect, for drop targets. */
  onLayoutRect?: (r: Rect) => void;
}) {
  const t = useTheme();
  const ref = React.useRef<ViewRef>(null);
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={() => measure(ref.current, (r) => onLayoutRect?.({ ...r, y: r.y + homeUp() }))}
      style={[
        styles.dock,
        background ? { backgroundColor: t.colors.surfaceContainer, borderRadius: t.radius.lg, opacity: 0.92 } : null,
        style,
      ]}
    >
      {items.slice(0, slots).map((item) => (
        <DockCell key={item.key} id={item.key}>
          <ItemCell item={item} handlers={handlers ?? {}} style={{ alignItems: 'center' }}>
            {(state) => renderItem(item, state)}
          </ItemCell>
        </DockCell>
      ))}
      {Array.from({ length: Math.max(0, slots - items.length) }, (_, i) => (
        <View key={`empty-${i}`} style={{ flex: 1 }} />
      ))}
    </View>
  );
}

/** A place in the dock, empty while its icon is in the hand. */
function DockCell({ id, children }: { id: string; children: React.ReactNode }) {
  return <View collapsable={false} style={{ flex: 1, opacity: useIsOut(id) ? 0 : 1 }}><OnHome.Provider value>{children}</OnHome.Provider></View>;
}

// ---- folder -------------------------------------------------------------

/** Closed folder: a 56 dp circle with up to 4 small previews. */
/** The folder under the last touch, and the one whose card is out: the card grows from that circle and goes back into it. */
type TouchedFolder = { icon: object; rect: Rect; size: number; look?: IconLook };
let touchedFolder: TouchedFolder | null = null;
let folderOut: object | null = null;
const folderOutSubs = new Set<() => void>();
const onFolderOut = (fn: () => void) => {
  folderOutSubs.add(fn);
  return () => void folderOutSubs.delete(fn);
};
function setFolderOut(icon: object | null) {
  folderOut = icon;
  folderOutSubs.forEach((fn) => fn());
}

/** What a closed folder shows: its first four icons, where an open one takes them from (app/src/sheet/over/place.ts). */
function FolderFace({ items, size, look }: { items: LauncherItem[]; size: number; look?: IconLook }) {
  const small = size * (17.5 / 60);
  const off = size * (10.5 / 60);
  return items.slice(0, 4).map((it, i) => (
    <View key={it.key} style={{ position: 'absolute', left: size / 2 + (i % 2 ? off : -off) - small / 2, top: size / 2 + (i < 2 ? -off : off) - small / 2 }}>
      <FolderPreview item={it} size={small} look={look} />
    </View>
  ));
}

export function FolderIcon({ items, name, look, label = true, labelLines = 1, labelGap = tokens.home.labelGap, labelWidth, clear, dot, pressed }: { items: LauncherItem[]; name: string; look?: IconLook; label?: boolean; labelLines?: 1 | 2; labelGap?: number; labelWidth?: number; /** See-through, as the glass it opens into. */ clear?: boolean; dot?: number; pressed?: boolean }) {
  const t = useTheme();
  const on = useWallpaperInk();
  const size = look?.size ?? tokens.home.iconSize;
  const press = useSharedValue(1);
  React.useEffect(() => {
    press.value = withSpring(pressed ? tokens.motion.press.icon : 1, tokens.motion.spring.spatialFast);
  }, [pressed, press]);
  const circle = React.useRef<ViewRef>(null);
  const me = React.useRef({}).current;
  const out = React.useSyncExternalStore(onFolderOut, () => folderOut === me);
  React.useEffect(() => {
    if (pressed) measure(circle.current, (rect) => rect.width > 0 && (touchedFolder = { icon: me, rect, size, look }));
  }, [pressed]); // eslint-disable-line react-hooks/exhaustive-deps
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const sizing = useSizing();
  const sized = useAnimatedStyle(() => ({ transform: [{ scale: sizing.value }] }));
  return (
    <Reanimated.View style={[styles.icon, pressStyle]} accessibilityRole="button" accessibilityLabel={name}>
      {/* Open, the card is this icon: its place stays empty until the card is back. */}
      <Reanimated.View style={sized}>
        <View ref={circle} collapsable={false} style={{ width: size, height: size, borderRadius: size / 2, opacity: out ? 0 : 1, ...(clear ? styles.tile : { backgroundColor: t.colors.surfaceContainerHigh }) }}>
          <FolderFace items={items} size={size} look={look} />
          <NotificationDot count={dot} style={{ position: 'absolute', top: 0, right: 0 }} />
        </View>
      </Reanimated.View>
      {label ? (
        <Text variant="small" numberOfLines={linesFor(name, labelLines)} {...fitWord(name)} style={[styles.label, { marginTop: labelGap, maxWidth: labelWidth ?? size + tokens.home.labelOverhang }, labelStyle(undefined, on, labelLines)]}>
          {name}
        </Text>
      ) : null}
    </Reanimated.View>
  );
}

function FolderPreview({ item, size, look }: { item: LauncherItem; size: number; look?: IconLook }) {
  const uri = useIconUri(item, { ...look, size: look?.size ?? tokens.home.iconSize });
  return uri ? <Image source={{ uri }} style={{ width: size, height: size }} fadeDuration={0} /> : <View style={{ width: size, height: size }} />;
}

/**
 * An open folder: a card (radius lg, surfaceContainerHigh) over a 32 % scrim,
 * 3 columns, editable name at the top. It is the folder's icon, grown.
 */
export function Folder<T extends LauncherItem>({
  open,
  name: nameNow,
  items: itemsNow,
  from: fromNow,
  onClose,
  onRename,
  renderItem,
  handlers,
  columns = 3,
}: {
  open: boolean;
  name: string;
  items: T[];
  /** The folder icon's rect, so the card grows from it. */
  from?: Rect | null;
  onClose: () => void;
  onRename?: (name: string) => void;
  renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
  handlers?: ItemHandlers<T>;
  columns?: number;
}) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  // While it closes it still shows what it held, until it is back in its icon.
  const held = React.useRef({ name: nameNow, items: itemsNow, from: fromNow });
  if (open) held.current = { name: nameNow, items: itemsNow, from: fromNow };
  const { name, items, from } = held.current;
  const [closing, setClosing] = React.useState(false);
  const [draft, setDraft] = React.useState(name);
  React.useEffect(() => setDraft(name), [name]);
  const cardW = Math.min(width - 2 * t.space.xl, 360);
  const cellW = cardW / columns;
  // One object all the way: the icon's own circle grows into the card, and shrinks back into it.
  const icon = React.useRef<TouchedFolder | null>(null);
  const [cardH, setCardH] = React.useState(0);
  const p = useSharedValue(0);
  const was = React.useRef(open);
  if (open && !was.current) {
    const c = touchedFolder?.rect;
    const here = c && from && c.x + c.width / 2 >= from.x && c.x + c.width / 2 <= from.x + from.width && c.y >= from.y - 1 && c.y <= from.y + from.height;
    icon.current = here ? touchedFolder : null;
  }
  const back = React.useCallback(() => {
    setFolderOut(null);
    setClosing(false);
  }, []);
  React.useEffect(() => {
    if (was.current && !open) setClosing(true);
    was.current = open;
    if (open) setFolderOut(icon.current?.icon ?? null);
  }, [open]);
  React.useEffect(() => {
    if (!cardH) return;
    p.value = withSpring(open ? 1 : 0, { ...(open ? tokens.motion.spring.settle : tokens.motion.spring.spatialFast), overshootClamping: true }, (finished) => {
      'worklet';
      if (finished && !open) scheduleOnRN(back);
    });
  }, [open, cardH, p, back]);
  React.useEffect(() => () => setFolderOut(null), []);
  const size = icon.current?.size ?? tokens.home.iconSize;
  const c = icon.current?.rect ?? { x: (from ? from.x + from.width / 2 : width / 2) - size / 2, y: (from ? from.y + from.height / 2 : height / 2) - size / 2, width: size, height: size };
  const corner = t.radius.lg;
  const card = useAnimatedStyle(() => {
    const v = p.value;
    const to = (a: number, b: number) => {
      'worklet';
      return a + (b - a) * v;
    };
    return { left: to(c.x, (width - cardW) / 2), top: to(c.y, (height - cardH) / 2), width: to(c.width, cardW), height: to(c.height, cardH), borderRadius: to(c.width / 2, corner) };
  }, [c.x, c.y, c.width, c.height, width, height, cardW, cardH, corner]);
  const face = useAnimatedStyle(() => ({ opacity: 1 - p.value / 0.35 }));
  const inside = useAnimatedStyle(() => {
    const v = p.value;
    return {
      opacity: (v - 0.15) / 0.35,
      transform: [{ translateX: (c.x + c.width / 2 - width / 2) * (1 - v) }, { translateY: (c.y + c.height / 2 - height / 2) * (1 - v) }, { scale: (c.width + (cardW - c.width) * v) / cardW }],
    };
  }, [c.x, c.y, c.width, c.height, width, height, cardW]);
  const dim = useAnimatedStyle(() => ({ opacity: 0.32 * p.value }));
  return (
    <Modal visible={open || closing || (was.current && !open)} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Reanimated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }, dim]}>
        <Pressable style={styles.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close folder" />
      </Reanimated.View>
      <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceContainerHigh }, cardH ? null : { opacity: 0 }, card]}>
        <Reanimated.View style={face}>
          <FolderFace items={items} size={size} look={icon.current?.look} />
        </Reanimated.View>
      </Reanimated.View>
      <View style={styles.center} pointerEvents="box-none">
        <Reanimated.View onLayout={(e) => setCardH(e.nativeEvent.layout.height)} style={[{ width: cardW, padding: t.space.lg }, inside]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onEndEditing={() => draft.trim() && draft !== name && onRename?.(draft.trim())}
            editable={!!onRename}
            style={[t.type.title as object, { color: t.colors.onSurface, textAlign: 'center', marginBottom: t.space.md, padding: 0 }]}
            accessibilityLabel="Folder name"
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {items.map((item) => (
              <ItemCell key={item.key} item={item} handlers={handlers ?? {}} style={{ width: cellW - (2 * t.space.lg) / columns, alignItems: 'center', paddingVertical: t.space.sm }}>
                {(state) => renderItem(item, state)}
              </ItemCell>
            ))}
          </View>
        </Reanimated.View>
      </View>
    </Modal>
  );
}

// ---- drawer -------------------------------------------------------------

/** Sort key and letter header for the A-Z drawer (locale-aware). */
function letterOf(label: string): string {
  const c = label.trim().charAt(0).toLocaleUpperCase();
  return /[A-ZÀ-ɏ]/i.test(c) ? c.normalize('NFD').charAt(0) : '#';
}

export type DrawerProps<T extends LauncherItem> = {
  items: T[];
  /** Filter text (typed into the Hatch bar). */
  query?: string;
  columns?: number;
  renderItem: (item: T, state: { pressed: boolean; lifted: boolean }) => React.ReactNode;
  handlers?: ItemHandlers<T>;
  /** Drawn after the results while searching (for "Make: <query>"). */
  footer?: React.ReactNode;
  /** Drawn above the list (suggestions row). */
  header?: React.ReactNode;
  emptyText?: string;
  bottomInset?: number;
  /** Drag on the top edge to close. */
  onPullDown?: (phase: 'move' | 'end', dy: number, vy: number) => void;
};

/** Search match: name contains the text, or the initials do ("gm" finds Google Maps). */
export function matchesQuery(label: string, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  const l = label.toLocaleLowerCase();
  if (l.includes(q)) return true;
  const initials = l.split(/[\s._-]+/).map((w) => w.charAt(0)).join('');
  if (initials.startsWith(q)) return true;
  // Letters in order ("gmap" finds Google Maps).
  let i = 0;
  for (const ch of l) if (ch === q[i]) i++;
  return i === q.length && q.length >= 3;
}

/**
 * Full-screen alphabetical app list: 4 columns, letter headers in `label` `primary`.
 * Kept for apps that use it; a home may draw a list of its own from
 * ItemCell and its own scrubber (apps-default/home/drawer.tsx), so how the
 * drawer scrolls and closes is the owner's to change (SPEC 0, malleability).
 */
export function Drawer<T extends LauncherItem>({ items, query = '', columns = tokens.home.columns, renderItem, handlers, footer, header, emptyText, bottomInset = 0, onPullDown }: DrawerProps<T>) {
  const t = useTheme();
  const filtered = React.useMemo(() => {
    const list = items.filter((i) => matchesQuery(i.label, query));
    list.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
    // Exact and prefix matches first while searching, so Enter opens the right one.
    if (query.trim()) {
      const q = query.trim().toLocaleLowerCase();
      list.sort((a, b) => rank(a.label, q) - rank(b.label, q));
    }
    return list;
  }, [items, query]);

  const sections = React.useMemo(() => {
    if (query.trim()) return [{ title: '', data: chunk(filtered, columns) }];
    const by = new Map<string, T[]>();
    for (const it of filtered) {
      const k = letterOf(it.label);
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(it);
    }
    return [...by.entries()].map(([title, list]) => ({ title, data: chunk(list, columns) }));
  }, [filtered, query, columns]);

  const list = React.useRef<SectionList<T[]>>(null);
  const letters = sections.map((s) => s.title).filter(Boolean);
  const pull = useEmptySpace({ onSwipe: onPullDown });

  return (
    <View style={styles.fill}>
      <View style={{ height: 28, alignItems: 'center', justifyContent: 'center' }} {...pull}>
        <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: t.colors.onSurfaceVariant, opacity: 0.4 }} />
      </View>
      <SectionList
        ref={list}
        sections={sections}
        keyExtractor={(row, i) => row.map((r) => r.key).join(',') || String(i)}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header ? <View>{header}</View> : undefined}
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text variant="label" style={{ color: t.colors.primary, paddingHorizontal: t.space.lg, paddingTop: t.space.md, paddingBottom: t.space.xs }}>
              {section.title}
            </Text>
          ) : null
        }
        renderItem={({ item: row }) => (
          <View style={{ flexDirection: 'row', paddingHorizontal: t.space.sm, paddingVertical: t.space.sm }}>
            {row.map((item) => (
              <ItemCell key={item.key} item={item} handlers={handlers ?? {}} style={{ flex: 1, alignItems: 'center' }}>
                {(state) => renderItem(item, state)}
              </ItemCell>
            ))}
            {Array.from({ length: columns - row.length }, (_, i) => (
              <View key={i} style={{ flex: 1 }} />
            ))}
          </View>
        )}
        ListEmptyComponent={emptyText ? <Text color="onSurfaceVariant" style={{ padding: t.space.lg, textAlign: 'center' }}>{emptyText}</Text> : undefined}
        ListFooterComponent={<View style={{ paddingBottom: bottomInset }}>{relabelLegacyMake(footer, query)}</View>}
        onScrollToIndexFailed={() => {}}
      />
      {!query.trim() && letters.length > 6 ? (
        <LetterScroller
          letters={letters}
          onLetter={(l) => {
            const idx = sections.findIndex((s) => s.title === l);
            if (idx >= 0) list.current?.scrollToLocation({ sectionIndex: idx, itemIndex: 0, animated: false, viewOffset: 0 });
          }}
          bottomInset={bottomInset}
        />
      ) : null}
    </View>
  );
}

function rank(label: string, q: string) {
  const l = label.toLocaleLowerCase();
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  if (l.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  return 3;
}

function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** The strip's width, one letter's height, the least a letter may shrink to before some are skipped, the big letter (dp). */
const STRIP_W = 24;
const LETTER_H = 20;
const LETTER_MIN_H = 15;
const BUBBLE = 56;

/**
 * The A-Z strip on the right edge of a long list (draw it over the list, as a
 * sibling after it; 24 dp wide): tap a letter or slide along it, and the
 * list jumps to that letter, with a tick per letter and the letter shown big beside the finger.
 */
export function LetterScroller({ letters, onLetter, top = 0, bottomInset }: { letters: string[]; onLetter: (l: string) => void; /** dp to keep clear above (a search field). */ top?: number; bottomInset: number }) {
  const t = useTheme();
  const h = useHaptics();
  const [active, setActive] = React.useState<string | null>(null);
  const height = React.useRef(0);
  // Short on room (the keyboard is up): show every second or third letter; the finger still finds them all.
  const [every, setEvery] = React.useState(1);
  const latest = React.useRef({ letters, onLetter, tap: h.tick });
  latest.current = { letters, onLetter, tap: h.tick };
  const touch = React.useMemo(
    () =>
      scrubTouch((l) => {
        setActive(l);
        latest.current.tap();
        latest.current.onLetter(l);
      }),
    []
  );
  // The strip's top, taken from the touch itself: measured at layout it goes stale when a parent
  // moves by transform (home's drawer), and every touch then read as the first letter.
  const origin = React.useRef(0);
  const pick = (pageY: number) => touch.move(pageY - origin.current, height.current, letters);
  const end = () => {
    touch.end();
    setActive(null);
  };
  const at = active ? letters.indexOf(active) : -1;
  return (
    <View pointerEvents="box-none" style={[styles.strip, { top, bottom: bottomInset }]}>
        <View
          collapsable={false}
          pointerEvents="box-only"
          hitSlop={{ left: STRIP_W / 2 }}
          onStartShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => {
            origin.current = e.nativeEvent.pageY - e.nativeEvent.locationY;
            pick(e.nativeEvent.pageY);
          }}
          onResponderMove={(e) => pick(e.nativeEvent.pageY)}
          onResponderRelease={end}
          onResponderTerminate={end}
          onLayout={(e) => {
            height.current = e.nativeEvent.layout.height;
            setEvery(Math.max(1, Math.ceil((letters.length * LETTER_MIN_H) / Math.max(1, height.current))));
          }}
          style={{ height: letters.length * LETTER_H, flexShrink: 1 }}
        >
          {letters.map((l, i) => (
            <View key={l} style={styles.stripLetter}>
              {i % every === 0 ? (
                <Text variant="small" maxFontSizeMultiplier={1.2} style={[styles.stripText, { color: l === active ? t.colors.primary : t.colors.onSurfaceVariant }]}>
                  {l}
                </Text>
              ) : null}
            </View>
          ))}
          {at >= 0 ? (
            <View pointerEvents="none" style={[styles.bubble, { top: ((at + 0.5) / letters.length) * height.current - BUBBLE / 2, backgroundColor: t.colors.surfaceContainerHighest }]}>
              <Text variant="headline" maxFontSizeMultiplier={1.2}>{active}</Text>
            </View>
          ) : null}
        </View>
    </View>
  );
}

// ---- widgets ------------------------------------------------------------

/**
 * A live Android widget (wraps the native <HatchWidget>): radius `md` clip,
 * and resize handles in `primary` while editing. The widget view itself is
 * owned by native code and survives reloads.
 */
export function WidgetSlot({
  widgetId,
  width,
  height,
  editing = false,
  onResize,
  onDone,
  style,
}: {
  widgetId: number;
  width: number;
  height: number;
  editing?: boolean;
  /** Called while dragging a handle, with the new size in dp. */
  onResize?: (size: { width: number; height: number }, phase: 'move' | 'end') => void;
  onDone?: () => void;
  style?: ViewStyle;
}) {
  const t = useTheme();
  const HatchWidget = getHatchWidget();
  return (
    <View style={[{ width, height, borderRadius: t.radius.md, overflow: 'hidden' }, style]}>
      {HatchWidget ? (
        <HatchWidget widgetId={widgetId} cornerRadius={t.radius.md} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.surfaceContainer }]} />
      )}
      {editing ? <ResizeFrame width={width} height={height} onResize={onResize} onDone={onDone} /> : null}
    </View>
  );
}

function ResizeFrame({ width, height, onResize, onDone }: { width: number; height: number; onResize?: (s: { width: number; height: number }, phase: 'move' | 'end') => void; onDone?: () => void }) {
  const t = useTheme();
  const st = React.useRef({ x0: 0, y0: 0, w: width, h: height });
  const make = (dx: 0 | 1, dy: 0 | 1) => ({
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      st.current = { x0: e.nativeEvent.pageX, y0: e.nativeEvent.pageY, w: width, h: height };
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const s = st.current;
      onResize?.({ width: s.w + dx * (e.nativeEvent.pageX - s.x0), height: s.h + dy * (e.nativeEvent.pageY - s.y0) }, 'move');
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const s = st.current;
      onResize?.({ width: s.w + dx * (e.nativeEvent.pageX - s.x0), height: s.h + dy * (e.nativeEvent.pageY - s.y0) }, 'end');
    },
  });
  const dot = { width: 16, height: 16, borderRadius: 8, backgroundColor: t.colors.primary, position: 'absolute' as const };
  return (
    <View style={[StyleSheet.absoluteFill, { borderWidth: 2, borderColor: t.colors.primary, borderRadius: t.radius.md }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onDone} accessibilityLabel="Done resizing" />
      <View {...make(1, 0)} style={[dot, { right: -4, top: height / 2 - 8 }]} hitSlop={16} />
      <View {...make(0, 1)} style={[dot, { bottom: -4, left: width / 2 - 8 }]} hitSlop={16} />
      <View {...make(1, 1)} style={[dot, { right: -4, bottom: -4 }]} hitSlop={16} />
    </View>
  );
}

/** Android 12+ live widget preview for the picker (falls back to nothing on older widgets). */
export function WidgetPreview({ provider, user, style }: { provider: string; user?: number; style?: ViewStyle }) {
  const Preview = getHatchWidgetPreview();
  if (!Preview) return null;
  return <Preview provider={provider} user={user ?? null} style={style} />;
}

// ---- data hooks ---------------------------------------------------------

/** Installed Android apps, kept up to date on install, uninstall and update. */
export function useInstalledApps(): InstalledApp[] | null {
  // Last run's list first (bootCache 'apps'), so home can draw at once; the live list replaces it.
  const [apps, setApps] = React.useState<InstalledApp[] | null>(() => bootCache.get<InstalledApp[]>('apps'));
  React.useEffect(() => {
    if (!HatchLauncher) return;
    let live = true;
    let saved = JSON.stringify(bootCache.get<InstalledApp[]>('apps'));
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () =>
      HatchLauncher!.listApps().then(
        (a) => {
          if (!live) return;
          const snapshot = JSON.stringify(a);
          if (snapshot === saved) return;
          saved = snapshot;
          bootCache.set('apps', a);
          setApps(a);
        },
        () => live && setApps((prev) => prev ?? [])
      );
    load();
    const sub = HatchLauncher.addListener('onAppsChanged', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(load, 250);
    });
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return apps;
}

/** Unread notification counts by "pkg" (or "pkg@user"). Empty without notification access. */
export function useNotificationCounts(): Record<string, number> {
  const [counts, setCounts] = React.useState<Record<string, number>>(() => {
    try {
      return HatchLauncher?.notificationCounts() ?? {};
    } catch {
      return {};
    }
  });
  React.useEffect(() => {
    if (!HatchLauncher) return;
    const sub = HatchLauncher.addListener('onNotificationCounts', (e) => setCounts(e.counts ?? {}));
    return () => sub.remove();
  }, []);
  return counts;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  icon: { alignItems: 'center' },
  over: { position: 'absolute', left: 0, top: 0 },
  label: { textAlign: 'center' },
  dotCount: { minWidth: 16, height: 16, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  tile: { backgroundColor: 'rgba(255,255,255,0.24)' },
  ring: { position: 'absolute', width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.28)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.34)' },
  dots: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  dock: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  // Over the list, centred in what is left of the screen: in reach of a thumb, clear of the field.
  strip: { position: 'absolute', right: 0, width: STRIP_W, justifyContent: 'center' },
  stripLetter: { flex: 1, justifyContent: 'center' },
  stripText: { textAlign: 'center', fontSize: 11, lineHeight: LETTER_MIN_H, letterSpacing: 0 },
  bubble: { position: 'absolute', right: STRIP_W + 16, width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2, alignItems: 'center', justifyContent: 'center' },
});
