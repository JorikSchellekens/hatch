// Repo writes run one at a time (git.mjs withRepo): commits for different apps
// started together each land whole, with their own message and only their files.
// Without the lock one commit takes another's staged files.
// `bun test hatchd/test/gitLock.test.mjs`.
import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-gitlock-'));
process.env.HATCH_ROOT = root;
const git = await import('../src/git.mjs');
const apps = path.join(root, 'apps');
const sh = (...args) => execFileSync('git', ['-C', apps, ...args], { encoding: 'utf8' });

test('commits started together each land whole', async () => {
  await git.ensureRepo();
  const ids = Array.from({ length: 16 }, (_, i) => `app${i}`);
  for (const id of ids) {
    fs.mkdirSync(path.join(apps, id), { recursive: true });
    fs.writeFileSync(path.join(apps, id, 'index.tsx'), `// ${id}\n`);
  }
  const made = await Promise.all(ids.map((id) => git.commitPaths([`${id}/`], `Change ${id}`)));
  expect(made.every(Boolean)).toBe(true);
  for (const [i, id] of ids.entries()) {
    expect(sh('log', '-1', '--format=%s', made[i]).trim()).toBe(`Change ${id}`);
    expect(sh('show', '--format=', '--name-only', made[i]).trim()).toBe(`${id}/index.tsx`);
  }
  expect(sh('status', '--porcelain').trim()).toBe('');
});

test('a discard waits for a commit already running, and the other way round', async () => {
  fs.writeFileSync(path.join(apps, 'app0', 'index.tsx'), '// kept\n');
  fs.writeFileSync(path.join(apps, 'app1', 'index.tsx'), '// thrown away\n');
  const [c] = await Promise.all([git.commitPaths(['app0/'], 'Keep app0'), git.discard('app1')]);
  expect(sh('show', '--format=', '--name-only', c).trim()).toBe('app0/index.tsx');
  expect(fs.readFileSync(path.join(apps, 'app1', 'index.tsx'), 'utf8')).toBe('// app1\n');
  expect(sh('status', '--porcelain').trim()).toBe('');
});
