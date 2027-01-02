// What Hatch says in the field and the one button beside it (bar/say.ts).
import { expect, test } from 'bun:test';
import { after, endOf, sayingOf } from '../../bar/say';
import type { BarView } from '../../bar/view';
import type { Turn } from '../../engine/client';
import type { AwayLine } from '../../bar/awayLine';
import { S } from '../../strings';

const none = { undo: null, away: null };
const turn = (over: Partial<Turn> = {}) => ({ requestId: 'r', name: 'Trip Split', kind: 'ask', commit: 'c1', doneText: null, answer: '', isNew: false, ...over }) as Turn;
const working = (over: Partial<Turn> = {}): BarView => ({ kind: 'working', status: 'Changing the list…', requestId: 'r', turn: turn(over) });

test('a step stands after the name of the app it is about', () => {
  expect(sayingOf(working(), none)).toEqual({ name: 'Trip Split', text: 'changing the list', act: 'stop', word: S.stop });
  expect(after('Trip Split', 'Trip Split is changed')).toEqual({ name: 'Trip Split', text: 'is changed' });
  expect(after('Trip Split', 'Claude is thinking').text).toBe('Claude is thinking');
  expect(after(null, 'Thinking…')).toEqual({ name: null, text: 'Thinking…' });
});

test('going back can not be stopped half way', () => {
  for (const kind of ['undo', 'goBack', 'action'] as const) expect(sayingOf(working({ kind }), none)?.act).toBeNull();
});

test('done offers Undo only while there is something to undo', () => {
  const done: BarView = { kind: 'done', text: 'Trip Split is changed', name: 'Trip Split' };
  expect(sayingOf(done, none)?.act).toBeNull();
  expect(sayingOf(done, { undo: turn(), away: null })).toEqual({ name: 'Trip Split', text: 'is changed', act: 'undo', word: S.undo });
  // The line is over, Undo is still there: the words stay with it.
  expect(sayingOf({ kind: 'idle' }, { undo: turn(), away: null })?.act).toBe('undo');
});

test('the limit offers a reminder only when the time is known', () => {
  expect(sayingOf({ kind: 'needs', text: S.needsLimit('14:00'), limit: true }, none)?.act).toBe('remind');
  expect(sayingOf({ kind: 'needs', text: S.needsLimitNoTime, limit: false }, none)?.act).toBeNull();
});

test('something taken off home is said with its Undo', () => {
  expect(sayingOf({ kind: 'note', text: 'Carpool removed', name: 'Carpool', undo: () => {} }, none)).toEqual({ name: 'Carpool', text: 'removed', act: 'undo', word: S.undo });
  expect(sayingOf({ kind: 'note', text: 'Didn\u2019t catch that' }, none)?.act).toBeNull();
});

test('a question, a failure and other apps', () => {
  expect(sayingOf({ kind: 'choosing', question: 'Also change Home?', options: [], turn: turn() }, none)).toEqual({ name: null, text: 'Also change Home?', act: 'answer', word: S.barAnswer });
  expect(sayingOf({ kind: 'error', text: 'x', turn: turn(), retry: null }, none)?.act).toBeNull();
  expect(sayingOf({ kind: 'error', text: 'x', turn: turn(), retry: 'again' }, none)?.act).toBe('again');
  const away = { name: 'Films', text: S.awayReady('Films'), actionLabel: S.awayOpen } as AwayLine;
  expect(sayingOf({ kind: 'idle' }, { undo: null, away })).toEqual({ name: 'Films', text: 'is ready', act: 'away', word: S.awayOpen });
  expect(sayingOf({ kind: 'idle' }, none)).toBeNull();
});

test('its button takes its room', () => {
  expect(endOf({ name: null, text: 'x', act: null, word: null }, 1)).toBe(14);
  expect(endOf({ name: null, text: 'x', act: 'press', word: 'Allow' }, 1)).toBe(88);
  expect(endOf({ name: null, text: 'x', act: 'press', word: 'Allow' }, 1.27)).toBeGreaterThan(88);
});
