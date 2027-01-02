// What the first minute keeps, in Hatch's private storage (SecureStore, which
// Android clears on uninstall). Native storage, so every React instance in the
// app (MainActivity, home, the rescue) sees the same:
//   hatch.onboarded.v1  '1' once the first run is over (or was never needed)
//   hatch.goal.v1       what the person came for, until it is done (flow.ts Goal)
//   hatch.draft.v1      what stands in the first minute's field, not said yet
//   hatch.asks.v1       the questions home asked and got an answer to (asks.ts)
//   hatch.setup.v1      '1' while "What Hatch may do" waits to be shown (open.ts)
import * as SecureStore from 'expo-secure-store';
import { readGoal, type Goal } from './flow';
import { ALL_ASKS, type AskId } from './asks';

const ONBOARDED = 'hatch.onboarded.v1';
const GOAL = 'hatch.goal.v1';
const DRAFT = 'hatch.draft.v1';
const ASKS = 'hatch.asks.v1';
const SETUP = 'hatch.setup.v1';
/** From the tour (until December 2026): read once by asked(), then gone. */
const TOUR_EXTRAS = 'hatch.onboarding.extras.v1';
const TOUR_KEYS = [TOUR_EXTRAS, 'hatch.onboarding.step.v1', 'hatch.tour.requested.v1', 'hatch.tour.offered.v1'];

function get(key: string): string | null {
  try {
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string | null): void {
  try {
    if (value === null) void SecureStore.deleteItemAsync(key);
    else SecureStore.setItem(key, value);
  } catch {}
}

export const isOnboarded = () => get(ONBOARDED) === '1';
export const setOnboarded = () => set(ONBOARDED, '1');

// Answers also stay in this instance, so a card is not shown twice when storage fails.
let goalHere: Goal | null | undefined;
export function goal(): Goal | null {
  return goalHere === undefined ? readGoal(get(GOAL)) : goalHere;
}
export function setGoal(g: Goal | null): void {
  goalHere = g;
  set(GOAL, g && JSON.stringify(g));
}
/** Another window may have changed it: read storage again. */
export function rereadGoal(): Goal | null {
  goalHere = undefined;
  return goal();
}

export const draft = () => get(DRAFT) ?? '';
export const setDraft = (words: string) => set(DRAFT, words || null);

/** `made`: something was made on this phone once (home asks to stay only after that). */
export type Asked = { made: boolean; answered: AskId[] };
let askedHere: Asked | null = null;
export function asked(): Asked {
  if (askedHere) return askedHere;
  try {
    const a = JSON.parse(get(ASKS) ?? '') as Asked;
    if (Array.isArray(a.answered)) return (askedHere = { made: a.made === true, answered: a.answered });
  } catch {}
  // Whoever went through the tour's permission list was asked all of this: home does not ask again.
  const tour = get(TOUR_EXTRAS) === '1';
  setAsked({ made: tour, answered: tour ? [...ALL_ASKS] : [] });
  for (const k of TOUR_KEYS) if (get(k) !== null) set(k, null);
  return askedHere!;
}
function setAsked(a: Asked): void {
  askedHere = a;
  set(ASKS, JSON.stringify(a));
}
export function answerAsk(id: AskId): void {
  const a = asked();
  if (!a.answered.includes(id)) setAsked({ ...a, answered: [...a.answered, id] });
}
export function setMade(): void {
  if (!asked().made) setAsked({ ...asked(), made: true });
}

/** "What Hatch may do" was asked for in another window (open.ts). */
export const setupRequested = () => get(SETUP) === '1';
export const requestSetup = (on: boolean) => set(SETUP, on ? '1' : null);
