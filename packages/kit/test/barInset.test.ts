// Every mini-app keeps the Hatch bar's footprint free by default (owner report,
// build 108: in Deep Focus the resting line sat across the empty state's words).
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { tokens } from '../src/tokens';
import { barFootprints, FAB_SIZE, hatchBarInset, screenBottom } from '../src/barInset';

test('the inset is the navigation inset plus the reserve, and only the navigation inset when the bar is hidden', () => {
  expect(hatchBarInset(0, false)).toBe(tokens.bar.reserve);
  expect(hatchBarInset(24, false)).toBe(24 + tokens.bar.reserve);
  expect(hatchBarInset(24, true)).toBe(24);
});

test('the reserve covers every bar state at rest: idle pill at its largest, the resting line, its touch height', () => {
  const f = barFootprints(1.3);
  for (const [state, dp] of Object.entries(f)) expect({ state, fits: dp <= tokens.bar.reserve }).toEqual({ state, fits: true });
});

test('the inset does not change when the pill rests as the line (one constant, no bar state in it)', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../src/components.tsx'), 'utf8');
  const hook = src.slice(src.indexOf('export function useHatchBarInset'), src.indexOf('export type TextVariant'));
  expect(hook).toContain('hatchBarInset(insets.bottom, hidden, room)');
  expect(hook).not.toMatch(/rest|idle|expanded/i);
});

test('Screen pads its content bottom by the inset by default, scrolling or not', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../src/components.tsx'), 'utf8');
  const screen = src.slice(src.indexOf('export function Screen'), src.indexOf('export function AppBar'));
  expect(screen).toContain('scroll = true');
  expect(screen).toContain('const inset = useHatchBarInset()');
  expect(screen).toContain('screenBottom(inset,');
  expect(screen).toContain('paddingBottom: contentPad');
  // The padded style goes on the scroll content and on the fixed layout alike.
  expect(screen).toContain('contentContainerStyle={inner}');
  expect(screen).toContain('[styles.fill, inner]');
});

test('Screen bottom: content ends above the bar, and above a FAB when there is one (build 227 Budget)', () => {
  const inset = 24 + tokens.bar.reserve;
  expect(screenBottom(inset, 0, false, 16)).toEqual({ contentPad: inset, fabBottom: inset + 16 });
  const withFab = screenBottom(inset, 0, true, 16);
  // The FAB floats above the bar; the content's end clears the FAB's top with a gap.
  expect(withFab.fabBottom).toBeGreaterThanOrEqual(inset);
  expect(withFab.contentPad).toBe(withFab.fabBottom + FAB_SIZE + 16);
});

test('Screen bottom with a footer: the footer sits on the bar inset, the FAB above the footer', () => {
  const inset = 88;
  const footer = 140; // measured, its own inset padding included
  const b = screenBottom(inset, footer, true, 16);
  expect(b.fabBottom).toBe(footer + 16);
  // Content scrolls in the area above the footer: only the FAB to clear there.
  expect(b.contentPad).toBe(FAB_SIZE + 32);
  expect(screenBottom(inset, footer, false, 16).contentPad).toBe(0);
});

test('a FAB inside a Screen is floated by the Screen, never left in the scrolling content', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../src/extra.tsx'), 'utf8');
  const fab = src.slice(src.indexOf('export function FAB'), src.indexOf('function FabView'));
  expect(fab).toContain('useScreenFloat()');
  expect(fab).toContain('if (setFab) return null;');
  const screen = fs.readFileSync(path.join(import.meta.dir, '../src/components.tsx'), 'utf8');
  expect(screen.slice(screen.indexOf('export function Screen'), screen.indexOf('export function AppBar'))).toContain('{fab}');
});

test('home says how much room its field takes, which grows with the text', () => {
  expect(hatchBarInset(24, false, 86)).toBe(110);
  expect(hatchBarInset(24, true, 86)).toBe(24);
});
