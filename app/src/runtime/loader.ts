// Evaluates a mini-app bundle (esbuild CJS output) inside the shared React
// instance: native reads the text, new Function runs it with a require that
// maps to the host's own modules (SPEC 6.4 fallback path).
import type React from 'react';
import HatchRuntime from '../../../modules/hatch-runtime';
import { hostModules } from './hostModules';
import { createHatch, TEST_RUN_BLOCKED } from './hatch';
import { createResourceScope, detachApp, onRelease, type OnRelease } from './resources';
export { BLOCKED_FOR_RECEIVED, GATED_MODULES, gatedRequires } from './gates';
import { makeGuards } from './guard';
import { makeJsxDevRuntime, type Track } from './jsxDev';
import { gateClipboard } from './clipboard';
import { HatchGrants } from '../../../modules/hatch-runtime/sharing';

export type LoadedApp = {
  Component: React.ComponentType<any>;
  evalMs: number;
  /** Build number from the bundle's "// hatch-bundle <seq>" first line (hatchd), if any. */
  seq: number | null;
};

const nativeConsole = console;

export function makeAppConsole(appId: string) {
  const write = (level: string, args: unknown[]) => {
    const text = args
      .map((a) => (a instanceof Error ? `${a.message}\n${a.stack ?? ''}` : typeof a === 'string' ? a : safeJson(a)))
      .join(' ');
    HatchRuntime.appendLog(appId, `${new Date().toISOString()} ${level} ${text}`);
    const fn = (nativeConsole as any)[level] ?? nativeConsole.log;
    fn.call(nativeConsole, `[${appId}]`, ...args);
  };
  const c: Record<string, unknown> = { ...nativeConsole };
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) c[level] = (...a: unknown[]) => write(level, a);
  return { console: c as unknown as Console, write };
}

function safeJson(v: unknown) {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function deniedModule(name: string, real: Record<string, unknown>, testRun = false) {
  const deny = () => {
    throw new Error(`Not allowed: ${name}. The owner said no to this app using it.`);
  };
  // In a test run a library is left out, not refused at the app: listeners get
  // a no-op subscription and other calls a rejected promise, so a render or an
  // effect never crashes on it (testRun.ts). Components (CameraView) draw nothing;
  // permission hooks (useCameraPermissions) answer "not allowed".
  const notAllowed = () => Promise.resolve({ granted: false, status: 'denied', canAskAgain: false });
  const leftOut = (k: string) =>
    /^[A-Z]/.test(k)
      ? () => null
      : /^use[A-Z]/.test(k)
        ? () => [null, notAllowed, notAllowed]
        : /^add\w*Listener$/.test(k)
        ? () => ({ remove() {} })
        : () => Promise.reject(new Error(`${TEST_RUN_BLOCKED}: ${name}.${k}`));
  const stub: Record<string, unknown> = {};
  for (const k of Object.keys(real)) stub[k] = typeof real[k] === 'function' ? (testRun ? leftOut(k) : deny) : real[k];
  return stub;
}

/** Options for a self-test run (SPEC 4.4): side effects off, gated libraries refuse. */
/** track: record usage (SPEC 4.4) through the jsx-dev-runtime; local apps only, never in a test run. */
export type EvalOptions = { dryRun?: boolean; track?: Track };

export function evaluateBundle(appId: string, code: string, denied?: Set<string>, opts?: EvalOptions): LoadedApp {
  const t0 = Date.now();
  // Sockets and BLE connections of the version on screen close only if this one loads.
  const previous = detachApp(appId);
  try {
    const { exports: _exports, ...loaded } = evaluateInto(appId, code, denied, opts);
    previous.release();
    return { ...loaded, evalMs: Date.now() - t0 };
  } catch (e) {
    previous.restore();
    throw e;
  }
}

/**
 * Evaluates a bundle for its exports only, without mounting it and without
 * touching the version on screen (its sockets stay open): the Hatch bar's
 * actions (SPEC 6.8). Same module scope rules as an app load.
 */
export function evaluateHeadless(appId: string, code: string, fresh: boolean) {
  const scope = createResourceScope();
  const unregister = fresh ? undefined : onRelease(appId, scope.release);
  const release = () => {
    unregister?.();
    scope.release();
  };
  try {
    const r = evaluateInto(appId, code, undefined, undefined, scope.onRelease);
    return { exports: r.exports, get released() { return scope.released; }, release };
  } catch (error) {
    release();
    throw error;
  }
}

function evaluateInto(appId: string, code: string, denied?: Set<string>, opts?: EvalOptions, release?: OnRelease): Omit<LoadedApp, 'evalMs'> & { exports: any } {
  const { console: appConsole, write } = makeAppConsole(appId);
  const hatch = createHatch(appId, write, { dryRun: opts?.dryRun, release });
  const guards = makeGuards(appId, write, release);
  const cache: Record<string, unknown> = {};
  const req = (name: string): unknown => {
    if (name === 'hatch') return hatch;
    if (name in cache) return cache[name];
    const get = hostModules[name];
    if (!get) throw new Error(`"${name}" is not available in Hatch. Use @hatch/kit, the preinstalled libraries, or a pure-JS package.`);
    if (denied?.has(name)) return (cache[name] = deniedModule(name, get() as Record<string, unknown>, opts?.dryRun));
    // Reading what was copied asks the owner once per app (clipboard.ts); copying stays open.
    if (name === 'expo-clipboard') return (cache[name] = gateClipboard(get() as Record<string, unknown>, () => HatchGrants.checkFor(appId, 'clipboard'), opts?.dryRun));
    // This app's own React and jsx-runtime tag its event handlers (guard.ts).
    if (name === 'react') return (cache[name] = guards.wrapReact(get()));
    if (name === 'react/jsx-runtime') return (cache[name] = guards.wrapJsxRuntime(get()));
    // Bundles built with jsxDev (point-at sources): the same guarded runtime, plus hatchSource.
    if (name === 'react/jsx-dev-runtime') return (cache[name] = makeJsxDevRuntime(req('react/jsx-runtime') as any, opts?.dryRun ? undefined : opts?.track));
    return (cache[name] = get());
  };
  const module = { exports: {} as any };
  // The sourceURL comment names the bundle in stack traces so errors can be
  // traced back to the app that threw them.
  const body = `${code}\n//# sourceURL=hatch-app/${appId}/app.js`;
  // eslint-disable-next-line no-new-func
  // `global` is not defined on RN 0.88's Hermes, but plenty of npm code uses it.
  // The timer parameters shadow the globals for this app's code only (guard.ts).
  const fn = new Function(
    'require', 'module', 'exports', 'console', 'global',
    'setTimeout', 'setInterval', 'requestAnimationFrame', 'setImmediate', 'queueMicrotask',
    'clearTimeout', 'clearInterval', 'cancelAnimationFrame', 'clearImmediate',
    body
  );
  const t = guards.timers;
  const c = guards.clearTimers;
  fn(req, module, module.exports, appConsole, globalThis, t.setTimeout, t.setInterval, t.requestAnimationFrame, t.setImmediate, t.queueMicrotask,
    c.clearTimeout, c.clearInterval, c.cancelAnimationFrame, c.clearImmediate);
  const exp = module.exports;
  const Component = exp && (exp.default ?? exp);
  if (typeof Component !== 'function' && typeof Component?.$$typeof !== 'symbol') {
    throw new Error('index.tsx must default-export a React component');
  }
  const seq = Number(/^\/\/ hatch-bundle (\d+)/.exec(code)?.[1]);
  return { Component, seq: Number.isFinite(seq) ? seq : null, exports: exp };
}

/** App id named in an error's stack via the sourceURL marker, if any. */
export function appIdFromError(e: unknown): string | null {
  const stack = e instanceof Error ? e.stack ?? '' : '';
  const m = /hatch-app\/([a-z0-9._-]+)\/app\.js/.exec(stack);
  return m ? m[1] : null;
}
