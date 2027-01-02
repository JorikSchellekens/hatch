import { expect, test } from 'bun:test';
import { dateOf, lifeOf, openAt, whenOf } from '../../sheet/place/life';
import { doingOf, ofTurn, stepsOf } from '../../sheet/place/doing';

const it = (commit: string, message: string, more: object = {}) => ({ commit, message, time: parseInt(commit, 16) * 1000, ...more });
/** Oldest first here; hatchd gives newest first. */
const life = (...items: ReturnType<typeof it>[]) => lifeOf([...items].reverse(), ['films', 'Films']);
const made = it('a1', 'a list of films', { summary: 'Made Films' });
const big = it('a2', 'bigger pictures', { summary: 'Made the pictures larger' });
const sort = it('a3', 'newest on top');

test('every change is a version, newest first, with the words that asked for it', () => {
  const { versions } = life(made, big, sort);
  expect(versions.map((v) => [v.commit, v.how, v.line, v.asked, v.shot])).toEqual([
    ['a3', 'changed', 'newest on top', 'newest on top', 'a3'],
    ['a2', 'changed', 'Made the pictures larger', 'bigger pictures', 'a2'],
    ['a1', 'made', 'Made Films', 'a list of films', 'a1'],
  ]);
});

test('undo takes the last version away, but not what was said', () => {
  const { versions, said } = life(made, big, sort, it('a4', 'Go back to a3^'));
  expect(versions.map((v) => v.commit)).toEqual(['a2', 'a1']);
  expect(said.map((s) => [s.commit, s.undone, s.loose])).toEqual([['a1', false, false], ['a2', false, true], ['a3', true, false]]);
});

test('undo twice', () => {
  expect(life(made, big, sort, it('a4', 'Go back to a3^'), it('a5', 'Go back to a2^')).versions.map((v) => v.commit)).toEqual(['a1']);
});

test('going back is a version of its own with the old picture, and can be undone', () => {
  const back = life(made, big, sort, it('a4', 'Go back to a1'));
  expect(back.versions[0]).toMatchObject({ commit: 'a4', how: 'back', shot: 'a1', of: made.time });
  expect(back.versions).toHaveLength(4);
  expect(back.said.map((s) => s.undone)).toEqual([false, true, true]);
  const undone = life(made, big, sort, it('a4', 'Go back to a1'), it('a5', 'Go back to a4^'));
  expect(undone.versions.map((v) => v.commit)).toEqual(['a3', 'a2', 'a1']);
  expect(undone.said.every((s) => !s.undone)).toBe(true);
});

test('going back to a version that went back shows the first picture', () => {
  expect(life(made, big, it('a4', 'Go back to a1'), sort, it('a6', 'Go back to a4')).versions[0]).toMatchObject({ how: 'back', shot: 'a1', of: made.time });
});

test('a change after going back stands on what it went back to', () => {
  const { said } = life(made, big, it('a4', 'Go back to a1'), it('a5', 'blue'));
  expect(said.map((s) => [s.commit, s.undone])).toEqual([['a1', false], ['a2', true], ['a5', false]]);
});

test('going back further than the list goes says so', () => {
  expect(life(big, it('a4', 'Go back to 99')).versions[0]).toMatchObject({ how: 'back', shot: null, of: null });
});

test('removed and brought back leaves no version', () => {
  expect(life(made, big, it('a4', 'Remove Films', { summary: 'Removed Films' }), it('a5', 'Go back to a4^')).versions.map((v) => v.commit)).toEqual(['a2', 'a1']);
  expect(life(made, it('a4', 'Keep Films'), it('a5', 'Remove Films'), it('a6', 'Go back to a5^')).versions.map((v) => v.commit)).toEqual(['a1']);
});

test('words that begin like Hatch’s own are the person’s', () => {
  expect(life(made, it('a2', 'Remove the header'), it('a3', 'Keep the list short')).versions).toHaveLength(3);
});

test('what Hatch did by itself is not put in the person’s mouth', () => {
  const { versions } = life(made, it('a2', 'Bigger Add button', { auto: true, why: 'you missed it 9 times' }), it('a3', 'Hatch update', { summary: 'Hatch update' }));
  expect(versions.map((v) => [v.asked, v.auto])).toEqual([[null, false], [null, true], ['a list of films', false]]);
  expect(openAt(versions, { since: 1 })).toBe(1);
  expect(openAt(versions, { commit: 'a1f' })).toBe(2);
  expect(openAt(versions, { commit: 'ff' })).toBe(0);
});

test('when, in words that end a sentence and words that stand alone', () => {
  const now = new Date(2026, 11, 30, 15, 0).getTime();
  expect(whenOf(new Date(2026, 11, 30, 9, 5).getTime(), now)).toStartWith('today, ');
  expect(whenOf(new Date(2026, 11, 29, 23, 59).getTime(), now)).toStartWith('yesterday, ');
  expect(whenOf(new Date(2026, 11, 28, 1, 0).getTime(), now)).toBe('on Monday');
  expect(dateOf(new Date(2026, 11, 28, 1, 0).getTime(), now)).toBe('Monday');
  expect(whenOf(new Date(2025, 1, 3).getTime(), now)).toContain('2025');
});

const turn = (patch: object) => ({ appId: 'films', phase: 'working', status: 'Drawing the list…', steps: [], isNew: false, kind: 'ask', needs: null, choose: null, ...patch }) as never;
const status = (patch: object) => ({ appId: 'films', name: 'Films', state: 'working', isNew: false, why: null, removed: false, text: 'x', t: 1, ...patch }) as never;

test('a turn says what is going on; what hatchd remembers says it when there is no turn', () => {
  expect(doingOf({ appId: 'films', turns: [], status: [] })).toEqual({ is: 'still' });
  expect(doingOf({ appId: 'films', turns: [turn({ isNew: true })], status: [] })).toMatchObject({ is: 'making', stop: true });
  expect(doingOf({ appId: 'films', turns: [turn({ kind: 'goBack' })], status: [] })).toMatchObject({ is: 'changing', stop: false });
  expect(doingOf({ appId: 'films', turns: [turn({ appId: 'other' })], status: [status({ isNew: true })] })).toMatchObject({ is: 'making', stop: false });
  expect(doingOf({ appId: 'films', turns: [turn({ phase: 'done' })], status: [status({ state: 'ready' })] })).toEqual({ is: 'still' });
  expect(doingOf({ appId: null, turns: [turn({ appId: null })], status: [] })).toEqual({ is: 'still' });
});

test('trouble comes with the words to try again', () => {
  expect(doingOf({ appId: 'films', turns: [], status: [status({ state: 'needs', why: 'limit', isNew: true })] })).toEqual({ is: 'waits', until: null, again: { words: 'x', isNew: true } });
  expect(doingOf({ appId: 'films', turns: [], status: [status({ state: 'needs', why: 'failed' })] })).toEqual({ is: 'snag', again: { words: 'x', isNew: false } });
  expect(doingOf({ appId: 'films', turns: [turn({ phase: 'needs', needs: { kind: 'limit', resetsAt: 5 } })], status: [] })).toMatchObject({ is: 'waits', until: 5 });
  expect(ofTurn(turn({ phase: 'choosing', choose: { ask: 'a', question: 'Which?', options: [] } }))).toMatchObject({ is: 'asks' });
});

test('steps are what was done, and one thing going on now', () => {
  const d = ofTurn(turn({ steps: ['Reading what you said', 'Reading what you said', 'Drawing the list'] })) as never;
  expect(stepsOf(d, 'Getting started')).toEqual({ done: ['Reading what you said'], now: 'Drawing the list' });
  expect(stepsOf(ofTurn(turn({ status: '' })) as never, 'Getting started…')).toEqual({ done: [], now: 'Getting started' });
});
