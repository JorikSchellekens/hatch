// The first minute (SPEC 5), kept pure so every path is unit tested
// (app/src/runtime/test/firstRun.test.ts). FirstRun.tsx draws it.
//
// One idea: say what you want, and watch it appear. What a person came for is
// the goal; the only steps are what that goal cannot do without:
//   wish      say or pick it (or look around first)
//   folder    Hatch's folder on the phone: home and every app live there
//   signin    Claude, which makes the thing
// Which step shows follows from what is already true, so nothing has to
// remember where somebody was: killed half way, or back from Android's
// settings, Hatch opens on the step that is still missing.

/** What a person came for. Kept in Hatch's private storage until it is done. */
export type Goal =
  /** Something to make: their words, and whether they were one of Hatch's ideas (always a new app). */
  | { kind: 'wish'; text: string; idea: boolean; id: string }
  /** Look around first: home, without Claude. */
  | { kind: 'look' }
  /** A link somebody sent: it only needs the folder, then it opens (SPEC 6.5, 6.10). */
  | { kind: 'link'; link: string };

export type Step = 'wish' | 'folder' | 'signin' | 'done';

export type Facts = {
  /** All files access (Hatch's folder on the phone). */
  files: boolean;
  /** Signed in to Claude (null: not known yet, the engine is not running). */
  signedIn: boolean | null;
};

export function stepFor(goal: Goal | null, f: Facts): Step {
  if (!goal) return 'wish';
  if (!f.files) return 'folder';
  // Home and a shared app work without Claude; the bar asks when Claude is needed.
  return goal.kind === 'wish' && f.signedIn !== true ? 'signin' : 'done';
}

/** The goal as it was kept, or null when it is not one (nothing there, or damaged). */
export function readGoal(json: string | null): Goal | null {
  try {
    const g = JSON.parse(json ?? 'null') as Partial<Record<string, unknown>> | null;
    if (g?.kind === 'look') return { kind: 'look' };
    if (g?.kind === 'link' && typeof g.link === 'string' && g.link) return { kind: 'link', link: g.link };
    if (g?.kind === 'wish' && typeof g.text === 'string' && g.text.trim() && typeof g.id === 'string' && g.id) return { kind: 'wish', text: g.text, idea: g.idea === true, id: g.id };
  } catch {}
  return null;
}

/** A Hatch link (an app or a group) that opened Hatch before it was set up. */
export function linkGoal(url: string | null | undefined): Extract<Goal, { kind: 'link' }> | null {
  return url && /^https:\/\/[^/]+\/(a|j)\/[^/]+/.test(url) ? { kind: 'link', link: url } : null;
}

// ---- First run or not ----------------------------------------------------------

/**
 * Apps Hatch ships (they exist on a fresh install too, so they do not count as the owner's).
 * Exactly the apps in package.json `bundle:defaults` (firstRun.test.ts checks).
 */
export const SHIPPED_APPS: ReadonlySet<string> = new Set(['home', 'automations', 'swapshop', 'trip-split', 'chores', 'shopping-list', 'group-chat']);

/** How many apps the owner has (null when Hatch cannot read its folder yet). */
export function ownAppCount(ids: string[] | null): number | null {
  if (!ids) return null;
  return ids.filter((id) => !SHIPPED_APPS.has(id)).length;
}

/**
 * Anyone set up before, or with apps of their own (a phone that kept
 * /sdcard/Hatch across a reinstall), goes home and is never asked again.
 */
export function isFirstRun(i: { onboarded: boolean; ownApps: number | null }): boolean {
  return !i.onboarded && !(i.ownApps !== null && i.ownApps > 0);
}

// ---- Getting ready ---------------------------------------------------------------

type Ready = { phase: string; reason: string | null; detail: string | null; progress: { bytes: number; total: number | null } | null };

/** Whole megabytes got and to get while the engine downloads; null when there is no true number to show. */
export function megabytes(s: Ready): { got: number; all: number } | null {
  const p = s.phase === 'downloading' ? s.progress : null;
  return p?.total ? { got: Math.floor(p.bytes / 1e6), all: Math.ceil(p.total / 1e6) } : null;
}

/** "need 580 MB, have 212 MB" (EngineV2.kt) as numbers. */
export function spaceShort(s: Ready): { need: number; have: number } | null {
  const m = s.reason === 'storage' ? /need (\d+) MB, have (\d+) MB/.exec(s.detail ?? '') : null;
  return m ? { need: Number(m[1]), have: Number(m[2]) } : null;
}

/** Stopped for something that passes by itself: try again while somebody waits. */
export function retriesItself(s: Ready): boolean {
  return s.phase === 'failed' && (s.reason === 'offline' || s.reason === 'download');
}
