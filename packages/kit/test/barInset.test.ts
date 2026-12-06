// Every mini-app keeps the Hatch bar's footprint free by default (owner report,
// build 108: in Deep Focus the resting line sat across the empty state's words).
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { tokens } from '../src/tokens';
import { barFootprints, hatchBarInset } from '../src/barInset';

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
  expect(hook).toContain('hatchBarInset(insets.bottom, hidden)');
  expect(hook).not.toMatch(/rest|idle|expanded/i);
});

test('Screen pads its content bottom by the inset by default, scrolling or not', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../src/components.tsx'), 'utf8');
  const screen = src.slice(src.indexOf('export function Screen'), src.indexOf('export function AppBar'));
  expect(screen).toContain('scroll = true');
  expect(screen).toContain('const bottom = useHatchBarInset()');
  expect(screen).toContain('paddingBottom: bottom');
  // The padded style goes on the scroll content and on the fixed layout alike.
  expect(screen).toContain('contentContainerStyle={inner}');
  expect(screen).toContain('[styles.fill, inner]');
});
