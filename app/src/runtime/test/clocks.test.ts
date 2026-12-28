// A clock that always runs redraws at the screen's full rate, also in an app nobody sees.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '../../../..');
// The first-run screens end for good, and have the screen to themselves.
const ALLOWED = /^app\/src\/onboarding\//;

function* sources(dir: string): Generator<string> {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', 'test', 'keepTest'].includes(e.name)) yield* sources(p);
    } else if (/\.tsx?$/.test(e.name)) yield p;
  }
}

test('clocks in Hatch and its apps can stop (kit onScreen.ts useClockWhile)', () => {
  const always: string[] = [];
  for (const dir of ['app/src', 'packages/kit/src', 'apps-default']) {
    for (const f of sources(dir)) if (!ALLOWED.test(f) && /\buseClock\b/.test(fs.readFileSync(path.join(root, f), 'utf8'))) always.push(f);
  }
  expect(always).toEqual([]);
});
