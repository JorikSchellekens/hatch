// Numbers from design/next/tokens.json that the pages use. runtime/test/page.test.ts keeps the two the same.
export const PAGE = { row: 52, button: 48, smallButton: 38, pressed: 16 } as const;
/** [size, line, weight] */
export const TYPE = {
  second: [13, 18, 'text'],
  name: [12, 16, 'name'],
  end: [14.5, 20, 'text'],
  button: [14.5, 20, 'strong'],
  body: [14.5, 21, 'text'],
  row: [15.5, 20, 'name'],
  answer: [17, 25, 'text'],
  title: [20, 26, 'strong'],
  ask: [27, 32.4, 'strong'],
} as const;
/** A thing's place: its icon, the pictures of its past, how far they stand apart. */
export const PLACE = { icon: 52, picture: [138, 296], radius: 20, step: 150 } as const;
/** The widest a sheet gets. */
export const SHEET_WIDTH = 440;
/** Hatch inside an app: the small mark, how far it stands under where the field stands, and how long the field stays. */
export const PRESENCE = { width: 56, height: 36, below: 4, spring: [0.46, 0.86], quietAfter: 3000, noteFor: 6000 } as const;
/** The first minute: how the solid sheet clears to glass (ms), the lens of an idea, the corner of what was asked for. */
export const START = { clearAfter: 200, clear: 900, lens: 36, asked: 22 } as const;
/** The field right after a start, until its glass is there: nearly the same shade, then one goes as the other comes (s). */
export const COMING = { dark: 'rgba(22,23,28,0.62)', light: 'rgba(246,247,250,0.66)', in: 0.5, out: 0.7 } as const;
