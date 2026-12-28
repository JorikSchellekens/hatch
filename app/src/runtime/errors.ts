// Crash isolation in the shared instance (SPEC 6.4). An error that can be
// traced to one mini-app closes just that app into its friendly crash screen
// (or back to its last good version, MiniAppHost decides) instead of taking
// the whole instance down. Errors are traced three ways, most reliable first:
//   1. the per-app wrappers in loader.ts around timers and event handlers
//      (they call crashApp directly, with the app id they were made for);
//   2. the "hatch-app/<id>/app.js" sourceURL marker in the stack;
//   3. if exactly one mini-app is open in this instance, that one.
import { appIdFromError, makeAppConsole } from './loader';

const surfaces = new Map<string, (e: Error) => void>();

export function registerSurface(appId: string, onCrash: (e: Error) => void) {
  surfaces.set(appId, onCrash);
  return () => {
    if (surfaces.get(appId) === onCrash) surfaces.delete(appId);
  };
}

/** True while a screen of the app is open. */
export const hasSurface = (appId: string) => surfaces.has(appId);

/** An error thrown by `appId`'s code outside React rendering (a handler, a timer). */
export function crashApp(appId: string, e: unknown): boolean {
  const err = e instanceof Error ? e : new Error(String(e));
  makeAppConsole(appId).write('error', ['Uncaught:', err]);
  const crash = surfaces.get(appId);
  if (!crash) return false;
  try {
    crash(err);
  } catch {}
  return true;
}

declare const ErrorUtils: {
  getGlobalHandler(): (e: unknown, isFatal?: boolean) => void;
  setGlobalHandler(fn: (e: unknown, isFatal?: boolean) => void): void;
};

let installed = false;
export function installGlobalErrorHandler() {
  if (installed || typeof ErrorUtils === 'undefined') return;
  installed = true;
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((e, isFatal) => {
    let id = appIdFromError(e);
    if (!id && surfaces.size === 1) id = [...surfaces.keys()][0];
    if (id && crashApp(id, e)) return;
    previous(e, isFatal);
  });
}
