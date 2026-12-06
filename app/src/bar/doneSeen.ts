// Does the bar play Done (sweep, haptic, spoken reply, then Undo for 10 s)?
// Only for a change the owner sees finish: this window in front when the Done
// arrives, and the Done fresh. A change that finished while the owner was
// elsewhere is told by the ready mark, the bar's ready line and the
// notification (hatchd appStatus.mjs), not by a Done and an Undo that would
// otherwise wait, paused with the window's timers, until the owner comes back
// (build 108: Undo still there on home 6 minutes after the change). Pure.

/** A Done older than this when the bar gets to it was not watched (the window was paused). */
export const DONE_FRESH_MS = 3000;

export function doneSeen(onScreen: boolean, doneAt: number, now: number): boolean {
  return onScreen && now - doneAt <= DONE_FRESH_MS;
}
