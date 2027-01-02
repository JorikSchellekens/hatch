// JS facade for the native HatchLauncher module (modules/hatch-launcher,
// SPEC 3.1). Host code imports this; mini-apps reach the same functions
// through `hatch.launcher` and the kit's launcher components.
import { NativeModule, requireOptionalNativeModule, requireNativeView } from 'expo';
import type { ComponentType, Ref } from 'react';
import type { ViewProps } from 'react-native';

/** Pixel rect in dp, window coordinates (from measureInWindow). */
export type Rect = { x: number; y: number; width: number; height: number };

export type InstalledApp = {
  /** Stable key: "pkg/.Activity#userSerial". */
  key: string;
  package: string;
  activity: string;
  label: string;
  /** User serial: 0 for the main profile on most phones. */
  user: number;
  work: boolean;
  /** Work profile paused. */
  paused: boolean;
  /** ApplicationInfo.category: game, audio, video, image, social, news, maps, productivity, accessibility, or null. */
  category: string | null;
  /** Paused by Digital Wellbeing / focus mode. */
  suspended: boolean;
  system: boolean;
  installed: number;
  /** Hatch's own entry (the app list and settings). */
  hatch: boolean;
  /** An app copy (ApkCopies.kt): the original's package. The row shows the original's label and key. */
  copyOf?: string;
  /** Changed with Hatch: the kit shows the Hatch dot. */
  edited?: boolean;
  /** False after "Back to the original" (rows only listed with { all: true }). */
  active?: boolean;
  /** The original was updated since the copy was made: offer to make the copy again. */
  originalUpdated?: boolean;
  /** With { all: true }: this original is hidden behind its copy. */
  replacedBy?: string;
};

export type AppCopyInstallResult = {
  original: string;
  outcome: 'installed' | 'waiting' | 'cancelled' | 'failed';
  copy: string | null;
  request: string | null;
  commit: string | null;
  name: string | null;
  first: boolean;
};

export type AppCopyBuild = { ready: true } | { ready: false; changes: string[]; fingerprint: string };

export type IconOptions = {
  activity?: string;
  user?: number;
  /** dp, default 56. */
  size?: number;
  /** "system" (default), "circle", "squircle", "rounded", "square", "teardrop", or "corners:tl,tr,br,bl" in percent. */
  shape?: string;
  /** Themed (monochrome) icons: background and foreground as hex. */
  themed?: { background: string; foreground: string } | null;
  /** Icon pack package name. */
  pack?: string | null;
  wrapLegacy?: boolean;
};

export type Shortcut = {
  id: string;
  package: string;
  shortLabel: string | null;
  longLabel: string | null;
  pinned: boolean;
  user: number;
  icon: string | null;
};

export type WidgetProvider = {
  provider: string;
  package: string;
  label: string;
  appLabel: string;
  user: number;
  minWidth: number;
  minHeight: number;
  minResizeWidth: number;
  minResizeHeight: number;
  maxResizeWidth: number;
  maxResizeHeight: number;
  targetCellWidth: number;
  targetCellHeight: number;
  resizeHorizontal: boolean;
  resizeVertical: boolean;
  configurable: boolean;
  reconfigurable: boolean;
  hasPreviewLayout: boolean;
  description: string | null;
};

export type Pixels = { width: number; height: number; /** RGBA, 8 bits each, alpha multiplied in. */ bytes: Uint8Array };
export type WallpaperPicture = {
  state: 'still' | 'live' | 'noAccess' | 'unreadable';
  id: number;
  /** How much larger than the screen Android shows it at home (1 on Android 10). */
  zoom: number;
  sdk: number;
  lowRam: boolean;
  picture: Pixels | null;
};

export type WallpaperColors = {
  primary: string | null;
  secondary: string | null;
  tertiary: string | null;
  supportsDarkText: boolean;
  supportsDarkTheme: boolean;
  dark: boolean;
  palette: Record<string, string> | null;
};

export type Media = { package: string; title: string | null; artist: string | null; playing: boolean } | null;
export type Battery = { level: number | null; charging: boolean; full: boolean };

export type PinRequest =
  | { type: 'shortcut'; package: string; shortcutId: string; label: string; user: number }
  | { type: 'widget'; widgetId: number; info: WidgetProvider };

export type CrashState = { recent: number; safe: boolean; lastError: string | null };

/** The Hatch bubble (Bubble.kt). `why`: the reason it shows or not now (BubbleRules.Why, lower case). */
export type BubbleStatus = { on: boolean; explained: boolean; canDraw: boolean; usage: boolean; hidden: string[]; why: string | null };

type Events = {
  onAppsChanged(e: { reason: string; packages: string[]; user: number }): void;
  onShortcutsChanged(e: { package: string; user: number }): void;
  onNotificationCounts(e: { counts: Record<string, number> }): void;
  onMediaChanged(e: { media: Media }): void;
  onColorsChanged(e: WallpaperColors): void;
  onHomePressed(e: { alreadyOnHome: boolean }): void;
  onHomeBack(e: { t: number }): void;
  onHomeShown(e: { t: number }): void;
  /** Undo in the bubble's Done pill (Bubble.kt). */
  onBubbleUndo(e: { requestId: string; pkg: string }): void;
  /** The changeable Android app on screen under the bubble (its original), or null. */
  onBubbleFront(e: { pkg: string | null }): void;
  onAppCopyInstall(e: { original: string }): void;
  /** Home left the front (HomeActivity paused). */
  onHomeHidden(e: { t: number }): void;
  /** Home cannot be seen any more. Android's own questions over it only hide it. */
  onHomeGone(e: { t: number }): void;
  onPinRequest(e: PinRequest): void;
  onAlarmChanged(e: { nextAlarm: number | null }): void;
  onBatteryChanged(e: Battery): void;
  onWidgetsRestored(e: { pending: boolean }): void;
};

declare class HatchLauncherNative extends NativeModule<Events> {
  listApps(opts?: { all?: boolean } | null): Promise<InstalledApp[]>;
  /** The person accepted the "starts fresh" note for this app (or it has a copy already). */
  appCopyAcknowledged(pkg: string): boolean;
  acknowledgeAppCopy(pkg: string): void;
  /** Why Hatch won't change this app (banking, copy checks, system app), or null. */
  appCopyRefusal(pkg: string): Promise<string | null>;
  beginAppCopy(pkg: string, user: number | null, request: string): Promise<string>;
  discardAppCopy(id: string): Promise<void>;
  buildAppCopy(id: string, accept: string | null): Promise<AppCopyBuild>;
  installAppCopy(pkg: string, request?: string | null, commit?: string | null): Promise<void>;
  /** Stages the version before the last change for installAppCopy. False: it was the first change. */
  undoAppCopy(pkg: string): Promise<boolean>;
  /** Android's answers to installs not taken yet (CopyInstallResults.kt). */
  takeAppCopyResults(): AppCopyInstallResult[];
  homeInFront(): boolean;
  /** The state adb asked a test build to show (app/src/engine/testState.ts), or "". */
  testState(): string;
  revertAppCopy(pkg: string): Promise<string>;
  redoAppCopy(pkg: string): Promise<string[]>;
  bubbleStatus(): BubbleStatus;
  setBubbleOn(on: boolean): BubbleStatus;
  setBubbleHidden(pkg: string, hidden: boolean): void;
  showBubbleEverywhere(): void;
  openOverlaySettings(): boolean;
  bubbleTurn(pkg: string, phase: 'idle' | 'working' | 'needs' | 'error' | 'done', requestId: string | null, undo: boolean): void;
  bubbleLook(look: Record<string, string>): void;
  closeBubbleSheet(): void;
  dictateAppCopy(): Promise<string | null>;
  icon(pkg: string, opts?: IconOptions | null): Promise<string | null>;
  clearIconCache(): Promise<void>;
  launch(pkg: string, opts?: { activity?: string; user?: number; rect?: Rect | null } | null): boolean;
  /**
   * Opens a mini-app growing out of `rect` (clip reveal; `reveal: 'scale'` for a scale-up).
   * `bar: 'typing'` opens the app's Hatch bar for typing ("Change it").
   */
  launchMiniApp(
    id: string,
    opts?: { name?: string; color?: string; rect?: Rect | null; bar?: 'typing'; reveal?: 'clip' | 'scale' } | null
  ): boolean;
  shortcuts(pkg: string, opts?: IconOptions | null): Promise<Shortcut[]>;
  /** Shortcuts of every app with a word that starts so ("ana": a chat with Ana). Empty when Hatch is not the home app. */
  findShortcuts?(text: string, max: number, opts?: IconOptions | null): Promise<{ package: string; id: string; user: number; label: string; app: string; icon: string | null }[]>;
  launchShortcut(pkg: string, id: string, opts?: { user?: number; rect?: Rect | null } | null): boolean;
  pinShortcut(pkg: string, id: string, pinned: boolean, user: number | null): boolean;
  appInfo(pkg: string, opts?: { activity?: string; user?: number; rect?: Rect | null } | null): boolean;
  uninstall(pkg: string, user: number | null): boolean;
  profiles(): { user: number; work: boolean; paused: boolean }[];
  setProfilePaused(user: number, paused: boolean): boolean;
  hasUsageAccess(): boolean;
  openUsageAccess(): boolean;
  recentUsage(days: number): Promise<{ package: string; lastUsed: number; totalMs: number }[]>;
  iconPacks(): Promise<{ package: string; label: string }[]>;
  iconPackIcons(pack: string): Promise<string[]>;
  iconPackDrawable(pack: string, name: string, size: number): Promise<string | null>;
  widgetProviders(): Promise<WidgetProvider[]>;
  widgetPreview(provider: string, user: number | null, maxSize: number): Promise<string | null>;
  addWidget(provider: string, user: number | null): Promise<{ widgetId: number; info: WidgetProvider | null } | null>;
  removeWidget(id: number): Promise<void>;
  reconfigureWidget(id: number): boolean;
  widgetInfo(id: number): WidgetProvider | null;
  widgetIds(): number[];
  takeRestoredWidgetIds(): Record<string, number>;
  takePinRequests(): PinRequest[];
  hasNotificationAccess(): boolean;
  notificationCounts(): Record<string, number>;
  openNotificationAccess(): boolean;
  openHatchAppInfo(): boolean;
  media(): Media;
  openMedia(): boolean;
  mediaPlayPause(): boolean;
  wallpaperColors(): WallpaperColors;
  setWallpaperOffsets(x: number, xStep: number): Promise<boolean>;
  /** Changes when the home wallpaper does. -1 when it cannot be told. Not on older shells. */
  wallpaperId?(): number;
  /** The still home wallpaper, at most this tall, or why it cannot be had (Wallpaper.kt). */
  wallpaperPicture?(maxHeight: number): Promise<WallpaperPicture>;
  openWallpaperPicker(): boolean;
  isDefaultHome(): boolean;
  openHomePicker(): boolean;
  /** MainActivity (the Hatch icon) hands over to the home screen and closes. Missing on builds before 2026-12-06. */
  showHome?(): Promise<boolean>;
  expandNotifications(): boolean;
  expandQuickSettings(): boolean;
  lockScreen(): boolean;
  hasAccessibility(): boolean;
  openAccessibilitySettings(): boolean;
  openSettings(action: string | null): boolean;
  nextAlarm(): number | null;
  battery(): Battery | null;
  homeCrashState(): CrashState;
  /** Milliseconds since this process started (for start-up timing logs). Missing on builds before 2026-12-06. */
  sinceProcessStart?(): number;
  recordHomeCrash(error: string | null): CrashState;
  clearHomeCrashes(): void;
  restartHome(): void;
  homeInstance(): 'separate' | 'shared';
  setHomeInstanceSeparate(separate: boolean): void;
  resetHome(): Promise<boolean>;
  /** The rescue screen (RescueActivity, SPEC 3.3). Missing on builds before the rescue. */
  openRescue?(): boolean;
  /** Closes the rescue screen (its own task). */
  closeRescue?(): void;
  /** True once "Hatch rescue" is in Quick Settings. */
  rescueTileAdded?(): boolean;
  /** Android 13+: the system prompt to add the rescue tile. False when declined or not possible. */
  addRescueTile?(): Promise<boolean>;
  /** theme.json with no overrides, without the engine (not undoable). */
  resetTheme?(): Promise<boolean>;
  deleteMiniApp(id: string): Promise<boolean>;
  readHomeFile(name: string): Promise<string | null>;
  writeHomeFile(name: string, text: string): Promise<boolean>;
}

/** Null on platforms or builds without the module (tests, web). */
const HatchLauncher = requireOptionalNativeModule<HatchLauncherNative>('HatchLauncher');
export default HatchLauncher;

export type HatchWidgetProps = ViewProps & { widgetId: number; cornerRadius?: number };
export type HatchWidgetPreviewProps = ViewProps & { provider: string; user?: number | null };

let widgetView: ComponentType<HatchWidgetProps> | null = null;
let previewView: ComponentType<HatchWidgetPreviewProps> | null = null;

/** <HatchWidget>: a live Android widget by id (native view, survives JS reloads). */
export function getHatchWidget(): ComponentType<HatchWidgetProps> | null {
  if (!widgetView && HatchLauncher) widgetView = requireNativeView<HatchWidgetProps>('HatchLauncher');
  return widgetView;
}

/** <HatchWidgetPreview>: an Android 12+ widget previewLayout, for the picker. */
export function getHatchWidgetPreview(): ComponentType<HatchWidgetPreviewProps> | null {
  if (!previewView && HatchLauncher) previewView = requireNativeView<HatchWidgetPreviewProps>('HatchWidgetPreview');
  return previewView;
}

/** What a home layer view answers on its ref. */
export type HomeLayer = {
  /** What home drew, `scale` pixels per dp, see-through where it drew nothing. Null: nothing changed since last time. */
  capture(scale: number): Promise<Pixels | null>;
};
export type HomeLayerProps = ViewProps & { ref?: Ref<HomeLayer>; /** Home drew something new and has been still since. */ onQuiet?(): void };
let homeLayer: ComponentType<HomeLayerProps> | null | undefined;

/** <HatchHomeLayer>: a view that can hand over a picture of its children (HomeLayerView.kt). Null on older shells. */
export function getHomeLayer(): ComponentType<HomeLayerProps> | null {
  if (homeLayer === undefined) homeLayer = requireOptionalNativeModule('HatchHomeLayer') ? requireNativeView<HomeLayerProps>('HatchHomeLayer') : null;
  return homeLayer;
}
