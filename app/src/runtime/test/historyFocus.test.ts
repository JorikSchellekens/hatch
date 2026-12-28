// The visual history zooms to the elements written on the changed lines.
import { expect, test } from 'bun:test';
import { cardText, currentRow, focusFor, placeCrop, wentBackIn } from '../../bar/historyFocus';

const info = {
  w: 360,
  h: 780,
  tags: [
    { s: 'index.tsx:3:18', x: 16, y: 120, w: 200, h: 48 },
    { s: 'index.tsx:2:10', x: 0, y: 0, w: 360, h: 780 }, // the Screen: a container
    { s: 'index.tsx:9:5', x: 16, y: 600, w: 100, h: 40 },
  ],
};

test('zooms to the element on a changed line, padded, at least 45% wide', () => {
  const f = focusFor(info, { 'index.tsx': [[3, 3]], 'NOTES.md': [[1, 1]] })!;
  expect(f).not.toBeNull();
  expect(f.y).toBeCloseTo((120 - 16) / 780);
  expect(f.h).toBeCloseTo((48 + 32) / 780);
  expect(f.w).toBeCloseTo(232 / 360); // 200 + 2 * 16
});

test('no element on the changed lines, or only a container: no zoom', () => {
  expect(focusFor(info, { 'index.tsx': [[2, 2]] })).toBeNull();
  expect(focusFor(info, { 'other.tsx': [[3, 3]] })).toBeNull();
  expect(focusFor(null, { 'index.tsx': [[3, 3]] })).toBeNull();
});

test('placing a crop fills the box and stays inside the picture', () => {
  const f = focusFor(info, { 'index.tsx': [[3, 3]] });
  const p = placeCrop(f, 780 / 360, 160, 100);
  expect(p.left).toBeLessThanOrEqual(0);
  expect(p.top).toBeLessThanOrEqual(0);
  expect(p.left + p.width).toBeGreaterThanOrEqual(160 - 0.001);
  const whole = placeCrop(null, 2, 100, 200);
  expect(whole).toEqual({ width: 100, height: 200, left: 0, top: 0 });
});

// The card says what changed; the request goes under it. Overnight: Hatch's line and reason.
test('card words', () => {
  const night = (what: string, why: string) => `${what}: ${why}`;
  expect(cardText({ message: 'make the coin gold', summary: 'Gold coin with a shine' }, night)).toEqual({ line: 'Gold coin with a shine', asked: 'make the coin gold' });
  // No line yet (made before there were any): the request, once.
  expect(cardText({ message: 'make the coin gold', summary: null }, night)).toEqual({ line: 'make the coin gold', asked: null });
  expect(cardText({ message: 'Fix it', summary: 'Fix it' }, night)).toEqual({ line: 'Fix it', asked: null });
  expect(cardText({ message: 'Tap the coin to flip', auto: true, why: "you've used it once" }, night)).toEqual({ line: "Tap the coin to flip: you've used it once", asked: null });
  expect(cardText({ message: 'Tap the coin to flip', auto: true, why: null }, night)).toEqual({ line: 'Tap the coin to flip', asked: null });
});

test('after an Undo, "Now" is the change before the undone one; a Go back points at its change', () => {
  const row = (commit: string, message = 'x') => ({ commit, to: wentBackIn(message) });
  expect(currentRow([row('c3'), row('b2'), row('a1')])).toBe(0);
  expect(currentRow([row('d4', 'Go back to c3^'), row('c3'), row('b2'), row('a1')])).toBe(2);
  expect(currentRow([row('d4', 'Go back to a1'), row('c3'), row('b2'), row('a1')])).toBe(3);
  // Undone, then the Undo undone.
  expect(currentRow([row('e5', 'Go back to d4^'), row('d4', 'Go back to c3^'), row('c3'), row('b2')])).toBe(2);
  expect(currentRow([row('d4', 'Go back to c3^'), row('c3')])).toBe(-1);
  expect(currentRow([row('d4', 'Go back to 99aa'), row('c3')])).toBe(0);
  expect(currentRow([])).toBe(-1);
});
