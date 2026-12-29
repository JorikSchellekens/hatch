import { describe, expect, test } from 'bun:test';
import { hatchBarInset } from '../../../../packages/kit/src/barInset';
import { tokens } from '../../../../packages/kit/src/tokens';
import { keyboardRoom, type Room } from '../aboveKeyboard';

const NONE: Room = { bars: false, room: 0 };
const at = (was: Room, kb: number, barTyping = false, resized = 0) => keyboardRoom(was, { kb, resized, nav: 24, barTyping });

describe('a field at the bottom of an app, with the keyboard up', () => {
  test('ends above the keyboard, and above the bar that rides on it', () => {
    const { room } = at(NONE, 320);
    const field = room + hatchBarInset(24, false); // the field's lower edge, from the window's bottom
    const barTop = 320 + tokens.bar.bottomGap + tokens.bar.expandedHeight; // "Sign in to Claude" is an expanded bar
    expect(field).toBeGreaterThanOrEqual(barTop);
  });
  test('no bar: right above the keyboard', () => expect(at(NONE, 320).room + hatchBarInset(24, true)).toBe(320));
  test('a window that made itself smaller is not lifted twice', () => expect(at(NONE, 320, false, 320).room).toBe(0));
  test('no keyboard: nothing', () => expect(at(at(NONE, 320), 0)).toEqual(NONE));
  test("the bar's own keyboard leaves the app alone, also while it goes down after sending", () => {
    const typing = at(at(NONE, 0, true), 320, true);
    expect(typing.room).toBe(0);
    const sent = at(typing, 320);
    expect(sent.room).toBe(0);
    expect(at(at(sent, 0), 320).room).toBeGreaterThan(0);
  });
});
