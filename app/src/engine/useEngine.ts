import { useSyncExternalStore } from 'react';
import { getState, subscribe, type EngineState } from './client';

/** The engine connection and turn state, re-rendering on every change. */
export function useEngine(): EngineState {
  return useSyncExternalStore(subscribe, getState, getState);
}
