// The FAB gets out of the content's way: away while scrolling down, back on
// scrolling up, at the top and at the end; hidden while a kit dialog is open.
import { describe, expect, test } from 'bun:test';
import { fabAway } from '../src/barInset';
import { holdOverlay, isOverlayOpen, onOverlay } from '../src/overlays';

describe('fabAway', () => {
  test('down hides, up shows, small moves keep the state', () => {
    expect(fabAway(false, 200, 100, 1000)).toBe(true);
    expect(fabAway(true, 204, 200, 1000)).toBe(true);
    expect(fabAway(true, 150, 200, 1000)).toBe(false);
    expect(fabAway(false, 153, 150, 1000)).toBe(false);
  });

  test('always shown at the top and at the end, where content ends above it', () => {
    expect(fabAway(true, 0, 50, 1000)).toBe(false);
    expect(fabAway(false, 998, 900, 1000)).toBe(false);
  });
});

describe('overlays', () => {
  test('open while any dialog of that app is open; release once only', () => {
    let calls = 0;
    const off = onOverlay(() => calls++);
    const a = holdOverlay('shelf');
    const b = holdOverlay('shelf');
    expect(isOverlayOpen('shelf')).toBe(true);
    expect(isOverlayOpen('notes')).toBe(false);
    a();
    a();
    expect(isOverlayOpen('shelf')).toBe(true);
    b();
    expect(isOverlayOpen('shelf')).toBe(false);
    expect(calls).toBe(4);
    off();
  });
});
