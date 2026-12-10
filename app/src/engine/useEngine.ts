import { useMemo, useSyncExternalStore } from 'react';
import { getState, subscribe, updateFixOf, type EngineState, type UpdateFixItem } from './client';
import { shallowEqual, sliceGetter } from './select';

/** The engine connection and turn state, re-rendering on every change. */
export function useEngine(): EngineState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/**
 * Part of the engine state, re-rendering only when that part changes (select.ts).
 * `deps` are what `select` reads besides the state, like a useMemo's.
 */
export function useEngineSlice<T>(select: (s: EngineState) => T, deps: readonly unknown[], equal: (a: T, b: T) => boolean = shallowEqual): T {
  const get = useMemo(() => sliceGetter(getState, select, equal), deps); // eslint-disable-line react-hooks/exhaustive-deps
  return useSyncExternalStore(subscribe, get, get);
}

/**
 * One app's Getting fixed item (SPEC 3.3), re-rendering only when it changes:
 * the hosts (home, every mini-app) use it without re-rendering on every turn step.
 */
export function useUpdateFix(appId: string | null): UpdateFixItem | null {
  const get = () => (appId ? updateFixOf(appId) : null);
  return useSyncExternalStore(subscribe, get, get);
}
