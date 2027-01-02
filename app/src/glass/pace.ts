// When glass is too much for this phone, and when it may try again. The whole rule is here. The numbers are
// choices, not measurements: scripts/perf/glass.mjs gives the ones to set them by.
//
// An opening of the sheet is slow when more than a quarter of its frames came late. That alone says little: a
// phone that is busy with something else is late too. So:
// - Nothing counts while Hatch itself keeps the phone busy: the first minutes of this process (after an update
//   every app is checked and icons are drawn), the engine's start-up work, and while something is made.
// - It takes three slow openings in a row, and two within five minutes are one: other apps are busy in bursts.
// - Solid is never for good. Glass comes back after half an hour; if it is slow again within a day, after four
//   hours, then once a day. So a phone that cannot keep up changes at most once a day, and a good one that was
//   judged wrongly has its glass back soon. This is kept over a restart: a slow phone does not start all over.
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const START_BUSY = 5 * MIN;
const ENOUGH_FRAMES = 8;
const LATE = 0.25;
const TIMES = 3;
const APART = 5 * MIN;
const BACK_AFTER = [HOUR / 2, 4 * HOUR, DAY];

export type Pace = { /** Slow openings in a row. */ slow: number; lastSlow: number; /** Solid until then; 0: never was. */ until: number; /** How often in a row glass was tried and slow. */ tries: number };
export const NEW_PACE: Pace = { slow: 0, lastSlow: 0, until: 0, tries: 0 };

/** Is an opening now about the glass, or is Hatch busy? `started`: ms since this process began. */
export const counts = (o: { started: number; startup: boolean; working: boolean }) => o.started >= START_BUSY && !o.startup && !o.working;

/** After an opening that counts, at `at` on the clock. */
export function opened(p: Pace, o: { frames: number; late: number; at: number }): Pace {
  if (o.frames < ENOUGH_FRAMES) return p;
  if (o.late / o.frames <= LATE) return p.slow ? { ...p, slow: 0 } : p;
  if (p.slow && o.at >= p.lastSlow && o.at - p.lastSlow < APART) return p;
  if (p.slow + 1 < TIMES) return { ...p, slow: p.slow + 1, lastSlow: o.at };
  const tries = p.until && o.at - p.until < DAY ? p.tries + 1 : 1;
  return { slow: 0, lastSlow: o.at, until: o.at + BACK_AFTER[Math.min(tries, BACK_AFTER.length) - 1], tries };
}

/** How long the sheet stays solid from now; 0: glass. A clock that was put back does not make it longer. */
export const solidFor = (p: Pace, now: number) => (p.until - now > 0 && p.until - now <= DAY ? p.until - now : 0);
