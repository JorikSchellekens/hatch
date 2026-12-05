// Types for the `hatch` API (SPEC 7). Must match app/src/runtime/hatch.ts:
// `bun run check` compares the module names, and the default apps are
// typechecked against this file.
//   import hatch from 'hatch';

declare module 'hatch' {
  import type * as Y from 'yjs';

  export type AppMessage = { from: string; channel: string; data: unknown };

  export type HatchApp = {
    /** This app's id (its folder name). */
    readonly id: string;
    /** Reload this app from its latest version. */
    reload(): void;
    /** Close this app. */
    close(): void;
    /** Write to this app's log (../../logs/<id>.log). */
    log(...args: unknown[]): void;
    /** Open another of the person's apps by id. */
    openApp(id: string): void;
    /** Send a message to the other open apps. */
    broadcast(channel: string, data: unknown): void;
    /** Messages from other open apps. Returns an unsubscribe function. */
    onMessage(fn: (m: AppMessage) => void): () => void;
    /** Not available yet: throws. */
    ask(prompt: string): never;
  };

  export type HatchDevice = {
    info(): {
      manufacturer: string | null;
      model: string | null;
      osVersion: string | null;
      sdk: number;
      hatchVersion: string | null;
      hatchBuild: string | null;
    };
    /** Shows a notification. Resolves false if the person said no to notifications. */
    notify(n: { title: string; body?: string; id?: string }): Promise<boolean>;
    keepAwake(on: boolean): Promise<void>;
    openUrl(url: string): Promise<void>;
    share(text: string): Promise<unknown>;
    startIntent(spec: { action?: string; data?: string; package?: string; extras?: Record<string, string | number | boolean> }): void;
    /** Opens an installed Android app. Resolves false if it is not installed. */
    launchApp(packageName: string): boolean;
  };

  /** Per-app key/value on this phone (same data as the kit's useStore). */
  export type HatchStore = {
    get<T = unknown>(key: string): T | undefined;
    set(key: string, value: unknown): void;
    delete(key: string): void;
    all(): Record<string, unknown>;
  };

  export type HatchShared = {
    /** The app's own Y.Doc (the one useShared, useSharedList and useSharedText use). */
    doc(): Y.Doc;
  };

  /** Modules that arrive in later versions of Hatch. Calling them throws. */
  type NotYet = () => never;

  export type Hatch = {
    app: HatchApp;
    device: HatchDevice;
    store: HatchStore;
    shared: HatchShared;
    ble: NotYet;
    nearby: NotYet;
    wifiDirect: NotYet;
    net: NotYet;
    fs: NotYet;
    shell: NotYet;
  };

  const hatch: Hatch;
  export default hatch;
  export const app: HatchApp;
  export const device: HatchDevice;
  export const store: HatchStore;
  export const shared: HatchShared;
}
