import { expect, test } from 'bun:test';
import type { Invite } from '../../../../modules/hatch-runtime/sharing';
import { linkColour, nameToOffer, phaseOf, wordsFor } from '../../sheet/invite/words';

const from = (i: Partial<Invite>): Invite => ({ kind: 'group', name: 'Trip Split', from: 'Sam', known: true, group: 'Trip to Lisbon', role: null, icon: null, color: null, at: 1, step: 'ask', percent: 0, size: 0, me: null, guess: '', ...i });

test('a name stands in the title only when a phone from a group here signed the link', () => {
  expect(wordsFor(from({}))).toMatchObject({ title: 'Sam invited you to Trip to Lisbon', claim: null });
  const claimed = wordsFor(from({ known: false }));
  expect(claimed.title).toBe("You're invited to Trip to Lisbon");
  expect(claimed.claim).toBe("The link says it's from Sam. Hatch can't check that.");
  expect(wordsFor(from({ kind: 'app', known: false })).title).toBe('Someone shared Trip Split');
  expect(wordsFor(from({ kind: 'app', known: false, step: 'away' })).title).not.toContain('Sam');
});

test('somebody who may only look is told so', () => {
  expect(wordsFor(from({ role: 'look' })).body).toContain('not change it');
  expect(wordsFor(from({})).body).toContain('see and change');
});

test('steps of one wait stay on one page', () => {
  expect((['finding', 'waiting', 'getting', 'fetching'] as const).map((step) => phaseOf({ step }))).toEqual(['busy', 'busy', 'busy', 'busy']);
  expect((['nobody', 'away', 'failed'] as const).map((step) => phaseOf({ step }))).toEqual(['stuck', 'stuck', 'stuck']);
});

test('progress is a number only once the size is known', () => {
  expect(wordsFor(from({ kind: 'app', step: 'fetching' })).body).toBe("Reaching Sam's phone…");
  expect(wordsFor(from({ kind: 'app', step: 'fetching', percent: 40, size: 412 * 1024 })).body).toBe('40% of 412 KB');
});

test('the name offered: what was typed, then what the phone is called after, else none', () => {
  expect(nameToOffer(' Ana ', 'Jo')).toBe('Ana');
  expect(nameToOffer('', 'Jo')).toBe('Jo');
  expect(nameToOffer(' ', '')).toBeNull();
});

test('only a plain colour from a link is used', () => {
  expect(linkColour('#C9343C')).toBe('#C9343C');
  expect(linkColour('red')).toBeNull();
  expect(linkColour(null)).toBeNull();
});
