// Per-app error attribution for code that runs outside React rendering
// (SPEC 6.4: "a per-app tag on timers and event callbacks"). Render errors
// already reach the app's error boundary; these wrappers catch the rest:
//   - timers: each bundle gets its own setTimeout, setInterval,
//     requestAnimationFrame, setImmediate and queueMicrotask, passed in as
//     function parameters so they shadow the globals for that app's code only;
//   - event handlers: the app's own React (createElement) and jsx-runtime wrap
//     every on* function prop it passes, so an error thrown in onPress is
//     caught with the app's id. Wrappers are cached per function, so props
//     keep their identity and memoised components do not re-render.
// A caught error goes to crashApp (friendly crash screen) and is not
// rethrown, so it never reaches RN's fatal handler.
import { crashApp } from './errors';
import { isOpening, onRelease, timerEnded, timerStarted } from './resources';

type Fn = (...args: any[]) => any;

export function makeGuards(appId: string, log: (level: string, args: unknown[]) => void) {
  const cache = new WeakMap<Fn, Fn>();

  const onAsyncError = (e: unknown) => log('error', ['Error in an async handler:', e]);

  function guard<T extends Fn>(fn: T): T {
    if (typeof fn !== 'function') return fn;
    // Leave special functions alone: worklets (__workletHash, __initData),
    // Reanimated event handlers, Animated.event. Anything carrying its own
    // properties is read by a library, and a wrapper would hide them.
    if (Object.keys(fn).length > 0 || (fn as any).__workletHash || (fn as any).__isNative) return fn;
    const hit = cache.get(fn);
    if (hit) return hit as T;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      try {
        const r = fn.apply(this, args);
        // A rejected promise from an async handler is logged (so auto-fix can
        // read it), not turned into a crash: RN would not crash on it either.
        if (r && typeof (r as Promise<unknown>).then === 'function' && typeof (r as Promise<unknown>).catch === 'function') {
          (r as Promise<unknown>).catch(onAsyncError);
        }
        return r;
      } catch (e) {
        crashApp(appId, e);
        return undefined;
      }
    } as unknown as T;
    cache.set(fn, wrapped);
    return wrapped;
  }

  const HANDLER = /^on[A-Z]/;
  function guardProps(props: any) {
    if (!props || typeof props !== 'object') return props;
    let out: any = null;
    for (const k in props) {
      const v = props[k];
      if (typeof v === 'function' && HANDLER.test(k)) {
        const g = guard(v);
        if (g !== v) {
          if (!out) out = { ...props };
          out[k] = g;
        }
      }
    }
    return out ?? props;
  }

  // A timer started by a module (not by a component) ends with that code.
  const ends = <T>(id: T, clear: (id: T) => void): T => {
    if (isOpening()) onRelease(appId, () => clear(id));
    return id;
  };
  // Counted while they run: an app with a timer is never put away (putAway.ts).
  const once = (start: (fn: Fn) => unknown, fn: Fn) => {
    const g = typeof fn === 'function' ? guard(fn) : fn;
    const id = start((...a: unknown[]) => {
      timerEnded(appId, id);
      return typeof g === 'function' ? g(...a) : undefined;
    });
    timerStarted(appId, id);
    return id as any;
  };
  const clear = (real: (id: any) => void) => (id?: any) => {
    timerEnded(appId, id);
    real(id);
  };
  const clears = { timeout: clear(clearTimeout), interval: clear(clearInterval), frame: clear((id) => cancelAnimationFrame(id)) };
  const timers = {
    setTimeout: (fn: Fn, ms?: number, ...a: unknown[]) => ends(once((f) => setTimeout(f, ms, ...a), fn), clears.timeout),
    setInterval: (fn: Fn, ms?: number, ...a: unknown[]) => {
      const id = setInterval(typeof fn === 'function' ? guard(fn) : fn, ms, ...a);
      timerStarted(appId, id);
      return ends(id, clears.interval);
    },
    requestAnimationFrame: (fn: Fn) => once((f) => requestAnimationFrame(f as FrameRequestCallback), fn),
    clearTimeout: clears.timeout,
    clearInterval: clears.interval,
    cancelAnimationFrame: clears.frame,
    setImmediate: (fn: Fn, ...a: unknown[]) => (globalThis as any).setImmediate(guard(fn), ...a),
    queueMicrotask: (fn: () => void) => queueMicrotask(guard(fn)),
  };

  function wrapReact(React: any) {
    const createElement = (type: unknown, props: unknown, ...children: unknown[]) =>
      React.createElement(type, guardProps(props), ...children);
    return { ...React, createElement };
  }

  function wrapJsxRuntime(rt: any) {
    return {
      ...rt,
      jsx: (type: unknown, props: unknown, key?: unknown) => rt.jsx(type, guardProps(props), key),
      jsxs: (type: unknown, props: unknown, key?: unknown) => rt.jsxs(type, guardProps(props), key),
    };
  }

  return { guard, timers, wrapReact, wrapJsxRuntime };
}
