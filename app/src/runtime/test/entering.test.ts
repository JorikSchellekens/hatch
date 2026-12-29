// Words that can stay unseen are worse than words that do not move. A Reanimated `entering` animation mounts its
// view at opacity 0 and shows it by frames Android can drop while the window is just opening (bar/pieces.tsx
// StatusRoll). The kit's Appear, or a shared value, does the same without that.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '../../../..');

test('nothing Hatch draws waits for an entering animation to be seen', () => {
  const found = ['app/src', 'packages/kit/src', 'apps-default'].flatMap((dir) =>
    (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx') && !f.includes('node_modules'))
      .filter((f) => /\bentering=\{/.test(fs.readFileSync(path.join(root, dir, f), 'utf8')))
      .map((f) => `${dir}/${f}`)
  );
  expect(found).toEqual([]);
});
