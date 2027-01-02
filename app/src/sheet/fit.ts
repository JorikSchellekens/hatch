// Words in the field are never cut: how large they stand, and on how many lines. The field keeps its height for what
// Hatch says and asks, so it never reaches the dock over it. Pure; tested in runtime/test/fit.test.ts.
import { FIELD } from './motion';

/** A letter of the field as the phone sets it, names in strong among them: 7.6 of 16.5. */
const LETTER = 7.6 / 16.5;
const TWO = { size: 15, line: 19 } as const;
/** Lines break at words, so the first one is not full. */
const BREAKS = 0.86;
/** Two lines begin under the handle (12 from the top edge) and keep 7 under them: they stand a little low. */
const AIR = 12 + 7;
export const LOW = 12 - 7;
const SMALLEST = 0.8;

export type Fitted = { words: string; size: number; line: number; lines: 1 | 2 };
/** `text`: the phone's text size. `one`: the field's height. */
export type FieldRoom = { width: number; text: number; one: number };

/** Large text grows the field's words as far as there is room for them (design/next/tokens.json field.big.text). */
export const grown = (text: number) => Math.min(text, FIELD.largest);

export function fit(words: string, { width, text, one }: FieldRoom, how: { /** Say this when the whole does not fit. */ short?: string; /** A question gets a little smaller before it takes two lines. */ shrink?: boolean } = {}): Fitted {
  const by = grown(text);
  const size = Math.min(16.5 * by, width / (Math.max(1, words.length) * LETTER));
  const whole = size >= 16.5 * by;
  if (!whole && how.short) return fit(how.short, { width, text, one }, { shrink: how.shrink });
  if (whole || (how.shrink && size >= 16.5)) return { words, size, line: (size * 22) / 16.5, lines: 1 };
  const two = Math.max(SMALLEST, Math.min(by, (2 * BREAKS * width) / (words.length * LETTER * TWO.size), (one - AIR) / (2 * TWO.line)));
  return { words, size: TWO.size * two, line: TWO.line * two, lines: 2 };
}
