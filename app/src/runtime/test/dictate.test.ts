// Voice in a text field (app/src/bar/dictateRules.ts): where the words go and when they send.
import { expect, test } from 'bun:test';
import { afterDictation, joinWords } from '../../bar/dictateRules';

test('dictated words follow what was typed, one space between', () => {
  expect(joinWords('', 'make it blue')).toBe('make it blue');
  expect(joinWords('make it', 'blue')).toBe('make it blue');
  expect(joinWords('make it   ', ' blue ')).toBe('make it blue');
  expect(joinWords('make it', '   ')).toBe('make it');
});

test('a tap on the mic leaves the words in the field', () => {
  expect(afterDictation('field', false, 'make it blue')).toBe('field');
});

test('a hold on the mic sends after the countdown', () => {
  expect(afterDictation('hold', false, 'make it blue')).toBe('countdown');
});

test('send pressed while listening sends once the words are in', () => {
  expect(afterDictation('field', true, 'make it blue')).toBe('send');
  expect(afterDictation('hold', true, 'make it blue')).toBe('send');
});

test('nothing heard and nothing typed sends nothing', () => {
  expect(afterDictation('hold', false, '')).toBe('field');
  expect(afterDictation('field', true, '  ')).toBe('field');
});
