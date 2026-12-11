// A slice of the engine state that only changes when the parts it reads change.
// Every engine message (each tool step and text of a turn) replaces the state
// object; a Hatch bar that reads the whole state re-renders on all of them, in
// every window of the instance. A slice keeps its previous value while it is
// equal, so React skips the render.
import type { EngineState } from './client';

/** Same keys, each value the same object (Object.is); arrays compare element by element. */
export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !Object.is((a as any)[k], (b as any)[k])) return false;
  return true;
}

/**
 * A snapshot getter for useSyncExternalStore: `select` runs once per new state,
 * and the previous result is returned while `equal` says nothing changed.
 */
export function sliceGetter<T>(getState: () => EngineState, select: (s: EngineState) => T, equal: (a: T, b: T) => boolean = shallowEqual): () => T {
  let last: { state: EngineState; value: T } | null = null;
  return () => {
    const state = getState();
    if (last && last.state === state) return last.value;
    const value = select(state);
    if (last && equal(last.value, value)) {
      last.state = state;
      return last.value;
    }
    last = { state, value };
    return value;
  };
}

/** What a Hatch bar reads: its own turns (started here, or running in its app) and the connection. */
export type BarSlice = Pick<EngineState, 'appStatus' | 'connected' | 'down' | 'loggedIn' | 'login'> & { mine: EngineState['turns'] };

export function barSlice(s: EngineState, appId: string | null): BarSlice {
  return {
    mine: s.turns.filter((t) => (appId === null ? t.from === null : t.from === appId || t.appId === appId)),
    appStatus: s.appStatus,
    connected: s.connected,
    down: s.down,
    loggedIn: s.loggedIn,
    login: s.login,
  };
}

export function barSliceEqual(a: BarSlice, b: BarSlice): boolean {
  return shallowEqual(a.mine, b.mine) && shallowEqual({ ...a, mine: null }, { ...b, mine: null });
}
