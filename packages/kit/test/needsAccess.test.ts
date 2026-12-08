// NeedsAccess (packages/kit/src/access.tsx): a card that depends on a setting
// only the owner can switch on shows one calm row with Allow instead of nothing
// (S22 2026-12-08: a WhatsApp card on home was invisible without notification access).
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { accessLine, ALLOW } from '../src/accessLine';

test('the row says what to allow and what it is for', () => {
  expect(accessLine('notificationAccess', 'WhatsApp messages')).toBe('Allow notification access to show WhatsApp messages here');
  expect(accessLine('usageAccess', 'your screen time')).toBe('Allow usage access to show your screen time here');
  expect(accessLine('location')).toBe('Allow location to show this here');
  expect(accessLine('calendar', '  ')).toBe('Allow the calendar to show this here');
  expect(ALLOW).toBe('Allow');
});

test('NeedsAccess renders its children only when allowed, and otherwise never nothing', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../src/access.tsx'), 'utf8');
  const body = src.slice(src.indexOf('export function NeedsAccess'));
  // Allowed: the card itself.
  expect(body).toMatch(/if \(allowed\) return <>\{children\}<\/>;/);
  // Not allowed: the line and the Allow button, never null.
  expect(body).toContain('accessLine(kind, what)');
  expect(body).toContain('onPress={allow}');
  expect(body).not.toMatch(/return null/);
  // Checked again when Hatch comes back to the front, so the row goes once allowed in Settings.
  expect(src).toContain("AppState.addEventListener('change'");
  // A missing native check is "not allowed": it never claims access it cannot see.
  expect(src).toMatch(/if \(!n\) return false;/);
});

test('the kit exports it and the SDK types it', () => {
  const index = fs.readFileSync(path.join(import.meta.dir, '../src/index.ts'), 'utf8');
  expect(index).toContain("export { NeedsAccess, useAccess } from './access';");
  const sdk = fs.readFileSync(path.join(import.meta.dir, '../../../sdk/kit.d.ts'), 'utf8');
  expect(sdk).toContain('export function NeedsAccess(');
});
