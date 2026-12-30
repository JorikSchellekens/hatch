// Working away (READY_PILL_AUDIT.md): another app is being changed, is ready, or needs the person.
// Its line lives in the idle pill and settles into a dot.
import React from 'react';
import { useHaptics, type AppStatusItem } from '@hatch/kit';
import * as engine from '../engine/client';
import { heldFor, onHeld } from '../runtime/heldVersions';
import { openAndroidApp } from '../runtime/androidTurn';
import HatchRuntime from '../../../modules/hatch-runtime';
import { useAppStatusSync } from './appStatusSync';
import { awayLine, awayShow, heldLine, type AwayLine } from './awayLine';

/** Working away: which lines were announced and when (awayLine.ts awayShow), shared by every bar in this JS instance. */
const ANNOUNCED = new Map<string, number>();

/** The news, if there is any. */
export function useAwayNews({ appId, turn, status, line }: { appId: string | null; turn: engine.Turn | null; status: AppStatusItem[]; /** ui.json status.bar. */ line: boolean }) {
  useAppStatusSync();
  // Working away (owner request 2026-12-06): another app being changed, ready, or needing
  // you. Never the app on screen, never the turn this bar already shows.
  // A finished change that waits for a calm moment comes first: it is about the app on screen (runtime/versions.ts).
  const held = React.useSyncExternalStore(onHeld, () => heldFor(appId ?? 'home'));
  const heldAt = React.useMemo(() => (held ? Date.now() : 0), [held]);
  const away: AwayLine | null = held ? heldLine(appId ?? 'home', heldAt) : line ? awayLine(status, (e) => e.appId === appId || (!!turn && e.appId === turn.appId)) : null;
  // News is announced only while this bar's window is in front (home: "home").
  const front = React.useSyncExternalStore(engine.onVisibleChange, () => engine.isVisible(appId ?? 'home'));
  return { held, away, front };
}

/** How it shows now, and what a tap or a swipe does with it. `free`: the idle pill has room for it. */
export function useAway({ held, away, front, free, resting, putBack }: ReturnType<typeof useAwayNews> & { free: boolean; resting: boolean; putBack(words: string): void }) {
  const h = useHaptics();
  const [, setAwayTick] = React.useState(0);
  const aw = free && !resting ? awayShow(away, ANNOUNCED, front, Date.now()) : { show: away ? ('dot' as const) : ('none' as const), until: null };
  const lineOn = !!away && aw.show === 'line';
  // The line just left: the idle label waits for it to fade out, so the two never overlap.
  React.useEffect(() => {
    if (aw.until === null) return;
    const id = setTimeout(() => setAwayTick((n) => n + 1), Math.max(0, aw.until - Date.now()) + 16);
    return () => clearTimeout(id);
  }, [aw.until]);
  /** A sideways or downward swipe on the pill: ready and needs lines are dismissed (all apps the line names); a working line settles into its dot. */
  const dismissAway = () => {
    if (!away) return;
    h.tap();
    if (away.tone === 'working' || away.action === 'show') {
      ANNOUNCED.set(away.key, -Infinity);
      setAwayTick((n) => n + 1);
      return;
    }
    for (const id of away.appIds) engine.dismissStatus(id);
  };
  const openAway = () => {
    if (!away) return;
    h.tap();
    if (away.action === 'show') return held?.();
    if (away.action === 'retry') {
      // An Android app whose first copy failed: the change runs again, as Try again on a failed turn.
      if (engine.isAndroidApp(away.appId) && engine.retryAndroidApp(away.appId, away.name, away.retryText)) return;
      // A new app that never worked has no icon: put the words back to try again.
      engine.dismissStatus(away.appId);
      putBack(away.retryText);
      return;
    }
    // A changed Android app opens itself (its copy), and its line goes, as for Hatch apps.
    if (engine.isAndroidApp(away.appId)) {
      openAndroidApp(away.appId);
      return;
    }
    try {
      HatchRuntime.openApp(away.appId, null, null);
    } catch {}
  };
  return { aw, lineOn, dismissAway, openAway };
}
