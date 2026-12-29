// The press-and-hold menu on home comes to rest (apps-default/home/menus.tsx MenuCard). It is measured, then placed
// by its size; React Native reports sizes between edges it put on whole pixels (yoga's roundToPixelGrid), so the
// size depends on the place. Each round here is one layout event and one commit, as on a phone.
import { expect, test } from 'bun:test';
import { MENU_W, menuHeight, placeMenu } from '../../../apps-default/home/menuPlace';

const SCREEN = { width: 412, height: 915 };
const ROOM = { gap: 4, edge: 8, head: 40, foot: 96 };
/** What Android reports for a view this long that starts here. */
const span = (start: number, size: number, density: number) => (Math.round((start + size) * density) - Math.round(start * density)) / density;

/** How many commits until nothing changes, at most 100. */
function rounds(rect: { x: number; y: number; width: number; height: number }, content: number, density: number, kept: (was: number, now: number) => number, byWidth: boolean) {
  let w = MENU_W;
  let h = 0;
  for (let n = 1; n <= 100; n++) {
    const at = placeMenu(rect, h, SCREEN, ROOM);
    const left = byWidth ? Math.max(8, Math.min(SCREEN.width - w - 8, rect.x + rect.width / 2 - w / 2)) : at.left;
    const nextW = byWidth ? span(left, MENU_W, density) : w;
    const nextH = kept(h, span(at.top, content, density));
    if (nextW === w && nextH === h) return n;
    w = nextW;
    h = nextH;
  }
  return Infinity;
}

const places = Array.from({ length: 4 }, (_, col) => Array.from({ length: 60 }, (_, i) => ({ x: 14 + col * 96 + i / 7, y: 120 + i * 11.3, width: 88, height: 84 }))).flat();
const contents = [204.3, 251.9, 300, 348.6];

test('on every screen and in every place the menu is still after a few commits', () => {
  for (const density of [2, 2.625, 2.75, 3, 3.5]) for (const at of places) for (const c of contents) expect(rounds(at, c, density, menuHeight, false)).toBeLessThanOrEqual(4);
});

test('placed by the size as reported, as it was, it never came to rest where 260 dp is not whole pixels', () => {
  const never = (density: number) => places.filter((at) => rounds(at, 300, density, (_, now) => now, true) === Infinity).length;
  expect(never(2.625)).toBeGreaterThan(0);
  expect(never(3)).toBe(0);
});
