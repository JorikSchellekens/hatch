// Hold to talk joins every piece the recognizer hears until release (app/src/bar/transcript.ts).
import { expect, test } from 'bun:test';
import { dropOverlap, emptyHeard, heardOutcome, heardStep, heardText, NO_MATCH, type Heard, type HeardEvent } from '../../bar/transcript';

const run = (events: HeardEvent[], from: Heard = emptyHeard()) => events.reduce(heardStep, from);

test('pieces are joined with spaces, in order', () => {
  const h = run([
    { type: 'partial', text: 'make me' },
    { type: 'segment', text: 'make me a water counter' },
    { type: 'partial', text: 'with big' },
    { type: 'segment', text: ' with big  buttons ' },
    { type: 'segment', text: 'and a reset' },
  ]);
  expect(heardOutcome(h)).toEqual({ text: 'make me a water counter with big buttons and a reset' });
});

test('while talking the bar shows the finished pieces and the live words', () => {
  const h = run([
    { type: 'segment', text: 'make me a timer' },
    { type: 'partial', text: 'that beeps' },
  ]);
  expect(heardText(h)).toBe('make me a timer that beeps');
});

test('a no-match piece keeps the earlier words', () => {
  const h = run([
    { type: 'segment', text: 'make the buttons green' },
    { type: 'segment', text: '' }, // ERROR_NO_MATCH / ERROR_SPEECH_TIMEOUT during a pause
    { type: 'segment', text: '' },
    { type: 'segment', text: 'and bigger' },
  ]);
  expect(heardOutcome(h)).toEqual({ text: 'make the buttons green and bigger' });
});

test('an empty piece after good partial words keeps those words', () => {
  const h = run([
    { type: 'partial', text: 'add a dark mode' },
    { type: 'segment', text: '' },
  ]);
  expect(heardOutcome(h)).toEqual({ text: 'add a dark mode' });
});

test('release after a pause sends everything, including words with no final yet', () => {
  // Talk, pause (the session ends and a new one starts), talk again, let go
  // before the last piece's final arrives (the stop cap ran out).
  const h = run([
    { type: 'partial', text: 'first' },
    { type: 'segment', text: 'first part' },
    { type: 'segment', text: '' },
    { type: 'partial', text: 'second' },
    { type: 'partial', text: 'second part' },
  ]);
  expect(heardOutcome(h)).toEqual({ text: 'first part second part' });
});

test('nothing heard gives the error, no match by default', () => {
  expect(heardOutcome(run([{ type: 'segment', text: '' }]))).toEqual({ code: NO_MATCH });
  expect(heardOutcome(run([{ type: 'error', code: 9 }]))).toEqual({ code: 9 });
});

test('a hold-ending error keeps the words heard before it', () => {
  const h = run([{ type: 'segment', text: 'make a list' }, { type: 'error', code: 3 }]);
  expect(heardOutcome(h)).toEqual({ text: 'make a list' });
});

test('a recognizer that repeats earlier pieces is not doubled', () => {
  const h = run([
    { type: 'segment', text: 'make a list' },
    { type: 'partial', text: 'make a list of chores' },
  ]);
  expect(heardText(h)).toBe('make a list of chores');
  const h2 = heardStep(h, { type: 'segment', text: 'Make a list of chores' });
  expect(heardOutcome(h2)).toEqual({ text: 'make a list of chores' });
  // Only whole words: "go" then "going home" is two pieces.
  expect(heardText(run([{ type: 'segment', text: 'go' }, { type: 'segment', text: 'going home' }]))).toBe('go going home');
});

test('level and ready events change nothing', () => {
  const h = run([{ type: 'segment', text: 'hi' }]);
  expect(run([{ type: 'level' }, { type: 'ready' }], h)).toBe(h);
});

test('words replayed into the next session at a restart are not doubled', () => {
  const h = run([
    { type: 'segment', text: 'make the buttons bigger' },
    { type: 'segment', text: 'buttons bigger and green' },
  ]);
  expect(heardOutcome(h)).toEqual({ text: 'make the buttons bigger and green' });
  // Punctuation and case do not hide the overlap.
  expect(dropOverlap('make the buttons bigger.', 'Buttons bigger, and green')).toBe('and green');
});

test('a single repeated word at a restart stays (it may have been said twice)', () => {
  expect(dropOverlap('I like that', 'that is good')).toBe('that is good');
  expect(heardOutcome(run([{ type: 'segment', text: 'it is very' }, { type: 'segment', text: 'very good' }]))).toEqual({ text: 'it is very very good' });
});
