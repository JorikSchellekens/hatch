import { NativeModule, requireNativeModule } from 'expo';

export type AppEntry = { id: string; manifest: string | null; hasBundle: boolean; /** Someone else made it (Hatch's own record, not app.json). */ received: boolean; /** Changes when the generated icon would. */ iconStamp?: string };
type Events = {
  onBundleChanged(e: { appId: string }): void;
  onReloadRequest(e: { appId: string }): void;
  onThemeChanged(e: { path: string }): void;
  /** home/ui.json changed (SPEC 3.4). */
  onUiChanged(e: { path: string }): void;
  /** An open app was asked to open its Hatch bar ("Change it" while it is already running). */
  onBarRequest(e: { appId: string; mode: string }): void;
  /** Self-test (SPEC 4.4): native asks the test surface to remount from fresh data. */
  onSelfTest(e: { testId: string; action: 'reset' }): void;
  /** A mini-app's window came to the front (visible) or left it: usage sessions (SPEC 4.4). */
  onAppVisible(e: { appId: string; visible: boolean }): void;
  /** The phone is short of memory (MemoryCare.kt). `all`: Android is about to end Hatch itself. */
  onMemoryShort(e: { all: boolean }): void;
  /** An open app was opened again for something (SPEC 6.6): `json` is the open target. */
  onOpenTarget(e: { appId: string; json: string }): void;
};

declare class HatchRuntimeNative extends NativeModule<Events> {
  paths(): { root: string; apps: string; logs: string };
  hasAllFilesAccess(): boolean;
  requestAllFilesAccess(): void;
  /** The phone's wallpaper stands behind Hatch's own first window from now on. Asks for nothing and reads nothing. */
  showWallpaper(): void;
  installDefaults(): Promise<string[]>;
  listApps(): Promise<AppEntry[]>;
  readBundle(id: string): Promise<string>;
  openApp(id: string, name: string | null, color: string | null): void;
  /** Host only. `bar: 'typing'` opens the app with its Hatch bar ready for typing ("Change it"); `open` is an open target as JSON (SPEC 6.6). */
  openAppWith(id: string, opts: { name?: string | null; color?: string | null; bar?: 'typing' | null; open?: string | null } | null): void;
  closeApp(id: string): void;
  /** The app's first screen is committed: its window may draw (MiniAppActivity holds the first draw). Optional: older shells lack it. */
  contentReady?(id: string): void;
  /** This hidden app gave its screen back (putAway.ts): its window waits for contentReady when the person returns. Host only. */
  putAway?(id: string): void;
  /** The app's window is resumed (really in front). Host only. Optional: older shells lack it. */
  isInFront?(id: string): boolean;
  watchBundle(id: string): void;
  unwatchBundle(id: string): void;
  appendLog(id: string, line: string): void;
  /** Hatch's own files under <apps>/<id>/.hatch/ (host only). Throws on failure; returns bytes written. */
  writeHatchFile(id: string, name: string, content: string, base64: boolean): number;
  readHatchFile(id: string, name: string): string | null;
  hatchFileExists(id: string, name: string): boolean;
  deleteHatchFile(id: string, name: string): boolean;
  /** /sdcard/Hatch/theme.json, or null. */
  readTheme(): string | null;
  /** Starts watching theme.json; sends onThemeChanged. */
  watchTheme(): void;
  /** /sdcard/Hatch/apps/home/ui.json (SPEC 3.4), or null. Optional: older shells lack it. */
  readUi?(): string | null;
  /** Starts watching home/ui.json; sends onUiChanged. */
  watchUi?(): void;
  materialYouColors(): Record<string, string> | null;
  launchApp(pkg: string): boolean;
  startIntent(spec: {
    action?: string;
    data?: string;
    package?: string;
    extras?: Record<string, string | number | boolean>;
  }): void;
  engineToken(): string;
  /** Generated icon for an app (DESIGN 8) as a file:// PNG URI, `size` in px. */
  appIcon(id: string, size: number): string | null;
  appIconAsync(id: string, size: number): Promise<string | null>;
  termuxStatus(): TermuxStatus;
  installEngineFiles(): Promise<number>;
  requestRunCommandPermission(): Promise<{ granted: boolean; status: string }>;
  startHatchd(restart: boolean): void;
  openTermux(): boolean;
  /**
   * Self-test (SPEC 4.4): renders the app off screen, taps up to `taps`
   * elements and writes pictures and report.json to `dir`. Resolves the report JSON.
   */
  selfTest(appId: string, opts: { dir: string; taps: number; timeoutMs?: number }): Promise<string>;
  /** From the test surface: the build settled (or failed), with what can be tapped. */
  selfTestReady(testId: string, json: string): void;
  /** From the test surface: an error after it was ready. */
  selfTestEvent(testId: string, json: string): void;
}

export type TermuxStatus = {
  installed: boolean;
  versionName: string;
  playBuild: boolean;
  permission: boolean;
  /** Contents of /sdcard/Hatch/engine/status.json written by setup.sh, if any. */
  setupStatus: string | null;
};

export default requireNativeModule<HatchRuntimeNative>('HatchRuntime');
