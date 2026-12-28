// The engine status for onboarding, Grid and EngineSetup (types in
// ../engine/types.ts). When the v2 engine runs (inside Hatch, no Termux), this
// is the v2 agent's hatchEngine (../engine/hatchEngine.ts). When the engine is
// Termux (the fallback, or mode 'termux'), the status is derived from Termux
// here, which says more than the native side can: Termux not set up ->
// phase "failed", reason "needsTermux"; setup.sh running -> "preparing";
// hatchd connected -> "ready".
import React from 'react';
import { AppState } from 'react-native';
import HatchRuntime from '../../../modules/hatch-runtime';
import * as engine from '../engine/client';
import type { EngineStatus, HatchEngineApi } from '../engine/types';
import { retriesItself } from './flow';
import { hatchEngine as v2 } from '../engine/hatchEngine';

function v2Status(): EngineStatus | null {
  try {
    return v2.status();
  } catch {
    return null;
  }
}

/** v2's status while it is the engine; otherwise the Termux status below. */
function combined(): EngineStatus {
  const v = v2Status();
  if (v && v.engine === 'v2') return v;
  return legacyStatus(v?.fellBack ?? false, v?.fallback ?? null);
}

function legacyStatus(fellBack = false, fallback: string | null = null): EngineStatus {
  const base: EngineStatus = {
    phase: 'idle',
    engine: 'termux',
    fellBack,
    fallback,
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

let current = combined();
const listeners = new Set<(s: EngineStatus) => void>();
let polling: ReturnType<typeof setInterval> | null = null;

function refresh() {
  const next = combined();
  const same =
    next.phase === current.phase &&
    next.reason === current.reason &&
    next.engine === current.engine &&
    next.fellBack === current.fellBack &&
    next.fallback === current.fallback &&
    next.claudeVersion === current.claudeVersion &&
    (next.progress?.fraction ?? null) === (current.progress?.fraction ?? null);
  if (same) return;
  current = next;
  listeners.forEach((l) => l(current));
}

function ensurePolling() {
  if (polling) return;
  // Termux has no events, so it is polled; v2 pushes its own.
  polling = setInterval(() => current.engine === 'termux' && refresh(), 1000);
  engine.subscribe(refresh);
  try {
    v2.onStatus(refresh);
  } catch {}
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
    // v2 decides (mode auto may fall back to Termux).
    await v2.start().catch(() => {});
    if (combined().engine === 'termux') {
      // Termux: the engine files go to /sdcard first; hatchd is started through Termux.
      await HatchRuntime.installEngineFiles().catch(() => 0);
    }
    engine.connect();
  },
  retry: async () => {
    if (combined().engine === 'v2') await v2.retry();
    else engine.restartEngine();
  },
  setMode: (m) => v2.setMode(m),
  mode: () => v2.mode(),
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

/** How often a download that broke off is tried again while somebody waits. */
const RETRY_MS = 5000;

/** The engine's status, without the flicker of each new try: a failure stays until something moves again. */
export function useSteadyStatus(): EngineStatus {
  const now = useEngineStatus();
  const last = React.useRef(now);
  if (!(last.current.phase === 'failed' && now.engine === last.current.engine && (now.phase === 'preparing' || now.phase === 'idle'))) last.current = now;
  const again = retriesItself(now);
  React.useEffect(() => {
    if (!again) return;
    const id = setInterval(() => AppState.currentState === 'active' && void hatchEngine.retry(), RETRY_MS);
    return () => clearInterval(id);
  }, [again]);
  return last.current;
}
