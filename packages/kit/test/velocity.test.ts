import { describe, expect, test } from 'bun:test';
import { velocityTracker } from '../src/velocity';

const ev = (pageY: number, timestamp: number) => ({ nativeEvent: { pageY, timestamp } });

describe('velocityTracker', () => {
  test('a flick at the end of a slow drag reads as fast', () => {
    const v = velocityTracker();
    v.reset(ev(800, 0));
    // 600 ms of slow drag (50 dp/s), then 64 ms at 2000 dp/s upward.
    for (let t = 16; t <= 600; t += 16) v.add(ev(800 - (t * 50) / 1000, t));
    const y0 = 800 - (592 * 50) / 1000;
    for (let k = 1; k <= 4; k++) v.add(ev(y0 - k * 32, 592 + k * 16));
    expect(v.velocity()).toBeLessThan(-1000);
  });

  test('holding still before release reads as slow', () => {
    const v = velocityTracker();
    v.reset(ev(800, 0));
    for (let t = 16; t <= 160; t += 16) v.add(ev(800 - t, t));
    v.add(ev(640, 500)); // release 340 ms later, same place
    expect(Math.abs(v.velocity())).toBeLessThan(10);
  });

  test('one sample is zero', () => {
    const v = velocityTracker();
    v.reset(ev(10, 5));
    expect(v.velocity()).toBe(0);
  });
});
