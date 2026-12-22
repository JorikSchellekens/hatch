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
import type { OnRelease } from './resources';

type Fn = (...args: any[]) => any;

export function makeGuards(appId: string, log: (level: string, args: unknown[]) => void, release?: OnRelease) {
  const cache = new WeakMap<Fn, Fn>();
  let released = false;
  release?.(() => { released = true; });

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
      if (released) return;
      try {
        const r = fn.apply(this, args);
        // A rejected promise from an async handler is logged (so auto-fix can
        // read it), not turned into a crash: RN would not crash on it either.
        if (r && typeof (r as Promise<unknown>).then === 'function' && typeof (r as Promise<unknown>).catch === 'function') {
          (r as Promise<unknown>).catch(onAsyncError);
        }
        return r;
      } catch (e) {
        if (release) onAsyncError(e);
        else crashApp(appId, e);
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

  const timers = {
    setTimeout: (fn: Fn, ms?: number, ...a: unknown[]) => setTimeout(typeof fn === 'function' ? guard(fn) : fn, ms, ...a),
    setInterval: (fn: Fn, ms?: number, ...a: unknown[]) => setInterval(typeof fn === 'function' ? guard(fn) : fn, ms, ...a),
    requestAnimationFrame: (fn: Fn) => requestAnimationFrame(guard(fn)),
    setImmediate: (fn: Fn, ...a: unknown[]) => (globalThis as any).setImmediate(guard(fn), ...a),
    queueMicrotask: (fn: () => void) => queueMicrotask(guard(fn)),
  };
  const clearTimers = {
    clearTimeout,
    clearInterval,
    cancelAnimationFrame: (id: number) => cancelAnimationFrame(id),
    clearImmediate: (id: number) => (globalThis as any).clearImmediate(id),
  };
  if (release) {
    // Pair the timers injected into a headless bundle with its own cancellation
    // functions, so completed and explicitly canceled timers leave the scope.
    const track = (
      schedule: (fn: Fn, ...args: any[]) => any,
      cancel: (id: any) => void,
      repeat = false,
    ) => {
      const pending = new Map<any, () => void>();
      return {
        schedule(fn: Fn, ...args: any[]) {
          const id = schedule((...values: any[]) => {
            if (!repeat) {
              pending.get(id)?.();
              pending.delete(id);
            }
            fn(...values);
          }, ...args);
          pending.set(id, release(() => { cancel(id); pending.delete(id); }));
          return id;
        },
        cancel(id: any) {
          pending.get(id)?.();
          pending.delete(id);
          cancel(id);
        },
      };
    };
    const timeout = track(timers.setTimeout, clearTimeout);
    const interval = track(timers.setInterval, clearInterval, true);
    const frame = track(timers.requestAnimationFrame, clearTimers.cancelAnimationFrame);
    const immediate = track(timers.setImmediate, clearTimers.clearImmediate);
    timers.setTimeout = timeout.schedule;
    timers.setInterval = interval.schedule;
    timers.requestAnimationFrame = frame.schedule;
    timers.setImmediate = immediate.schedule;
    clearTimers.clearTimeout = timeout.cancel;
    clearTimers.clearInterval = interval.cancel;
    clearTimers.cancelAnimationFrame = frame.cancel;
    clearTimers.clearImmediate = immediate.cancel;
  }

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

  return { guard, timers, clearTimers, wrapReact, wrapJsxRuntime };
}
