import { expect, test } from 'bun:test';
import { BLACK, inkOn, range, shadeFor, type Picture } from '../../sheet/over/ink';

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const light = (r: number, g: number, b: number) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const picture = (at: (x: number, y: number) => number[], slides = false): Picture => {
  const rgba = new Uint8Array(100 * 200 * 4);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 100; x++) rgba.set([...at(x, y), 255], (y * 100 + x) * 4);
  return { rgba, width: 100, height: 200, area: { x: 0, y: 0, width: 400, height: 800 }, slides };
};
const names = [0, 1, 2, 3].map((i) => ({ x: i * 100, y: 400, width: 100, height: 24 }));

test('every name reads at 4.5:1 on the worst pixel behind it, on any picture', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let worst = 21;
  for (let n = 0; n < 120; n++) {
    const [a, b] = [random() * 255, random() * 255];
    const p = picture(() => [0, 1, 2].map(() => Math.round(a + (b - a) * random())));
    inkOn(p, names).forEach((ink, i) => {
      const alpha = Number(/,([\d.]+)\)$/.exec(String(ink.text.backgroundColor ?? ',0)'))![1]);
      const word = ink.color === BLACK ? light(8 / 255, 9 / 255, 11 / 255) : 1;
      const over = ink.dark ? 1 : 0;
      const { x, y, width, height } = names[i];
      for (let py = y / 4; py < (y + height) / 4; py++) for (let px = x / 4; px < (x + width) / 4; px++) {
        const k = (py * 100 + px) * 4;
        const [r, g, bl] = [0, 1, 2].map((c) => (p.rgba[k + c] / 255) * (1 - alpha) + over * alpha);
        const l = light(r, g, bl);
        worst = Math.min(worst, (Math.max(l, word) + 0.05) / (Math.min(l, word) + 0.05));
      }
    });
  }
  expect(worst).toBeGreaterThanOrEqual(4.5);
});
test('a row has one ink; a picture that is dark enough needs no shade', () => {
  const half = inkOn(picture((x) => (x < 50 ? [255, 255, 255] : [0, 0, 0])), names);
  expect(new Set(half.map((i) => i.color)).size).toBe(1);
  expect(inkOn(picture(() => [20, 20, 30]), names).every((i) => i.text.backgroundColor === undefined)).toBe(true);
});
test('a wallpaper that slides is judged along the whole row', () => {
  const at = (x: number) => (x > 90 ? [255, 255, 255] : [0, 0, 0]);
  expect(range(picture(at), names[0]).hi).toBe(0);
  expect(range(picture(at, true), names[0]).hi).toBeCloseTo(1);
  expect(shadeFor(false, { lo: 0, hi: 1 })).toBeGreaterThan(0.4);
});
