// How much of a mini-app's bottom the keyboard takes. Pure, so it runs under `bun test`.

export type Room = { /** This keyboard came up for the Hatch bar's own field: the app stays as it is. */ bars: boolean; room: number };

/**
 * An edge-to-edge window is not made smaller for the keyboard, so the app ends where the keyboard begins.
 * `kb`: the keyboard's height from the window's bottom edge; `resized`: what the window gave up for it by
 * itself; `nav`: the navigation inset, which the app keeps free at its end already and which now lies under the
 * keys; `barTyping`: the bar's field or its sheet is open. A keyboard stays the bar's until it is down: sending
 * closes the field first, and the app must not jump for that moment.
 */
export function keyboardRoom(was: Room, i: { kb: number; resized: number; nav: number; barTyping: boolean }): Room {
  const bars = i.barTyping || (was.bars && i.kb > 0);
  return { bars, room: bars ? 0 : Math.max(0, i.kb - i.resized - i.nav) };
}
