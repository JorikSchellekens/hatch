// hatchEngine: the engine status API (types and docs in ./types.ts).
// Native side: modules/hatch-engine (EngineV2.kt).
import HatchEngine from '../../../modules/hatch-engine';
import type { EngineMode, EngineStatus, HatchEngineApi } from './types';

const idle: EngineStatus = {
  phase: 'idle',
  engine: 'v2',
  fellBack: false,
  fallback: null,
  progress: null,
  reason: null,
  detail: null,
  claudeVersion: null,
  at: 0,
};

let current: EngineStatus = idle;
const listeners = new Set<(s: EngineStatus) => void>();
let subscribed = false;

function set(s: EngineStatus) {
  current = s;
  listeners.forEach((l) => {
    try {
      l(s);
    } catch {}
  });
}

function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;
  try {
    HatchEngine.addListener('onStatus', set);
    current = HatchEngine.status();
  } catch {}
}

export const hatchEngine: HatchEngineApi = {
  status() {
    ensureSubscribed();
    try {
      current = HatchEngine.status();
    } catch {}
    return current;
  },
  onStatus(listener) {
    ensureSubscribed();
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  async start() {
    ensureSubscribed();
    HatchEngine.start();
  },
  async retry() {
    ensureSubscribed();
    HatchEngine.start();
  },
  async setMode(mode: EngineMode) {
    HatchEngine.setMode(mode);
  },
  mode() {
    try {
      return HatchEngine.mode();
    } catch {
      return 'auto';
    }
  },
};

/** Restart hatchd in whichever engine runs (v2 here; the caller handles Termux). */
export function restartV2() {
  ensureSubscribed();
  HatchEngine.restart();
}
