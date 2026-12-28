// The first ideas (design/EXAMPLES.md): what to say when nothing comes to mind.
// Each is word for word a request of research/premium/prompts.mjs (firstRun.test.ts
// holds the two together): Claude made each as an app that passed the checks of its
// day (runs/after). The ones that suit the apps on this phone come first. That list
// is read here and goes nowhere.
import type { InstalledApp } from '../../../modules/hatch-launcher';

export type Idea = { text: string; glyph: string; /** Apps that say this one suits the person. */ suits?: RegExp };

export const IDEAS: Idea[] = [
  { text: 'A habit tracker for my daily habits, like reading, stretching and no phone after 10pm', glyph: 'calendar-check', suits: /./ },
  { text: "What's on this weekend: show my calendar for Saturday and Sunday", glyph: 'calendar-weekend', suits: /calendar/i },
  { text: 'Plant watering reminders: keep track of my plants and when each one needs water', glyph: 'sprout', suits: /plant|garden/i },
  { text: 'A workout timer for intervals, like 40 seconds on and 20 off for 8 rounds', glyph: 'timer-outline', suits: /strava|fitness|workout|\bgym|garmin|fitbit|shealth|runkeeper|hevy|strong\b/i },
];

/** Three ideas, the ones that suit this phone first. */
export function ideasFor(apps: Pick<InstalledApp, 'package' | 'label'>[]): Idea[] {
  const names = apps.map((a) => `${a.package} ${a.label}`);
  const suits = (i: Idea) => (i.suits && names.some((n) => i.suits!.test(n)) ? 0 : 1);
  return [...IDEAS].sort((a, b) => suits(a) - suits(b)).slice(0, 3);
}
