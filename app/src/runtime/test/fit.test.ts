import { expect, test } from 'bun:test';
import { fit } from '../../sheet/fit';
import { fieldHeight } from '../../sheet/motion';
import { S } from '../../strings';

const at = (width: number, text = 1, size = 1) => ({ width, text, one: fieldHeight(size, text) });

test('what fits stands at the design size, grown with large text as far as the field goes', () => {
  expect(fit('Find or make anything', at(262))).toEqual({ words: 'Find or make anything', size: 16.5, line: 22, lines: 1 });
  expect(fit('Find or make anything', at(262, 2)).size).toBeCloseTo(21, 0);
});
test('a question gets shorter or smaller, never cut', () => {
  expect(fit(S.barPlaceholderHome, at(190, 2), { short: S.barPlaceholderShort, shrink: true })).toMatchObject({ words: S.barPlaceholderShort, lines: 1 });
  const code = fit('Code from your other phone', at(232, 2), { shrink: true });
  expect(code.lines).toBe(1);
  expect(code.size).toBeGreaterThanOrEqual(16.5);
  expect(code.size * (7.6 / 16.5) * 26).toBeLessThanOrEqual(232.01);
});
test('two lines stand inside a field of one, at every size of both', () => {
  for (const text of [0.85, 1, 1.15, 1.3, 1.5, 2])
    for (const size of [0.7, 1, 1.3])
      for (const width of [150, 230, 304]) {
        const f = fit(S.micNeeded, at(width, text, size));
        expect(f.lines * f.line).toBeLessThanOrEqual(fieldHeight(size, text) - 8 + 0.01);
      }
  const two = fit(S.micNeeded, at(230));
  expect(two.lines * two.line).toBeCloseTo(56 - 19);
});
