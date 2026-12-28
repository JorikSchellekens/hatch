// The journal (hatchd/src/journal.mjs): bounded, every failure explained, phases that add up.
//   bun test hatchd/test/journal.test.mjs
import { afterAll, beforeEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-journal-'));
process.env.HATCH_ROOT = root;
const journal = await import('../src/journal.mjs');
const { config } = await import('../src/config.mjs');
const file = () => path.join(config.logs, 'journal.jsonl');

beforeEach(() => {
  process.env.HATCH_ROOT = root;
  process.env.HATCH_STRICT = '1';
  fs.rmSync(file(), { force: true });
});
afterAll(() => {
  delete process.env.HATCH_STRICT;
  fs.rmSync(root, { recursive: true, force: true });
});

test('a line is kept with what happened and how it ended', () => {
  journal.note({ kind: 'turn', app: 'notes', id: 'r1', outcome: 'done', commit: 'abc' });
  expect(journal.read()).toMatchObject([{ kind: 'turn', app: 'notes', id: 'r1', outcome: 'done', commit: 'abc' }]);
});

test('a failure without a code or a reason throws in the tests, and is written as unknown on the phone', () => {
  expect(() => journal.note({ kind: 'turn', app: 'notes', outcome: 'failed' })).toThrow('no code or no reason');
  expect(() => journal.note({ kind: 'merge', app: 'home', outcome: 'waiting', code: 'too-slow' })).toThrow();
  expect(() => journal.why('Bad Code', 'x')).toThrow();
  expect(() => journal.note({ kind: 'turn', outcome: 'fine' })).toThrow('not an outcome');
  delete process.env.HATCH_STRICT;
  expect(journal.note({ kind: 'turn', app: 'notes', outcome: 'failed' })).toMatchObject({ code: 'unknown', reason: 'Hatch did not say why' });
});

test('it stays bounded and keeps the newest lines; a line cut off by a stop is left out', () => {
  const reason = 'x'.repeat(290);
  const n = Math.ceil((journal.MAX_BYTES * 2.5) / 400);
  for (let i = 0; i < n; i++) journal.note({ kind: 'turn', app: 'notes', id: `r${i}`, outcome: 'failed', code: 'claude', reason });
  expect(fs.statSync(file()).size).toBeLessThanOrEqual(journal.MAX_BYTES);
  fs.appendFileSync(file(), '{"kind":"tu');
  const all = journal.read(1e6);
  expect(all.at(-1).id).toBe(`r${n - 1}`);
  expect(all.length).toBeGreaterThan(100);
});

test('every moment belongs to one phase, so they add up; all of a fix round counts as that', async () => {
  let t = 0;
  const clock = new journal.Phases('queue', () => t);
  const pass = (ms) => (t += ms);
  pass(5);
  clock.enter('prepare');
  pass(1.4);
  const was = clock.enter('claude');
  pass(100);
  clock.enter(was);
  clock.enter('checks');
  pass(20);
  const back = clock.enter('reload');
  pass(7);
  clock.enter(back);
  pass(3);
  await clock.during('fix', async () => {
    clock.enter('claude');
    pass(50);
    clock.enter('checks');
    pass(10);
  });
  pass(2);
  const r = clock.result();
  expect(r.phases).toEqual({ queue: 5, prepare: 1, claude: 100, checks: 25, reload: 7, fix: 60 });
  expect(r.ms).toBe(Object.values(r.phases).reduce((a, b) => a + b, 0));
});

test('hatchd sends an error message in three places only, and each demands a code and a reason', () => {
  const src = path.join(import.meta.dir, '..', 'src');
  const sends = fs.readdirSync(src).filter((f) => f.endsWith('.mjs')).flatMap((f) =>
    fs.readFileSync(path.join(src, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l) && /type: 'error'/.test(l)).map((l) => [f, l])
  );
  expect(sends.map(([f]) => f).sort()).toEqual(['androidTurns.mjs', 'engine.mjs', 'index.mjs']);
  for (const [, l] of sends) expect(l).toContain('journal.why(');
});

test('time found out afterwards to be the person\'s moves out of the phase it was counted in, even inside a fix round', async () => {
  let t = 0;
  const p = new journal.Phases('checks', () => t);
  t = 100;
  await p.during('fix', async () => {
    const was = p.enter('reload');
    t = 400;
    p.move('calm', 250);
    p.enter(was);
  });
  t = 450;
  expect(p.result()).toEqual({ phases: { checks: 150, fix: 50, calm: 250 }, ms: 450 });
});
