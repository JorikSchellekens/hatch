// The bar's "step aside" store (packages/kit/src/barAside.ts): home's drawer
// holds it while open; releasing brings the pill back.
import { describe, expect, test } from 'bun:test';
import { holdBarAside, isBarAside, onBarAside } from '../src/barAside';

describe('barAside', () => {
  test('held while any holder is on, per app, and release is once only', () => {
    let calls = 0;
    const off = onBarAside(() => calls++);
    expect(isBarAside('home')).toBe(false);
    const a = holdBarAside('home');
    const b = holdBarAside('home');
    expect(isBarAside('home')).toBe(true);
    expect(isBarAside('notes')).toBe(false);
    a();
    a();
    expect(isBarAside('home')).toBe(true);
    b();
    expect(isBarAside('home')).toBe(false);
    expect(calls).toBe(4);
    off();
  });
});
