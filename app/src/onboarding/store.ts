// The tour's own small state, in Hatch's private storage (SecureStore, which
// Android clears on uninstall). Shared by every React instance in the app
// (MainActivity, the home screen, the rescue): it is native storage.
//   hatch.onboarded.v1   '1' once the first run finished (or was not needed)
//   hatch.onboarding.step.v1   the step an unfinished first run is on (resume)
//   hatch.onboarding.extras.v1 '1' once the extras step was done or skipped
//   hatch.tour.requested.v1    '1' while "Show the tour again" is waiting to open
//   hatch.tour.offered.v1      '1' once the "See what's new" card was answered
// Nothing here is personal: step names and flags only.
import * as SecureStore from 'expo-secure-store';

const ONBOARDED = 'hatch.onboarded.v1';
const STEP = 'hatch.onboarding.step.v1';
const EXTRAS = 'hatch.onboarding.extras.v1';
const TOUR = 'hatch.tour.requested.v1';
const OFFERED = 'hatch.tour.offered.v1';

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

export function isOnboarded(): boolean {
  return get(ONBOARDED) === '1';
}

export function setOnboarded(done: boolean): void {
  set(ONBOARDED, done ? '1' : null);
  if (done) set(STEP, null);
}

export function savedStep(): string | null {
  return get(STEP);
}

export function saveStep(step: string | null): void {
  set(STEP, step);
}

export function extrasSeen(): boolean {
  return get(EXTRAS) === '1';
}

export function setExtrasSeen(): void {
  set(EXTRAS, '1');
}

export function tourRequested(): boolean {
  return get(TOUR) === '1';
}

export function setTourRequested(on: boolean): void {
  set(TOUR, on ? '1' : null);
}

/** The "See what's new" card: onboarded people who never saw the tour, once. */
export function shouldOfferTour(): boolean {
  return isOnboarded() && get(OFFERED) !== '1';
}

export function setTourOffered(): void {
  set(OFFERED, '1');
}
