import { describe, expect, test } from 'bun:test';
import tokens from '../../../../design/next/tokens.json';
import { FOLDER, MENU, folderAt, folderBox, inside, menuAt, menuBox, seatAt } from '../../sheet/over/place';

const phone = { width: 412, height: 892, head: 44, foot: 60 };
const plain = (n: number) => Array(n).fill(false);
describe('the menu of what is held', () => {
  test('stands as in the design: beside the icon, its left edge just past the icon’s', () => {
    expect(menuAt({ x: 156.7, y: 614 }, plain(4), 1, phone)).toMatchObject({ left: 112.69999999999999, top: 614 - 46 - 204, width: 212, height: 204, up: true });
    expect(menuAt({ x: 58, y: 250 }, plain(3), 1, phone)).toMatchObject({ left: 14, top: 296, up: false });
    expect(menuAt({ x: 354, y: 516 }, plain(2), 1, phone).left).toBe(412 - 12 - 212);
  });
  test('large text makes it wider and its rows higher', () => expect(menuAt({ x: 206, y: 516 }, plain(4), 2, phone)).toMatchObject({ width: 308, height: 4 * 62 + 12 }));
  test('it is always whole on the screen; what does not fit scrolls', () => {
    for (const text of [1, 1.3, 2]) for (let n = 1; n < 13; n++) for (let y = 80; y < 800; y += 40) for (const x of [58, 206, 354]) {
      const m = menuAt({ x, y }, plain(n).map((_, i) => i === 0 && n > 6), text, { ...phone, height: 740 + (n % 3) * 80 });
      expect(m.left).toBeGreaterThanOrEqual(12);
      expect(m.left + m.width).toBeLessThanOrEqual(400);
      expect(m.top).toBeGreaterThanOrEqual(43.9);
      expect(m.height).toBeGreaterThan(48);
    }
  });
  test('it starts inside its icon', () => {
    const icon = { x: 100, y: 500 };
    expect(menuBox(icon, menuAt(icon, plain(4), 1, phone), 0)).toEqual({ x: 100, y: 500, width: 24, height: 24, radius: 12 });
  });
});
describe('a folder', () => {
  test('is its icon at 0 and stands clear of the edges at 1', () => {
    const icon = { x: 354, y: 614 };
    const at = folderAt(icon, 5, { ...phone, head: 70, foot: 136 });
    expect(at).toMatchObject({ x: 412 - 24 - 154, width: 308, height: 66 + 2 * 98 + 8 });
    expect(folderBox(icon, at, 60, 0)).toEqual({ x: 354, y: 614, width: 60, height: 60, radius: 30 });
    expect(folderBox(icon, at, 60, 1).radius).toBe(36);
    expect(seatAt(4, 308)).toEqual({ x: 154, y: 198 });
  });
  test('full of things it stops at the screen and scrolls', () => expect(folderAt({ x: 100, y: 400 }, 30, { ...phone, head: 70, foot: 136 })).toMatchObject({ height: 892 - 206, scrolls: true }));
  test('a finger is out of it a little past its edge', () => {
    const at = { x: 200, y: 400, width: 300, height: 200 };
    expect([inside({ x: 360, y: 400 }, at, 14), inside({ x: 366, y: 400 }, at, 14)]).toEqual([true, false]);
  });
});
test('numbers are the design’s', () => {
  const { menu, folder } = tokens.component;
  expect([MENU.width, MENU.row, MENU.pad, MENU.edge, MENU.away, MENU.from, MENU.wide, MENU.high]).toEqual([menu.width, menu.row, menu.pad, menu.side, menu.away, menu.from, menu.big.width, menu.big.row]);
  expect([FOLDER.width, FOLDER.head, FOLDER.row, FOLDER.foot, FOLDER.step, FOLDER.edge, FOLDER.small, FOLDER.preview]).toEqual([folder.width, folder.head, folder.row, folder.foot, folder.step, folder.side, folder.small, folder.preview]);
  expect([menu.radius, folder.radius]).toEqual([`{raw.radius.${MENU.radius}}`, `{raw.radius.${FOLDER.radius}}`]);
});
