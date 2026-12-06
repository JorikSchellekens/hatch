// Every way a hold to talk ends (app/src/bar/hold.ts), and the resting line acting as the bar.
import { expect, test } from 'bun:test';
import { afterHold, HoldEnd, noteFor, pressCheck, pressEnded, reasonFromGesture, reasonFromNative, restingTouch, voicePillHeight, type EndReason } from '../../bar/hold';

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

// Tap or hold is decided from the touch's own down and up times (native MotionEvent times), never
// from when JS got to the press. Owner, S22 build 107: one quick tap while home was busy loading
// started latched listening instead of typing.

/** Replays what the bar does: JS checks the press (late, when busy) until it is decided, then the gesture ends. */
function press(t: { downAt: number; upAt: number; jsSeesAt: number }): 'type' | 'listen' {
  let now = t.jsSeesAt;
  let listening = false;
  let waited = false;
  // The gesture is pending until JS handles its end, which never comes before JS has seen the press.
  for (let i = 0; i < 100 && !listening; i++) {
    const down = now < t.upAt;
    const touch = { down, heldMs: (down ? now : t.upAt) - t.downAt };
    const step = pressCheck({ pending: true, touch, waited }, HOLD_AFTER);
    if (step.kind === 'listen') listening = true;
    else if (step.kind === 'wait') {
      now += step.ms;
      waited = true;
    } else break;
  }
  if (listening) return 'listen';
  return pressEnded(false) === 'type' ? 'type' : 'listen';
}

test('a fast tap handled late by a busy JS thread opens typing', () => {
  // 50 ms tap; JS gets to it 900 ms later (the old code measured 900 ms and listened, latched).
  expect(press({ downAt: 0, upAt: 50, jsSeesAt: 900 })).toBe('type');
  expect(pressCheck({ pending: true, touch: { down: false, heldMs: 50 }, waited: false }, HOLD_AFTER)).toEqual({ kind: 'none' });
  expect(pressCheck({ pending: true, touch: { down: false, heldMs: 50 }, waited: true }, HOLD_AFTER)).toEqual({ kind: 'none' });
  // adb input tap: down and up carry the same time.
  expect(press({ downAt: 0, upAt: 0, jsSeesAt: 400 })).toBe('type');
  // On time, too.
  expect(press({ downAt: 0, upAt: 80, jsSeesAt: 5 })).toBe('type');
  expect(press({ downAt: 0, upAt: 249, jsSeesAt: 5 })).toBe('type');
  expect(pressEnded(false)).toBe('type');
});

test('a real hold listens, from the finger\'s own down time', () => {
  expect(press({ downAt: 0, upAt: 2000, jsSeesAt: 5 })).toBe('listen');
  // Down 100 ms when JS looks: wait the rest, not another full 250 ms.
  expect(pressCheck({ pending: true, touch: { down: true, heldMs: 100 }, waited: false }, HOLD_AFTER)).toEqual({ kind: 'wait', ms: 150 });
  expect(pressCheck({ pending: true, touch: { down: true, heldMs: 250 }, waited: true }, HOLD_AFTER)).toEqual({ kind: 'listen' });
  // JS late but the finger is still down past the threshold: listen at once.
  expect(press({ downAt: 0, upAt: 3000, jsSeesAt: 700 })).toBe('listen');
  expect(pressCheck({ pending: true, touch: { down: true, heldMs: 700 }, waited: false }, HOLD_AFTER)).toEqual({ kind: 'listen' });
});

test('a hold that ended before JS started opens typing, never latched listening', () => {
  expect(press({ downAt: 0, upAt: 400, jsSeesAt: 900 })).toBe('type');
  expect(pressCheck({ pending: true, touch: { down: false, heldMs: 400 }, waited: false }, HOLD_AFTER)).toEqual({ kind: 'none' });
  // The finger lifts between JS's look and listening starting: the gesture's end stops it as a release.
  expect(pressEnded(true)).toBe('release');
});

test('a press the gesture already ended (or turned into a swipe) is not checked again', () => {
  expect(pressCheck({ pending: false, touch: { down: true, heldMs: 900 }, waited: true }, HOLD_AFTER)).toEqual({ kind: 'none' });
});

test('no window watch on this build: the gesture state decides after one wait', () => {
  expect(pressCheck({ pending: true, touch: null, waited: false }, HOLD_AFTER)).toEqual({ kind: 'wait', ms: HOLD_AFTER });
  expect(pressCheck({ pending: true, touch: null, waited: true }, HOLD_AFTER)).toEqual({ kind: 'listen' });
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
