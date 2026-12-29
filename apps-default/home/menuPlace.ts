// Where a press-and-hold menu goes: next to what was held, on the screen. Pure, so it runs under `bun test`.
type Rect = { x: number; y: number; width: number; height: number };

export const MENU_W = 260;

/** `h` the menu's height; `gap` to the held thing, `edge` to the sides, `head` and `foot` what the top and bottom keep free. */
export function placeMenu(rect: Rect, h: number, screen: { width: number; height: number }, { gap, edge, head, foot }: { gap: number; edge: number; head: number; foot: number }) {
  const left = Math.max(edge, Math.min(screen.width - MENU_W - edge, rect.x + rect.width / 2 - MENU_W / 2));
  const below = rect.y + rect.height + gap;
  const above = below + h > screen.height - foot;
  return { left, top: above ? Math.max(head, rect.y - h - gap) : below, above };
}

/**
 * The menu's height, once. Android puts a view's edges on whole pixels, so the height it reports changes by a
 * pixel with where the menu stands. Placed by that number again, the menu went back and forth for as long as it
 * was open, on every screen where 260 dp is not a whole number of pixels.
 */
export const menuHeight = (was: number, now: number) => (Math.abs(was - now) <= 1 ? was : now);
