// Every way a hold to talk ends (app/src/bar/hold.ts), and the resting line acting as the bar.
import { expect, test } from 'bun:test';
import { afterHold, HoldEnd, noteFor, pressOutcome, reasonFromGesture, reasonFromNative, restingTouch, voicePillHeight, type EndReason } from '../../bar/hold';

const HOLD_AFTER = 250;

test('lifting the finger sends after the short review', () => {
  expect(reasonFromGesture(false)).toBe('release');
  expect(reasonFromNative('up', 'listen')).toBe('release');
  expect(afterHold('release')).toEqual({ kind: 'review', auto: true });
});

test('a tap on the listening pill (or anywhere, when latched) stops and sends', () => {
  expect(reasonFromNative('tap', 'listen')).toBe('tap');
  expect(afterHold('tap')).toEqual({ kind: 'review', auto: true });
});

test('slide to cancel drops the words, however the finger leaves', () => {
  expect(reasonFromGesture(true)).toBe('slideCancel');
  expect(reasonFromNative('up', 'cancel')).toBe('slideCancel');
  expect(reasonFromNative('cancel', 'cancel')).toBe('slideCancel');
  expect(afterHold('slideCancel')).toEqual({ kind: 'drop' });
  expect(afterHold('safeMode')).toEqual({ kind: 'drop' });
});

test('point-at release is a release (the target is read by the bar)', () => {
  expect(reasonFromNative('up', 'point')).toBe('release');
});

test('a system cancel, focus loss, the app leaving and the cap keep the words and send nothing on their own', () => {
  expect(reasonFromNative('cancel', 'listen')).toBe('systemCancel');
  for (const how of ['focus', 'background', 'cap'] as const) expect(reasonFromNative(how, 'listen')).toBe(how);
  for (const r of ['systemCancel', 'focus', 'background', 'cap'] as EndReason[]) expect(afterHold(r)).toEqual({ kind: 'review', auto: false });
});

test('a hold ends once: the gesture and the native release both report it, the first wins', () => {
  const e = new HoldEnd();
  expect(e.end('release')).toBe(false); // nothing open
  e.begin();
  expect(e.active).toBe(true);
  expect(e.end('release')).toBe(true);
  expect(e.end('tap')).toBe(false);
  expect(e.end('cap')).toBe(false);
  expect(e.reason).toBe('release');
  expect(e.active).toBe(false);
  e.begin();
  expect(e.reason).toBe(null);
  expect(e.end('background')).toBe(true);
});

test('tap on the bar or the resting line opens typing; a hold that ended before listening began still listens', () => {
  // The resting line takes the same press as the pill (DESIGN 5.2a), so the outcome does not depend on it.
  expect(pressOutcome(80, HOLD_AFTER)).toBe('type');
  expect(pressOutcome(249, HOLD_AFTER)).toBe('type');
  expect(pressOutcome(250, HOLD_AFTER)).toBe('listenLatched');
  expect(pressOutcome(900, HOLD_AFTER)).toBe('listenLatched');
});

test('the resting line touch area covers the line and its touch zone, and is never below the touch target', () => {
  const z = restingTouch({ canvasWidth: 72, touchZone: 48 }, { idleWidthApp: 96, touchHeight: 48 });
  expect(z.width).toBe(72 + 96);
  expect(z.height).toBe(48);
  expect(restingTouch({ canvasWidth: 10, touchZone: 4 }, { idleWidthApp: 96, touchHeight: 48 }).width).toBe(96);
});

test('notes for a hold with no words', () => {
  expect(noteFor(7)).toBe('didntCatch');
  expect(noteFor(6)).toBe('didntCatch');
  expect(noteFor(9)).toBe('micNeeded');
  expect(noteFor(3)).toBe('micBusy');
  expect(noteFor(-1)).toBe('unavailable');
  expect(noteFor(12)).toBe('language');
  expect(noteFor(5)).toBe('trouble');
});

test('the voice pill grows with the words up to the line cap', () => {
  const l = { maxLines: 4, lineHeight: 22, headerHeight: 22, padV: 10 };
  expect(voicePillHeight(0, l, 56)).toBe(64); // one empty line: 20 + 22 + 22
  expect(voicePillHeight(44, l, 56)).toBe(86);
  expect(voicePillHeight(500, l, 56)).toBe(20 + 22 + 88);
});
