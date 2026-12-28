// Apps being worked on, ready, or needing the owner, after they asked and moved
// away (owner request 2026-12-06). hatchd keeps the state; the host pushes it
// here, with the look from home/ui.json "status", so AppIcon and the home app's
// own code can draw it. One store per JS instance.
//   working  Claude is changing (or making) the app
//   ready    done while the app was not on screen; until it is opened once (any
//            route), its line is swiped away, or 12 hours pass (hatchd READY_FOR_MS)
//   needs    it did not work, stopped halfway, or waits for sign-in or Claude's limit;
//            until opened or swiped away
// Work nobody asked for (the after-update fix) is only ever "working", with
// unasked: true; the icon ring may show it, the bar's line does not.
import React from 'react';

export type AppStatusState = 'working' | 'ready' | 'needs';
export type AppStatusItem = {
  appId: string;
  name: string;
  state: AppStatusState;
  /** A new app being made (its icon is the placeholder until Claude draws one). */
  isNew: boolean;
  /** For needs: what happened. */
  why: 'failed' | 'interrupted' | 'signin' | 'limit' | 'question' | null;
  /** A new app that never worked: hatchd removed it, so there is no icon. */
  removed: boolean;
  /** What the owner asked for. */
  text: string;
  t: number;
  /** Work nobody asked for (the after-update fix): quiet, never in the bar's line. */
  unasked?: boolean;
  /**
   * The first copy of an Android app failed: there is no copy to open, so the line offers
   * Try again (not Open), and opening the original does not clear it.
   */
  retry?: boolean;
};

/** home/ui.json "status": how it looks. Hatch fills in defaults and checks every value. */
export type AppStatusLook = {
  working: 'ring' | 'none';
  ready: 'dot' | 'ring' | 'none';
  bar: boolean;
  notify: boolean;
};

export const APP_STATUS_LOOK: AppStatusLook = { working: 'ring', ready: 'dot', bar: true, notify: true };

type Snapshot = { items: AppStatusItem[]; look: AppStatusLook };
let snap: Snapshot = { items: [], look: APP_STATUS_LOOK };
const byId = new Map<string, AppStatusItem>();
const listeners = new Set<() => void>();

/** Host only: the latest state from hatchd and the look from ui.json. */
export function setAppStatus(items: AppStatusItem[], look: AppStatusLook = snap.look): void {
  if (items === snap.items && look === snap.look) return;
  snap = { items, look };
  byId.clear();
  for (const e of items) byId.set(e.appId, e);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Every app with a state, oldest first, and the look. */
export function useAppStatuses(): Snapshot {
  return React.useSyncExternalStore(subscribe, () => snap, () => snap);
}

/** One app's state, or null. */
export function useAppStatus(id: string | null | undefined): AppStatusItem | null {
  return React.useSyncExternalStore(
    subscribe,
    () => (id ? byId.get(id) ?? null : null),
    () => null
  );
}

export function getAppStatus(id: string): AppStatusItem | null {
  return byId.get(id) ?? null;
}

/**
 * The status id an icon shows: a mini-app's own id; for an ordinary Android
 * app, "android:<package>" of the original (a copy's row carries copyOf), so
 * the ring stays on the same tile when the copy takes the original's place
 * (hatchd androidTurns.mjs).
 */
export function statusIdOf(item: { type: string; id?: string; package?: string; copyOf?: string }): string | null {
  if (item.type === 'mini') return item.id ?? null;
  if (item.type === 'app' && item.package) return `android:${item.copyOf ?? item.package}`;
  return null;
}

let onOpened: ((id: string) => void) | null = null;

/** Host only: an app with a ready or needs mark was opened from an icon (tell hatchd it was seen). */
export function setStatusOpened(fn: ((id: string) => void) | null): void {
  onOpened = fn;
}

/**
 * An icon opened the app behind `id` (statusIdOf): its ready or needs mark goes, as when
 * a Hatch app's window shows. Android apps have no Hatch window to say so. A failed first
 * copy stays (its line is Try again; opening the original is not seeing it).
 */
export function statusOpened(id: string | null): void {
  const e = id ? byId.get(id) : null;
  if (!e || e.state === 'working' || e.retry) return;
  onOpened?.(e.appId);
}

const RANK: Record<AppStatusState, number> = { needs: 0, ready: 1, working: 2 };

/**
 * What one short line should talk about: the most pressing app (needs you,
 * then ready, then working; newest first), and how many others there are.
 * `skip`: apps not to mention (the one on screen, the one the bar shows).
 * Unasked work is never mentioned.
 */
export function statusSummary(items: AppStatusItem[], skip: (e: AppStatusItem) => boolean = () => false): { top: AppStatusItem; others: number; working: number } | null {
  const list = items.filter((e) => !e.unasked && !skip(e));
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => RANK[a.state] - RANK[b.state] || b.t - a.t);
  return { top: sorted[0], others: list.length - 1, working: list.filter((e) => e.state === 'working').length };
}
