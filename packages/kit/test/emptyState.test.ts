// EmptyState's illustration never reaches its text (owner report 2026-12-06:
// in Deep Focus a line crossed "Your focus adds up here" like strikethrough).
// The shapes sit inside the clipped art box; the off-device render check
// (research/premium/render/emptyState.check.mjs) checks the laid-out page.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { EMPTY_ART, emptyArtShapes } from '../src/emptyArt';

test('every illustration shape lies inside the art box', () => {
  for (const s of emptyArtShapes()) {
    expect(s.x).toBeGreaterThanOrEqual(0);
    expect(s.y).toBeGreaterThanOrEqual(0);
    expect(s.x + s.w).toBeLessThanOrEqual(EMPTY_ART.box.w);
    expect(s.y + s.h).toBeLessThanOrEqual(EMPTY_ART.box.h);
  }
  // The icon fits its disc.
  expect(EMPTY_ART.icon).toBeLessThan(EMPTY_ART.disc.d);
});

test('the art box clips, and the words are a separate block under it', () => {
  const src = fs.readFileSync(path.join(import.meta.dir, '../src/extra.tsx'), 'utf8');
  const body = src.slice(src.indexOf('export function EmptyState'), src.indexOf('export function SegmentedButtons'));
  const art = body.indexOf('testID="hatch-empty-art"');
  const words = body.indexOf('testID="hatch-empty-text"');
  expect(art).toBeGreaterThan(0);
  expect(words).toBeGreaterThan(art);
  expect(body.slice(art, art + 200)).toContain("overflow: 'hidden'");
  // Absolute shapes only inside the art box; nothing absolute next to the words.
  const outside = body.slice(0, art) + body.slice(body.indexOf('</View>\n      ) : icon'));
  expect(outside).not.toContain("position: 'absolute'");
});
