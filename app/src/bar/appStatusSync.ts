// Hands hatchd's app status (engine client) and its look (home/ui.json
// "status") to the kit, where AppIcon and home code read them; and drives the
// "being made" ring from it, so the ring turns on every icon of an app Claude
// is working on, whichever window asked, and closes when it is done.
import React from 'react';
import { getMaking, setAppStatus, setMaking, setStatusOpened, type AppStatusItem } from '@hatch/kit';
import * as engine from '../engine/client';
import { useEngineSlice } from '../engine/useEngine';
import { useHatchUi } from '../ui/useHatchUi';
import type { HatchUi } from '../ui/hatchUi';

let working = new Set<string>();
// An icon opening an Android app clears its mark in hatchd (kit statusOpened).
setStatusOpened((id) => engine.dismissStatus(id));

function sync(items: AppStatusItem[], look: HatchUi['status']) {
  setAppStatus(items, look);
  const now = new Set(items.filter((e) => e.state === 'working' && !e.removed).map((e) => e.appId));
  if (look.working === 'ring') for (const id of now) if (!working.has(id)) setMaking(id, 'making');
  // Done (or stopped, or failed): the dots close into a ring that fades.
  for (const id of working) if (!now.has(id) && getMaking(id) === 'making') setMaking(id, 'ready');
  working = now;
}

/** Called by every Hatch bar; the work is shared, so several bars in one window are fine. */
export function useAppStatusSync() {
  const appStatus = useEngineSlice((s) => s.appStatus, [], Object.is);
  const ui = useHatchUi();
  React.useEffect(() => sync(appStatus as AppStatusItem[], ui.status), [appStatus, ui.status]);
}
