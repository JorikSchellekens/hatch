// The "See what's new" card's answer (WhatsNew.tsx): once answered, by Not now
// or Show me, it never shows again. Kept in storage (store.ts) and, in case
// storage fails or home mounts the card again, in this JS instance too.
import { setTourOffered, shouldOfferTour } from './store';

let answered = false;

/** Whether the card shows now: not answered here, and storage still offers it. */
export function offerNow(): boolean {
  return !answered && shouldOfferTour();
}

/** Records the answer (Not now or Show me): for good, here and in storage. */
export function answerOffer(): void {
  answered = true;
  setTourOffered();
}

/** For tests: forget the answer kept in this instance. */
export function resetOfferForTest(): void {
  answered = false;
}
