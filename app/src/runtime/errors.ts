// Global JS error handling for the shared instance (SPEC 6.4). An uncaught
// error that can be traced to one mini-app (via the sourceURL marker the
// loader adds) closes just that app into its crash screen instead of taking
// the whole instance down.
import { appIdFromError, makeAppConsole } from './loader';

const surfaces = new Map<string, (e: Error) => void>();

export function registerSurface(appId: string, onCrash: (e: Error) => void) {
  surfaces.set(appId, onCrash);
  return () => {
    if (surfaces.get(appId) === onCrash) surfaces.delete(appId);
  };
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
    const id = appIdFromError(e);
    const crash = id ? surfaces.get(id) : undefined;
    if (id && crash) {
      makeAppConsole(id).write('error', ['Uncaught:', e]);
      crash(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    previous(e, isFatal);
  });
}
