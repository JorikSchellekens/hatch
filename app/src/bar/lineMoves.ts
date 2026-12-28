// When the resting line moves (DESIGN 5.2a): the one place for this rule.
// A touch or a hold turns the line back into the pill, so here they are the
// moment before it rests: the line starts in motion and comes to a stop.
import { tokens } from '@hatch/kit';

/** How long the line takes to come to a stop (and to pick up again). */
export const LINE_SETTLE_MS = tokens.motion.duration.long * 2;

/** True while Hatch is doing something for the person; otherwise the line lies still and draws nothing. */
export const lineMoves = (now: { working: boolean; listening: boolean }) => now.working || now.listening;
