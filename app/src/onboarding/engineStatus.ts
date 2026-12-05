// The engine status for onboarding, Grid and EngineSetup (types in
// ../engine/types.ts). The v2 engine's own `hatchEngine` (../engine/hatchEngine.ts)
// is not on main yet. Until it lands, this adapter derives an EngineStatus from
// the Termux engine (v1): Termux not set up -> engine "termux", phase "failed",
// reason "needsTermux"; setup.sh running -> "preparing"; hatchd connected -> "ready".
// When hatchEngine.ts lands, replace the body of this file with:
//   export { hatchEngine } from '../engine/hatchEngine';
// and keep useEngineStatus() below.
import React from 'react';
import { AppState } from 'react-native';
import HatchRuntime from '../../../modules/hatch-runtime';
import * as engine from '../engine/client';
import type { EngineMode, EngineStatus, HatchEngineApi } from '../engine/types';

function legacyStatus(): EngineStatus {
  const base: EngineStatus = {
    phase: 'idle',
    engine: 'termux',
    fellBack: false,
    progress: null,
    reason: null,
    detail: null,
    claudeVersion: null,
    at: Date.now(),
  };
  if (engine.getState().connected) return { ...base, phase: 'ready' };
  let termux;
  try {
    termux = HatchRuntime.termuxStatus();
  } catch (e) {
    return { ...base, phase: 'failed', reason: 'needsTermux', detail: String(e) };
  }
  let setup: { step: number; state: 'running' | 'done' | 'failed' } | null = null;
  try {
    setup = termux.setupStatus ? JSON.parse(termux.setupStatus) : null;
  } catch {}
  if (!termux.installed || termux.playBuild || !termux.permission || !setup || setup.state === 'failed') {
    return { ...base, phase: 'failed', reason: 'needsTermux' };
  }
  if (setup.state === 'running') {
    const fraction = Math.max(0, Math.min(1, (setup.step - 0.5) / 4));
    return { ...base, phase: 'preparing', progress: { bytes: 0, total: null, fraction } };
  }
  return { ...base, phase: 'starting' };
}

let current = legacyStatus();
const listeners = new Set<(s: EngineStatus) => void>();
let polling: ReturnType<typeof setInterval> | null = null;
let mode: EngineMode = 'auto';

function refresh() {
  const next = legacyStatus();
  const same =
    next.phase === current.phase &&
    next.reason === current.reason &&
    next.engine === current.engine &&
    (next.progress?.fraction ?? null) === (current.progress?.fraction ?? null);
  if (same) return;
  current = next;
  listeners.forEach((l) => l(current));
}

function ensurePolling() {
  if (polling) return;
  polling = setInterval(refresh, 1000);
  engine.subscribe(refresh);
  AppState.addEventListener('change', (a) => a === 'active' && refresh());
}

export const hatchEngine: HatchEngineApi = {
  status: () => {
    ensurePolling();
    refresh();
    return current;
  },
  onStatus: (fn) => {
    ensurePolling();
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  start: async () => {
    ensurePolling();
    // v1: the engine files go to /sdcard first; hatchd is started through Termux.
    await HatchRuntime.installEngineFiles().catch(() => 0);
    engine.connect();
  },
  retry: async () => {
    engine.restartEngine();
  },
  setMode: async (m) => {
    mode = m;
  },
  mode: () => mode,
};

/** The engine status, re-rendering on every change. */
export function useEngineStatus(): EngineStatus {
  const [s, setS] = React.useState<EngineStatus>(() => hatchEngine.status());
  React.useEffect(() => {
    setS(hatchEngine.status());
    return hatchEngine.onStatus(setS);
  }, []);
  return s;
}

/** True when the Termux setup screens (EngineSetup) are the way forward. */
export function needsTermux(s: EngineStatus): boolean {
  return s.engine === 'termux' && s.phase === 'failed' && s.reason === 'needsTermux';
}
