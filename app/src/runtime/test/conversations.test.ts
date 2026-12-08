// Conversations in the sheet (app/src/bar/conversations.ts): relative time on
// home rows, the chat window a conversation view asks for, and which turns
// open the sheet by themselves (chat, not dispatch).
import { expect, test } from 'bun:test';
import { ago, conversationSub, failLine, opensChat, OPEN_END_SLACK, runningConversation, updateWindow, windowFor, windowRange } from '../../bar/conversations';
import type { ConversationItem } from '../../engine/client';
import { S } from '../../strings';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;

test('relative time is short and plain', () => {
  expect(ago(NOW - 10_000, NOW)).toBe('just now');
  expect(ago(NOW + 5_000, NOW)).toBe('just now'); // a clock a little ahead never says "in"
  expect(ago(NOW - 5 * MIN, NOW)).toBe('5 min ago');
  expect(ago(NOW - 59 * MIN, NOW)).toBe('59 min ago');
  expect(ago(NOW - 2 * HOUR - 10 * MIN, NOW)).toBe('2 h ago');
  expect(ago(NOW - 30 * HOUR, NOW)).toBe('yesterday');
  expect(ago(NOW - 3 * DAY - HOUR, NOW)).toBe('3 days ago');
});

test('a row says the app and when', () => {
  expect(conversationSub({ name: 'Wean Off', last: NOW - 2 * HOUR }, NOW)).toBe('Wean Off · 2 h ago');
});

const conv = (p: Partial<ConversationItem>): ConversationItem => ({
  id: 'c1',
  appId: 'wean',
  name: 'Wean Off',
  start: NOW - HOUR,
  last: NOW - 30 * MIN,
  title: 'A weekly chart',
  turns: 2,
  running: false,
  commits: 1,
  ...p,
});

test('a finished conversation shows exactly its window', () => {
  const c = conv({});
  expect(windowRange(windowFor(c), NOW)).toEqual({ start: c.start, end: c.last });
});

test('a running conversation, or one replied to, reaches up to now', () => {
  const w = windowFor(conv({ running: true }));
  expect(w.open).toBe(true);
  expect(windowRange(w, NOW).end).toBe(NOW + OPEN_END_SLACK);
  expect(windowRange({ ...windowFor(conv({})), open: true }, NOW).end).toBe(NOW + OPEN_END_SLACK);
});

test('the window follows its conversation by id as it grows', () => {
  const w = windowFor(conv({}));
  const next = updateWindow(w, [conv({ id: 'c2', start: NOW - 5 * MIN }), conv({ last: NOW - MIN, running: true })], 'wean');
  expect(next).toEqual({ id: 'c1', start: NOW - HOUR, end: NOW - MIN, open: true, sid: null });
});

test('a followed turn adopts the conversation it lands in', () => {
  const w = { id: null, start: NOW - 30_000, end: NOW - 30_000, open: true };
  expect(runningConversation([conv({ appId: 'other', running: true }), conv({ id: 'c3', running: true })], 'wean')?.id).toBe('c3');
  const adopted = updateWindow(w, [conv({ id: 'c4', start: NOW - DAY, last: NOW - 10_000 })], 'wean');
  expect(adopted.id).toBe('c4');
  expect(adopted.start).toBe(NOW - DAY);
});

test('a fresh conversation never takes an older one', () => {
  const w = { id: null, start: NOW, end: NOW, open: true };
  expect(updateWindow(w, [conv({ last: NOW - 2_000 })], 'wean')).toEqual(w);
});

const turn = (p: Partial<Parameters<typeof opensChat>[0]>) => ({ style: 'chat' as const, from: null, remote: false, phase: 'working' as const, appId: 'home', requestId: 'r1', t: NOW, ...p });

test('only a chat turn asked from this bar, on screen, opens the sheet once', () => {
  expect(opensChat(turn({}), null, true, new Set())).toBe(true);
  expect(opensChat(turn({ from: 'wean', appId: 'wean' }), 'wean', true, new Set())).toBe(true);
  expect(opensChat(turn({ style: 'dispatch' }), null, true, new Set())).toBe(false);
  expect(opensChat(turn({ style: null }), null, true, new Set())).toBe(false);
  expect(opensChat(turn({}), null, false, new Set())).toBe(false); // the owner is elsewhere
  expect(opensChat(turn({}), 'wean', true, new Set())).toBe(false); // asked on home, not in this app
  expect(opensChat(turn({ remote: true }), null, true, new Set())).toBe(false);
  expect(opensChat(turn({ openedApp: 'gym' }), null, true, new Set())).toBe(false); // the agent opened an app instead
  // The agent ended with only an answer: the sheet opens with it, right after, not later.
  expect(opensChat(turn({ phase: 'done' }), null, true, new Set(), NOW + 1_000)).toBe(true);
  expect(opensChat(turn({ phase: 'done' }), null, true, new Set(), NOW + 60_000)).toBe(false);
  expect(opensChat(turn({ phase: 'done', style: 'dispatch' }), null, true, new Set(), NOW + 1_000)).toBe(false);
  expect(opensChat(turn({ phase: 'error' }), null, true, new Set(), NOW + 1_000)).toBe(false);
  expect(opensChat(turn({}), null, true, new Set(['r1']))).toBe(false);
});

test('a turn that did not finish says why in one calm line', () => {
  expect(failLine({ status: 'done' })).toBeNull();
  expect(failLine({ status: 'running' })).toBeNull();
  expect(failLine({ status: 'stopped' })).toBe(S.stopped);
  expect(failLine({ status: 'stopped', interrupted: true })).toBe(S.sheetInterrupted);
  expect(failLine({ status: 'error', why: 'checks' })).toBe(S.sheetFailedChecks);
  expect(failLine({ status: 'error', why: 'limit' })).toBe(S.sheetFailedLimit);
  expect(failLine({ status: 'error', why: 'login' })).toBe(S.sheetFailedLogin);
  expect(failLine({ status: 'error' })).toBe(S.sheetFailedReach);
});
