// What the Hatch bubble shows for each Android app (app/src/bubble/bubbleState.ts).
import { expect, test } from 'bun:test';
import { bubbleChanges, bubbleTurns, type TurnLike } from '../../bubble/bubbleState';

const turn = (o: Partial<TurnLike>): TurnLike => ({ requestId: 'r1', appId: 'android:org.example.notes', phase: 'working', kind: 'ask', commit: null, stopped: false, t: 1, ...o });

test('a change running shows the ring; a question or sign-in shows needs you', () => {
  expect(bubbleTurns([turn({})], true).get('org.example.notes')).toEqual({ phase: 'working', requestId: 'r1', undo: false });
  expect(bubbleTurns([turn({ phase: 'choosing' })], true).get('org.example.notes')?.phase).toBe('needs');
  expect(bubbleTurns([turn({ phase: 'needs' })], true).get('org.example.notes')?.phase).toBe('needs');
  expect(bubbleTurns([turn({ phase: 'error' })], true).get('org.example.notes')?.phase).toBe('error');
});

test('Done offers Undo only for a change with a version to go back to', () => {
  const done = (o: Partial<TurnLike>) => bubbleTurns([turn({ phase: 'done', ...o })], true).get('org.example.notes');
  expect(done({ commit: 'abcdef12' })).toEqual({ phase: 'done', requestId: 'r1', undo: true });
  expect(done({ commit: null })?.undo).toBe(false); // nothing changed: Claude only answered
  expect(done({ commit: null, kind: 'undo' })?.undo).toBe(false); // an Undo is not undone from its Done
  expect(bubbleTurns([turn({ phase: 'done', commit: 'abcdef12' })], false).get('org.example.notes')?.undo).toBe(false); // no handler in this instance
});

test('Stop and Hatch apps leave the bubble alone', () => {
  expect(bubbleTurns([turn({ phase: 'done', stopped: true })], true).size).toBe(0);
  expect(bubbleTurns([turn({ appId: 'notes' }), turn({ appId: null })], true).size).toBe(0);
});

test('the newest turn per app wins', () => {
  const m = bubbleTurns([turn({ requestId: 'old', phase: 'error', t: 1 }), turn({ requestId: 'new', phase: 'working', t: 2 }), turn({ appId: 'android:org.example.maps', requestId: 'm', t: 1 })], true);
  expect(m.get('org.example.notes')?.requestId).toBe('new');
  expect(m.get('org.example.maps')?.phase).toBe('working');
});

test('only changes are sent, and apps whose turn went back to idle', () => {
  const a = bubbleTurns([turn({})], true);
  expect(bubbleChanges(new Map(), a)).toEqual([['org.example.notes', { phase: 'working', requestId: 'r1', undo: false }]]);
  expect(bubbleChanges(a, bubbleTurns([turn({})], true))).toEqual([]);
  expect(bubbleChanges(a, new Map())).toEqual([['org.example.notes', { phase: 'idle', requestId: null, undo: false }]]);
});
