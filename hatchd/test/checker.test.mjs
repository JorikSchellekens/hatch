// One process checks every app after an update (checks.mjs Checker), with the
// answers each app would get from a process of its own.
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

setDefaultTimeout(300000); // TypeScript several times over, also on a busy machine
const here = import.meta.dir;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-checker-'));
process.env.HATCH_TYPES ||= path.join(root, 'types.json');
if (!fs.existsSync(process.env.HATCH_TYPES)) execFileSync(process.execPath, [path.join(here, '../types/build-pack.mjs'), process.env.HATCH_TYPES], { stdio: 'ignore' });
const { Checker, staticChecks } = await import('../src/checks.mjs');
const entry = path.join(here, '../src/index.mjs');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function app(id, code) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.tsx'), code);
  return dir;
}
const good = app('good', `import { Text } from '@hatch/kit';\nexport default () => <Text>hi</Text>;\n`);
const bad = app('bad', `declare global { interface String { mine: number } }\nexport default () => 'x'.mine.nope;\n`);
const uses = app('uses', `export default () => 'x'.mine;\n`); // another app's global must not be here
const bare = ({ ms, wallMs, ...r }) => r;

test('the same answers as a process per app, from one process', async () => {
  const c = new Checker({ entry });
  const together = await Promise.all([good, bad, uses, good].map((d) => c.check(d)));
  const starts = c.starts;
  const pid = c.child?.p;
  c.close();
  expect(starts).toBe(1);
  expect(together[0].typecheck).toEqual({ ok: true });
  expect(together[1].typecheck.ok).toBe(false);
  expect(together[2].typecheck.ok).toBe(false);
  for (const [i, d] of [good, bad, uses].entries()) expect(bare(together[i])).toEqual(bare(await staticChecks(d, { entry })));
  expect(bare(together[3])).toEqual(bare(together[0]));
  if (pid && pid.exitCode === null && pid.signalCode === null) await new Promise((r) => pid.on('exit', r));
});

test('a checker that dies, hangs or cannot start still leaves every app an answer', async () => {
  const c = new Checker({ entry });
  const first = c.check(good);
  await new Promise((r) => setTimeout(r, 0));
  c.child.p.kill('SIGKILL');
  expect((await first).typecheck).toEqual({ ok: true }); // in a process of its own
  expect((await c.check(good)).typecheck).toEqual({ ok: true });
  expect(c.starts).toBe(2);
  c.close();
  const slow = new Checker({ entry, timeoutMs: 1 });
  expect((await slow.check(good)).error).toBeString();
  slow.close();
  expect((await slow.check(good)).typecheck).toEqual({ ok: true });
  const none = new Checker({ entry: path.join(root, 'missing.mjs') });
  expect((await none.check(good)).error).toBeString();
  none.close();
});
