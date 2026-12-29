// Evaluates a mini-app bundle (esbuild CJS output) inside the shared React
// instance: native reads the text, new Function runs it with a require that
// maps to the host's own modules (SPEC 6.4 fallback path).
import type React from 'react';
import HatchRuntime from '../../../modules/hatch-runtime';
import { hostModules } from './hostModules';
import { withModal } from './modals';
import { createHatch } from './hatch';
import { deniedModule } from './denied';
import { createResourceScope, detachApp, onRelease, ownersOf, type OnRelease } from './resources';
export { BLOCKED_FOR_RECEIVED, GATED_MODULES, gatedRequires } from './gates';
import { makeGuards } from './guard';
import { keptLibrary } from './keptLibrary';
import { keepViewsOf, makeJsxDevRuntime, type Track } from './jsxDev';
import { Keeper, keptReact, type Version } from '../../../packages/kit/src/keep';
import type { Code } from './versions';
import { gateClipboard } from './clipboard';
import { ownDatabases, ownSecrets } from './ownStores';
import { HatchGrants } from '../../../modules/hatch-runtime/sharing';

export type LoadedApp = {
  Component: React.ComponentType<any>;
  evalMs: number;
  /** Build number from the bundle's "// hatch-bundle <seq>" first line (hatchd), if any. */
  seq: number | null;
  /** For the app's Keeper (packages/kit/src/keep.tsx). */
  version: Version;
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

/**
 * dryRun: a self-test run (SPEC 4.4), side effects off, gated libraries refuse.
 * track: record usage (SPEC 4.4) through the jsx-dev-runtime; local apps only, never in a test run.
 */
export type EvalOptions = { dryRun?: boolean; track?: Track };

/**
 * The code of one open app. Versions that come in under the screen share the same
 * `hatch`, modules and open connections; a fresh start gets new ones.
 */
export class AppCode {
  readonly keeper: Keeper;
  private session: Session | null = null;

  constructor(private appId: string, private opts?: EvalOptions) {
    this.keeper = new Keeper(ownersOf(appId));
  }

  evaluate = ({ code, denied }: Code, fresh: boolean): LoadedApp => {
    const t0 = Date.now();
    const { appId } = this;
    if (!fresh && this.session) {
      this.session.denied = denied;
      const r = run(appId, code, this.session, this.keeper, false);
      return { ...r, evalMs: Date.now() - t0 };
    }
    // Sockets and BLE connections of the version on screen close only if this one loads.
    const previous = detachApp(appId);
    try {
      const session = makeSession(appId, denied, this.opts);
      const r = run(appId, code, session, this.keeper, true);
      this.session = session;
      previous.release();
      return { ...r, evalMs: Date.now() - t0 };
    } catch (e) {
      previous.restore();
      throw e;
    }
  };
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
    const { exports } = run(appId, code, makeSession(appId, undefined, undefined, scope.onRelease));
    return { exports, get released() { return scope.released; }, release };
  } catch (error) {
    release();
    throw error;
  }
}

/** What an app's code runs with: its own `hatch`, console, timers and module map. */
type Session = { denied?: Set<string>; args(keep: object | null): [names: string[], values: unknown[]] };

function makeSession(appId: string, firstDenied?: Set<string>, opts?: EvalOptions, release?: OnRelease): Session {
  const { console: appConsole, write } = makeAppConsole(appId);
  const hatch = createHatch(appId, write, { dryRun: opts?.dryRun, release });
  const guards = makeGuards(appId, write, release);
  const cache = new Map<string, unknown>();
  const cached = (key: string, get: () => unknown) => {
    if (!cache.has(key)) cache.set(key, get());
    return cache.get(key);
  };
  const s: Session = { denied: firstDenied, args };
  const req = (name: string): unknown => {
    if (name === 'hatch') return hatch;
    const get = hostModules[name];
    if (!get) throw new Error(`"${name}" is not available in Hatch. Use @hatch/kit, the preinstalled libraries, or a pure-JS package.`);
    if (s.denied?.has(name)) return cached(`no ${name}`, () => deniedModule(name, opts?.dryRun));
    return cached(name, () => {
      // Reading what was copied asks the owner once per app (clipboard.ts); copying stays open.
      if (name === 'expo-clipboard') return gateClipboard(get() as Record<string, unknown>, () => HatchGrants.checkFor(appId, 'clipboard'), opts?.dryRun);
      // Its own secrets and databases (ownStores.ts). For apps from other people the native side holds that wall.
      if (name === 'expo-secure-store') return ownSecrets(appId, get());
      if (name === 'expo-sqlite') return ownDatabases(appId, get());
      // This app's own React and jsx-runtime tag its event handlers (guard.ts); its hooks keep the person's place (keep.tsx).
      if (name === 'react') return keptReact(guards.wrapReact(get()));
      if (name === 'react/jsx-runtime') return guards.wrapJsxRuntime(get());
      // Bundles built with jsxDev (point-at sources): the same guarded runtime, plus hatchSource.
      if (name === 'react/jsx-dev-runtime') return makeJsxDevRuntime(req('react/jsx-runtime') as any, opts?.dryRun ? undefined : opts?.track);
      if (name === 'react-native') return withModal(get() as object);
      const real = get();
      keepViewsOf(name, real);
      return keptLibrary(appId, name, real);
    });
  };
  function args(keep: object | null): [string[], unknown[]] {
    const t = guards.timers;
    const require = (name: string) => (keep && name === '@hatch/keep' ? keep : req(name));
    return [
      // `global` is not defined on RN 0.88's Hermes, but plenty of npm code uses it.
      // The timer parameters shadow the globals for this app's code only (guard.ts).
      ['require', 'console', 'global', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'setImmediate', 'queueMicrotask', 'clearTimeout', 'clearInterval', 'cancelAnimationFrame'],
      [require, appConsole, globalThis, t.setTimeout, t.setInterval, t.requestAnimationFrame, t.setImmediate, t.queueMicrotask, t.clearTimeout, t.clearInterval, t.cancelAnimationFrame],
    ];
  }
  return s;
}

function run(appId: string, code: string, session: Session): { exports: any; seq: number | null };
function run(appId: string, code: string, session: Session, keeper: Keeper, fresh: boolean): Omit<LoadedApp, 'evalMs'>;
function run(appId: string, code: string, session: Session, keeper?: Keeper, fresh = true) {
  const start = (keep: object | null) => {
    const module = { exports: {} as any };
    const [names, values] = session.args(keep);
    // The sourceURL comment names the bundle in stack traces so errors can be
    // traced back to the app that threw them.
    // eslint-disable-next-line no-new-func
    new Function('module', 'exports', ...names, `${code}\n//# sourceURL=hatch-app/${appId}/app.js`)(module, module.exports, ...values);
    const exp = module.exports;
    const Component = exp && (exp.default ?? exp);
    if (typeof Component !== 'function' && typeof Component?.$$typeof !== 'symbol') throw new Error('index.tsx must default-export a React component');
    return { exports: exp, Component };
  };
  const found = /^\/\/ hatch-bundle (\d+)/.exec(code);
  const seq = found ? Number(found[1]) : null;
  if (!keeper) return { exports: start(null).exports, seq };
  const { version, result } = keeper.evaluate(start, fresh);
  return { Component: result.Component, seq, version };
}

/** App id named in an error's stack via the sourceURL marker, if any. */
export function appIdFromError(e: unknown): string | null {
  const stack = e instanceof Error ? e.stack ?? '' : '';
  const m = /hatch-app\/([a-z0-9._-]+)\/app\.js/.exec(stack);
  return m ? m[1] : null;
}
