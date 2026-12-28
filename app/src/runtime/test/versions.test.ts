// When a new version comes in (runtime/versions.ts), and what happens when it breaks.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { busyUntil, noteBusy, onBusy } from '../../../../packages/kit/src/busy';
import { holdOverlay } from '../../../../packages/kit/src/overlays';
import { HELD_MS, SETTLE_MS, Versions } from '../versions';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let log: string[] = [];
let v: Versions<any>;
let away = false;
let whole = true;
let n = 0;
let app = '';
let waited: number | undefined;

function make() {
  const keeper: any = {
    show: (_v: unknown, how: any) => log.push(typeof how === 'string' ? how : 'with the old state'),
    picture: () => ({}),
    settle: () => log.push('settle'),
    rebuilds: () => false,
    drop: () => log.push('drop'),
    end: () => {},
    whole: () => whole,
    rest: () => log.push('rest'),
    wake: () => log.push('wake'),
  };
  return new Versions<any>({
    keeper,
    evaluate: ({ code }, fresh) => {
      if (code.includes('NOLOAD') || (!fresh && code.includes('NOKEEP'))) throw new Error('load');
      return { Component: code.split('\n').pop(), evalMs: 0, seq: null, version: { n: ++n } };
    },
    draw: (s) => log.push(`draw ${s.app.Component} ${s.epoch}`),
    report: (r) => {
      log.push(`${r.ok ? (r.held ? 'held' : 'ok') : 'bad'} ${r.seq}`);
      waited = r.waitedMs;
    },
    failed: (_e, stage) => log.push(`failed ${stage}`),
    busyUntil: () => (away ? 0 : busyUntil(app)),
    onBusy,
    held: (on) => log.push(on ? 'line on' : 'line off'),
    same: () => log.push('same'),
  });
}
const code = (seq: number, body: string) => ({ code: `// hatch-bundle ${seq}\n${body}` });
const take = () => log.splice(0);

beforeEach(async () => {
  log = [];
  away = false;
  whole = true;
  app = `app${++n}`;
  v = make();
  await v.offer(code(1, 'one'));
  await wait(SETTLE_MS + 20);
  expect(take()).toEqual(['clean', 'draw one 1', 'settle', 'ok 1']);
});
afterEach(() => v.end());

test('someone watching sees it at once, in place; the same code again changes nothing', async () => {
  await v.offer(code(2, 'two'));
  expect(take()).toEqual(['keep', 'draw two 1']);
  await v.offer(code(3, 'two'));
  await wait(SETTLE_MS + 20);
  expect(take()).toEqual(['same', 'settle', 'ok 3']);
  await v.offer(code(4, 'two'));
  expect(take()).toEqual(['ok 4', 'same']);
});

test('told twice about one build: a broken one is tried once, a waiting one keeps waiting', async () => {
  await v.offer(code(2, 'NOLOAD'));
  await v.offer(code(2, 'NOLOAD'));
  expect(take()).toEqual(['bad 2']);
  // It broke on screen and the good one came back: a second try would end in safe mode.
  await v.offer(code(3, 'three'));
  v.error(new Error('x'));
  v.error(new Error('x'));
  expect(take().filter((l) => l.startsWith('draw'))).toEqual(['draw three 1', 'draw three 2', 'draw one 3']);
  await v.offer(code(3, 'three'));
  expect(take()).toEqual([]);
  noteBusy(app, 'touch', true);
  await v.offer(code(4, 'four'));
  await v.offer(code(4, 'four'));
  noteBusy(app, 'touch');
  await wait(450);
  expect(take().filter((l) => l.startsWith('draw'))).toEqual(['draw four 3']);
  // Try again always tries.
  await v.offer(code(4, 'four'), true);
  expect(take()).toContain('clean');
});

test('held under a finger and while typing, then in by itself; a newer one takes its place', async () => {
  noteBusy(app, 'touch', true);
  await v.offer(code(2, 'two'));
  await v.offer(code(3, 'three'));
  expect(log.filter((l) => l.startsWith('draw'))).toEqual([]);
  noteBusy(app, 'touch');
  await wait(450);
  expect(log.filter((l) => l.startsWith('draw'))).toEqual(['draw three 1']);
});

test('a long wait is said once; leaving the app, or a tap, brings it in', async () => {
  const close = holdOverlay(app);
  await v.offer(code(2, 'two'));
  await wait(HELD_MS + 50);
  expect(take()).toEqual(['held 2', 'line on']);
  expect(waited).toBeGreaterThanOrEqual(HELD_MS);
  v.now();
  await wait(0);
  expect(take()).toEqual(['line off', 'keep', 'draw two 1']);
  away = true; // nobody is looking: nothing to wait for
  await v.offer(code(3, 'three'));
  expect(take()).toEqual(['keep', 'draw three 1']);
  close();
});

test('a dialog that closes lets it in', async () => {
  const close = holdOverlay(app);
  await v.offer(code(2, 'two'));
  close();
  await wait(0);
  expect(log).toContain('draw two 1');
});

test('breaks on what was there: starts once from the beginning', async () => {
  await v.offer(code(2, 'two'));
  take();
  expect(v.error(new Error('x'))).toBe(true);
  expect(take()).toEqual(['clean', 'draw two 2']);
  await wait(SETTLE_MS + 20);
  expect(take()).toEqual(['settle', 'ok 2']);
});

test('breaks again: hatchd is told once and the last good one is back with what the person had', async () => {
  await v.offer(code(2, 'two'));
  v.error(new Error('x'));
  take();
  expect(v.error(new Error('x'))).toBe(true);
  expect(take()).toEqual(['bad 2', 'with the old state', 'draw one 3']);
  await wait(SETTLE_MS + 20);
  // And the next build comes in under it.
  take();
  await v.offer(code(3, 'three'));
  expect(take()).toEqual(['keep', 'draw three 3']);
});

test('a build that does not load leaves the screen alone; one that only trips over kept values loads fresh', async () => {
  await v.offer(code(2, 'NOLOAD'));
  expect(take()).toEqual(['bad 2']);
  await v.offer(code(3, 'NOKEEP'));
  expect(take()).toEqual(['keep', 'draw NOKEEP 1']);
});

test('an error in an app that had settled is the crash screen; the next build starts clean', async () => {
  expect(v.error(new Error('x'))).toBe(false);
  await v.offer(code(2, 'two'));
  expect(take()).toEqual(['clean', 'draw two 2']);
});

test('a new worker: the app starts again, with what the person had', async () => {
  await v.offer({ code: '// hatch-bundle 2\n// hatch-worker abc\ntwo' });
  expect(take()).toEqual(['with the old state', 'draw two 2']);
});

test('put away and back: the same code under a new key, no report; broken by it, it starts from the beginning', async () => {
  expect(v.rest()).toBe(true);
  expect(v.rest()).toBe(false); // it is away already
  v.wake();
  expect(v.calm).toBe(null); // not again until it has settled
  await wait(SETTLE_MS + 20);
  expect(take()).toEqual(['rest', 'wake', 'draw one 2', 'settle']);
  v.wake();
  expect(take()).toEqual([]);
  v.rest();
  v.wake();
  expect(v.error(new Error('on what was there'))).toBe(true);
  expect(take()).toEqual(['rest', 'wake', 'draw one 3', 'clean', 'draw one 4']);
});

test('a new version for an app that is away goes under its screen; one whose states cannot be kept stays', async () => {
  v.rest();
  await v.offer(code(2, 'two'));
  expect(take()).toEqual(['rest', 'wake', 'draw one 2', 'keep', 'draw two 2']);
  await wait(SETTLE_MS + 20);
  take();
  whole = false;
  expect(v.rest()).toBe(false);
  expect(take()).toEqual([]);
});
