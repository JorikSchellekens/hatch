// Numbers from design/next/tokens.json that the pages use. runtime/test/page.test.ts keeps the two the same.
export const PAGE = { row: 52, button: 48, smallButton: 38, pressed: 16 } as const;
/** [size, line, weight] */
export const TYPE = {
  second: [13, 18, 'text'],
  name: [12, 16, 'name'],
  button: [14.5, 20, 'strong'],
  row: [15.5, 20, 'name'],
  answer: [17, 25, 'text'],
  title: [20, 26, 'strong'],
  ask: [27, 32.4, 'strong'],
} as const;
