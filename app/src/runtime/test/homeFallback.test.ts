// Home opened before its first build was there: the fallback home goes when the build comes (home/HomeHost.tsx).
import { expect, test } from 'bun:test';
import { maybeNewBuild } from '../../home/newBuild';
import { Versions } from '../versions';

/** HomeHost's load() and its message listener, with a file for the bundle. */
function home() {
  let file: string | null = null;
  let screen = 'loading';
  let evaluated = 0;
  const keeper: any = { show() {}, picture: () => ({}), settle() {}, rebuilds: () => false, drop() {}, end() {} };
  const v = new Versions<any>({
    keeper,
    evaluate: ({ code }) => {
      evaluated++;
      if (code.includes('BROKEN')) throw new Error('load');
      return { Component: code, evalMs: 0, seq: null, version: {} as any };
    },
    draw: (s) => (screen = s.app.Component as string),
    report() {},
    failed: (_e, stage) => (screen = `safe ${stage}`),
    busyUntil: () => 0,
    onBusy: () => () => {},
  });
  const load = async (clean: boolean) => {
    if (file === null) return void (screen = 'safe load');
    await v.offer({ code: file }, clean);
  };
  return {
    v,
    open: () => load(true),
    write: (code: string) => void (file = code),
    hear: async (m: { type: string; appId?: string }) => {
      if (maybeNewBuild(m, 'home', screen.startsWith('safe ') ? screen.slice(5) : null)) await load(false);
    },
    screen: () => screen,
    evaluated: () => evaluated,
  };
}

test('the first build takes the place of the fallback when the engine says it is written', async () => {
  const h = home();
  await h.open();
  expect(h.screen()).toBe('safe load');
  await h.hear({ type: 'hello' }); // still building
  await h.hear({ type: 'bundled', appId: 'water' });
  expect(h.screen()).toBe('safe load');
  h.write('home 1');
  await h.hear({ type: 'bundled', appId: 'home' });
  expect(h.screen()).toBe('home 1');
  h.v.end();
});

test('also when it was written before the engine was reached', async () => {
  const h = home();
  await h.open();
  h.write('home 1');
  await h.hear({ type: 'hello' });
  expect(h.screen()).toBe('home 1');
  await h.hear({ type: 'hello' }); // a home that works is left alone
  expect(h.evaluated()).toBe(1);
  h.v.end();
});

test('a broken build is not tried again at every connection; the next build is', async () => {
  const h = home();
  h.write('BROKEN');
  await h.open();
  const tries = h.evaluated();
  await h.hear({ type: 'hello' });
  expect([h.screen(), h.evaluated()]).toEqual(['safe load', tries]);
  h.write('home 2');
  await h.hear({ type: 'bundled', appId: 'home' });
  expect(h.screen()).toBe('home 2');
  h.v.end();
});

test('a crash loop waits for a new build', () => {
  expect(maybeNewBuild({ type: 'hello' }, 'home', 'crashes')).toBe(false);
  expect(maybeNewBuild({ type: 'bundled', appId: 'home' }, 'home', 'crashes')).toBe(true);
});
