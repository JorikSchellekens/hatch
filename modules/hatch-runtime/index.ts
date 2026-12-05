import { NativeModule, requireNativeModule } from 'expo';

export type AppEntry = { id: string; manifest: string | null; hasBundle: boolean };
type Events = {
  onBundleChanged(e: { appId: string }): void;
  onReloadRequest(e: { appId: string }): void;
};

declare class HatchRuntimeNative extends NativeModule<Events> {
  paths(): { root: string; apps: string; logs: string };
  hasAllFilesAccess(): boolean;
  requestAllFilesAccess(): void;
  installDefaults(): Promise<string[]>;
  listApps(): Promise<AppEntry[]>;
  readBundle(id: string): Promise<string>;
  openApp(id: string, name: string | null, color: string | null): void;
  closeApp(id: string): void;
  watchBundle(id: string): void;
  unwatchBundle(id: string): void;
  appendLog(id: string, line: string): void;
  materialYouColors(): Record<string, string> | null;
  launchApp(pkg: string): boolean;
  startIntent(spec: {
    action?: string;
    data?: string;
    package?: string;
    extras?: Record<string, string | number | boolean>;
  }): void;
}

export default requireNativeModule<HatchRuntimeNative>('HatchRuntime');
