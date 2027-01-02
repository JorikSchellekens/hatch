// The live ui.json (SPEC 3.4) for the bar and sheets. Read once, then again
// whenever the file changes (HatchRuntime.watchUi). Older shells without the
// watch read it once; a broken file keeps the last good look.
import React from 'react';
import HatchRuntime from '../../../modules/hatch-runtime';
import { setVibration } from '../../../packages/kit/src/extra';
import { UI_DEFAULTS, parseUi, type HatchUi } from './hatchUi';

let current: HatchUi = UI_DEFAULTS;
let key = JSON.stringify(current);
const listeners = new Set<() => void>();
let started = false;

function load() {
  let text: string | null = null;
  try {
    text = HatchRuntime.readUi?.() ?? null;
  } catch {
    return;
  }
  const next = parseUi(text);
  if (!next) return;
  const k = JSON.stringify(next);
  if (k === key) return;
  current = next;
  setVibration(next.vibration);
  key = k;
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  load();
  try {
    HatchRuntime.addListener('onUiChanged', load);
    HatchRuntime.watchUi?.();
  } catch {}
}

/** Reads it again now, after Hatch wrote it itself. */
export const reloadUi = load;

export function useHatchUi(): HatchUi {
  React.useEffect(start, []);
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current
  );
}
