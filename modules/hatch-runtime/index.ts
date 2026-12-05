import { NativeModule, requireNativeModule } from 'expo';

export type AppEntry = { id: string; manifest: string | null; hasBundle: boolean };
type Events = {
  onBundleChanged(e: { appId: string }): void;
  onReloadRequest(e: { appId: string }): void;
  onThemeChanged(e: { path: string }): void;
  /** An open app was asked to open its Hatch bar ("Change it" while it is already running). */
  onBarRequest(e: { appId: string; mode: string }): void;
};

declare class HatchRuntimeNative extends NativeModule<Events> {
  paths(): { root: string; apps: string; logs: string };
  hasAllFilesAccess(): boolean;
  requestAllFilesAccess(): void;
  installDefaults(): Promise<string[]>;
  listApps(): Promise<AppEntry[]>;
  readBundle(id: string): Promise<string>;
  openApp(id: string, name: string | null, color: string | null): void;
  /** Host only. `bar: 'typing'` opens the app with its Hatch bar ready for typing ("Change it"). */
  openAppWith(id: string, opts: { name?: string | null; color?: string | null; bar?: 'typing' | null } | null): void;
  closeApp(id: string): void;
  watchBundle(id: string): void;
  unwatchBundle(id: string): void;
  appendLog(id: string, line: string): void;
  /** /sdcard/Hatch/theme.json, or null. */
  readTheme(): string | null;
  /** Starts watching theme.json; sends onThemeChanged. */
  watchTheme(): void;
  materialYouColors(): Record<string, string> | null;
  launchApp(pkg: string): boolean;
  startIntent(spec: {
    action?: string;
    data?: string;
    package?: string;
    extras?: Record<string, string | number | boolean>;
  }): void;
  sharedLoad(appId: string): string[];
  sharedAppend(appId: string, update: string): void;
  sharedCompact(appId: string, state: string): void;
  storeRead(appId: string): string | null;
  storeWrite(appId: string, json: string): void;
  engineToken(): string;
  /** Generated icon for an app (DESIGN 8) as a file:// PNG URI, `size` in px. */
  appIcon(id: string, size: number): string | null;
  termuxStatus(): TermuxStatus;
  installEngineFiles(): Promise<number>;
  requestRunCommandPermission(): Promise<{ granted: boolean; status: string }>;
  startHatchd(restart: boolean): void;
  openTermux(): boolean;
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
