// When Hatch is the small mark inside an app (bar/restsAfter.ts).
import { expect, test } from 'bun:test';
import { restsAfter } from '../../bar/restsAfter';
import { PRESENCE } from '../../sheet/tokens';

const now = { inApp: true, busy: false, kind: 'idle', undo: false, line: false };

test('it goes quiet when it has nothing to say, and while it works', () => {
  expect(restsAfter(now)).toBe(PRESENCE.quietAfter);
  expect(restsAfter({ ...now, kind: 'working' })).toBe(PRESENCE.quietAfter);
  expect(restsAfter({ ...now, line: true })).toBe(PRESENCE.noteFor);
});

test('it stays while there is something to do, and wherever it is not in an app', () => {
  for (const kind of ['typing', 'listening', 'review', 'needs', 'choosing', 'error', 'done', 'note']) expect(restsAfter({ ...now, kind })).toBeNull();
  expect(restsAfter({ ...now, undo: true })).toBeNull();
  expect(restsAfter({ ...now, busy: true })).toBeNull();
  expect(restsAfter({ ...now, inApp: false })).toBeNull();
});
