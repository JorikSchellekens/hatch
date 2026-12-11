import { describe, expect, test } from 'bun:test';
import { iconFace, iconRetry } from '../src/iconRetry';

describe('iconRetry', () => {
  test('a broken icon may fetch again, up to the limit', () => {
    const r = iconRetry(2);
    expect(r.take('mini|espresso|56')).toBe(true);
    expect(r.take('mini|espresso|56')).toBe(true);
    expect(r.take('mini|espresso|56')).toBe(false);
    expect(r.used('mini|espresso|56')).toBe(2);
  });

  test('keys are counted apart', () => {
    const r = iconRetry(1);
    expect(r.take('a')).toBe(true);
    expect(r.take('b')).toBe(true);
    expect(r.take('a')).toBe(false);
  });
});

describe('iconFace', () => {
  test('is never blank: the fallback until the picture has loaded', () => {
    expect(iconFace(null, false)).toEqual({ image: false, fallback: true });
    expect(iconFace('file:///a.png', false)).toEqual({ image: true, fallback: true });
    expect(iconFace('file:///a.png', true)).toEqual({ image: true, fallback: false });
  });
});
