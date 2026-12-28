// What a library an app may not use looks like to that app. It stands in for the whole
// library without loading it: an app from someone else runs in an instance that does not
// even have the native side (modules/hatch-runtime GatedModules.kt).
import { TEST_RUN_BLOCKED } from './testRun';

/** React and module loaders look at these on anything they get; they are not the library's. */
const PLAIN = new Set(['$$typeof', 'then', 'toJSON', 'prototype', 'name', 'length', 'displayName', 'defaultProps', 'propTypes', 'contextType', 'contextTypes', 'childContextTypes', 'getDerivedStateFromProps', 'getDerivedStateFromError', 'compare', 'render', '_payload', '_init']);

export function notAllowed(library: string): Error & { code: string } {
  return Object.assign(new Error(`Not allowed: ${library}. The owner said no to this app using it.`), { code: 'ERR_HATCH_NOT_ALLOWED' });
}

/** Any member, at any depth, can be read (constants are read while a module loads); using one throws. */
function refusing(library: string): any {
  // A plain function, not an arrow: `new` has to reach it.
  function refuse(): never {
    throw notAllowed(library);
  }
  return new Proxy(refuse, {
    get: (target, key) => (typeof key === 'symbol' || PLAIN.has(key) ? Reflect.get(target, key) : refusing(library)),
    construct: refuse,
  });
}

// In a test run a library is left out, not refused at the app: listeners get a no-op
// subscription and other calls a rejected promise, so a render or an effect never crashes on
// it (testRun.ts). Components (CameraView) draw nothing; permission hooks answer "not allowed".
function leftOut(library: string, key: string): unknown {
  const no = () => Promise.resolve({ granted: false, status: 'denied', canAskAgain: false });
  if (/^use[A-Z]/.test(key)) return () => [null, no, no];
  if (/^add\w*Listener$/.test(key)) return () => ({ remove() {} });
  const call = /^[A-Z]/.test(key) ? () => null : () => Promise.reject(new Error(`${TEST_RUN_BLOCKED}: ${library}.${key}`));
  return new Proxy(call, { get: (target, k) => (typeof k === 'symbol' || PLAIN.has(k) ? Reflect.get(target, k) : leftOut(library, k)) });
}

export function deniedModule(library: string, testRun = false): Record<string, unknown> {
  const stub: any = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => {
      if (key === '__esModule') return true;
      if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') return undefined;
      if (key === 'default') return stub;
      return (target[key] ??= testRun ? leftOut(library, key) : refusing(library));
    },
    // esbuild's __toESM makes an object from this one's prototype: its reads then end up here too.
    getPrototypeOf: () => stub,
  });
  return stub;
}
