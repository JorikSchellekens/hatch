// The first-run tour's order and rules (SPEC 5), kept pure so every path is
// unit tested (app/src/runtime/test/onboardingFlow.test.ts). Onboarding.tsx
// wires it to the screens, the engine and Android.
//
// Two kinds of step:
//   - teaching scenes (hello, talk, change, actions, rules, rescue, yours):
//     the person does something and sees Hatch respond. "Skip" jumps past all
//     of them to the next setup step.
//   - setup steps (files, signin, extras, home): the real things Hatch needs.
//     Each one is hidden once it is already done (files allowed, signed in,
//     Hatch already the home app), so the tour again from Settings only
//     teaches.
// The finale (first) is always last.

export const STEPS = [
  'hello',
  'files',
  'talk',
  'change',
  'actions',
  'rules',
  'rescue',
  'yours',
  'signin',
  'extras',
  'home',
  'first',
] as const;

export type Step = (typeof STEPS)[number];

/** Steps that teach (Skip jumps past them). */
export const TEACHING: ReadonlySet<Step> = new Set<Step>(['hello', 'talk', 'change', 'actions', 'rules', 'rescue', 'yours']);

/** What is already true on this phone. */
export type Facts = {
  /** All files access (Hatch's folder on the phone). */
  files: boolean;
  /** Signed in to Claude (null: not known yet, engine not running). */
  signedIn: boolean | null;
  /** Hatch is the default home app. */
  isHome: boolean;
  /** The extras step was finished or skipped once. */
  extrasSeen: boolean;
  /** The tour again from Settings or the rescue (Hatch already set up). */
  tour: boolean;
};

export function isStep(x: unknown): x is Step {
  return typeof x === 'string' && (STEPS as readonly string[]).includes(x);
}

/** Whether a step is shown, given what is already done. */
export function shows(step: Step, f: Facts): boolean {
  switch (step) {
    case 'files':
      return !f.files;
    case 'signin':
      return f.signedIn !== true;
    case 'extras':
      // The tour again never walks permissions; Settings has them.
      return !f.tour && !f.extrasSeen;
    case 'home':
      return !f.isHome;
    default:
      return true;
  }
}

/** The steps shown now, in order (the progress dots). */
export function visibleSteps(f: Facts): Step[] {
  return STEPS.filter((s) => shows(s, f));
}

/** The first shown step at or after `from` (index order); 'first' when none. */
export function firstShownFrom(from: Step, f: Facts): Step {
  const i = STEPS.indexOf(from);
  for (let k = i; k < STEPS.length; k++) if (shows(STEPS[k], f)) return STEPS[k];
  return 'first';
}

/** The step after `current`. 'first' stays 'first'. */
export function nextStep(current: Step, f: Facts): Step {
  const i = STEPS.indexOf(current);
  if (i < 0 || i >= STEPS.length - 1) return 'first';
  return firstShownFrom(STEPS[i + 1], f);
}

/** Back (the system back gesture): the shown step before `current`, or null at the start. */
export function prevStep(current: Step, f: Facts): Step | null {
  for (let k = STEPS.indexOf(current) - 1; k >= 0; k--) if (shows(STEPS[k], f)) return STEPS[k];
  return null;
}

/** "Skip": past every teaching scene to the next setup step (or the finale). */
export function skipTour(current: Step, f: Facts): Step {
  const i = STEPS.indexOf(current);
  for (let k = Math.max(i + 1, 0); k < STEPS.length; k++) {
    const s = STEPS[k];
    if (!TEACHING.has(s) && shows(s, f)) return s;
  }
  return 'first';
}

/** Where to start: a saved step from before (killed mid-way, or left for a system screen), or the beginning. */
export function resumeStep(saved: unknown, f: Facts): Step {
  return firstShownFrom(isStep(saved) ? saved : 'hello', f);
}

/** Progress dots: how many, and which one is lit. */
export function dots(current: Step, f: Facts): { count: number; index: number } {
  const v = visibleSteps(f);
  const at = v.indexOf(current);
  if (at >= 0) return { count: v.length, index: at };
  // The current step was just done (it hides itself): light the one before the next.
  const next = STEPS.indexOf(nextStep(current, f));
  return { count: v.length, index: Math.max(0, v.findIndex((s) => STEPS.indexOf(s) >= next)) };
}

// ---- Fresh install or not ----------------------------------------------------

/**
 * Apps Hatch ships (they exist on a fresh install too, so they do not count as the owner's).
 * Exactly the apps in package.json `bundle:defaults` (onboardingFlow.test.ts checks).
 */
export const SHIPPED_APPS: ReadonlySet<string> = new Set(['home', 'automations', 'swapshop', 'trip-split', 'chores', 'shopping-list', 'group-chat']);

/** How many apps the owner has (null when Hatch cannot read its folder yet). */
export function ownAppCount(ids: string[] | null): number | null {
  if (!ids) return null;
  return ids.filter((id) => !SHIPPED_APPS.has(id)).length;
}

export type StartInput = {
  /** The onboarded flag in Hatch's private storage. */
  onboarded: boolean;
  /** "Show the tour again" was asked for. */
  tourRequested: boolean;
  /** A step saved by an unfinished first run. */
  savedStep: unknown;
  /** ownAppCount(); null: not known (no files access yet, which means a fresh install). */
  ownApps: number | null;
};

export type Start =
  /** Straight to home. */
  | { show: 'home'; markOnboarded: boolean; offerTour: boolean }
  /** The first run, from `step`. */
  | { show: 'onboarding'; step: Step }
  /** The tour again (Hatch is set up). */
  | { show: 'tour' };

/**
 * Fresh install: no onboarded flag and no apps of the owner's own. Anyone with
 * apps of their own (an update from a build whose flag got lost, or a phone
 * that kept /sdcard/Hatch across a reinstall) goes straight home, is marked
 * onboarded, and gets the one-time "See what's new" card instead of being
 * walked through setup again. Nothing is reset either way.
 */
export function decideStart(i: StartInput): Start {
  if (i.tourRequested) return { show: 'tour' };
  if (i.onboarded) return { show: 'home', markOnboarded: false, offerTour: false };
  if (isStep(i.savedStep)) return { show: 'onboarding', step: i.savedStep };
  if (i.ownApps !== null && i.ownApps > 0) return { show: 'home', markOnboarded: true, offerTour: true };
  return { show: 'onboarding', step: 'hello' };
}

// ---- "Change anything by asking" (the live card) ----------------------------

export type CardLook = { tone: 'jade' | 'blue' | 'sunset'; big: boolean; round: boolean; dark: boolean };
export type CardChange = 'blue' | 'bigger' | 'round' | 'dark' | 'sunset';

export const FIRST_LOOK: CardLook = { tone: 'jade', big: false, round: false, dark: false };

/** The chips under the card, in order. */
export const CARD_CHANGES: CardChange[] = ['blue', 'bigger', 'round', 'dark'];

export function applyChange(look: CardLook, c: CardChange): CardLook {
  switch (c) {
    case 'blue':
      return { ...look, tone: look.tone === 'blue' ? 'jade' : 'blue' };
    case 'sunset':
      return { ...look, tone: look.tone === 'sunset' ? 'jade' : 'sunset' };
    case 'bigger':
      return { ...look, big: !look.big };
    case 'round':
      return { ...look, round: !look.round };
    case 'dark':
      return { ...look, dark: !look.dark };
  }
}

/**
 * What the person said to the card, as one of the demo changes. Words that
 * match nothing still change something (the next chip not tried yet), so
 * talking always gets a visible answer; `guessed` says so, and the scene says
 * that the real Hatch would do exactly what was asked.
 */
export function matchChange(text: string, tried: CardChange[] = []): { change: CardChange; guessed: boolean } {
  const s = text.toLowerCase();
  const rules: [RegExp, CardChange][] = [
    [/\b(blue|navy|sky|ocean|teal)\b/, 'blue'],
    [/\b(orange|red|pink|warm|sunset|purple|yellow|colou?rful)\b/, 'sunset'],
    [/\b(big|bigger|large|larger|huge|giant)\b/, 'bigger'],
    [/\b(round|rounder|rounded|circle|circles|soft|softer|curvy)\b/, 'round'],
    [/\b(dark|darker|black|night)\b/, 'dark'],
  ];
  for (const [re, c] of rules) if (re.test(s)) return { change: c, guessed: false };
  const next = CARD_CHANGES.find((c) => !tried.includes(c)) ?? CARD_CHANGES[tried.length % CARD_CHANGES.length];
  return { change: next, guessed: true };
}

// ---- Rules scene -----------------------------------------------------------------

/** The example rules (from the owner's own, SPEC 6.9 and the site). Strings in strings.ts. */
export const RULE_EXAMPLES = ['ride', 'spend', 'water'] as const;
export type RuleExample = (typeof RULE_EXAMPLES)[number];
