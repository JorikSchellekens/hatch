import { useSyncExternalStore } from 'react';
import { getState, subscribe, updateFixOf, type EngineState, type UpdateFixItem } from './client';

/** The engine connection and turn state, re-rendering on every change. */
export function useEngine(): EngineState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/**
 * One app's Getting fixed item (SPEC 3.3), re-rendering only when it changes:
 * the hosts (home, every mini-app) use it without re-rendering on every turn step.
 */
export function useUpdateFix(appId: string | null): UpdateFixItem | null {
  const get = () => (appId ? updateFixOf(appId) : null);
  return useSyncExternalStore(subscribe, get, get);
}
